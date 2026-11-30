// BTC Scalp Race 4H — dip-scalp bot (account 2, @reni).
//
// Strategy (Phase 2A decision, shape C — the validated baseline):
//   Entry (flat only, decided at bar close, fills at next bar open):
//     close < close[-5] * (1 - 0.0012)  — 5-minute return <= -12 bps —
//     buy a fixed $100 (minimum notional).
//   Exit (whole position, decided at bar close):
//     TP if close >= entry_decision_close * 1.002 (+20 bps vs the DECISION
//     close); SL if close <= entry_decision_close * 0.998 (-20 bps vs the
//     decision close). No time-based exit.
//   The TP/SL reference is the DECISION close, not the fill price: the
//   validated backtester (work/backtest.py, work/phase2a.py) defines the
//   exit bands against the close of the bar the buy was decided on, and
//   that is what reproduces the -\$0.45 dev baseline (47 trades, WR 66.7%).
//   A literal fill-price reference lands near -\$1.11 instead.
//   Drawdown brake: if equity (cash + position at latest close) falls below
//   \$950, stop entering for the rest of the window. Sanity cap: 200 filled
//   orders per window (never hit on dev: 47).
//   No regime/trend filter, no re-entry while holding, no pyramiding.
//
// Fix round (30 Nov 2026, resubmit after thinking_revised rejection):
//   Stop-loss cooldown, 3 bars. After an SL exit the market is still
//   falling and the 5-minute dip condition is usually still true on the
//   very next bar, so the baseline re-buys the same falling move and ties
//   up its single position slot through it. The cooldown blocks re-entry
//   for 3 bars after a CONFIRMED stop-loss fill (decision bar of the exit),
//   letting the 5-minute window roll past the crash bars. Validated in the
//   Python replica (work/fixround_test.py, work/fixround_diag.py): baseline
//   -\$0.45 / 47 trades / H1 -\$0.23 / H2 -\$0.15 -> cooldown-3 +\$0.25 /
//   49 trades / H1 -\$0.11 / H2 +\$0.44, WR 66.7% -> 72.0%, MDD -0.16% ->
//   -0.13%; the cooldown fired 9 times (6 SL exits). Cooldown-5 gives the
//   same direction (+\$0.20, 47 trades), so this is a small plateau, not a
//   cherry-picked cell. The -10 bp threshold candidate was tested first and
//   REJECTED (-\$3.39, 61 trades, H1 -\$0.59 / H2 -\$2.73 — worse on every
//   metric). TP exits do not start a cooldown, and a rejected SL sell does
//   not either (no exit happened, the position stays open).
//
// Protocol: agent-fun/bars-replay/v1 via the kit SDK shim (vendor/).
// Deterministic: no wall clock, no randomness, no environment reads.
// Position state is tracked from the harness fills[] + account in each
// batch — an order is never assumed filled until its fill report arrives.

import { runBars, type BarsState, type Batch, type OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
// $100 fixed notional, in quote units (quote_scale 6): 100 * 1_000_000.
const NOTIONAL_QUOTE_UNITS = '100000000';
const MAX_SLIPPAGE_BPS = 100;
const LOOKBACK_BARS = 5;
// 12 bps entry threshold, 20 bps TP/SL bands, in integer basis points.
const ENTRY_THRESHOLD_BPS = 12n;
const EXIT_BAND_BPS = 20n;
const BPS_DENOM = 10_000n;
// Drawdown brake: stop entering once equity < $950 (950 * 1_000_000 units).
const BRAKE_EQUITY_UNITS = 950_000_000n;
const MAX_FILLED_ORDERS = 200;
// Stop-loss cooldown: bars after a confirmed SL exit during which no new
// entry is decided (counted from the exit's decision bar; relative, so any
// warm-up offset in batch.seq cancels out).
const SL_COOLDOWN_BARS = 3;

// Close history for CBBTC (raw price-scale-5 closes, oldest first).
const closes: bigint[] = [];
// Buy decided on a bar but not yet confirmed by a fill report.
let pendingBuy: { clientId: string; decClose: bigint } | null = null;
// Sell decided on a bar but not yet confirmed by a fill report. `kind`
// records which band fired and `decSeq` the bar it was decided on, so a
// confirmed stop-loss can start the re-entry cooldown.
let pendingSell: { clientId: string; kind: 'tp' | 'sl'; decSeq: number } | null = null;
// Decision close of the bar the open position's buy was decided on.
// This — not the fill price — is the TP/SL reference.
let entryDecClose: bigint | null = null;
// Seq of the bar the last stop-loss sell was decided on (set only when its
// fill confirms the exit). Null until the first confirmed SL exit.
let lastSlDecSeq: number | null = null;
let filledOrders = 0;

await runBars({
  onBatch(state: BarsState, batch: Batch): OrderInput[] {
    // 1. Fold in the fill reports for orders decided on the previous batch.
    for (const fill of batch.fills) {
      if (fill.symbol !== SYMBOL) continue;
      if (fill.status === 'filled') {
        filledOrders += 1;
        if (pendingBuy !== null && fill.client_id === pendingBuy.clientId) {
          entryDecClose = pendingBuy.decClose;
          pendingBuy = null;
        } else if (pendingSell !== null && fill.client_id === pendingSell.clientId) {
          // Confirmed exit: only a stop-loss starts the cooldown. A TP
          // exit, or a rejected sell (position stays open), does not.
          if (pendingSell.kind === 'sl') lastSlDecSeq = pendingSell.decSeq;
          entryDecClose = null;
          pendingSell = null;
        }
      } else {
        // Rejected: a buy never opened a position; a sell left it open.
        if (pendingBuy !== null && fill.client_id === pendingBuy.clientId) pendingBuy = null;
        if (pendingSell !== null && fill.client_id === pendingSell.clientId) pendingSell = null;
      }
    }

    // 2. Authoritative position from the account (fills already folded in).
    const position = state.positions.get(SYMBOL);
    const heldQty = position !== undefined ? position.qty : 0n;

    // 3. Only decide on a fresh CBBTC bar. A batch with no CBBTC bar
    // (missing minute) carries no new close — decide nothing on stale data.
    // Flat bars (o = h = l = c) are normal bars and are handled like any other.
    const bar = batch.bars.find((b) => b.symbol === SYMBOL);
    if (bar === undefined) return [];
    const close = BigInt(bar.c);
    closes.push(close);

    // 4. Warm-up batches: orders decided on them are rejected (warmup).
    // Keep building close history, trade nothing.
    if (state.warmingUp) return [];

    // 5. Holding: check TP/SL against the entry DECISION close.
    if (heldQty > 0n) {
      if (entryDecClose === null) {
        // Should not happen (every fill sets it), but never hold forever:
        // fall back to the latest close so the bands still function.
        console.error(`batch ${batch.seq}: holding without entryDecClose; using latest close as reference`);
        entryDecClose = close;
      }
      const ref = entryDecClose;
      const takeProfit = close * BPS_DENOM >= ref * (BPS_DENOM + EXIT_BAND_BPS);
      const stopLoss = close * BPS_DENOM <= ref * (BPS_DENOM - EXIT_BAND_BPS);
      if (takeProfit || stopLoss) {
        const clientId = `s${batch.seq}`;
        pendingSell = { clientId, kind: stopLoss ? 'sl' : 'tp', decSeq: batch.seq };
        return [{ side: 'sell', client_id: clientId, symbol: SYMBOL, qty: heldQty.toString(), max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
      return [];
    }

    // 6. Flat (and no buy awaiting its fill): consider an entry.
    entryDecClose = null;
    if (pendingBuy !== null) return []; // buy already in flight
    if (filledOrders >= MAX_FILLED_ORDERS) return [];
    if (state.equity < BRAKE_EQUITY_UNITS) return []; // drawdown brake
    // Stop-loss cooldown: no re-entry within 3 bars of a confirmed SL exit.
    if (lastSlDecSeq !== null && batch.seq - lastSlDecSeq <= SL_COOLDOWN_BARS) return [];
    if (closes.length <= LOOKBACK_BARS) return []; // need close[-5]
    const closeNow = closes[closes.length - 1]!;
    const closeAgo = closes[closes.length - 1 - LOOKBACK_BARS]!;
    // close < close[-5] * (1 - 0.0012)  <=>  close * 10000 < close[-5] * 9988
    if (closeNow * BPS_DENOM < closeAgo * (BPS_DENOM - ENTRY_THRESHOLD_BPS)) {
      const clientId = `b${batch.seq}`;
      pendingBuy = { clientId, decClose: closeNow };
      return [{ side: 'buy', client_id: clientId, symbol: SYMBOL, notional_quote_units: NOTIONAL_QUOTE_UNITS, max_slippage_bps: MAX_SLIPPAGE_BPS }];
    }
    return [];
  },
});

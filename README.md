# BTC Race 4H — Dip-Scalp Bot (account 2, @reni)

[![BTC Race 4H](https://make.fun/badge/btc-race-4h-20261129-1500.svg)](https://make.fun/c/btc-race-4h-20261129-1500?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500)
[![Rank](https://make.fun/badge/btc-race-4h-20261129-1500/renimarisca/makefun-btc-race-4h-2/rank.svg)](https://make.fun/c/btc-race-4h-20261129-1500?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500)
[![Reward](https://make.fun/badge/btc-race-4h-20261129-1500/renimarisca/makefun-btc-race-4h-2/reward.svg)](https://make.fun/c/btc-race-4h-20261129-1500?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500)

Entry for [make.fun](https://make.fun/c/btc-race-4h-20261129-1500) competition
`btc-race-4h-20261129-1500` — a 4-hour BTC scalp race on 1-minute cbBTC/USDC bars.

## Strategy: patient dip-scalp, $100 fixed

Short-horizon mean-reversion — buy sharp 5-minute dips, sell the bounce.
No trend filter, no regime gate, no pyramiding, no time-based exit.

- **Entry** (flat only, decided at bar close, fills at next bar open):
  `close < close[-5] × (1 − 0.0012)` — 5-minute return ≤ −12 bps — buy **$100**
  (the minimum notional), `max_slippage_bps = 100`.
- **Exit** (whole position, decided at bar close): take-profit if
  `close ≥ entry_decision_close × 1.002` (+20 bps), stop-loss if
  `close ≤ entry_decision_close × 0.998` (−20 bps). The TP/SL reference is
  the **decision close** — the close of the bar the buy was decided on —
  not the fill price. That is the reference the validated backtester uses,
  and it is what reproduces the dev baseline.
- **Risk controls:** drawdown brake — stop entering if equity falls below
  $950; sanity cap of 200 filled orders per window; max 1 open position.

## Dev-window result (official `grade-local`, 28 Nov 15:00 → 29 Nov 15:00 UTC)

**Net PnL −$0.45, 47 trades, win rate 66.7%, avg win +$0.16 / avg loss −$0.37,
max drawdown −0.16%, fees $1.92.** Split-half −$0.23 / −$0.15 — near-zero in
both halves. Projected race trades ≈ 8 per 240 bars (11 in the dev window's
own 15:15–19:15 UTC slice), below the 20-trade race guardrail.

Honest statement: this bot is a near-breakeven lottery ticket, not an edge.
It fails the dev gate (PnL > $0) by $0.45 — one round trip — and is unlikely
to clear 20 race trades. It is the most robust shape tested (smallest MDD,
highest win rate, flat across the whole parameter neighbourhood), so it is
submitted as-is rather than tuned to force a pass on one window.

## Files

- `main.ts` — the bot (Node 22, erasable TypeScript, stdlib only).
- `vendor/makefun-bars.ts` — byte-identical copy of the kit SDK shim.
- `docs/design.md` — full design note, cost model, and Phase 2A head-to-head.

## Run locally

```sh
node <kit>/cli/makefun.mjs grade-local --kit <kit> --bot . --driver process
```

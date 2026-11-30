# BTC Scalp Race 4H — Design (Account 2, @reni) — Phase 1

- Competition: `btc-race-4h-20261129-1500` — cbBTC/USDC, 1-min bars, $1,000 paper, long-only, max 1 position.
- Entries close: **Mon 30 Nov 2026 22:00 WIB** (15:00 UTC). Race: 240 bars, 30 Nov 15:15–19:15 UTC (22:15 WIB–02:15 WIB 1 Dec).
- Sources: `docs/rules-brief.md` (RULES.txt 427 lines + competition.yaml 551 lines + protocol.schema.json, verified) and `docs/data-strategy-brief.md` (Python backtester validated to the cent vs official `grade-local`; work scripts in `work/`).
- Status: **Phase 1 complete. Final bot NOT written — waiting for the parent's signal with the Aragon strategy notes (Phase 2).**

## 1. The gates (both must be passed — this is the whole problem)

| Gate | Rule | Consequence of failing |
|---|---|---|
| Dev gate | Final entry's latest dev grade must end with **net PnL strictly > $0** after all fees/slippage/impact. Dev window 28 Nov 15:00 → 29 Nov 15:00 UTC (1,440 bars, published in kit). | Entry keeps its dev-board row but does not race, is not graded on the race window, takes no prize. A losing last submission does NOT fall back to an earlier winning one. |
| Race guardrails | On the 240-bar race window: **≥ 20 filled trades** (final flatten doesn't count) **AND max drawdown ≤ 25%**. | Ranks below every qualifier, no prize. |
| Ranking | Net PnL = final cash after flattening − $1,000, after all fees (micro-USDC). Ties: smaller max drawdown, then earlier receipt. | Prizes $100 total: $20/$11/$7/$5/$3, $2 for 6th–14th, $1 for 15th–50th. Top 50 prize-eligible. |

## 2. The cost model — the decisive finding

- Fee 4 bps + modelled slippage 2 bps per fill; constant-product impact `1 + a/D` per fill (a = trade size, D = fill bar's open depth).
- Dev-window median depth $636,753 (vs $1.38M at universe freeze — depth roughly halved). **Round-trip cost at median depth: $1,000 → ~43 bps (~$4.34); $500 → ~28 bps; $250 → ~20 bps; $100 → ~15 bps.** The rules' "~26 bps" assumes the old freeze depth.
- Typical 1-min move: mean |return| 2.4 bps, std 5.67 bps, 30.6% of bars flat. **A full-size round trip costs ~18× the typical 1-minute move.**
- Fill latency: order decided on bar `t` fills at the open of bar `t+1`. `max_slippage_bps` (baselines use 100) measured from decision close.
- Other caps: min buy $100, max 1 open position, max 100% of equity, max 16 orders/reply, long-only, no leverage. Determinism: two runs must produce byte-identical action logs. Budget 1,800 s; 1 CPU / 512 MB; no network; randomness only from `hello.seed`.
- Bot protocol: NDJSON `agent-fun/bars-replay/v1` on stdin/stdout; `hello` once → one `batch` per minute → `done`; exactly one `reply` per batch echoing `seq`. Fixed runtimes: `node /bot/main.ts` (Node 22, erasable TS only) or `python3 -P -s /bot/main.py` with `PYTHONHASHSEED=0`. Entrypoint at repo root, stdlib + committed source only.

## 3. What the data says (all computed, backtester validated to the cent vs grade-local)

- Dev window: 1,440 bars, 28 Nov 15:01 → 29 Nov 15:00 UTC, **0 gaps**, price $58,282–$60,071, start $59,284 → end $59,900. B&H +1.04% gross, **+$6.39 net**.
- Regimes: H1 (15:00–03:00 UTC) dead-quiet (+0.05%, 1-min vol 2.9 bps); H2 (03:00–15:00) all the action — 08:00 sell-off −1.06% (range 154 bps), 11:00 snap-back +1.03%, 13:00 rally +1.23%. Almost every strategy's PnL comes from H2.
- Baselines (official grade-local): only **B&H +$6.39 (1 trade)** and **momentum +$6.06 (1 trade)** pass the dev gate. EMA-cross −$91.37 (55 trades, WR 7.1%), RSI-Bollinger −$41.12 (20 trades). Every active baseline loses.
- ~40 strategy/size variants tested: momentum fails in BOTH halves (structural — 1-min trends don't persist past 1-bar latency + ~43 bps cost). Classic mean-reversion is worst (−$31 to −$106; buys into the 08:00 sell-off). Breakouts lose small (−$0.49 to −$21). **Only 8 variants are > $0, all +$0.40–$7.69, all ≤ 14 trades, all decided by 1–3 round trips. No strategy is positive in both halves** — every positive result is H2-only.
- Size is a robust lever (not fitted): smaller size monotonically improves net PnL at every strategy. $100 (minimum notional) is the right size for any frequent strategy.

## 4. Recommended strategy for account 2 — "Patient dip-scalp, $100"

**Different from account 1 by construction:** account 1 is building a momentum bot (EMA family). Ours is the opposite family: **short-horizon mean-reversion — buy sharp 5-minute dips, sell the bounce**. No EMA cross, no trend filter, no ADX regime gate (ADX-gated combo lost −$11.00).

**State:** closes (and 5-min-ago close) only; no volume (none exists); deterministic.

**Entry (decided at bar close, filled at next bar open):**
- If flat and `close < close[−5] × (1 − 0.0012)` — **5-minute return ≤ −12 bps** — buy **$100** (minimum notional).
- `max_slippage_bps = 100`.

**Exit (whole position, decided at bar close):**
- Take-profit: `close ≥ entry_fill_price × 1.002` (**+20 bps** vs fill).
- Stop-loss: `close ≤ entry_fill_price × 0.998` (**−20 bps** vs fill).
- **No time-based exit** (tested: 5-min max-hold turns −$0.45 into −$5.93; 10-min cap into −$5.11 — forced exits realise losses that would have recovered).
- Harness flattens any open position at the final close automatically.

**Position sizing:** fixed **$100 per trade** (10% of starting equity). Never scale up (at $150 the same strategy is −$1.24, at $200 −$2.40, at $500 the dip family is −$15 to −$40 — impact dominates). If equity grows, keep $100.

**Risk controls:**
- Per-trade stop −20 bps (≈ −$0.20 + ~$0.15 costs ≈ −$0.35 worst case per round trip; observed avg loss −$0.37).
- **Drawdown brake:** if equity falls 5% below starting capital ($950), stop entering for the rest of the window (observed MDD −0.16%, so 5% is a 30× margin — fires only in a regime break).
- Sanity cap 200 filled orders per window (never hit on dev: 47).
- No-trade filter beyond the entry rule (tested filters all made it worse).

**Why these parameters:** the whole neighbourhood is flat — lookback 5–10 min, threshold −10/−12/−15 bps, TP/SL 20–30 bps all land between −$0.45 and −$8 at $100. −12 bp / 20 bp / 20 bp is the centre of that plateau, best win rate (66.7%), smallest MDD (−0.16%). Do NOT tune to the single best cell (e.g. no-SL dip variants +$0.40–$0.66 on 9–11 trades = 2 round trips of luck).

**Event-study support:** after a 1-min bar < −20 bps (n=7), the next 5–10 min average **+17 bps** (100% of cases positive at 5 min); after < −10 bps (n=31), +2.1 bps over 5 min. Tiny, small-sample — but the only positive conditional edges found.

**Measured dev performance:** **−$0.45, 47 trades, win rate 66.7%, avg win +$0.16 / avg loss −$0.37, MDD −0.16%, fees $1.92.** Split-half: −$0.23 H1 / −$0.15 H2 — near-zero in BOTH halves (boring = robust; the only frequent family that holds up).

## 5. The structural problem — no tested strategy passes BOTH gates (do not hide this)

| | Dev gate (PnL > $0) | Race trades (need ≥ 20 / 240 bars) |
|---|---|---|
| Dip-scalp (recommended) | **FAIL by $0.45** (one round trip from passing) | ~8 projected (47/1,440 bars) — **likely SHORT**; ~11 if race resembles volatile H2, ~4 if quiet H1. Race window 15:15–19:15 UTC corresponds to the dev window's *quietest* hours (1-min vol 1.5–4.6 bps), so trade counts will more likely undershoot. |
| Patient strategies (B&H, deep-dip swing, VWAP) | PASS (+$1.28 to +$7.69, thin, H2-only) | 1–14 trades — far short of 20 |
| Only variant projecting ≥ 20 race trades (z-scalp, 5-min max-hold, ~26.7) | **−$14.25 dev — fails outright** | ✓ (but gate failed) |

**Decision needed from the parent (before Phase 2 builds):**
1. **Accept the dip-scalp as a near-breakeven lottery ticket** (analyst's + coordinator's recommendation): most robust, most honest, distinct from account 1, one round trip from passing the dev gate on a fresh window. Realistic outcome: ~50/50 on the dev gate; if it races, likely short of 20 trades → $0, with a small chance the race window is volatile enough to clear 20.
2. **Add a swing kicker** (deep-dip 60-min < −60 bp, TP+0.8%/SL−0.6%, $250–500 when it fires): on dev the combo was −$2.80 at $100 / −$9.48 at $250 — worse than the scalp alone (swing blocks the scalp slot for hours). Not recommended on the evidence.
3. **Trade-count question, explicitly:** the only mechanical way to guarantee ≥ 20 race trades is to trade more often than the edge supports, or to split/rotate the single position in $100 slices to pad the count. The latter is **guardrail gaming, not a strategy** — it burns ~$0.15–0.30 per filler round trip. NOT recommended without an explicit parent decision.

## 6. Phase 2 plan (after the parent's signal with Aragon notes)

1. Implement the bot per §4 (+ Aragon notes) in Node 22 `main.ts` at the repo root (erasable TS, stdlib only), speaking `agent-fun/bars-replay/v1` exactly: one `reply` per `batch`, echoing `seq`, deterministic (no clock/randomness except `hello.seed`).
2. Backtest with the kit's official `grade-local` (expect ≈ −$0.50 ± $1 on dev for the dip-scalp) AND the validated Python replica; confirm the two agree.
3. Verify determinism (two runs, byte-identical action logs), the guardrail projections, and the kit's `check` (LICENSE, entrypoint, snapshot caps, transcript gate).
4. Commit locally (git identity Reni Marisca / idinsmob@gmail.com), bundle to `~/workspace/makefun-kit/btc4h-2-bundle.tar.gz` (usage file `~/workspace/makefun-kit/btc4h-2-usage.jsonl`, muse.db rows for ONLY the bundled sessions; `--no-family` + `--parent-session` pattern if the evidence-pull trap appears; prompt file `~/workspace/makefun-kit/turkey-prompt.txt`, `--prompt-origin handed-off`).
5. Repo files repo-ready: 3 live make.fun badges in README for `renimarisca/makefun-btc-race-4h-2`, `.makefun/owner.json` wallet `6KDj7fJrxgpM37sQSAspovixiPVdj71k4kKgWwnvpBPL`, LICENSE MIT.
6. Coordinator does NOT submit and does NOT touch GitHub — the parent does that. If the dev gate cannot be passed, report the numbers plainly; do not submit a losing bot.

## 7. Fix round (30 Nov 2026, resubmit after thinking_revised rejection)

- **Why:** submission 01a229fa was rejected on exactly one check — `thinking_revised` (main.ts took its final content from only 1 write/edit message). Every other check passed (reproduces 191/199 = 95.9%, in_window, priced 7 records, repo_created_after_open, security_audit, readme, about). The fix round makes one genuine improvement to the bot, re-verified on the official harness.
- **Candidate tested first and REJECTED:** dip threshold −12 bp → −10 bp. Python replica (work/fixround_test.py): −$3.39, 61 trades, WR 54.8%, H1 −$0.59 / H2 −$2.73 — worse on dev PnL and split-half vs baseline. The −10 bp cell was already the worst row of the Phase 2A grid; re-tested, same verdict.
- **Adopted: stop-loss cooldown, 3 bars.** After an SL exit the market is still falling and the 5-minute dip condition is usually still true on the next bar, so the baseline re-bought the same falling move and tied up its single position slot through it. The cooldown blocks re-entry for 3 bars after a CONFIRMED stop-loss fill (counted from the exit's decision bar; relative, so any warm-up offset in batch.seq cancels). TP exits do not start a cooldown; a rejected SL sell does not either (no exit happened). This is Aragon's 3-bar SL cooldown, specified for Aragon but never implemented for the dip-scalp. Implementation in main.ts: `pendingSell` now carries `kind: 'tp' | 'sl'` + `decSeq`; on a confirmed SL fill `lastSlDecSeq` is set; the flat entry branch skips while `batch.seq - lastSlDecSeq <= 3`.
- **Replica validation (work/fixround_test.py + work/fixround_diag.py):** baseline −$0.45 / 47 trades / WR 66.7% / MDD −0.16% / H1 −$0.23 / H2 −$0.15 → cooldown-3 **+$0.25 / 49 trades / WR 72.0% / MDD −0.13% / H1 −$0.11 / H2 +$0.44**; cooldown fired 9 times across 6 SL exits; cooldown-5 gives the same direction (+$0.20, 47 trades) — a small plateau, not a cherry-picked cell. Race-hours slice (15:15–19:15 UTC): 10 fills vs baseline 11.
- **Official grade-local (`--driver process --worktree`, two runs):** net PnL **+$0.244015** (was −$0.457219), **49 trades** (was 47), WR 0.72, MDD 0.001269 (0.127%), fees $2.000510, 0 rejected; action_log_sha256 `e920b3cdd1d0a94fcb656c51e2b3c01dbeb3b830ac6bc31f005055a5bf2f34a0` identical across both runs, L1 regrade byte-for-byte. Replica vs harness agree to ~0.6 cents.
- **Honest framing, unchanged:** +$0.24 is one round trip of noise — the dev gate now passes on the official harness, but the race guardrail is still the binding problem (10 fills in the race-hours slice vs 20 needed). Still a free lottery ticket; the fix is real (a guard with a mechanism, validated on both halves) but it does not manufacture an edge.

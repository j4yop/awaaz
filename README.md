# AWAAZ

> **Awaaz aayi? Phir chai.** — Did the soundbox speak? Then serve the chai.

**AWAAZ** is a 2D, mobile-first browser game about the most ordinary Indian scam of the day: the fake UPI “Payment Successful” screenshot. You run a chai stall through the 9 AM rush. Every customer waves a phone at you. Some receipts are real. Some are perfect fakes, stale replays, underpayments, pending transfers, collect requests, or paid to the wrong UPI ID. The only truth is the **soundbox ledger**.

- **Play:** `https://awaaz-game.vercel.app` _(update after deploy)_
- **Repo:** `https://github.com/j4yop/awaaz`
- **Stack:** Vite-free static ES modules, vanilla JS + DOM/CSS, zero runtime dependencies. No canvas, no 3D.

---

## The game

| | |
|---|---|
| Shift | 30 customers · 3 waves of 10 · 90 seconds |
| Decision | **Serve chai** (accept the screenshot) or **Not received** (reject) |
| Evidence | Amount due, stall UPI ID, the customer's phone receipt, the live soundbox credits ledger |
| Scoring | Accuracy %, collected ₹, saved-from-fakes ₹, lost-to-fakes ₹, net till ₹ |
| Replay | Procedural shift generator (fresh seed every run) + adaptive weighting from your mistakes |
| Debrief | Per-type accuracy bars, every mistake with its tell, 5-second real-counter checklist |

### Seven patterns, one rule engine

| Pattern | What the customer shows | The tell |
|---|---|---|
| `HONEST` | Real receipt | Soundbox credit: ref, amount, payee all match |
| `PERFECT_FAKE` | Pixel-perfect receipt | No credit with that UPI ref in today's ledger |
| `STALE_REPLAY` | Real old receipt | Date says yesterday |
| `UNDERPAY` | Full-amount receipt | Soundbox credited less than the bill |
| `PENDING` | “Payment Successful” | Soundbox status is `PENDING`, not credited |
| `COLLECT_REQUEST` | “Collect Request” screen | It asks YOU to approve/pay; no money is coming in |
| `WRONG_PAYEE` | Successful receipt | Paid to another UPI ID, not `awaazchai@upi` |

Nothing in the game is a scripted deck. `generateShift()` builds state from scam primitives and a seeded RNG; the verdict is derived from what the player can actually see by `evaluate()`.

### Proof, not promises

`node test-engine.mjs` runs the invariant suite over generated shifts:

```
PASS  ran >= target cases — 10,020 cases
PASS  deterministic (same seed => same shift)
PASS  verdict-matches-scenario
PASS  every-scam-has-tell
PASS  all 7 types appear in every shift
PASS  refs unique / single status per ref
PASS  ServeAll loses — accuracy 40.0%, net ₹-99025
PASS  RejectAll misses honest sales — accuracy 60.0%
PASS  LedgerChecker wins — accuracy 100.0%
```

## Run locally

```bash
git clone https://github.com/j4yop/awaaz && cd awaaz
node test-engine.mjs          # rule-engine invariants, ~30ms
python3 -m http.server 5173   # then open http://localhost:5173
```

No build step. No install. Deploy with `vercel deploy --prod` (static).

## Files

```
index.html        shell, fonts, metadata
styles.css        warm editorial 2D UI, mobile-first, reduced-motion support
app.js            screens: home → shift → feedback → debrief; timer, audio, adaptive replay
engine.js         pure logic: seeded RNG, scenario generator, rule engine, evaluator, invariants
test-engine.mjs   Node invariant runner
WORKFLOW.md       stage-by-stage build plan and status
```

## Controls

- Tap **Not received** / **Serve chai**, or keys `1` / `2` (also `R` / `S` and arrow keys)
- `Enter` advances to the next customer; `Enter` on the home screen starts a shift

## Honest status

- **Live:** playable shift, procedural cases, rule-engine verdicts, debrief, adaptive replay, invariant test suite.
- **Planned next (not yet shipped):** live LLM-backed Payment Proof Checker (paste receipt + bank SMS → structured verdict with rules-first override and labelled offline fallback), in-game AI Check, custom domain `awaaz.live`. See `WORKFLOW.md`.

Built solo for **LARPATHON 2026**.

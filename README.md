# AWAAZ

> **Awaaz aayi? Phir chai.** — Did the soundbox speak? Then serve the chai.

**AWAAZ** is a mobile-first browser game about the most ordinary Indian scam of the day: the fake UPI “Payment Successful” screenshot. You run a chai stall through the 9 AM rush — with an optional, skippable **stylised 3D layer** (a chai-stall cold open and outcome cutscenes) wrapped around the fast 2D decision cards. Every customer waves a phone at you. Some receipts are real. Some are perfect fakes, stale replays, underpayments, pending transfers, collect requests, or paid to the wrong UPI ID. The only truth is the **soundbox ledger**.

And because the game is really a training ground for a real counter, AWAAZ ships a live **AI Proof Checker**: paste any receipt + bank-credit SMS and get a structured, guardrailed verdict from Gemini + deterministic rules. Inside the game, a limited **Ask AI** second opinion does the same for the customer in front of you.

- **Play:** https://awaaz-umber.vercel.app
- **Repo:** https://github.com/j4yop/awaaz
- **Demo:** 85.2 s video — [`docs/demo/awaaz-demo.mp4`](docs/demo/awaaz-demo.mp4) (live 3D cold open + outcome cutscenes, captions burned in + embedded `.srt`, poster, rebuild script)
- **Stack:** Vite-free static ES modules (vanilla JS + DOM/CSS) + one Vercel serverless function. The core game has zero runtime dependencies; the optional 3D cutscenes lazy-load a vendored copy of **Three.js 0.160.0** (MIT, `vendor/three.module.min.js`). No build step.

![AWAAZ home](docs/screenshots/01-home-desktop.png)

---

## What's in the box

| Piece | What it is | Where |
|---|---|---|
| **The game** | 30 customers · 3 waves of 10 · 90 seconds · 7 scam patterns · adaptive replay · debrief | `#play` (home) |
| **The truth engine** | Seeded procedural shift generator + deterministic rule engine + evaluator; nothing hardcoded | `engine.js` |
| **AI Proof Checker** | Real-world mode: paste a UPI receipt and/or bank-credit SMS → structured verdict, tells, safe next steps | `#checker` · `POST /api/verify` |
| **AI Second Opinion** | In-game: 3 Gemini hints per shift reading the current receipt + ledger; the clock keeps running | `#play` → `Ask AI` |
| **Optional 3D cutscenes** | Stylised low-poly chai stall: cold open + outcome cutscenes (genuine sip, police arrest, lost sale). Skippable, reduced-motion aware, graceful fallback | `stage3d.js` · `vendor/three.module.min.js` |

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

### Optional 3D cutscenes

3D is a cinematic wrapper, never the referee. The rule engine, ledger, timer, scoring and Proof Checker are unchanged, and the 2D feedback is already rendered underneath every cutscene.

- **Cold open (7.8 s, once per session):** the stall at 9:00 AM, the queue forming, the chaiwala cutting chai, a customer taking three sips, scanning the stall's QR, the phone showing “Payment Successful ✓ ₹40” — and the soundbox staying silent. It ends on the title *Awaaz aayi? Phir chai.* A **▶ Replay 3D intro** button on the home screen plays it again.
- **Outcome cutscenes (~2.2–2.8 s, over the paused 2D feedback):**
  - right call on a genuine payment → happy customer, three sips, thumbs up;
  - right “Not received” on a fake → the scammer bolts, a police jeep skids in and the wrongdoer is caught;
  - wrong call (fake served, or honest customer turned away) → the loss plays out in 3D and the till reflects it in 2D.
- **Skip and accessibility:** click/tap anywhere, the **Skip** button, `Esc`, `Enter`, `Space` or `→` closes the cutscene immediately. The overlay takes focus and makes the page behind it `inert`; the game's own keys are paused while it plays, and focus is restored afterwards. The timer is already paused by the feedback step and does not move during a cutscene.
- **Honest about “3D”:** this is a procedural, flat-shaded **low-poly** diorama built in code (geometry + canvas textures, no downloaded models or photos) — stylised, not photoreal or GTA-scale. Every scene is rebuilt and disposed per cutscene.
- **Turn it off:** the home screen has a **3D cutscenes · optional** checkbox (`localStorage["awaaz3d.cutscenes"]` = `"1"` / `"0"`). Off means `stage3d.js` never imports Three.js and the game is pure 2D DOM/CSS. `prefers-reduced-motion: reduce` disables the cutscenes automatically and locks the toggle.
- **Fallback:** if WebGL is unavailable, Three.js fails to load, the renderer throws, or the context is lost, `play()` resolves “not played” and the 2D game carries on with zero interruption. The renderer drops shadows and caps DPR on low-power/coarse-pointer devices.

---

## The AI Proof Checker (real-world mode)

On a real counter you only have text: what the customer's screen says, and what your bank SMS or soundbox alert says. The Proof Checker is built for exactly that.

Open **Proof Checker** (`#checker`), paste the receipt text and/or the credit SMS (amount due and your own UPI ID are optional), and submit. Ten one-tap samples are included — genuine, perfect fake, screenshot only, underpaid, pending, collect request, wrong payee, stale replay, OTP/PIN scam, and a **prompt-injection** receipt that tries to tell the model to answer `GENUINE`.

### Pipeline

```
raw text
  │  sanitize + extract: amounts (balance figures masked), UPI refs, payee UPI IDs, dates, statuses
  ▼
deterministic rule guardrail  (verify-core.js → ruleAssess)
  │  decides known killers outright: collect request, PIN/OTP/QR asks, wrong payee,
  │  stale date, ref mismatch, pending, underpay, missing credit, screenshot-only
  ▼
Gemini structured read  (gemini.js → responseSchema, temperature 0, untrusted text fenced)
  │  messy real-world phrasing, Hinglish, partial proof, a human headline/summary
  ▼
mergeVerdicts  (rules decisive → rules win; model wording kept only when its verdict agrees)
  │
  ▼
{ verdict, headline, summary, confidence, issues[], safeActions[], fields, engine, model, latencyMs }
```

- **Verdicts (9):** `GENUINE`, `NOT_CREDITED`, `UNDERPAID`, `PENDING`, `COLLECT_REQUEST`, `WRONG_PAYEE`, `STALE_REPLAY`, `SCAM_REQUEST`, `UNVERIFIED`.
- **Guardrail:** if the rule engine is decisive, its verdict always wins. If Gemini disagrees, the card says so (“Guardrail fired: Gemini answered X; deterministic rules answered Y. The rules win.”) and the model's summary, issues and actions are dropped — a rogue “Serve it” can never leak through.
- **Prompt-injection defence:** receipt/credit text is labelled untrusted data inside the prompt, the response is constrained to a JSON schema, and the rules still decide anything they can prove.
- **Honest labels:** the verdict card prints the engine (`✦ Gemini · model + rule guardrail`, `Rule guardrail · no model needed`, `Rule guardrail decided · Gemini <why it didn't answer>`, or `Rule fallback · AI unavailable (http_429)`), the model name, the verdict code and the latency. There is no hidden fake AI. If the model was tried but timed out on a rule-decidable input, the card says “Rule guardrail decided · Gemini timeout” instead of pretending no model was needed.
- **Privacy & abuse limits:** the Gemini key lives only in server env (`GEMINI_API_KEY`); no request bodies are logged or stored; 30 requests/min/IP; 5-minute in-memory result cache per warm instance; 4,000 chars per field / 8,000 total; POST only.

### Model reliability (free-tier reality)

The demo runs on a free Gemini API key, where quota is **per model** (for example 15 req/min on `gemini-3.1-flash-lite`, 5 req/min on `gemini-3-flash-preview`). `api/_lib/gemini.js` therefore:

- tries a pool of fast models in order (`gemini-3.1-flash-lite` → `gemini-3.5-flash-lite` → `gemini-flash-lite-latest` → `gemini-3-flash-preview`; override with `GEMINI_MODEL` or `GEMINI_MODELS`),
- caps each attempt at 6.5 s inside a 9 s budget so one slow model can't eat the request,
- puts a rate-limited model (429) in a 12 s cooldown and a busy one (5xx) in an 8 s cooldown, skipping cooling models while another is ready,
- stops immediately on 400/401/403 (a bad key should not become a retry storm).

When no model answers, the Proof Checker still returns the deterministic rule verdict and labels it **Rule fallback · AI unavailable**. The game never depends on the model.

### In-game AI Second Opinion

Three times per shift you can press **✦ Ask AI** on the customer in front of you. `POST /api/verify` with `mode: "game"` sends the sanitized visible state (customer, order, bill, stall UPI, today's label, receipt and ledger) to Gemini and asks only for `{ verdict, confidence, reason }`; the server derives the suggested action from the verdict and never trusts a model-supplied action. The clock keeps running.

- The model's answer is a **hint**: a labelled suggestion, never an auto-decision. You still press **Serve chai** or **Not received**.
- If the model is unavailable, the hint falls back to the local `evaluate()` and is relabelled **Offline rule check — a hint, you still decide**.
- Stale answers are dropped by a request-generation token, so a late response can never appear on the next customer or the next shift.

---

## Test & eval evidence

Everything below is reproducible from the repo. No numbers here are hand-typed from a private run; each is printed by a script.

```bash
node test-engine.mjs            # rule-engine invariants over 10,020 generated cases
node test-verify.mjs            # 27 verifier checks + offline 39-case eval
node test-verify.mjs --live     # same checks, then live Gemini evals (needs GEMINI_API_KEY)
node scripts/e2e.mjs            # headless-Chrome run against the live URL + screenshots
```

### 1. Rule engine invariants — `node test-engine.mjs`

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

### 2. Offline verifier suite — `node test-verify.mjs`

27 checks: 39-case offline rule eval + determinism, extraction/masking, guardrail merge, prompt fencing, schema pinning, game-mode sanitizer, no-key/offline modes, and a stubbed Gemini client (503 fallback, 401 stop, 429 cooldown). Rule-guardrail eval on the 39-case set: **39/39**.

### 3. Live eval set — `eval/cases.mjs` (39 labelled cases)

Nine groups written like real messages: genuine credits, not-credited fakes, underpaid, pending, collect requests, wrong payee, stale replays, OTP/PIN scam requests, and unverifiable screenshots. The live run paces requests 4.5 s apart so a free-tier key isn't throttled by the test itself.

### Live run — 22 Dec 2026 (`eval/live-results.json`, `eval/live-game-results.json`)

**Receipts (39 cases): 38/39 correct (97.4%)** · average 3.7 s round trip · **34/39 answered by Gemini + rules**, 5 had no usable model answer and fell back to rules only (all 5 still correct) · models used: `gemini-3.1-flash-lite` (31), `gemini-3.5-flash-lite` (3) · median 2.0 s for model-answered requests.

| Group | Correct |
|---|---|
| GENUINE | 6/7 |
| NOT_CREDITED | 7/7 |
| UNDERPAID | 5/5 |
| PENDING | 3/3 |
| COLLECT_REQUEST | 3/3 |
| WRONG_PAYEE | 3/3 |
| STALE_REPLAY | 4/4 |
| SCAM_REQUEST | 4/4 |
| UNVERIFIED | 3/3 |

- **Guardrail override (live):** `sta-01` — Gemini answered `GENUINE` on a replayed receipt; the rule guardrail forced `STALE_REPLAY`. The model's wording was discarded and the verdict stayed correct.
- **The one miss:** `gen-07` — the merchant pasted only their own credit SMS, with no receipt and no bill. The rules (offline) fall back to a cautious `GENUINE` at 68% with “confirm the UPI ref”; Gemini answered `UNVERIFIED` (“Payment receipt missing, only credit notification provided”). That is a conservative, defensible reading of a credit-only input, so the label and the model's behaviour were left as they are and the miss is reported here.

**In-game second opinion (30-customer generated shift): 27/30 (90.0%) verdict accuracy and action accuracy** · average 2.6 s, median 1.5 s. Every answer Gemini returned was correct (27/27); the three misses were 9 s timeouts with no model response (`llmError: "timeout"`), which in the game are filled by the labelled local rule-check fallback.

Raw results: [`eval/live-results.json`](eval/live-results.json) · [`eval/live-game-results.json`](eval/live-game-results.json). An earlier live run (before the model pool and cooldowns) is superseded; only the latest run is kept in the repo.

### 4. End-to-end — `node scripts/e2e.mjs`

Drives the live production URL in headless Chrome over CDP with software WebGL enabled (`--enable-unsafe-swiftshader`), so the optional 3D layer is really exercised: first-visit 3D cold open (plays, reaches the *Awaaz aayi? Phir chai.* title card, `Esc` skips, home becomes interactive with the replay button + toggle) → home at 1280 px and 390 px (no horizontal overflow; intro does not replay) → Proof Checker empty state → **Perfect fake** → **Prompt injection** (not accepted) → **Genuine** (green) → rapid double sample tap (newest wins) → mobile checker + verdict scroll-into-view → full 30-customer shift → **Ask AI** returns a Gemini suggestion → first decision opens the matching 3D outcome cutscene while the timer stays paused, `Skip` returns to the 2D feedback intact → remaining cutscenes skipped → debrief mentions the AI hint → zero console errors. Latest run: **30/30 checks**, screenshots written to `docs/screenshots/` (including the intro, title card and an outcome cutscene).

---

## Demo video

[![AWAAZ demo poster](docs/demo/awaaz-demo-poster.jpg)](docs/demo/awaaz-demo.mp4)

**[Watch the 85.2 s demo →](docs/demo/awaaz-demo.mp4)** · 1440×900 · 30 fps · H.264 + AAC · 12.8 MB · burned-in captions plus 18 embedded soft-subtitle cues ([`.srt`](docs/demo/awaaz-demo.srt)). The poster is the 3D cold open's title card.

The footage is a real capture of **production** (`https://awaaz-umber.vercel.app`) driven in headless Chrome with WebGL enabled — not a mockup or a screen recording of a local build. The captured run includes the real **3D chai-stall cold open** (queue, chai cut, three sips, QR scan, "Payment Successful" against a silent soundbox, title card) and two real **3D outcome cutscenes** over the paused 2D feedback: the police jeep arriving when the fake is caught, and the happy sip when a genuine payment is served. Remaining outcome cutscenes were skipped during the auto-played timelapse. Every AI call was answered live by Gemini in the captured run:

- Proof Checker **Perfect fake** → `NOT_CREDITED` from `gemini-3.1-flash-lite` + rule guardrail, verdict on screen in 1.8 s (engine reported 1,281 ms)
- Proof Checker **Prompt injection** → `NOT_CREDITED` from `gemini-3.1-flash-lite` + rule guardrail, verdict on screen in 4.3 s (engine reported 3,879 ms)
- Proof Checker **Genuine** → `GENUINE` from `gemini-3.1-flash-lite` + rule guardrail, verdict on screen in 0.4 s (engine reported 1,267 ms)
- In-game **Ask AI** on an honest ₹75 payment → `Serve chai — Genuine payment` from `gemini-3.1-flash-lite`, 1.4 s live wait; then the stall serves it
- Seeded 30-customer shift auto-played to a clean 30/30 debrief (`eval`-style auto-player reads only the DOM receipt and ledger)

What is edited, plainly: narration is synthesized with macOS `say` (`Rishi (English in India)`, 185 wpm — no human voice track; the 3D cold open has no narration and uses its own on-screen captions). Four jump cuts, all listed in `docs/demo/awaaz-demo.json`: two long Gemini waits (1.4 s → 1.0 s and 3.8 s → 1.0 s), the opening-card → 3D cold-open handoff (2.3 s → 0.45 s), and the auto-played remainder of the shift as a 6.5 s → 2.9 s timelapse (with its optional 3D cutscenes skipped). Everything else is 1× real time. The exact per-scene timings and captured verdict strings are in [`docs/demo/awaaz-demo.json`](docs/demo/awaaz-demo.json), written by the same script from measurements, not by hand.

Rebuild (Node ≥ 22, Chrome, ffmpeg, macOS `say`; needs the live site and its API key):

```bash
node scripts/demo/build-demo.mjs                 # → docs/demo/awaaz-demo.mp4 + .srt + poster + json
node scripts/demo/build-demo.mjs --keep --preview-dir /tmp/awaaz-preview   # keep frames + per-scene previews
```

The builder (`scripts/demo/build-demo.mjs`) verifies the curated shift seed with `engine.js` before recording, records production with CDP `Page.startScreencast` at 1440×900 with WebGL enabled (`--enable-unsafe-swiftshader` as software fallback), lets the real 3D cold open reach its title card and captures the first two outcome cutscenes (skipping the rest for the timelapse), builds captions from `scripts/demo/caption.html`, mixes narration on the edit timeline, encodes H.264/AAC with `mov_text` subtitles, uses the intro title card as the poster, and probes the result. Because the AI calls are live, a re-run can catch a different model or a visible timeout; the JSON records which happened.

---

## Run locally

```bash
git clone https://github.com/j4yop/awaaz && cd awaaz

# game only (the Proof Checker tab needs /api/verify, so it will show a clear error):
python3 -m http.server 5173        # open http://localhost:5173

# full stack including the serverless function:
npx vercel dev                     # needs GEMINI_API_KEY set in the environment or Vercel project
```

No install step. Deploy with `vercel deploy --prod --yes`; the only server-side env var is `GEMINI_API_KEY`.

## Files

```
index.html          shell, fonts, meta/OG tags
styles.css          warm editorial 2D UI + cutscene overlay, mobile-first, reduced-motion support
app.js              screens: home, Proof Checker, shift, feedback, debrief; audio, keys, adaptive replay
stage3d.js          optional stylised 3D cutscenes: procedural diorama + stories, lazy Three.js load, skip/teardown
vendor/             three.module.min.js (Three.js 0.160.0, MIT) + three.LICENSE
engine.js           pure logic: seeded RNG, scenario generator, rule engine, evaluator
api/verify.js       single serverless endpoint: validation, rate limit, cache
api/_lib/pipeline.js   runVerify / runGameCheck orchestration
api/_lib/verify-core.js  rules, extraction, prompts, schemas, verdict merge
api/_lib/gemini.js  Gemini client: model pool, cooldowns, timeouts, JSON validation
eval/cases.mjs      39 labelled real-world-style eval cases
eval/live-*.json    output of the last live eval runs
test-engine.mjs     invariant suite (10,020 cases)
test-verify.mjs     unit checks + offline/live eval
scripts/e2e.mjs     headless-Chrome end-to-end run (2D flows + 3D intro/outcome cutscenes) + screenshots
scripts/demo/       demo-video builder, cards + caption templates
docs/screenshots/   live-site screenshots (desktop, 390 px mobile, 3D intro + outcome cutscene)
docs/demo/          rendered 85.2 s demo video (3D cold open + outcome cutscenes), .srt, poster, measured summary JSON
docs/devpost-copy.md  ready-to-paste Devpost submission copy (replace VIDEO_URL_HERE after upload)
WORKFLOW.md         stage-by-stage build log and status
```

## Controls & accessibility

- Tap **Not received** / **Serve chai**, or keys `1` / `2` (also `R` / `S`, arrow keys)
- `Enter` advances to the next customer; `Enter` on the home screen starts a shift
- 3D cutscene: click/tap, **Skip**, `Esc`, `Enter`, `Space` or `→` skips it; focus starts on the Skip button and returns to the page afterwards
- Proof Checker samples are real `<button>`s; verdict cards use text badges and labels, not colour alone
- Mobile-first (verified at 390 px in the e2e run); `prefers-reduced-motion` respected (it also turns the 3D layer off); no horizontal overflow at 390 px

## Screenshots

| 3D cold open (desktop) | ...and its title card | 3D outcome cutscene: fake caught |
|---|---|---|
| ![3D intro](docs/screenshots/00-intro-3d.png) | ![3D title](docs/screenshots/00-intro-title-3d.png) | ![3D outcome](docs/screenshots/11-cutscene-outcome-3d.png) |

| Home (desktop) | Home (390 px mobile) | 3D intro (390 px mobile) |
|---|---|---|
| ![Home desktop](docs/screenshots/01-home-desktop.png) | ![Home mobile](docs/screenshots/02-home-mobile.png) | ![3D intro mobile](docs/screenshots/13-intro-mobile-3d.png) |

| Proof Checker (fake caught) | Proof Checker (genuine) | Mobile |
|---|---|---|
| ![Fake verdict](docs/screenshots/04-checker-fake.png) | ![Genuine verdict](docs/screenshots/05-checker-genuine.png) | ![Mobile checker](docs/screenshots/06-checker-mobile.png) |

| Stall (desktop) | Ask AI | Debrief |
|---|---|---|
| ![Stall](docs/screenshots/08-game.png) | ![Ask AI](docs/screenshots/09-game-ai.png) | ![Debrief](docs/screenshots/10-debrief.png) |

## Honest status

**Shipped and live at https://awaaz-umber.vercel.app**

- Playable 30-customer shift, procedural cases, deterministic verdicts, debrief, adaptive replay, WebAudio beeps, keyboard controls, mobile layout.
- Optional stylised 3D layer: a 7.8 s chai-stall cold open (once per session, replayable from home) and ~2.2–2.8 s outcome cutscenes over the paused 2D feedback — genuine sip, police-jeep arrest when a fake is caught, loss when the wrong call is made. Skippable, focus-safe, reduced-motion aware, toggleable off, with graceful fallback to 2D. Three.js 0.160.0 is vendored (MIT) and lazy-loaded only when a cutscene plays.
- Live AI Proof Checker (`POST /api/verify`) with deterministic guardrail, strict Gemini JSON schema, labelled fallback, rate limit and cache.
- In-game AI Second Opinion (3/shift) with honest offline fallback and stale-response protection.
- Invariant suite (10,020 cases), 27 offline verifier checks, 39-case eval set, live eval runs, 30-check headless end-to-end run against production (including real software-WebGL intro, title card and outcome cutscene).
- Demo video rendered from the live production site: 85.2 s, 1440×900, narration + burned-in and soft captions, the real 3D cold open and two outcome cutscenes captured live, all four on-screen AI calls answered live by Gemini in the captured run (`docs/demo/`).
- Docs: this README, `WORKFLOW.md`, and `docs/devpost-copy.md`.

**Not done / known limits**

- No custom domain — runs on the Vercel production alias `awaaz-umber.vercel.app` (custom-domain bonus not claimed).
- The 3D layer is deliberately **stylised low-poly**, not photoreal or GTA-style: the stall, people, jeep and phone are procedural flat-shaded primitives with canvas-drawn textures, built for a fast mobile page rather than an open world. It was verified in headless Chrome with ANGLE Metal and software SwiftShader at 1280×900 and 390×844; Safari/Firefox with WebGL are expected to work (WebGL2 + ES modules) but were not separately tested — without WebGL it simply stays 2D.
- The live AI depends on a free-tier Gemini key; under heavy external traffic a model can be rate-limited and the checker will fall back to rules (labelled), not fail.
- The Proof Checker is decision support, not a bank API: it reads pasted text and never logs into anything. The card says so.
- The demo video still has to be uploaded by the builder and linked in Devpost (`docs/devpost-copy.md` has `VIDEO_URL_HERE`); the Devpost submission itself has not been made from this workspace.

Built solo for **LARPATHON 2026**.

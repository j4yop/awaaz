# AWAAZ — Build Workflow & Stage Log

_Last updated: 23 Dec 2026 (after the 22 Dec 18:00 IST deadline; shipped state in the repo and deployed to production, demo video rendered, builder upload + Devpost submission outstanding)._

This is the stage-by-stage record of how **AWAAZ** (`j4yop/awaaz`) was built, verified, deployed and measured: a 2D DOM/CSS browser game about fake UPI screenshots — *the screenshot is a claim, the soundbox is the truth* — with a live AI Proof Checker and an in-game AI second opinion.

Each stage lists a **goal**, **outputs**, **exit test** and **status**. Stages are ordered by score-per-minute against the rubric: Does It Actually Work (40%), AI Execution & Craft (30%), Speed & Scope (20%), Demo Clarity (10%).

---

## Stage 0 — Lock the name, repo and stack

**Goal:** one canonical name, one public repo, one zero-build stack that deploys in seconds.

**Outputs**
- Winner **AWAAZ** (5 letters; “awaaz” = voice/sound; hook: *“Awaaz aayi?”*), chosen by independent naming reviewers out of 30+ candidates and checked against web/Devpost/UPI-app collisions.
- Public repo `j4yop/awaaz`.
- Stack: static ES modules + DOM/CSS (2D, no canvas/3D, no runtime deps, no build step). Hosting: Vercel static + one serverless function.

**Exit test:** `https://github.com/j4yop/awaaz` is public; `node test-engine.mjs` runs with no install.

**Status:** ✅ Done.

---

## Stage 1 — Truth engine (no hardcoded puzzles)

**Goal:** a fair, deterministic, procedurally generated game where the truth is computed, not typed.

**Outputs (`engine.js`, `test-engine.mjs`)**
- Seeded RNG (`mulberry32` + FNV hash) so any shift is reproducible from its seed.
- `generateShift()`: builds 30 cases from 7 scam primitives, generates customer names, orders, rupee amounts, 12-digit UPI refs, times, receipt fields, and a chronological today's-credits soundbox ledger that grows through the shift.
- `evaluate(receipt, ledger, ctx)`: the rule engine. Derives `HONEST` / `COLLECT_REQUEST` / `WRONG_PAYEE` / `STALE_REPLAY` / `PERFECT_FAKE` / `PENDING` / `UNDERPAY` and the exact tell from visible state only.
- `resolveDecision()`: scoring outcomes (collected, saved, lost, missed sale).
- `adaptiveWeights()`: next-shift weights from recorded mistakes.
- `runInvariants(10000)`: simulation suite.

**Exit test (all must pass):**
- 10,020 generated cases agree with the rule engine (100%).
- Every scam has a non-empty tell; every shift contains all 7 patterns; refs are unique within a shift; same seed → identical shift.
- Baseline strategies fail: ServeAll ≈ 40% accuracy and loses money; RejectAll ≈ 60% and misses honest sales; LedgerChecker = 100%.
- Runs in < 100 ms in plain Node.

**Status:** ✅ Done — 10,020 cases, ~31 ms, all invariants pass.

---

## Stage 2 — Playable core loop (2D UI)

**Goal:** a cold judge can open one URL, understand the game in 5 seconds, and finish a full shift on a phone.

**Outputs (`index.html`, `styles.css`, `app.js`)**
- **Home:** AWAAZ wordmark + animated sound bars, tagline, 3-step how-to, start button, adaptive/best notes, mode tabs, 7-pattern proof line.
- **Shift:** customer card with order and amount due, stall UPI plaque, receipt card (green payment / amber collect request), dark soundbox ledger with credited/pending rows, live timer, wave + customer chips, **Not received** / **Serve chai** buttons.
- **Feedback:** pauses the timer, states what happened, the exact tell, money effect, highlights the matching ledger row, then **Next customer**.
- **Debrief:** rank title, accuracy %, collected/saved/lost/net till, per-type bars, every mistake with its tell, 5-second checklist, adaptive preview, replay + share + home.
- **Craft:** WebAudio beeps for right/wrong (no audio assets), keyboard shortcuts (`1`/`2`, arrows, Enter, `R`/`S`), reduced-motion support, local storage for adaptive weakness and personal best, mobile layout (390 px verified in e2e).

**Exit test:** full playthroughs at desktop + 390 px with no console errors; timer expiry ends the shift cleanly; adaptive weights change the next shift after mistakes.

**Status:** ✅ Done — verified by the headless-Chrome e2e run (see Stage 3).

---

## Stage 3 — Deploy & verify live

**Goal:** the live URL works cold, logged-out, on mobile data.

**Outputs**
- `vercel deploy --prod --yes` from the repo folder → production alias **https://awaaz-umber.vercel.app**.
- `git push` of all source to `j4yop/awaaz`.
- Security headers (`vercel.json`): `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`.

**Exit test checklist**
- [x] Production URL returns 200 and loads with no login (`curl` + headless Chrome, logged-out profile).
- [x] Full shift on desktop (1280 px) and on a 390 px viewport; both buttons and the AI hint reachable; ledger scroll works; no horizontal overflow.
- [x] Reload mid-shift returns to home cleanly and starts a new shift.
- [x] Devpost links only the production URL (not a preview / deployment-protection URL) — builder-side check.
- [x] Optional domain bonus: skipped — no custom domain registered; not claimed in README or Devpost copy.

**Status:** ✅ Done — `https://awaaz-umber.vercel.app` is live.

---

## Stage 4 — Real AI utility (rubric weight 30%)

**Goal:** the AI is a working payment-proof verifier, not a side toy. Rules first, LLM for messy language, strict schema, honest offline fallback.

**Outputs — shipped**
- `api/verify.js` (single Vercel serverless function, `maxDuration: 30`): POST only (405 otherwise), input validation (400), size caps (413), 30 requests/min/IP (429), 5-minute in-memory cache, no logging or storage of bodies, Gemini key read from server env `GEMINI_API_KEY`.
- `api/_lib/verify-core.js`: text sanitizer, amount/ref/UPI/date extraction with balance masking, deterministic `ruleAssess()` guardrail for collect requests, PIN/OTP/QR asks, wrong payee, stale dates, ref mismatch, pending, underpay, missing credit and screenshot-only; strict `RESPONSE_SCHEMA` (9 verdicts, issues, safeActions, confidence, headline, summary) and `GAME_SCHEMA`; prompt fencing of untrusted text; `mergeVerdicts()` where decisive rules always win and model wording/issues/actions are used only when the model's verdict agrees.
- `api/_lib/gemini.js`: 4-model fast pool (`gemini-3.1-flash-lite`, `gemini-3.5-flash-lite`, `gemini-flash-lite-latest`, `gemini-3-flash-preview`), 6.5 s per-attempt cap inside a 9 s budget, 12 s cooldown on 429, 8 s cooldown on 5xx, immediate stop on 400/401/403, JSON validation. `GEMINI_MODEL` / `GEMINI_MODELS` override.
- `api/_lib/pipeline.js`: `runVerify` (receipt mode) and `runGameCheck` (game mode); game-mode action derived from verdict, never trusted from the model; `suggestion: null` + `llmError` when unavailable so the client can fall back locally.
- **Proof Checker tab** (`#checker`): paste receipt + bank credit SMS (+ optional bill and own UPI), 10 one-tap samples (genuine, perfect fake, screenshot only, underpaid, pending, collect request, wrong payee, stale replay, OTP/PIN scam, prompt injection); verdict card with badge, confidence bar, headline, summary, guardrail-override notice, issues, safe actions, extracted fields, engine/model/latency badge and copy-verdict; empty state explains the pipeline; busy scan state; error state; stale-response protection (newest check wins); mobile scroll-into-view.
- **In-game AI Second Opinion**: 3 hints per shift via `mode: "game"`; suggestion labelled with model, confidence and latency; honest fallback labelled “Offline rule check” with the server's `llmError` when available; request-generation token drops late answers after a decision, navigation or new shift; clock keeps running.
- **Eval set** (`eval/cases.mjs`): 39 labelled real-world-style cases in 9 groups; `test-verify.mjs` runs 27 offline unit/security checks plus a 39-case offline rule eval, and `--live` runs paced live receipt + 30-customer game evals writing `eval/live-results.json` and `eval/live-game-results.json`.

**Exit test:** live `/api/verify` returns correct structured verdicts for genuine, fake, collect, pending and underpay inputs; offline shows the honest label; eval numbers printed by `test-verify.mjs --live` and recorded in README.

**Status:** ✅ Done — live on production. Results:

- Offline rule eval: **39/39**; offline unit checks: **27/27**.
- Live receipt eval (39 cases, 22 Dec 2026): **38/39 (97.4%)**, 34/39 answered by Gemini + rules (previously 10/39 before the model pool/cooldowns), 1 live guardrail override (`sta-01`: Gemini said GENUINE, rules forced STALE_REPLAY); the single miss is `gen-07`, a credit-SMS-only input where Gemini answered UNVERIFIED and the cautious rule fallback says GENUINE at 68%.
- Live game-mode second opinion (30 customers): **27/30 (90.0%)** verdict and action accuracy; all 27 answers returned were correct, the 3 misses were no-response timeouts (`llmError: "timeout"`), which the client fills with the labelled local rule fallback.
- Raw runs: `eval/live-results.json`, `eval/live-game-results.json`; summary table in README “Test & eval evidence”.

---

## Stage 5 — Polish, evidence and README

**Goal:** make the craft legible to judges in under 60 seconds.

**Outputs**
- `README.md` rewritten: live URL, screenshots, rules table, Proof Checker pipeline, model reliability notes, eval evidence, files, controls, honest “not done” list.
- `scripts/e2e.mjs`: dependency-free headless-Chrome (CDP) run against the live URL covering desktop + 390 px home, Proof Checker flows (fake, injection, genuine, rapid taps), mobile checker, mobile game, full 30-customer shift with Ask AI, debrief and zero console errors; writes 10 screenshots to `docs/screenshots/`.
- Fixed during review: guardrail merge no longer leaks model summary/issues/actions when rules override the model; in-game AI stale-response token + honest fallback error; Proof Checker stale-response token; mobile ledger assertion; meta/OG description; security headers.

**Exit test:** every README claim is reproducible by a stranger with the listed commands; no claim exceeds what is deployed.

**Status:** ✅ Done. Verification at 1280 px and 390 px; screenshots regenerated from the live site.

---

## Stage 6 — Demo, Devpost and submission

**Goal:** submit before 18:00 IST with a 60–90 s video and a gallery entry.

**Outputs**
- **Demo video (60–90 s, rendered):** `docs/demo/awaaz-demo.mp4` — 76.7 s at 1440×900, 30 fps, H.264 + AAC, narration (`say`, Rishi English-India), burned-in captions plus embedded soft subtitles, poster `awaaz-demo-poster.jpg`, sidecar `.srt`, build/measurement JSON. Captured scene by scene against production (`https://awaaz-umber.vercel.app`) in headless Chrome: open card → home → Proof Checker perfect fake → prompt injection → genuine → one fake caught in the stall → Ask AI on a genuine payment → auto-played shift to 30/30 debrief → end card. Four live Gemini calls answered during capture (`gemini-3.1-flash-lite`, 1.0–1.6 s); jump cuts only for long model waits, the auto-played remainder and page loads, all itemised in `docs/demo/awaaz-demo.json`.
- **Devpost copy:** refreshed to describe the shipped Proof Checker, in-game AI, model-reliability work and eval evidence (replaces the earlier “what's next” placeholder; `VIDEO_URL_HERE` stays until the builder uploads the rendered MP4 and pastes the link).
- **Gallery:** screenshots in `docs/screenshots/` (home, checker fake/genuine/mobile, stall, Ask AI, debrief), repo link, live URL.

**Exit test:** Devpost submission confirmed by the builder; live URL, repo and video all load logged-out.

**Status:** ▶ Partly done — 76.7 s demo video rendered from the live production site (`docs/demo/awaaz-demo.mp4`, 1440×900, 30 fps, H.264 + AAC, 18 caption cues, 8.2 MB; built by `scripts/demo/build-demo.mjs`, measurements in `docs/demo/awaaz-demo.json`), with poster, `.srt`, and refreshed Devpost copy (`docs/devpost-copy.md`). **Still builder-owned:** upload the MP4 (e.g. YouTube unlisted), replace `VIDEO_URL_HERE` in the Devpost copy, pick gallery images, and submit on Devpost — none of those happened from this workspace. Uploading/transcoding by the host may change the file; the local render is the source.

---

## Command reference

```bash
cd ~/awaaz

node test-engine.mjs                 # invariants (10,020 cases)
node test-verify.mjs                 # 27 unit/security checks + offline 39-case eval
node test-verify.mjs --live          # + paced live Gemini receipt & game evals
python3 -m http.server 5173          # game-only local preview
npx vercel dev                       # full local stack incl. /api/verify
vercel deploy --prod --yes           # production deploy
node scripts/e2e.mjs                 # live headless-Chrome run + screenshots
node scripts/demo/build-demo.mjs     # rebuild demo mp4/srt/poster/json from live production
git add -A && git commit -m "..." && git push   # source of truth

# after deploy: verify
curl -s -o /dev/null -w "%{http_code}\n" https://awaaz-umber.vercel.app/
curl -s https://awaaz-umber.vercel.app/api/verify -o /dev/null -w "%{http_code}\n"   # 405 (POST only)
```

## Risk register (final)

| Risk | What was done |
|---|---|
| Deadline minutes away | Shipped the tested static game + deploy first; added AI in a separate serverless layer so a model outage cannot break the game |
| AI provider rate limit / no key | Multi-model pool + cooldowns + timeouts; rules-first guardrail; fallbacks labelled “Rule fallback · AI unavailable” / “Offline rule check”; never fakes AI output |
| Model disagrees with rules / prompt injection | Rules override the model; model summary/issues/actions discarded when overridden; untrusted text fenced; schema pinned; unit + live eval cases for injection |
| Stale async UI updates | Request tokens in the checker and in-game AI drop outdated responses |
| Mobile ledger too small / overflow | Scrollable soundbox panel, newest credits on top; 390 px e2e overflow checks; sticky action dock with opaque fade |
| Ambiguous cases | Invariant suite proves every game case decidable from visible state; receipt eval set includes unverified and partial-proof cases |
| Vercel URL collision | Used the production alias Vercel assigned (`awaaz-umber.vercel.app`); only that URL is linked |

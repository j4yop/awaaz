# AWAAZ — Build Workflow & Stage Plan

_Last updated: 22 Dec 2026, 17:50 IST. Hard deadline: 18:00 IST._

This is the stage-wise plan for building, verifying, deploying and submitting **AWAAZ** (`j4yop/awaaz`), a 2D DOM/CSS browser game: *the screenshot is a claim, the soundbox is the truth.*

Each stage has a **goal**, **outputs**, **exit test**, and **status**. Stages are ordered by score-per-minute against the rubric: Does It Actually Work (40%), AI Execution & Craft (30%), Speed & Scope (20%), Demo Clarity (10%).

---

## Stage 0 — Lock the name, repo and stack

**Goal:** one canonical name, one public repo, one zero-build stack that deploys in seconds.

**Outputs**
- Winner **AWAAZ** (5 letters; “awaaz” = voice/sound; hook: *“Awaaz aayi?”*), chosen unanimously by 4 independent naming reviewers out of 30+ candidates and checked against GitHub, npm-adjacent web, Devpost and UPI-app collisions.
- Public repo `j4yop/awaaz`.
- Stack: static ES modules + DOM/CSS (2D, no canvas/3D, no runtime deps, no build step). Hosting: Vercel static.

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

**Status:** ✅ Done — 10,020 cases, 31 ms, all invariants pass.

---

## Stage 2 — Playable core loop (2D UI)

**Goal:** a cold judge can open one URL, understand the game in 5 seconds, and finish a full shift on a phone.

**Outputs (`index.html`, `styles.css`, `app.js`)**
- **Home:** AWAAZ wordmark + animated sound bars, tagline, 3-step how-to, start button, adaptive/best notes.
- **Shift:** customer card with order and amount due, stall UPI plaque, receipt card (green payment / amber collect request), dark soundbox ledgers with credited/pending rows, live timer, wave + customer chips, **Not received** / **Serve chai** buttons.
- **Feedback:** pauses the timer, states what happened, the exact tell, money effect, highlights the matching ledger row, then **Next customer**.
- **Debrief:** rank title, accuracy %, collected/saved/lost/net till, per-type bars, every mistake with its tell, 5-second checklist, adaptive preview, replay + share + home.
- **Craft:** WebAudio beeps for right/wrong (no audio assets), keyboard shortcuts (`1`/`2`, arrows, Enter), reduced-motion support, local storage for adaptive weakness and personal best, mobile layout down to 360 px.

**Exit test:** 3 full playthroughs (desktop + phone width) with no console errors; timer expiry ends the shift cleanly; adaptive weights change the next shift after mistakes.

**Status:** ✅ Code shipped; ⏳ verification in progress (see Stage 3 checks).

---

## Stage 3 — Deploy & verify live

**Goal:** the live URL works cold, logged-out, on mobile data.

**Outputs**
- `vercel deploy --prod` from the repo folder; record the canonical production URL in README/Devpost.
- `git push` of all files to `j4yop/awaaz` with clear commit history.

**Exit test checklist**
- [ ] Production URL returns 200 and loads with no login.
- [ ] Play a full shift on desktop; play on 390 px viewport; confirm buttons are reachable and ledger scroll works.
- [ ] Reload mid-shift → returns to home cleanly, starts a new shift.
- [ ] Devpost only links the production URL (not a preview/deployment-protection URL).
- [ ] Optional domain bonus: `awaaz.live` (unclaimed per DNS) only if it resolves before deadline; otherwise skip.

**Status:** ✅ Deployed — https://awaaz-umber.vercel.app (production alias, public, no auth). Desktop/mobile verification checklist above still to tick.

---

## Stage 4 — Real AI utility (rubric weight 30%) — after deadline-critical ship

**Goal:** the AI is a working payment-proof verifier, not a side toy. Rules first, LLM for messy language, strict schema, honest offline fallback.

**Outputs**
- `api/verify.js` (Vercel serverless): accepts pasted receipt text + bank-credit SMS, fenced as untrusted data, PII-redacted, calls an LLM with a strict JSON schema (`amount, payee, ref, date, status, verdict, tells[], safeActions[]`), deterministic rules override the model for known killers (collect request, PIN/OTP ask, “scan to receive”).
- New “Proof Checker” tab in the app: paste receipt + bank SMS → verdict card; labelled “offline rule check” when the model is unavailable (never a fake “AI” answer).
- In-game **AI Check**: limited (e.g. 3/shift) button that asks the live model to interpret the current receipt vs ledger; disabled/labelled if no key.
- Provider: user-supplied free Gemini/Groq key as a Vercel env var; keyless fallback = deterministic rule engine + clear label. (Pollinations anonymous is 1 req / 45 s per IP — caching only.)
- Eval set: 30 labelled real-world-style messages, report real accuracy + rule-vs-LLM disagreements in README.

**Exit test:** `curl` the API with 5 canonical inputs (genuine credit, fake screenshot, collect request, pending, underpay) → correct structured verdicts; offline mode shows the honest label; eval numbers printed in README.

**Status:** ⏳ Pending (not yet built — README states this honestly).

---

## Stage 5 — Polish, evidence and README

**Goal:** make the craft legible to judges in under 60 seconds.

**Outputs**
- README with: live URL, screenshots, rules table, architecture diagram (text), invariant results, AI eval results, what's real vs planned.
- Micro-polish: receipt “tear” detail, soundbox chime cue on real credit (optional), share-card text.
- Cross-device check at 360 / 390 / 768 / 1280 px.

**Exit test:** README claims are all reproducible by a stranger with the listed commands; no claim exceeds what is deployed.

**Status:** ⏳ README + plan written; polish pending.

---

## Stage 6 — Demo, Devpost and submission

**Goal:** submit before 18:00 IST with a 60–90 s video and a gallery entry.

**Outputs**
- **Demo video (60–90 s):** 0–10 s hook (“The screenshot says paid. The soundbox says nothing.”), 10–35 s one fake caught on camera, 35–50 s one honest served + one wrong payee, 50–70 s debrief + adaptive shift, 70–80 s the real-world checklist.
- **Devpost copy:** tagline, inspiration, what it does, how we built it (engine, rule engine, invariants, 2D DOM stack), challenges, accomplishments (10,020-case invariant pass), what's next (AI proof checker), built with.
- **Gallery:** screenshots (home, shift with a fake, feedback, debrief), video link, repo link, live URL.

**Exit test:** Devpost submission confirmed; live URL, repo and video all load logged-out; deadline met.

**Status:** ⏳ Pending.

---

## Command reference

```bash
cd ~/awaaz

node test-engine.mjs                 # invariants (10,020 cases)
python3 -m http.server 5173          # local preview
vercel deploy --prod --yes           # production deploy
git add -A && git commit -m "..." && git push   # source of truth

# after deploy: verify
curl -s -o /dev/null -w "%{http_code}\n" https://<production-url>
gh repo view j4yop/awaaz --web
```

## Risk register

| Risk | Mitigation |
|---|---|
| Deadline is minutes away | Ship the tested static game + repo + copy first; AI checker only claimed as “planned” unless actually deployed |
| AI provider rate limit / no key | Rules-first deterministic engine; label fallback honestly; never fake AI output |
| Mobile ledger too small | Scrollable soundbox panel; newest credits on top; 2-column reference rows tested at 360 px |
| Ambiguous cases | Invariant suite proves every case decidable from visible state; 100% agreement over 10,020 cases |
| Judge confusion about the name | Subtitle “Awaaz aayi? Phir chai.” + English explanation on the home lede and Devpost first line |
| Vercel URL collision | Use the URL Vercel assigns (`awaaz-game.vercel.app` or similar); only link the deployed production URL |

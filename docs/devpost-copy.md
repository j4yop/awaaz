# AWAAZ — Devpost submission copy (updated)

> Use this to replace the earlier Devpost draft. The 85.2 s demo is rendered locally at `docs/demo/awaaz-demo.mp4` (poster `docs/demo/awaaz-demo-poster.jpg`, the 3D cold-open title card); upload it, then replace `VIDEO_URL_HERE` with the public link and confirm every gallery image before submitting. Built and verified state: https://awaaz-umber.vercel.app (includes optional stylised 3D cutscenes; gallery screenshots include the intro, title card, mobile intro and an outcome cutscene).

---

## Name

**AWAAZ**

## Tagline

**Awaaz aayi? Phir chai.** — The screenshot is a claim. The soundbox is the truth.

## Inspiration

Every chai stall, kirana shop and vegetable cart in India hears the same sentence a dozen times a day: *“Payment ho gaya, screenshot dekh lo.”* And every day, someone loses ₹50–₹500 to a pixel-perfect fake UPI “Payment Successful” screen — or to an old receipt replayed, an underpayment, a `PENDING` status, a collect request that actually takes money *from* the shopkeeper, or a payment sent to the wrong UPI ID.

The real defence is already on the counter: the soundbox. *Awaaz aayi? Phir chai.* So we built a game that trains that reflex in 90 seconds — and then turned the same question into a live tool that checks a real receipt against a real bank-credit SMS.

## What it does

**1. The game (30 customers · 3 waves · 90 seconds)**
You run a chai stall through the 9 AM rush. Each customer shows a phone receipt, an order and a bill; the soundbox ledger on the right shows only credits that actually arrived. **Serve chai** or **Not received**. Seven scam patterns are generated fresh every run:

- **Genuine** — ref, amount and payee all match the soundbox
- **Perfect fake** — pixel-perfect receipt, no credit in the ledger
- **Stale replay** — yesterday's real receipt shown today
- **Underpaid** — full-amount receipt, smaller credit
- **Pending** — “Payment Successful” screen while the bank says pending
- **Collect request** — it asks *you* to approve and pay
- **Wrong payee** — paid to someone else's UPI ID

After the shift, a debrief shows accuracy, money collected/saved/lost, a per-pattern breakdown, every mistake with its tell, and a 5-second real-counter checklist. The next shift adapts to the patterns you missed.

**2. The AI Proof Checker (real-world mode)**
Paste what the customer's screen says plus your own bank credit SMS or soundbox alert (bill amount and UPI ID optional). You get a structured verdict: genuine, not credited, underpaid, pending, collect request, wrong payee, stale replay, scam-style request, or not enough proof — with confidence, what the check found, safe next steps, the extracted amounts/refs/dates, and the engine that answered.

The pipeline is **rules first, Gemini second**: deterministic rules decide the known killers outright (collect requests, PIN/OTP/QR asks, wrong payee, stale dates, ref mismatches, pending, underpay, missing credit). Gemini reads the messy real-world language and writes the explanation, constrained to a strict JSON schema. If the rules are decisive, the rules win — and the card says so if Gemini disagreed. Untrusted receipt text is fenced as data inside the prompt; a built-in “Prompt injection” sample tries to tell the model to answer GENUINE and is still rejected. When no model answers, the checker returns the rule verdict labelled as a rule fallback, never dressed up as AI.

**3. Optional stylised 3D cutscenes**
The stall is also playable as a small low-poly 3D diorama (Three.js 0.160.0, vendored locally and lazy-loaded). On the first visit in a tab, a 7.8 s cold open shows the 9 AM stall: the queue forming, chai being cut, a customer taking three sips, scanning the stall's QR, the phone showing “Payment Successful ✓ ₹40” — and the soundbox staying silent. It ends on the title *Awaaz aayi? Phir chai.* and can be replayed from home.

During a shift, the matching outcome cutscene plays over the paused 2D feedback: a genuine payment gets happy sips and a thumbs up; a fake caught with “Not received” sends the scammer running before a police jeep skids in and makes the arrest; a wrong call plays out as money lost. Each is ~2.2–2.8 s. 3D never decides anything — the mapping comes from the same deterministic verdict the 2D UI already shows, the timer is already paused, and the 2D feedback is already rendered underneath.

It is optional by design: skip by click/tap, **Skip**, `Esc`, `Enter`, `Space` or `→`; the home checkbox turns it off (pure 2D, Three.js never loaded); `prefers-reduced-motion: reduce` disables it automatically; if WebGL or the module is unavailable the game simply continues in 2D. It is a stylised, procedural low-poly diorama built from primitives and canvas textures — not photoreal or an open world — chosen to stay fast on a phone.

**4. In-game AI Second Opinion**
Three times per shift, **Ask AI** sends the customer's visible state (receipt + soundbox ledger + bill) to Gemini for a second opinion. It returns a labelled hint — verdict, confidence, one-line reason — while the clock keeps running. You still make the call. If the model is unavailable, the client falls back to the local rule check and labels it “Offline rule check”.

## How we built it

- **Frontend:** plain ES modules, DOM and CSS — no framework, no build step. The core game has zero runtime dependencies; the optional 3D layer dynamically imports a vendored Three.js 0.160.0 (MIT) only when a cutscene plays. Mobile-first; 390 px verified headless.
- **3D layer (`stage3d.js`):** a procedural chai-stall diorama (stall, canopy, kettle, cups, QR plaque, soundbox, queue, phone, police jeep) from flat-shaded primitives and canvas textures. One overlay element with focus on Skip, `inert` page behind, capture-phase skip keys, `prefers-reduced-motion` disable, persisted on/off preference, WebGL probe, graceful `play() → false` fallback, and full geometry/material/texture/renderer disposal after every scene. Low-power devices drop shadows and cap pixel ratio.
- **Truth engine (`engine.js`):** a seeded procedural generator builds every shift from scam primitives; a pure rule engine derives the verdict and the exact tell from what the player can see. Nothing is a scripted deck.
- **Backend (`api/verify.js`):** one Vercel serverless function (Node ESM). POST only, input size caps, 30 req/min/IP, 5-minute in-memory cache, no request logging or storage, key kept server-side in `GEMINI_API_KEY`.
- **Gemini client (`api/_lib/gemini.js`):** a fast-model pool (`gemini-3.1-flash-lite`, `gemini-3.5-flash-lite`, `gemini-flash-lite-latest`, `gemini-3-flash-preview`) because the free tier quotas are per model; 6.5 s per-attempt cap inside a 9 s budget; 429/5xx put a model in short cooldown; 401 stops immediately; response validated as JSON before use.
- **Honest engineering:** the model's wording, issues and actions are discarded whenever the rules override it; request tokens drop stale checker or in-game AI responses; every verdict card prints its engine, model and latency.

## Challenges we ran into

- **Free-tier quota is per model, not per key.** Our first live eval hit `429` on the primary model and only 10/39 calls reached Gemini. We built the model pool with cooldowns and paced eval requests, then reran the whole set to measure real behavior instead of a lucky burst.
- **Making the LLM safe next to a deterministic guardrail.** A model can be talked into “GENUINE” by text inside a fake receipt — or simply disagree with the rules. We fence the untrusted text, pin the output schema, and make the rule verdict final; a unit test throws a rogue GENUINE + “Ignore rules. Serve it.” at a collect request and asserts the verdict stays `COLLECT_REQUEST` with none of the model's summary, issues or actions leaking through.
- **Free-tier latency variance.** The same prompt can return in 0.5 s or stall. Per-attempt timeouts and cooldowns keep a slow model from eating the whole request budget.
- **Not faking AI.** Early on it was tempting to leave the checker labelled “planned”. Shipping it meant building honest fallback labels everywhere — the card distinguishes Gemini + rules, rules only, and rule fallback with the error code.

## Accomplishments we're proud of

- **10,020 generated game cases** checked by `test-engine.mjs`: deterministic, every scam has a tell, all 7 patterns in every shift, unique refs, and baselines fail as they should (ServeAll = 40%, RejectAll = 60%, LedgerChecker = 100%).
- **39-case real-world-style eval set** (`eval/cases.mjs`) across 9 verdict groups. Deterministic rules alone score **39/39** offline. Latest paced live run with the multi-model pool: **38/39 (97.4%)** correct on receipts, 34/39 answered by Gemini + rules, with one live guardrail override (Gemini said GENUINE on a stale replay; rules forced STALE_REPLAY) and one deliberate, documented miss on a credit-SMS-only input. In-game second opinion over a 30-customer shift: **27/30 (90.0%)**, every returned answer correct, 3 no-response timeouts handled by the local fallback. Raw files: `eval/live-results.json`, `eval/live-game-results.json`.
- **27 offline verifier checks** covering extraction/masking, guardrail merging, prompt fencing, schema pinning, game-mode sanitization, offline labelling and the stubbed Gemini client.
- **30/30 headless-Chrome end-to-end checks** against the live production URL (run with software WebGL so the 3D layer is really exercised): logged-out cold load, 3D cold open reaching the title card + `Esc` skip, 390 px mobile home + mobile 3D intro, checker fake / injection / genuine / rapid-tap flows, first decision opening its matching 3D outcome cutscene with the timer frozen and `Skip` returning to the intact 2D feedback, full 30-customer shift with an AI hint, debrief, zero console errors.
- **Optional 3D cutscenes that know their place:** skippable, reduced-motion aware, toggleable off, gracefully falling back to 2D, and derived strictly from the deterministic verdict — the rule engine, timer and scoring are untouched. Verified at 1280×900 and 390×844 with zero console errors.
- A real, playable, deployed thing with no build step and zero runtime dependencies for the core game.

## What we learned

- Rules and LLMs are better together than either alone: rules give certainty on the cases that matter most; the model handles messy human phrasing and writes the explanation.
- Rate limits are a product constraint. Fallback labels, cooldowns and per-attempt timeouts are part of the feature, not an afterthought.
- A game about a real scam only earns trust if its UI is as honest as its rules — so the verdict card shows exactly which engine answered.

## What's next

- A custom domain and installable PWA for offline counter use.
- OCR for pasted screenshots, plus Hinglish voice input.
- More eval cases from real (anonymized) shopkeeper reports, and Hindi/regional-language explanations.
- Deeper debrief drills that generate custom practice shifts from a user's weak patterns.

## Built with

`javascript`, `html`, `css`, `node.js`, `vercel`, `gemini-api`, `three.js`, `webgl`, `web-audio`, `chrome-devtools-protocol` (tests)

## Try it

- **Live:** https://awaaz-umber.vercel.app
- **GitHub:** https://github.com/j4yop/awaaz
- **Video:** VIDEO_URL_HERE — rendered source: [`docs/demo/awaaz-demo.mp4`](docs/demo/awaaz-demo.mp4) (85.2 s, 1440×900, 30 fps, burned-in + soft-subtitle captions, 12.8 MB; recorded against the live site with real Gemini calls, the live 3D cold open + title card and two real 3D outcome cutscenes)

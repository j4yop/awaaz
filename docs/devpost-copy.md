# AWAAZ — Devpost submission copy (updated)

> Use this to replace the earlier Devpost draft. The 76.7 s demo is rendered locally at `docs/demo/awaaz-demo.mp4` (poster `docs/demo/awaaz-demo-poster.jpg`); upload it, then replace `VIDEO_URL_HERE` with the public link and confirm every gallery image before submitting. Built and verified state: https://awaaz-umber.vercel.app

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

**3. In-game AI Second Opinion**
Three times per shift, **Ask AI** sends the customer's visible state (receipt + soundbox ledger + bill) to Gemini for a second opinion. It returns a labelled hint — verdict, confidence, one-line reason — while the clock keeps running. You still make the call. If the model is unavailable, the client falls back to the local rule check and labels it “Offline rule check”.

## How we built it

- **Frontend:** plain ES modules, DOM and CSS — no framework, no build step, no canvas, no 3D, zero runtime dependencies. Mobile-first; 390 px verified headless.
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
- **20/20 headless-Chrome end-to-end checks** against the live production URL: logged-out cold load, desktop + 390 px mobile, checker fake / injection / genuine / rapid-tap flows, full 30-customer shift with an AI hint, debrief, zero console errors.
- A real, playable, deployed thing with no build step and no runtime dependencies.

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

`javascript`, `html`, `css`, `node.js`, `vercel`, `gemini-api`, `web-audio`, `chrome-devtools-protocol` (tests)

## Try it

- **Live:** https://awaaz-umber.vercel.app
- **GitHub:** https://github.com/j4yop/awaaz
- **Video:** VIDEO_URL_HERE — rendered source: [`docs/demo/awaaz-demo.mp4`](docs/demo/awaaz-demo.mp4) (76.7 s, 1440×900, 30 fps, captions; recorded against the live site with real Gemini calls)

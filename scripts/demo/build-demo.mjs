#!/usr/bin/env node
// Builds the AWAAZ demo video from the LIVE production site.
//
//   node scripts/demo/build-demo.mjs [--out docs/demo/awaaz-demo.mp4] [--keep]
//                                    [--preview-dir <dir>] [--poster-at <seconds>]
//
// What it does (no npm dependencies — Node >= 22, Chrome, ffmpeg, macOS `say`):
//   1. Synthesizes each narration line with macOS `say` and measures it (so captions,
//      voice and picture are timed from real audio durations).
//   2. Drives https://awaaz-umber.vercel.app in headless Chrome over CDP and records
//      the real screen with Page.startScreencast (1440×900), WebGL enabled:
//      opening card → live 3D cold open (stall, queue, QR, silent soundbox, title card) → live home
//      → Proof Checker (perfect fake, prompt injection, genuine)
//      → a seeded stall shift (perfect fake caught with the police-jeep 3D cutscene → Ask AI on an
//      honest payment → serve with the 3D sip cutscene) → auto-played remainder as a clear
//      timelapse (outcome cutscenes skipped) → debrief → end card.
//   3. Edits on a timeline: trims long model waits and the timelapse (jump cuts), burns in
//      one/two-line captions (transparent PNGs rendered from caption.html via Chrome),
//      mixes narration, writes an .srt, embeds it as soft subtitles, fades in/out, encodes.
//   4. Verifies the result with ffprobe and extracts a poster + preview frames.
//
// The narration is text-to-speech (macOS `say`); the footage is the real, live site.
// Time is only compressed in the timelapse and in model waits longer than ~2 s.

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DEMO_DIR = path.join(ROOT, "scripts", "demo");
const OUT_DIR = path.join(ROOT, "docs", "demo");

const argv = process.argv.slice(2);
const arg = (name, dflt) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
};
const KEEP = argv.includes("--keep");
const OUT = path.resolve(ROOT, arg("--out", "docs/demo/awaaz-demo.mp4"));
const BASE = (process.env.DEMO_BASE || "https://awaaz-umber.vercel.app").replace(/\/$/, "");
const CHROME = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const VOICE = process.env.DEMO_VOICE || "Rishi (English (India))";
const RATE = Number(process.env.DEMO_RATE || 185);

const W = 1440;
const H = 900;
const FPS = 30;
const CRF = 20;
const LINE_GAP = 0.16; // pause between narration lines of the same scene (seconds)
const COMP_EDIT_SECONDS = 2.9; // edit-time length of the stall timelapse window

// Curated shift seed: first Date.now() = SEED_T, first Math.random() = SEED_R → seed "mxyrujog-4fzzzxj"
// Case 1 PERFECT_FAKE (no matching credit), case 2 HONEST (matching credit), case 3 STALE_REPLAY,
// then a full mix of all 7 patterns (verified before capture by the checks below).
const SEED_T = 1797948052000;
const SEED_R = 0.123456789;
const SEED = `${SEED_T.toString(36)}-${SEED_R.toString(36).slice(2, 9)}`;

// Each scene has narration `lines`: vo = text spoken by `say`, cap = burned-in / .srt caption.
const SCENES = [
  {
    id: "open",
    lead: 0.55,
    tail: 0.55,
    min: 6.0,
    lines: [
      { vo: "Every morning, a pixel-perfect Payment Successful screen tries to fool a chai stall.", cap: "Every morning, a pixel-perfect “Payment Successful” tries to fool a chai stall." },
      { vo: "But a screenshot is only a claim.", cap: "But a screenshot is only a claim." },
    ],
  },
  {
    id: "intro",
    lead: 0,
    tail: 0,
    min: 8.4, // the live 3D cold open carries its own captions + title card; no narration needed
    lines: [],
  },
  {
    id: "home",
    lead: 0.35,
    tail: 0.5,
    min: 4.4,
    lines: [
      { vo: "Awaaz is a ninety-second game about the only proof that counts.", cap: "Awaaz is a 90-second game about the only proof that counts." },
      { vo: "The soundbox ledger.", cap: "The soundbox ledger." },
    ],
  },
  {
    id: "checker-fake",
    lead: 0.45,
    tail: 0.55,
    min: 8.8,
    lines: [
      { vo: "Real-world mode: paste the customer's receipt text and your own credit message.", cap: "Real-world mode: paste the customer's receipt and your own credit message." },
      { vo: "Rules guardrail the verdict, and Gemini reads the messy language.", cap: "Rules guardrail the verdict, and Gemini reads the messy language." },
    ],
  },
  {
    id: "checker-inject",
    lead: 0.4,
    tail: 0.55,
    min: 6.6,
    lines: [
      { vo: "A receipt that orders the model to ignore its instructions still fails.", cap: "A receipt that orders the model to ignore its instructions still fails." },
      { vo: "The guardrail wins.", cap: "The guardrail wins." },
    ],
  },
  {
    id: "checker-genuine",
    lead: 0.4,
    tail: 0.55,
    min: 6.8,
    lines: [
      { vo: "A real credit matches the receipt and the bill: genuine.", cap: "A real credit matches the receipt and the bill: genuine." },
      { vo: "The engine, model, and confidence are printed on the card.", cap: "The engine, model and confidence are printed on the card." },
    ],
  },
  {
    id: "game-fake",
    lead: 0.4,
    tail: 0.55,
    min: 5.8,
    lines: [
      { vo: "Then the stall. Thirty customers, ninety seconds, seven scam patterns.", cap: "Then the stall: 30 customers, 90 seconds, 7 scam patterns." },
      { vo: "Generated fresh every shift.", cap: "Generated fresh every shift." },
    ],
  },
  {
    id: "ask-ai",
    lead: 0.45,
    tail: 0.55,
    min: 8.4,
    lines: [
      { vo: "Stuck? Ask A I for a second opinion: a labelled hint from Gemini.", cap: "Stuck? Ask AI for a second opinion: a labelled hint from Gemini." },
      { vo: "Three per shift, while the clock keeps running.", cap: "Three per shift, while the clock keeps running." },
    ],
  },
  {
    id: "debrief",
    lead: 0.35,
    tail: 0.6,
    min: 0, // computed from the timelapse + read hold
    lines: [
      { vo: "Answer all thirty, and the debrief breaks down every pattern.", cap: "Answer all 30, and the debrief breaks down every pattern." },
      { vo: "Each pattern gets its own score, and the next shift adapts to you.", cap: "Each pattern gets its own score, and the next shift adapts to you." },
    ],
  },
  {
    id: "end",
    lead: 0.6,
    tail: 0.8,
    min: 5.8,
    lines: [
      { vo: "Awaaz. Awaaz aayi? Phir chai.", cap: "Awaaz. Awaaz aayi? Phir chai." },
      { vo: "Play it now at awaaz umber dot vercel dot app.", cap: "Play it now at awaaz-umber.vercel.app" },
    ],
  },
];
const SCENE = Object.fromEntries(SCENES.map((s) => [s.id, s]));

// The demo's auto-player answers the same question the game does, from the DOM only:
// is this receipt backed by a credited ledger entry with the same ref, amount, date, payee?
const DECIDE_EXPR = `(() => {
  const receipt = document.querySelector(".receipt");
  if (!receipt) return null;
  if (receipt.classList.contains("collect")) return "reject";
  const rows = {};
  receipt.querySelectorAll(".r-row").forEach((r) => {
    const k = r.querySelector("span")?.textContent.trim();
    const v = r.querySelector("b")?.textContent.trim();
    if (k) rows[k] = v || "";
  });
  const ref = (rows["UPI Ref"] || "").replace(/\\D/g, "");
  const upi = rows["UPI ID"] || "";
  const payee = rows["Paid to"] || "";
  const date = rows["Date"] || "";
  const amt = parseInt((receipt.querySelector(".r-amount")?.textContent || "").replace(/\\D/g, ""), 10);
  const due = parseInt((document.querySelector(".due b")?.textContent || "").replace(/\\D/g, ""), 10);
  const stallUpi = (document.querySelector(".stall-id b")?.textContent || "").split("·").pop().trim();
  let credited = false;
  document.querySelectorAll(".ledger .lr").forEach((lr) => {
    const r = (lr.querySelector(".lr-ref")?.textContent || "").replace(/\\D/g, "");
    const a = parseInt((lr.querySelector(".lr-amt")?.textContent || "").replace(/\\D/g, ""), 10);
    const status = (lr.querySelector(".lr-status")?.textContent || "").trim();
    if (r === ref && a === amt && a >= due && status === "CREDITED" && !lr.classList.contains("pending")) credited = true;
  });
  const ok = credited && upi === stallUpi && payee === "AWAAZ Chai Stall" && /^Today/.test(date) && amt === due;
  return ok ? "serve" : "reject";
})()`;

/* ---------------------------------------------------------------- */
/* helpers                                                           */
/* ---------------------------------------------------------------- */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nowS = () => Date.now() / 1000;
const fmt = (n, d = 2) => Number(n).toFixed(d);
const log = (...a) => console.log(...a);
const run = (bin, args, opts = {}) => {
  const r = spawnSync(bin, args, { encoding: "utf8", timeout: opts.timeout || 240000, ...opts });
  if (r.error) throw new Error(`${bin} failed to start: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`${bin} exited ${r.status}: ${(r.stderr || r.stdout || "").slice(0, 600)}`);
  return r.stdout || "";
};
const probeDuration = (file) =>
  parseFloat(run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]).trim());
const srtTime = (t) => {
  const ms = Math.max(0, Math.round(t * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  const p = (n, w = 2) => String(n).padStart(w, "0");
  return `${p(h)}:${p(m)}:${p(s)},${p(r, 3)}`;
};

// Scroll the Proof Checker result so its top sits just under the site header…
const FOCUS_RESULT_EXPR = `(() => { const el = document.querySelector(".chk-result"); if (!el) return false; const y = el.getBoundingClientRect().top + window.scrollY - 70; window.scrollTo({ top: Math.max(0, Math.round(y)), behavior: "smooth" }); return true; })()`;
// …and later scroll to the bottom of the card so the engine/model badge, verdict code,
// latency and Copy button sit above the caption bar.
const FOCUS_META_EXPR = `(() => { const el = document.querySelector("#chkCopy"); if (!el) return false; const y = el.getBoundingClientRect().bottom + window.scrollY + 26 - (window.innerHeight - 150); window.scrollTo({ top: Math.max(0, Math.round(y)), behavior: "smooth" }); return true; })()`;

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "awaaz-demo-"));
const FRAMES_DIR = path.join(TMP, "frames");
const VO_DIR = path.join(TMP, "vo");
const CAP_DIR = path.join(TMP, "caps");
for (const d of [FRAMES_DIR, VO_DIR, CAP_DIR]) fs.mkdirSync(d, { recursive: true });

// Verify the curated seed before spending a minute on capture.
{
  const { generateShift, evaluate, STALL } = await import(path.join(ROOT, "engine.js"));
  const s = generateShift({ seed: SEED, date: new Date() });
  const types = s.cases.map((c) => evaluate(c.receipt, c.ledger, { stall: STALL, todayLabel: s.todayLabel, due: c.due }).type);
  const ok = SEED === "mxyrujog-4fzzzxj" && types[0] === "PERFECT_FAKE" && types[1] === "HONEST" && types[2] === "STALE_REPLAY";
  if (!ok) throw new Error(`Curated seed check failed: ${SEED} → ${types.slice(0, 3).join(", ")}`);
  log(`seed ${SEED}: first three cases → ${types.slice(0, 3).join(", ")} (shift: ${Object.entries(types.reduce((m, t) => ((m[t] = (m[t] || 0) + 1), m), {})).map(([k, v]) => `${k} ${v}`).join(" · ")})`);
}

let chrome = null;
let ws = null;
let cdpClosed = false;

async function main() {
  /* ---------- 1. Narration (macOS say, one line at a time) ---------- */
  log(`\n1/5 narration — voice "${VOICE}", rate ${RATE}`);
  const lineDur = {}; // id → [seconds per line]
  const lineOffsets = {}; // id → VO-start offset (seconds) per line, incl. gaps
  const voDur = {}; // id → total scene narration seconds
  for (const sc of SCENES) {
    lineDur[sc.id] = [];
    lineOffsets[sc.id] = [];
    let off = 0;
    for (let j = 0; j < sc.lines.length; j++) {
      const ln = sc.lines[j];
      const key = `${sc.id}-${j}`;
      const aiff = path.join(VO_DIR, `${key}.aiff`);
      const wav = path.join(VO_DIR, `${key}.wav`);
      let ok = false;
      for (let attempt = 1; attempt <= 3 && !ok; attempt++) {
        const r = spawnSync("say", ["-v", VOICE, "-r", String(RATE), "-o", aiff, ln.vo], { timeout: 30000, encoding: "utf8" });
        if (r.error && r.error.code === "ETIMEDOUT") {
          try { process.kill(-r.pid, "SIGKILL"); } catch {}
        }
        await sleep(100);
        ok = fs.existsSync(aiff) && fs.statSync(aiff).size > 2000;
        if (!ok) await sleep(600);
      }
      if (!ok) throw new Error(`say produced no audio for ${key}`);
      run("ffmpeg", ["-y", "-v", "error", "-i", aiff, "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-ar", "48000", "-ac", "2", wav], { timeout: 60000 });
      const d = probeDuration(wav);
      lineDur[sc.id][j] = d;
      lineOffsets[sc.id][j] = off;
      off += d + (j < sc.lines.length - 1 ? LINE_GAP : 0);
    }
    voDur[sc.id] = off;
    log(`   ${sc.id.padEnd(16)} ${fmt(voDur[sc.id])}s  ${sc.lines.map((l) => l.cap).join(" ").slice(0, 70)}…`);
  }
  const voTotal = Object.values(voDur).reduce((a, b) => a + b, 0);
  log(`   narration total ${fmt(voTotal, 1)}s`);

  /* ---------- 2. Capture the live site ---------- */
  log(`\n2/5 capture — ${BASE} @ ${W}×${H} in headless Chrome`);
  const PORT = 9336;
  const profile = path.join(TMP, "profile");
  chrome = spawn(
    CHROME,
    [
      "--headless=new",
      "--enable-unsafe-swiftshader", // WebGL for the optional 3D cutscenes (ANGLE/Metal when available, SwiftShader fallback)
      "--hide-scrollbars",
      "--no-first-run",
      "--no-default-browser-check",
      "--mute-audio",
      "--autoplay-policy=no-user-gesture-required",
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${profile}`,
      `--window-size=${W},${H}`,
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  const target = await (async () => {
    for (let i = 0; i < 100; i++) {
      try {
        const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
        const page = list.find((t) => t.type === "page");
        if (page) return page;
      } catch {}
      await sleep(150);
    }
    throw new Error("Chrome DevTools endpoint did not come up");
  })();

  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener("open", res, { once: true });
    ws.addEventListener("error", () => rej(new Error("CDP WebSocket error")), { once: true });
  });

  let msgId = 0;
  const pending = new Map();
  const frames = [];
  const pageErrors = [];
  let frameNo = 0;
  let firstFrameResolve;
  const firstFrame = new Promise((r) => (firstFrameResolve = r));

  const send = (method, params = {}) => {
    const id = ++msgId;
    return new Promise((res, rej) => {
      pending.set(id, { res, rej, method });
      ws.send(JSON.stringify({ id, method, params }));
    });
  };

  ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id) {
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      m.error ? p.rej(new Error(`${p.method}: ${m.error.message}`)) : p.res(m.result);
      return;
    }
    if (m.method === "Page.screencastFrame") {
      const data = m.params.data;
      const file = path.join(FRAMES_DIR, `f_${String(++frameNo).padStart(5, "0")}.jpg`);
      fs.writeFileSync(file, Buffer.from(data, "base64"));
      if (!frames.length) firstFrameResolve();
      frames.push({ file, ts: nowS() });
      send("Page.screencastFrameAck", { sessionId: m.params.sessionId }).catch(() => {});
    } else if (m.method === "Runtime.exceptionThrown") {
      const d = m.params.exceptionDetails;
      pageErrors.push(`exception: ${d.exception?.description || d.text}`);
    } else if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") {
      pageErrors.push(`console.error: ${m.params.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 200)}`);
    }
  });

  const ev = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) {
      throw new Error(`page eval failed: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text} :: ${expression.slice(0, 140)}`);
    }
    return r.result?.value;
  };
  const goto = async (url) => {
    await send("Page.navigate", { url });
    await sleep(60);
  };
  const waitFor = async (expr, timeoutMs, label) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      try {
        if (await ev(expr)) return;
      } catch {}
      await sleep(70);
    }
    throw new Error(`timed out waiting for ${label} (${expr.slice(0, 80)})`);
  };
  const click = async (sel) => {
    const ok = await ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el || el.disabled) return false; el.click(); return true; })()`);
    if (!ok) throw new Error(`could not click ${sel}`);
  };
  const waitUntil = async (t) => {
    const d = t - nowS();
    if (d > 0) await sleep(d * 1000);
  };
  const live = async (p) => goto(BASE + p);

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });

  /* ---- edit-time model: capture seconds → edit seconds with jump cuts ---- */
  const T = { T0: 0, cuts: [] }; // each cut: { start, end, target } in capture seconds
  const marks = { scenes: {}, scenesEnd: {}, extra: {} };
  const savedBefore = (t) => {
    let saved = 0;
    for (const c of T.cuts) {
      if (t <= c.start) continue;
      const e = Math.min(t, c.end);
      saved += (e - c.start) * (1 - c.target / (c.end - c.start));
    }
    return saved;
  };
  const editElapsed = (t) => t - T.T0 - savedBefore(t);
  const addCut = (start, end, target, why) => {
    if (end - start > target + 0.15) {
      T.cuts.push({ start, end, target });
      log(`     ✂ trimmed ${fmt(end - start, 1)}s of ${why} → ${fmt(target, 1)}s`);
    }
  };
  // Hold the current scene until its EDIT-time duration reaches the planned VO-driven length.
  const holdSceneEdit = async (id, opts = {}) => {
    const sc = SCENE[id];
    const s = marks.scenes[id];
    const at = opts.at ?? nowS();
    const D = Math.max(sc.min || 0, sc.lead + voDur[id] + sc.tail);
    const curEdit = editElapsed(at) - editElapsed(s);
    const remain = Math.max(D - curEdit, opts.minHold ?? 0.5);
    await waitUntil(at + remain);
    marks.scenesEnd[id] = nowS();
    const real = marks.scenesEnd[id] - s;
    const edit = editElapsed(marks.scenesEnd[id]) - editElapsed(s);
    const trim = savedBefore(marks.scenesEnd[id]) - savedBefore(s);
    log(`   scene ${id.padEnd(16)} ${fmt(real, 1)}s real → ${fmt(edit, 1)}s edit (target ${fmt(D, 1)}s${trim > 0.2 ? `, −${fmt(trim, 1)}s trimmed` : ""})`);
  };

  /* ---- scene: open card ---- */
  log("   → opening card");
  await goto(`file://${path.join(DEMO_DIR, "cards.html")}?card=open&hold=1`);
  await waitFor(`window.__cardReady === true`, 15000, "opening card fonts");
  await sleep(120);
  await send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
  await Promise.race([firstFrame, sleep(5000).then(() => { throw new Error("no screencast frame arrived"); })]);
  T.T0 = frames[0].ts;
  marks.scenes.open = nowS();
  await ev("window.__playCard()");
  await holdSceneEdit("open", { at: marks.scenes.open });

  /* ---- scene: live 3D cold open ---- */
  log("   → live 3D cold open (auto intro)");
  await live("/");
  await waitFor(`!!document.querySelector("#cine.on") && !!document.querySelector("#startBtn")`, 30000, "3D cold open overlay");
  marks.scenes.intro = nowS();
  await waitFor(`document.querySelector(".cine-title")?.classList.contains("on")`, 15000, "3D intro title card");
  marks.extra.intro = await ev(`({ kicker: document.querySelector(".cine-kicker")?.innerText.replace(/\\s+/g," ").trim(), title: document.querySelector(".cine-title")?.innerText.replace(/\\s+/g," ").trim(), caption: document.querySelector("#cineCaption")?.innerText.trim(), canvas: [document.querySelector(".cine-canvas")?.width, document.querySelector(".cine-canvas")?.height], lowPower: window.__awaaz3d?.isLowPower() })`);
  log(`     3D intro: “${marks.extra.intro.title}” · canvas ${marks.extra.intro.canvas.join("×")} · lowPower=${marks.extra.intro.lowPower}`);
  await holdSceneEdit("intro", { at: marks.scenes.intro });

  /* ---- scene: live home ---- */
  log("   → live home");
  await waitFor(`!document.querySelector("#cine") && !!document.querySelector("#startBtn") && document.fonts.status === "loaded"`, 10000, "intro finished, live home");
  await sleep(240);
  marks.scenes.home = nowS();
  await holdSceneEdit("home", { at: marks.scenes.home });

  /* ---- scene: Proof Checker — perfect fake ---- */
  log("   → Proof Checker: perfect fake");
  await click('.home-nav a[href="#checker"]');
  await waitFor(`!!document.querySelector('[data-sample="fake"]') && !!document.querySelector("#chkGo")`, 8000, "checker page");
  await ev("window.scrollTo(0, 0)");
  await sleep(220);
  marks.scenes["checker-fake"] = nowS();
  await sleep(480);
  const tClickFake = nowS();
  await click('[data-sample="fake"]');
  await waitFor(`!!document.querySelector("#chkResult .verdict-card") && !document.querySelector("#chkGo").disabled`, 30000, "fake verdict");
  const tFakeVerdict = nowS();
  marks.extra.fake = await ev(`({ badge: document.querySelector(".v-badge")?.innerText.replace(/\\s+/g," ").trim(), engine: document.querySelector(".v-meta")?.innerText.replace(/\\s+/g," ").trim().slice(0, 110), latencyMs: ${Math.round((tFakeVerdict - tClickFake) * 1000)} })`);
  log(`     verdict after ${fmt(tFakeVerdict - tClickFake, 2)}s: ${marks.extra.fake.badge} — ${marks.extra.fake.engine}`);
  addCut(tClickFake + 0.25, tFakeVerdict - 0.2, 1.0, "model wait");
  await sleep(430);
  await ev(FOCUS_RESULT_EXPR);
  await waitUntil(tFakeVerdict + 3.5);
  await ev(FOCUS_META_EXPR);
  await holdSceneEdit("checker-fake", { at: nowS(), minHold: 1.4 });

  /* ---- scene: Proof Checker — prompt injection ---- */
  log("   → Proof Checker: prompt injection");
  marks.scenes["checker-inject"] = nowS();
  await sleep(320);
  const tClickInject = nowS();
  await click('[data-sample="inject"]');
  await waitFor(`(() => { const el = document.querySelector("#chkResult"); return !!el.querySelector(".verdict-card") && /444455556666/.test(el.innerText) && !document.querySelector("#chkGo").disabled; })()`, 30000, "injection verdict");
  const tInject = nowS();
  marks.extra.inject = await ev(`({ badge: document.querySelector(".v-badge")?.innerText.replace(/\\s+/g," ").trim(), engine: document.querySelector(".v-meta")?.innerText.replace(/\\s+/g," ").trim().slice(0, 110), latencyMs: ${Math.round((tInject - tClickInject) * 1000)} })`);
  log(`     verdict after ${fmt(tInject - tClickInject, 2)}s: ${marks.extra.inject.badge} — ${marks.extra.inject.engine}`);
  addCut(tClickInject + 0.25, tInject - 0.2, 1.0, "model wait");
  await sleep(430);
  await ev(FOCUS_RESULT_EXPR);
  await waitUntil(tInject + 3.2);
  await ev(FOCUS_META_EXPR);
  await holdSceneEdit("checker-inject", { at: nowS(), minHold: 1.3 });

  /* ---- scene: Proof Checker — genuine ---- */
  log("   → Proof Checker: genuine");
  marks.scenes["checker-genuine"] = nowS();
  await sleep(320);
  const tClickGen = nowS();
  await click('[data-sample="genuine"]');
  await waitFor(`(() => { const el = document.querySelector("#chkResult"); return !!el.querySelector(".verdict-card.good") && /882144709912/.test(el.innerText) && !document.querySelector("#chkGo").disabled; })()`, 30000, "genuine verdict");
  const tGen = nowS();
  marks.extra.genuine = await ev(`({ badge: document.querySelector(".v-badge")?.innerText.replace(/\\s+/g," ").trim(), engine: document.querySelector(".v-meta")?.innerText.replace(/\\s+/g," ").trim().slice(0, 110), latencyMs: ${Math.round((tGen - tClickGen) * 1000)} })`);
  log(`     verdict after ${fmt(tGen - tClickGen, 2)}s: ${marks.extra.genuine.badge} — ${marks.extra.genuine.engine}`);
  addCut(tClickGen + 0.25, tGen - 0.2, 1.0, "model wait");
  await sleep(430);
  await ev(FOCUS_RESULT_EXPR);
  await waitUntil(tGen + 3.4);
  await ev(FOCUS_META_EXPR);
  await holdSceneEdit("checker-genuine", { at: nowS(), minHold: 1.4 });

  /* ---- scene: stall — catch the perfect fake ---- */
  log("   → stall: start seeded shift, catch the perfect fake");
  await click('.tabs a[href="#play"]');
  await waitFor(`!!document.querySelector("#startBtn")`, 8000, "home screen");
  await sleep(260);
  marks.scenes["game-fake"] = nowS();
  await sleep(360);
  await ev(`(() => {
    const T = ${SEED_T}, R = ${SEED_R};
    const _now = Date.now, _rnd = Math.random;
    let a = false, b = false;
    Date.now = () => { if (!a) { a = true; return T; } return _now(); };
    Math.random = () => { if (!b) { b = true; return R; } return _rnd(); };
    try { document.getElementById("startBtn").click(); } finally { Date.now = _now; Math.random = _rnd; }
    return true;
  })()`);
  await waitFor(`!!document.querySelector("#rejectBtn") && !!document.querySelector(".receipt") && !!document.querySelector("#aiBtn")`, 6000, "shift started");
  await waitUntil(marks.scenes["game-fake"] + 2.15);
  const case1 = await ev(`({ customer: document.querySelector(".cust-name")?.innerText, due: document.querySelector(".due b")?.innerText, ref: document.querySelector(".receipt .ref")?.innerText })`);
  const dec1 = await ev(DECIDE_EXPR);
  if (dec1 !== "reject") throw new Error(`seed check: first case should be a fake to reject, DOM says ${dec1} (${JSON.stringify(case1)})`);
  await click("#rejectBtn");
  await waitFor(`!!document.querySelector(".feedback")`, 3000, "fake feedback");
  const fb1 = await ev(`document.querySelector(".fb-verdict")?.innerText.replace(/\\s+/g," ").trim() + " | " + document.querySelector(".fb-tell")?.innerText.replace(/\\s+/g," ").trim()`);
  // The optional 3D outcome cutscene plays over the paused 2D feedback: let the police-jeep arrest finish.
  let cut1 = null;
  try {
    await waitFor(`!!document.querySelector("#cine[data-kind]")`, 8000, "caught cutscene");
    const cutT0 = nowS();
    await waitFor(`document.querySelector(".cine-stamp.on")`, 8000, "caught cutscene stamp");
    await sleep(480);
    const mid = await ev(`({ kind: document.querySelector("#cine").dataset.kind, caption: document.querySelector("#cineCaption")?.innerText.trim(), stamp: document.querySelector(".cine-stamp")?.innerText.trim(), timer: document.querySelector("#timer")?.innerText.trim() })`);
    await waitFor(`!document.querySelector("#cine")`, 9000, "caught cutscene finished");
    cut1 = { ...mid, seconds: +(nowS() - cutT0).toFixed(2) };
    log(`     cutscene: ${cut1.kind} “${cut1.caption}” (stamp “${cut1.stamp}”, ${cut1.seconds}s incl. setup, timer ${cut1.timer})`);
  } catch (e) {
    log(`     !! no 3D cutscene captured for the caught case: ${e.message}`);
  }
  marks.extra.fakeCase = case1;
  marks.extra.fakeFeedback = fb1;
  marks.extra.cutsceneCaught = cut1;
  log(`     case 1: ${case1.customer} ${case1.due} ref ${case1.ref} → rejected → ${fb1.slice(0, 90)}`);
  await holdSceneEdit("game-fake", { at: nowS(), minHold: 1.35 });

  /* ---- scene: Ask AI on the honest customer, then serve ---- */
  log("   → stall: Ask AI on case 2 (honest), then serve");
  await click("#nextBtn");
  await waitFor(`!!document.querySelector("#rejectBtn") && !!document.querySelector(".receipt") && !!document.querySelector("#aiBtn")`, 6000, "case 2");
  await sleep(160);
  marks.scenes["ask-ai"] = nowS();
  const case2 = await ev(`({ customer: document.querySelector(".cust-name")?.innerText, due: document.querySelector(".due b")?.innerText, ref: document.querySelector(".receipt .ref")?.innerText })`);
  const dec2 = await ev(DECIDE_EXPR);
  await sleep(760);
  const tAiClick = nowS();
  await click("#aiBtn");
  await waitFor(`(() => { const s = document.querySelector("#aiSlot")?.innerText || ""; return /AI suggests:|Offline rule check/.test(s) && !document.querySelector("#aiBtn").disabled; })()`, 30000, "AI second opinion");
  const tAiDone = nowS();
  await sleep(180);
  const aiText = (await ev(`document.querySelector("#aiSlot").innerText`)).replace(/\s+/g, " ").trim();
  const aiIsGemini = /gemini/i.test(aiText);
  marks.extra.ai = { isGemini: aiIsGemini, waitSeconds: +(tAiDone - tAiClick).toFixed(2), text: aiText.slice(0, 260) };
  marks.extra.case2 = { ...case2, truth: dec2 };
  log(`     case 2: ${case2.customer} ${case2.due} ref ${case2.ref} → truth ${dec2}; Ask AI ${aiIsGemini ? "Gemini" : "OFFLINE FALLBACK"} in ${fmt(tAiDone - tAiClick, 1)}s`);
  log(`     AI: ${aiText.slice(0, 170)}`);
  addCut(tAiClick + 0.25, tAiDone - 0.2, 1.4, "AI wait");
  await waitUntil(tAiDone + 2.1);
  await click(dec2 === "serve" ? "#serveBtn" : "#rejectBtn");
  await waitFor(`!!document.querySelector(".feedback")`, 3000, "case 2 feedback");
  // Let the matching outcome cutscene play (sip for the honest payment) before holding on the 2D feedback.
  let cut2 = null;
  try {
    await waitFor(`!!document.querySelector("#cine[data-kind]")`, 8000, "case 2 cutscene");
    const cutT0 = nowS();
    await waitFor(`document.querySelector(".cine-stamp.on")`, 8000, "case 2 cutscene stamp");
    await sleep(420);
    const mid = await ev(`({ kind: document.querySelector("#cine").dataset.kind, caption: document.querySelector("#cineCaption")?.innerText.trim(), stamp: document.querySelector(".cine-stamp")?.innerText.trim() })`);
    await waitFor(`!document.querySelector("#cine")`, 9000, "case 2 cutscene finished");
    cut2 = { ...mid, seconds: +(nowS() - cutT0).toFixed(2) };
    log(`     cutscene: ${cut2.kind} “${cut2.caption}” (stamp “${cut2.stamp}”, ${cut2.seconds}s incl. setup)`);
  } catch (e) {
    log(`     !! no 3D cutscene captured for case 2: ${e.message}`);
  }
  const fb2 = await ev(`document.querySelector(".fb-verdict")?.innerText.replace(/\\s+/g," ").trim()`);
  marks.extra.honestFeedback = fb2;
  marks.extra.cutsceneHonest = cut2;
  log(`     feedback: ${fb2}`);
  await holdSceneEdit("ask-ai", { at: nowS(), minHold: 1.0 });

  /* ---- scene: timelapse the rest of the shift → debrief ---- */
  log("   → stall: auto-play remaining customers (timelapse) → debrief");
  const tlStart = nowS();
  marks.scenes.debrief = tlStart;
  let tlEnd = 0;
  for (let guard = 0; guard < 80; guard++) {
    const st = await ev(`({ debrief: !!document.querySelector(".debrief"), decide: !!document.querySelector("#rejectBtn"), fb: !!document.querySelector(".feedback") })`);
    if (st.debrief) break;
    if (st.decide) {
      const dec = await ev(DECIDE_EXPR);
      if (dec !== "serve" && dec !== "reject") throw new Error(`unexpected decide state: ${dec}`);
      await click(dec === "serve" ? "#serveBtn" : "#rejectBtn");
      await sleep(85);
      // Skip the optional outcome cutscene so the timelapse stays quick.
      await ev(`window.__awaaz3d && window.__awaaz3d.isActive() && window.__awaaz3d.skip()`);
      await sleep(55);
    } else if (st.fb) {
      await click("#nextBtn");
      await sleep(75);
    } else {
      await sleep(50);
    }
  }
  await waitFor(`!!document.querySelector(".debrief") && !!document.querySelector(".db-title")`, 4000, "debrief");
  tlEnd = nowS();
  marks.tl = { start: tlStart, end: tlEnd };
  marks.extra.debrief = await ev(`({ title: document.querySelector(".db-title")?.innerText.trim(), sub: document.querySelector(".db-sub")?.innerText.replace(/\\s+/g," ").trim(), score: document.querySelector(".db-score b")?.innerText.trim(), hud: document.querySelector(".hud")?.innerText.replace(/\\s+/g," ").trim() })`);
  log(`     timelapse real ${fmt(tlEnd - tlStart, 2)}s → debrief: “${marks.extra.debrief.title}” ${marks.extra.debrief.score} — ${marks.extra.debrief.sub}`);
  addCut(tlStart, tlEnd - 0.25, COMP_EDIT_SECONDS, "auto-play timelapse");
  const dbScene = SCENE.debrief;
  const dbNeed = dbScene.lead + voDur.debrief + dbScene.tail;
  const tlEdit = editElapsed(tlEnd) - editElapsed(tlStart);
  const holdAfterTl = Math.max(3.4, dbNeed + 1.1 - tlEdit); // +1.1s caption-free tail to read the debrief
  await sleep(380);
  await ev(`(() => { const el = document.querySelector(".db-grid"); window.scrollTo({ top: Math.max(0, Math.round(el.getBoundingClientRect().top + window.scrollY - 92)), behavior: "smooth" }); return true; })()`);
  await waitUntil(tlEnd + holdAfterTl);
  marks.scenesEnd.debrief = nowS();
  log(`   scene debrief          ${fmt(marks.scenesEnd.debrief - tlStart, 1)}s real → ${fmt(editElapsed(marks.scenesEnd.debrief) - editElapsed(tlStart), 1)}s edit (target ${fmt(dbNeed + 1.1, 1)}s)`);

  /* ---- scene: end card ---- */
  log("   → end card");
  await goto(`file://${path.join(DEMO_DIR, "cards.html")}?card=end&hold=1`);
  await waitFor(`window.__cardReady === true`, 15000, "end card fonts");
  await sleep(120);
  marks.scenes.end = nowS();
  await ev("window.__playCard()");
  await holdSceneEdit("end", { at: marks.scenes.end });
  await sleep(320);
  marks.captureEnd = nowS();

  await send("Page.stopScreencast").catch(() => {});
  await sleep(150);
  cdpClosed = true;
  try { ws.close(); } catch {}
  try { chrome.kill("SIGKILL"); } catch {}
  chrome = null;

  log(`   captured ${frames.length} frames over ${fmt(marks.captureEnd - T.T0, 1)}s (real)`);
  if (pageErrors.length) {
    log(`   !! page errors during capture (${pageErrors.length}):`);
    for (const e of pageErrors.slice(0, 6)) log(`      ${e}`);
  } else {
    log("   zero page exceptions / console errors during capture");
  }

  fs.writeFileSync(
    path.join(TMP, "timeline.json"),
    JSON.stringify({ seed: SEED, base: BASE, voice: VOICE, rate: RATE, lineDur, lineOffsets, voDur, T0: T.T0, cuts: T.cuts, marks, frames: frames.length, pageErrors }, null, 2),
  );

  /* ---------- 3. Edit timeline: frames → durations, captions, narration ---------- */
  log("\n3/5 edit — timeline, captions, narration mix");
  // Jump-cut long transitions between scenes (page loads, card changes) down to 0.45s.
  for (let i = 0; i + 1 < SCENES.length; i++) {
    const a = marks.scenesEnd[SCENES[i].id];
    const b = marks.scenes[SCENES[i + 1].id];
    if (a && b && b - a > 0.75) addCut(a + 0.05, b - 0.05, 0.45, `transition ${SCENES[i].id}→${SCENES[i + 1].id}`);
  }
  const editT = editElapsed; // capture seconds → edit seconds
  const totalEdit = editT(marks.captureEnd);
  log(`   cuts: ${T.cuts.map((c) => `${fmt(c.end - c.start, 1)}s→${fmt(c.target, 1)}s`).join(", ") || "none"}`);

  // frame list with per-frame edit-time durations
  const listPath = path.join(TMP, "frames.ffconcat");
  const lines = ["ffconcat version 1.0"];
  let lastFile = frames[0].file;
  for (let i = 0; i < frames.length; i++) {
    const start = editT(Math.max(frames[i].ts, T.T0));
    const end = i + 1 < frames.length ? editT(Math.max(frames[i + 1].ts, T.T0)) : totalEdit;
    const dur = Math.max(0.001, end - start);
    lines.push(`file '${frames[i].file.replace(/'/g, "'\\''")}'`, `duration ${dur.toFixed(4)}`);
    lastFile = frames[i].file;
  }
  lines.push(`file '${lastFile.replace(/'/g, "'\\''")}'`);
  fs.writeFileSync(listPath, lines.join("\n") + "\n");

  // scene + narration-line cues on the edit timeline
  const editScenes = {};
  const cues = [];
  for (const sc of SCENES) {
    const start = editT(marks.scenes[sc.id]);
    const end = editT(marks.scenesEnd[sc.id]);
    editScenes[sc.id] = { start, end, voAt: start + sc.lead };
    sc.lines.forEach((ln, j) => {
      const voAt = start + sc.lead + lineOffsets[sc.id][j];
      const dur = lineDur[sc.id][j];
      const nextAt = j + 1 < sc.lines.length ? start + sc.lead + lineOffsets[sc.id][j + 1] : voAt + dur + 0.3;
      const capStart = Math.max(0, voAt - 0.06);
      const capEnd = Math.max(capStart + 0.4, Math.min(end - 0.04, nextAt - 0.05, voAt + dur + 0.22));
      cues.push({ key: `${sc.id}-${j}`, scene: sc.id, idx: j, text: ln.cap, voAt, dur, capStart, capEnd });
    });
    log(`   ${sc.id.padEnd(16)} ${srtTime(start)} → ${srtTime(end)}  (${sc.lines.length} lines, voice ${fmt(editScenes[sc.id].voAt, 2)} + ${fmt(voDur[sc.id], 2)}s)`);
  }
  log(`   total edit duration ${fmt(totalEdit, 2)}s, ${cues.length} caption cues`);

  // captions → transparent PNGs via headless Chrome
  const renderCaption = (cue, idx) =>
    new Promise((res, rej) => {
      const out = path.join(CAP_DIR, `cap-${String(idx).padStart(2, "0")}.png`);
      const url = `file://${path.join(DEMO_DIR, "caption.html")}?t=${encodeURIComponent(cue.text)}`;
      const p = spawn(
        CHROME,
        [
          "--headless=new",
          "--disable-gpu",
          "--hide-scrollbars",
          "--no-first-run",
          "--default-background-color=00000000",
          `--window-size=${W},${H}`,
          "--virtual-time-budget=5000",
          `--screenshot=${out}`,
          url,
        ],
        { stdio: "ignore" },
      );
      p.on("exit", (code) => {
        if (code === 0 && fs.existsSync(out) && fs.statSync(out).size > 3000) res(out);
        else rej(new Error(`caption render failed for ${cue.key} (exit ${code})`));
      });
      p.on("error", rej);
    });
  const capFiles = [];
  for (let i = 0; i < cues.length; i += 3) {
    const batch = cues.slice(i, i + 3);
    const outs = await Promise.all(batch.map((cue, j) => renderCaption(cue, i + j)));
    capFiles.push(...outs);
  }
  log(`   rendered ${capFiles.length} caption overlays`);

  // narration mix on the edit timeline (one delayed input per line)
  const mixPath = path.join(TMP, "mix.wav");
  const mixInputs = [];
  const mixFilter = [];
  cues.forEach((cue, i) => {
    mixInputs.push("-i", path.join(VO_DIR, `${cue.key}.wav`));
    const delayMs = Math.round(cue.voAt * 1000);
    mixFilter.push(`[${i}:a]adelay=${delayMs}|${delayMs}[a${i}]`);
  });
  const durStr = fmt(totalEdit, 3);
  const fadeOutAt = fmt(Math.max(0, totalEdit - 0.9), 3);
  const mixLabels = cues.map((_, i) => `[a${i}]`).join("");
  const mixGraph =
    mixFilter.join(";") +
    `;${mixLabels}amix=inputs=${cues.length}:normalize=0:duration=longest,apad=whole_dur=${durStr},atrim=0:${durStr},afade=t=in:st=0:d=0.35,afade=t=out:st=${fadeOutAt}:d=0.9[aout]`;
  run(
    "ffmpeg",
    ["-y", "-v", "error", ...mixInputs, "-filter_complex", mixGraph, "-map", "[aout]", "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le", mixPath],
    { timeout: 120000 },
  );

  /* ---------- 4. Encode ---------- */
  log("\n4/5 encode — H.264 + AAC");
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const srtPath = OUT.replace(/\.mp4$/i, ".srt");
  fs.writeFileSync(
    srtPath,
    cues.map((cue, i) => `${i + 1}\n${srtTime(cue.capStart)} --> ${srtTime(cue.capEnd)}\n${cue.text}\n`).join("\n"),
  );

  const inArgs = ["-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", listPath, "-i", mixPath];
  for (const f of capFiles) inArgs.push("-i", f);
  inArgs.push("-i", srtPath);
  const srtIdx = 2 + capFiles.length;

  const vf = ["[0:v]fps=30,format=yuv420p[v0]"];
  cues.forEach((cue, i) => {
    vf.push(`[v${i}][${2 + i}:v]overlay=0:0:enable='between(t,${fmt(cue.capStart, 3)},${fmt(cue.capEnd, 3)})'[v${i + 1}]`);
  });
  const lastLabel = `v${cues.length}`;
  vf.push(
    `[${lastLabel}]fade=t=in:st=0:d=0.5:color=0xF4ECDC,fade=t=out:st=${fmt(Math.max(0, totalEdit - 0.85), 3)}:d=0.85:color=0xF4ECDC,format=yuv420p[vout]`,
  );

  run(
    "ffmpeg",
    [
      ...inArgs,
      "-filter_complex",
      vf.join(";"),
      "-map",
      "[vout]",
      "-map",
      "1:a:0",
      "-map",
      `${srtIdx}:s:0`,
      "-c:v",
      "libx264",
      "-preset",
      "slow",
      "-crf",
      String(CRF),
      "-profile:v",
      "high",
      "-level",
      "4.0",
      "-pix_fmt",
      "yuv420p",
      "-r",
      String(FPS),
      "-g",
      String(FPS * 2),
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      "-ar",
      "48000",
      "-c:s",
      "mov_text",
      "-metadata:s:s:0",
      "language=eng",
      "-metadata",
      "title=AWAAZ — the screenshot is a claim, the soundbox is the truth (demo)",
      "-metadata",
      "comment=Footage captured from https://awaaz-umber.vercel.app; narration synthesized with macOS say; built for LARPATHON 2026.",
      "-movflags",
      "+faststart",
      "-t",
      durStr,
      OUT,
    ],
    { timeout: 600000 },
  );

  /* ---------- 5. Verify + poster + preview frames ---------- */
  log("\n5/5 verify");
  const info = JSON.parse(
    run("ffprobe", ["-v", "error", "-show_entries", "format=duration,size,bit_rate:stream=index,codec_type,codec_name,width,height,r_frame_rate,sample_rate,channels", "-of", "json", OUT]),
  );
  const dur = parseFloat(info.format.duration);
  const v = info.streams.find((s) => s.codec_type === "video");
  const a = info.streams.find((s) => s.codec_type === "audio");
  const s = info.streams.find((st) => st.codec_type === "subtitle");
  const sizeMb = fs.statSync(OUT).size / (1024 * 1024);
  if (!v || !a) throw new Error("encoded file is missing a video or audio stream");
  if (dur < 60 || dur > 90) log(`   WARNING: duration ${fmt(dur, 2)}s is outside the 60–90s target`);
  log(`   ${path.relative(ROOT, OUT)} — ${fmt(dur, 2)}s · ${v.width}×${v.height} · ${v.codec_name} ${v.r_frame_rate} · ${a.codec_name} ${a.sample_rate}Hz ${a.channels}ch · ${fmt(sizeMb, 2)} MB${s ? " · soft subtitles " + s.codec_name : ""}`);

  // poster: the 3D cold-open title card when captured (the strongest still), else home
  const introE = editScenes.intro;
  const defaultPosterAt = introE
    ? introE.start + Math.min(7.0, Math.max(1, introE.end - introE.start - 1.2))
    : editScenes.home.start + 2.2;
  const posterAt = parseFloat(arg("--poster-at", String(defaultPosterAt)));
  const posterPath = OUT.replace(/\.mp4$/i, "-poster.jpg");
  run("ffmpeg", ["-y", "-v", "error", "-ss", fmt(Math.min(posterAt, dur - 1), 2), "-i", OUT, "-frames:v", "1", "-q:v", "2", posterPath]);
  log(`   poster → ${path.relative(ROOT, posterPath)} (t=${fmt(Math.min(posterAt, dur - 1), 1)}s)`);

  // preview frames at useful moments, if asked
  const prevDir = arg("--preview-dir", "");
  if (prevDir) {
    fs.mkdirSync(prevDir, { recursive: true });
    for (const sc of SCENES) {
      const e = editScenes[sc.id];
      // two moments per scene: mid-voice and near the end
      for (const [tag, t] of [
        ["a", e.start + Math.min(3.6, (e.end - e.start) * 0.45)],
        ["b", e.start + Math.max(e.end - e.start - 1.6, 0.6)],
      ]) {
        const at = Math.min(dur - 0.4, Math.max(0.2, t));
        run("ffmpeg", ["-y", "-v", "error", "-ss", fmt(at, 2), "-i", OUT, "-frames:v", "1", "-q:v", "2", path.join(prevDir, `preview-${sc.id}-${tag}.jpg`)]);
      }
    }
    log(`   preview frames → ${prevDir}`);
  }

  // summary json
  const summary = {
    at: new Date().toISOString(),
    base: BASE,
    out: path.relative(ROOT, OUT),
    durationSeconds: +dur.toFixed(2),
    width: v.width,
    height: v.height,
    fps: v.r_frame_rate,
    videoCodec: v.codec_name,
    audioCodec: a.codec_name,
    sizeBytes: fs.statSync(OUT).size,
    voice: VOICE,
    narrationSeconds: +voTotal.toFixed(2),
    captionCues: cues.length,
    cuts: T.cuts.map((c) => ({ fromRealSeconds: +(c.end - c.start).toFixed(2), toEditSeconds: c.target, realStart: +(c.start - T.T0).toFixed(2) })),
    scenes: Object.fromEntries(SCENES.map((sc) => [sc.id, { start: +editScenes[sc.id].start.toFixed(2), end: +editScenes[sc.id].end.toFixed(2) }])),
    checks: marks.extra,
    pageErrors,
  };
  fs.writeFileSync(path.join(OUT_DIR, "awaaz-demo.json"), JSON.stringify(summary, null, 2) + "\n");

  log("\nDONE.");
  if (marks.extra.ai && !marks.extra.ai.isGemini) {
    log("NOTE: the in-game Ask AI hint fell back to the offline rule check in this capture. Re-run to try to capture a live Gemini hint.");
  }
  if (!KEEP) fs.rmSync(TMP, { recursive: true, force: true });
  else log(`temp kept: ${TMP}`);
}

try {
  await main();
} catch (e) {
  console.error("\nDEMO BUILD FAILED:", e.message);
  process.exitCode = 1;
} finally {
  try { if (!cdpClosed && ws) ws.close(); } catch {}
  try { if (chrome) chrome.kill("SIGKILL"); } catch {}
  if (process.exitCode) console.error("temp kept for debugging:", TMP);
}

// AWAAZ end-to-end check: drives the live site in headless Chrome over the DevTools protocol.
// No dependencies — uses Node's built-in fetch + WebSocket (Node >= 22).
//
//   node scripts/e2e.mjs [baseUrl]
//
// What it verifies:
//   first visit 3D cold open (plays, title card, Esc skips) → home (desktop + 390px mobile, no horizontal overflow; no intro replay) →
//   Proof Checker tab → "Perfect fake" sample → verdict + Gemini badge → "Prompt injection" is NOT fooled →
//   "Genuine" sample → GREEN verdict → back to the stall → start shift → Ask AI second opinion →
//   decision opens the matching 3D outcome cutscene over paused feedback (Skip returns to 2D feedback) →
//   play all 30 customers → debrief mentions the AI hint → zero console errors.
// Screenshots are written to docs/screenshots/.

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SHOTS = path.join(ROOT, "docs", "screenshots");
const BASE = (process.argv[2] || "https://awaaz-umber.vercel.app").replace(/\/$/, "");
const CHROME = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = 9333;

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitJson(url, tries = 60) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url);
      if (r.ok) return await r.json();
    } catch {}
    await sleep(150);
  }
  throw new Error("Chrome did not start: " + url);
}

const userDir = fs.mkdtempSync(path.join(os.tmpdir(), "awaaz-e2e-"));
const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    "--disable-gpu",
    "--enable-unsafe-swiftshader", // software WebGL so the optional 3D cutscenes really render in headless
    "--no-first-run",
    "--no-default-browser-check",
    "--hide-scrollbars",
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${userDir}`,
    "--window-size=1280,900",
    "about:blank",
  ],
  { stdio: "ignore" },
);

let ws;
let exitCode = 0;
try {
  await waitJson(`http://127.0.0.1:${PORT}/json/version`);
  const tab = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: "PUT" })).json();
  ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });

  let seq = 0;
  const pending = new Map();
  const problems = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) rej(new Error(msg.error.message));
      else res(msg.result);
      return;
    }
    if (msg.method === "Runtime.exceptionThrown") {
      const d = msg.params.exceptionDetails;
      problems.push("exception: " + (d.exception?.description || d.text || "unknown").split("\n")[0]);
    }
    if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
      problems.push("console.error: " + (msg.params.args || []).map((a) => a.value || a.description || "").join(" ").slice(0, 200));
    }
    if (msg.method === "Log.entryAdded" && msg.params.entry.level === "error") {
      const t = msg.params.entry.text || "";
      if (!/favicon/.test(t)) problems.push("log: " + t.slice(0, 200));
    }
  };
  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const id = ++seq;
      pending.set(id, { res, rej });
      ws.send(JSON.stringify({ id, method, params }));
    });

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Log.enable");

  async function js(expression) {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error("page JS error: " + (r.exceptionDetails.exception?.description || r.exceptionDetails.text).slice(0, 300));
    return r.result.value;
  }
  async function waitFor(expression, timeoutMs, label) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      try {
        if (await js(`Boolean(${expression})`)) return true;
      } catch {}
      await sleep(120);
    }
    throw new Error(`timeout waiting for ${label || expression}`);
  }
  async function viewport(width, height, mobile = false) {
    await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
  }
  async function goto(url) {
    const u = new URL(url);
    u.searchParams.set("e2e", String(Date.now()));
    await send("Page.navigate", { url: u.toString() });
    await waitFor(`document.readyState === "complete" && document.querySelector("#app") && document.querySelector("#app").children.length > 0`, 15000, "page load " + url);
    await sleep(250);
  }
  async function shot(name) {
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    fs.mkdirSync(SHOTS, { recursive: true });
    fs.writeFileSync(path.join(SHOTS, name), Buffer.from(data, "base64"));
  }
  const text = (sel) => js(`(document.querySelector(${JSON.stringify(sel)})?.innerText || "").trim()`);
  async function key(k, code, vk) {
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  }

  /* ---------- 1. Home desktop + optional 3D cold open ---------- */
  await viewport(1280, 900, false);
  await goto(BASE + "/");
  check("optional 3D layer is bundled and WebGL is available in this browser", await js(`Boolean(window.__awaaz3d && window.__awaaz3d.supported())`));
  let sawIntro = false;
  try {
    await waitFor(`document.querySelector("#cine.on")`, 15000, "3D intro overlay");
    sawIntro = true;
  } catch {}
  check("first visit in a session: 3D chai-stall cold open plays over home", sawIntro);
  if (sawIntro) {
    const intro = await js(`({ kind: document.querySelector("#cine").dataset.kind, label: document.querySelector("#cine").getAttribute("aria-label") || "", skip: (document.querySelector("#cineSkip")?.innerText || "").replace(/\\s+/g, " ").trim(), inert: document.querySelector("#app").inert === true, canvasW: document.querySelector(".cine-canvas")?.width || 0, canvasH: document.querySelector(".cine-canvas")?.height || 0 })`);
    check("intro is a labelled, skippable 3D canvas over an inert page", intro.kind === "intro" && /chai|sip|scan/i.test(intro.label) && /Skip intro/i.test(intro.skip) && intro.inert && intro.canvasW > 100 && intro.canvasH > 100, JSON.stringify(intro).slice(0, 200));
    await waitFor(`(document.querySelector("#cineCaption")?.textContent || "").length > 5`, 6000, "intro caption");
    await sleep(850);
    await shot("00-intro-3d.png");
    const sawTitle = await waitFor(`document.querySelector(".cine-title")?.classList.contains("on")`, 12000, "intro title card").then(() => true).catch(() => false);
    if (sawTitle) {
      await sleep(480);
      await shot("00-intro-title-3d.png");
    }
    check("intro runs to the 'Awaaz aayi? Phir chai.' title card", sawTitle && (await js(`document.querySelector("#cine")?.classList.contains("titled") === true`)));
    await key("Escape", "Escape", 27);
    await waitFor(`!document.querySelector("#cine") && !window.__awaaz3d.isActive()`, 5000, "intro skipped");
    check("Esc skips the intro and restores home with 3D controls (replay + toggle)", await js(`!document.querySelector("#cine") && !document.body.classList.contains("cine-on") && !document.querySelector("#app").inert && document.querySelector("#cinePref")?.checked === true && Boolean(document.querySelector("#introReplayBtn")) && !document.querySelector("#introReplayBtn").hidden`));
  }
  const title = await js("document.title");
  check("home loads logged-out over the public internet", /AWAAZ/.test(title), title);
  check("home has start button, two mode tabs and 7-pattern proof line", await js(`Boolean(document.querySelector("#startBtn") && document.querySelectorAll(".tabs .tab").length === 2 && /7 scam patterns/.test(document.body.innerText))`));
  await sleep(200);
  await shot("01-home-desktop.png");

  /* ---------- 2. Home mobile 390px ---------- */
  await viewport(390, 844, true);
  await goto(BASE + "/");
  await sleep(500);
  check("cold open stays once-per-session: mobile home loads without the overlay", await js(`!document.querySelector("#cine") && !window.__awaaz3d.isActive()`));
  const overflow = await js(`document.documentElement.scrollWidth - window.innerWidth`);
  check("home at 390px has no horizontal overflow", overflow <= 1, `overflow=${overflow}px`);
  await shot("02-home-mobile.png");

  /* ---------- 2b. The same 3D cold open at 390px (fresh session) ---------- */
  await js(`sessionStorage.removeItem("awaaz3d.introSeen")`);
  await goto(BASE + "/");
  let sawMobileIntro = false;
  try {
    await waitFor(`document.querySelector("#cine.on")`, 15000, "mobile 3D intro");
    sawMobileIntro = true;
  } catch {}
  check("fresh session at 390px: 3D intro plays on a phone-sized viewport", sawMobileIntro);
  if (sawMobileIntro) {
    await waitFor(`(document.querySelector("#cineCaption")?.textContent || "").length > 5`, 6000, "mobile intro caption");
    await sleep(950);
    const mob = await js(`(() => { const r = document.querySelector("#cine").getBoundingClientRect(); const s = document.querySelector("#cineSkip").getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), vw: innerWidth, vh: innerHeight, skipInside: s.left >= 0 && s.right <= innerWidth && s.top >= 0 && s.bottom <= innerHeight }; })()`);
    check("3D intro at 390px fills the viewport with an on-screen Skip button", mob.w === mob.vw && mob.h === mob.vh && mob.skipInside, JSON.stringify(mob));
    await shot("13-intro-mobile-3d.png");
    await js(`document.querySelector("#cineSkip").click()`);
    await waitFor(`!document.querySelector("#cine") && !window.__awaaz3d.isActive()`, 5000, "mobile intro skipped");
  }

  /* ---------- 3. Proof Checker tab ---------- */
  await viewport(1280, 1000, false);
  await js(`document.querySelector('a.tab[href="#checker"]').click()`);
  await waitFor(`document.querySelector("#chkGo") && document.querySelector("#chkResult")`, 8000, "checker screen");
  check("Proof Checker tab opens (#checker) with input panel + empty-state pipeline", await js(`location.hash === "#checker" && /how a verdict is made/i.test(document.querySelector("#chkResult").innerText)`));
  await shot("03-checker-empty.png");

  /* ---------- 4. Perfect fake sample ---------- */
  let t0 = Date.now();
  await js(`document.querySelector('[data-sample="fake"]').click()`);
  await waitFor(`document.querySelector(".verdict-card")`, 25000, "fake verdict");
  const fake = { badge: await text(".v-badge"), headline: await text(".v-headline"), engine: await text(".v-meta"), ms: Date.now() - t0 };
  check("sample 'Perfect fake' → Not credited", /Not credited/i.test(fake.badge), `${fake.badge} · ${fake.headline}`);
  check("verdict came from Gemini + rule guardrail (or honest labelled fallback)", /Gemini/.test(fake.engine) || /Rule guardrail|Rule fallback/.test(fake.engine), fake.engine.replace(/\s+/g, " ").slice(0, 110) + ` · ${fake.ms}ms`);
  check("verdict card shows safe actions + extracted fields", (await js(`document.querySelectorAll(".v-actions li").length >= 2 && document.querySelectorAll(".v-fields div").length === 8`)));
  await sleep(320);
  await shot("04-checker-fake.png");

  /* ---------- 5. Prompt injection is NOT fooled ---------- */
  const before = await text(".verdict-card");
  await js(`document.querySelector('[data-sample="inject"]').click()`);
  await waitFor(`document.querySelector(".verdict-card") && document.querySelector(".verdict-card").innerText !== ${JSON.stringify(before)}`, 25000, "injection verdict");
  const injBadge = await text(".v-badge");
  const injHead = await text(".v-headline");
  check("prompt-injection receipt is NOT accepted (verdict not Genuine)", !/Genuine/i.test(injBadge) && /Not credited|Not enough proof/i.test(injBadge), `${injBadge} · ${injHead}`);

  /* ---------- 6. Genuine sample → green ---------- */
  const before2 = await text(".verdict-card");
  await js(`document.querySelector('[data-sample="genuine"]').click()`);
  await waitFor(`document.querySelector(".verdict-card.good") && document.querySelector(".verdict-card").innerText !== ${JSON.stringify(before2)}`, 25000, "genuine verdict");
  const genBadge = await text(".v-badge");
  check("sample 'Genuine' → Genuine payment (green card)", /Genuine payment/i.test(genBadge), genBadge);
  await sleep(320);
  await shot("05-checker-genuine.png");

  /* ---------- 6b. A slower first check must never overwrite a newer one ---------- */
  await js(`document.querySelector('[data-sample="fake"]').click()`);
  await js(`document.querySelector('[data-sample="genuine"]').click()`);
  await waitFor(`document.querySelector(".verdict-card.good")`, 25000, "superseded checker result");
  await sleep(400);
  check("rapid sample taps: the newest check wins (stale response dropped)", /Genuine payment/i.test(await text(".v-badge")), await text(".v-badge"));

  /* ---------- 7. Mobile checker overflow ---------- */
  await viewport(390, 844, true);
  await goto(BASE + "/#checker");
  await waitFor(`document.querySelector("#chkGo")`, 8000, "mobile checker");
  await js(`document.querySelector('[data-sample="collect"]').click()`);
  await waitFor(`document.querySelector(".verdict-card")`, 25000, "mobile collect verdict");
  await sleep(450);
  const mOver = await js(`document.documentElement.scrollWidth - window.innerWidth`);
  check("checker + verdict at 390px has no horizontal overflow", mOver <= 1, `overflow=${mOver}px · ${await text(".v-badge")}`);
  check("mobile sample tap scrolls the verdict into view", await js(`document.querySelector(".verdict-card").getBoundingClientRect().top < window.innerHeight`));
  await shot("06-checker-mobile.png");

  /* ---------- 7b. The game itself at 390px ---------- */
  await goto(BASE + "/#play");
  await js(`document.querySelector("#startBtn").click()`);
  await waitFor(`document.querySelector("#rejectBtn") && document.querySelector("#serveBtn") && document.querySelector("#aiBtn")`, 8000, "mobile game");
  const gmOver = await js(`document.documentElement.scrollWidth - window.innerWidth`);
  check("game at 390px has no horizontal overflow and both decisions + AI hint present", gmOver <= 1, `overflow=${gmOver}px`);
  await sleep(350);
  await shot("07-game-mobile.png");

  /* ---------- 8. Back to the stall: full shift with AI hint ---------- */
  await viewport(1280, 950, false);
  await goto(BASE + "/#play");
  await js(`document.querySelector("#startBtn").click()`);
  await waitFor(`document.querySelector("#rejectBtn") && document.querySelector("#serveBtn") && document.querySelector("#aiBtn")`, 8000, "game screen");
  check("shift starts: receipt, soundbox ledger (3–5 background credits), timer and decision buttons present", await js(`document.querySelectorAll(".ledger .lr").length >= 3 && /^\\d:\\d\\d$/.test(document.querySelector("#timer").innerText.trim())`));
  await sleep(350);
  await shot("08-game.png");

  await js(`document.querySelector("#aiBtn").click()`);
  await waitFor(`/AI suggests:|Offline rule check/.test(document.querySelector("#aiSlot").innerText) && !document.querySelector("#aiBtn").disabled`, 25000, "AI second opinion");
  const aiText = (await text("#aiSlot")).replace(/\s+/g, " ");
  const used = await text("#aiBtn");
  const aiIsGemini = /Gemini|gemini/.test(aiText);
  check("in-game AI second opinion returns a suggestion (Gemini when quota allows, else labelled rule fallback)", /AI suggests:|Offline rule check/.test(aiText), aiText.slice(0, 150));
  check("AI hint counter decremented to 2 left", /2 left/.test(used), used);
  console.log(`      engine: ${aiIsGemini ? "Gemini" : "local rule fallback (quota / network)"}`);
  await sleep(250);
  await shot("09-game-ai.png");

  // Play all 30 customers: alternate decisions, advancing immediately.
  // The first decision is watched through its 3D outcome cutscene (timer paused, Skip → 2D feedback);
  // the rest skip the optional cutscene as soon as it opens so the shift stays quick.
  let played = 0;
  for (let i = 0; i < 30; i++) {
    await waitFor(`document.querySelector("#rejectBtn") && document.querySelector("#serveBtn")`, 5000, `customer ${i + 1}`);
    await js(`document.querySelector(${i % 2 ? '"#serveBtn"' : '"#rejectBtn"'}).click()`);
    await waitFor(`document.querySelector("#nextBtn")`, 5000, `feedback ${i + 1}`);
    if (i === 0) {
      let sawCut = false;
      try {
        await waitFor(`document.querySelector("#cine[data-kind]")`, 8000, "outcome cutscene");
        sawCut = true;
      } catch {}
      if (sawCut) {
        // Wait for the story's stamp beat (0.18–0.92s in) so the frame shows the jeep arrived,
        // then verify the timer stays frozen before Skip returns to the 2D feedback.
        await waitFor(`document.querySelector("#cine.on") && document.querySelector(".cine-stamp.on")`, 8000, "outcome cutscene beat");
        await sleep(220);
        const oc = await js(`({ kind: document.querySelector("#cine").dataset.kind, caption: (document.querySelector("#cineCaption")?.textContent || "").trim(), stamp: (document.querySelector(".cine-stamp")?.textContent || "").trim(), active: window.__awaaz3d.activeKind(), timer: (document.querySelector("#timer")?.innerText || "").trim() })`);
        await shot("11-cutscene-outcome-3d.png");
        await sleep(520);
        const timer2 = await js(`(document.querySelector("#timer")?.innerText || "").trim()`);
        check("first decision opens the matching 3D outcome cutscene over paused feedback", ["sip", "caught", "served_fake", "rejected_genuine"].includes(oc.kind) && oc.active === oc.kind && oc.caption.length > 6 && oc.stamp.length > 2 && oc.timer === timer2, `${JSON.stringify(oc)} · timer ${oc.timer} → ${timer2}`);
        await js(`document.querySelector("#cineSkip").click()`);
        await waitFor(`!document.querySelector("#cine") && !window.__awaaz3d.isActive()`, 5000, "outcome cutscene skipped");
        check("Skip closes the outcome cutscene and leaves the 2D feedback + Next intact", await js(`Boolean(document.querySelector("#nextBtn")) && Boolean(document.querySelector(".feedback")) && !document.querySelector("#app").inert`));
        await shot("12-game-feedback-after-cutscene.png");
      } else {
        check("first decision opens the matching 3D outcome cutscene over paused feedback", false, "overlay never appeared");
      }
    } else {
      await sleep(25);
      await js(`window.__awaaz3d && window.__awaaz3d.isActive() && window.__awaaz3d.skip()`);
      await waitFor(`!document.querySelector("#cine") && !window.__awaaz3d.isActive()`, 4000, `cutscene skipped (customer ${i + 1})`);
    }
    played++;
    await js(`document.querySelector("#nextBtn").click()`);
  }
  await waitFor(`document.querySelector(".debrief") && document.querySelector(".db-title")`, 8000, "debrief");
  const dbTitle = await text(".db-title");
  const dbSub = await text(".db-sub");
  check("all 30 customers played → debrief with rank + adaptive plan", played === 30 && /1 AI second opinion used/.test(dbSub), `“${dbTitle}” · ${dbSub.slice(0, 130)}`);
  check("debrief shows per-pattern breakdown and checklist", await js(`document.querySelectorAll(".bt").length >= 5 && document.querySelectorAll(".checklist li").length === 5`));
  await sleep(320);
  await shot("10-debrief.png");
  check("the link inside debrief points to the Proof Checker", (await js(`document.querySelector('.debrief a[href="#checker"]')?.innerText || ""`)).includes("Check a real receipt"));

  /* ---------- 9. Console clean ---------- */
  check("zero uncaught exceptions / console errors during the whole session", problems.length === 0, problems.slice(0, 3).join(" | "));
} catch (e) {
  check("e2e run completed without throwing", false, String(e.message || e).slice(0, 300));
  exitCode = 1;
} finally {
  try {
    ws && ws.close();
  } catch {}
  try {
    chrome.kill("SIGKILL");
  } catch {}
  try {
    fs.rmSync(userDir, { recursive: true, force: true });
  } catch {}
}

const failed = results.filter((r) => !r.ok);
if (failed.length) exitCode = 1;
console.log(`\n${failed.length ? "FAIL" : "PASS"}  e2e: ${results.length - failed.length}/${results.length} checks · ${BASE} · screenshots → docs/screenshots/`);
process.exit(exitCode);

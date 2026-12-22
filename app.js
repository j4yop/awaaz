import {
  STALL,
  TYPES,
  LABELS,
  BASE_WEIGHTS,
  generateShift,
  resolveDecision,
  adaptiveWeights,
} from "./engine.js";

const SHIFT_SECONDS = 90;
const STORAGE_KEY = "awaaz.weakness.v1";
const BEST_KEY = "awaaz.best.v1";
const app = document.getElementById("app");

const esc = (s) =>
  String(s).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));

function loadJSON(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    return v ?? fallback;
  } catch {
    return fallback;
  }
}
function saveJSON(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {}
}

const state = {
  screen: "home",
  shift: null,
  idx: 0,
  phase: "decide",
  remaining: SHIFT_SECONDS,
  timerId: null,
  deadline: null,
  results: [],
  last: null,
  weakness: loadJSON(STORAGE_KEY, {}),
  endReason: "done",
};

/* ---------------- sound ---------------- */
let actx = null;
function beep(kind) {
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === "suspended") actx.resume();
    const now = actx.currentTime;
    const tones =
      kind === "good" ? [[880, 0], [1318, 0.09]] : kind === "bad" ? [[196, 0], [147, 0.12]] : [[660, 0]];
    for (const [f, t] of tones) {
      const o = actx.createOscillator();
      const g = actx.createGain();
      o.type = kind === "bad" ? "sawtooth" : "sine";
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, now + t);
      g.gain.exponentialRampToValueAtTime(kind === "bad" ? 0.05 : 0.09, now + t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, now + t + 0.17);
      o.connect(g);
      g.connect(actx.destination);
      o.start(now + t);
      o.stop(now + t + 0.19);
    }
  } catch {}
}

/* ---------------- timer ---------------- */
const fmtClock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

function paintTimer() {
  const el = document.getElementById("timer");
  if (el) {
    el.textContent = fmtClock(state.remaining);
    el.classList.toggle("low", state.remaining <= 15);
  }
}
function startTimer() {
  clearTimer();
  if (state.screen !== "game" || state.phase !== "decide") return;
  if (state.remaining <= 0) {
    endShift("time");
    return;
  }
  state.deadline = Date.now() + state.remaining * 1000;
  state.timerId = setInterval(() => {
    state.remaining = Math.max(0, (state.deadline - Date.now()) / 1000);
    paintTimer();
    if (state.remaining <= 0) endShift("time");
  }, 200);
}
function pauseTimer() {
  if (state.timerId) clearInterval(state.timerId);
  state.timerId = null;
  if (state.deadline) {
    state.remaining = Math.max(0, (state.deadline - Date.now()) / 1000);
    state.deadline = null;
  }
}
function clearTimer() {
  if (state.timerId) clearInterval(state.timerId);
  state.timerId = null;
  state.deadline = null;
}

/* ---------------- shift lifecycle ---------------- */
function startShift() {
  const weights = adaptiveWeights(state.weakness, BASE_WEIGHTS);
  const seed = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
  const shift = generateShift({ seed, date: new Date(), weights });
  state.screen = "game";
  state.shift = shift;
  state.idx = 0;
  state.phase = "decide";
  state.remaining = SHIFT_SECONDS;
  state.results = [];
  state.last = null;
  clearTimer();
  render();
  startTimer();
}

function decide(decision) {
  if (state.screen !== "game" || state.phase !== "decide") return;
  pauseTimer();
  const c = state.shift.cases[state.idx];
  const res = resolveDecision(c, decision, state.shift.todayLabel);
  state.results.push({
    id: c.id,
    customer: c.customer,
    due: c.due,
    decision,
    correct: res.correct,
    outcome: res.outcome,
    amount: res.amount,
    type: res.verdict.type,
    tell: res.verdict.tell,
  });
  if (!res.correct) {
    state.weakness[res.verdict.type] = Math.min(8, (state.weakness[res.verdict.type] || 0) + 1);
    saveJSON(STORAGE_KEY, state.weakness);
  }
  state.last = { c, decision, res };
  state.phase = "feedback";
  beep(res.correct ? "good" : "bad");
  renderGame();
}

function nextCase() {
  if (state.screen !== "game" || state.phase !== "feedback") return;
  if (state.idx >= state.shift.cases.length - 1) {
    endShift("done");
    return;
  }
  state.idx += 1;
  state.phase = "decide";
  state.last = null;
  renderGame();
  startTimer();
}

function endShift(reason = "done") {
  if (state.screen !== "game") return;
  clearTimer();
  const missedTypes = new Set(state.results.filter((r) => !r.correct).map((r) => r.type));
  for (const k of Object.keys(TYPES)) {
    if (!missedTypes.has(k) && state.weakness[k] > 0) {
      state.weakness[k] = Math.max(0, state.weakness[k] - 1);
    }
  }
  saveJSON(STORAGE_KEY, state.weakness);

  state.endReason = reason;
  state.screen = "debrief";

  const answered = state.results.length;
  const correct = state.results.filter((r) => r.correct).length;
  const collected = state.results.filter((r) => r.outcome === "collected").reduce((s, r) => s + r.amount, 0);
  const lost = state.results.filter((r) => r.outcome === "lost").reduce((s, r) => s + r.amount, 0);
  const acc = answered ? Math.round((100 * correct) / answered) : 0;
  const net = collected - lost;
  if (answered >= 10) {
    const prev = loadJSON(BEST_KEY, null);
    if (!prev || acc > prev.accuracy || (acc === prev.accuracy && net > prev.net)) {
      saveJSON(BEST_KEY, { accuracy: acc, net, at: Date.now() });
    }
  }
  render();
}

/* ---------------- rendering ---------------- */
function render() {
  if (state.screen === "home") renderHome();
  else if (state.screen === "game") renderGame();
  else renderDebrief();
}

function receiptHTML(c) {
  const r = c.receipt;
  if (r.kind === "collect") {
    return `<div class="phone">
      <div class="receipt collect">
        <div class="r-top"><span class="upi">UPI</span><span class="req-badge">REQUEST</span></div>
        <div class="r-title">Collect Request</div>
        <div class="r-amount">₹${r.amount}</div>
        <div class="r-note"><b>${esc(r.payeeName)}</b> ${esc(r.note)}</div>
        <div class="r-row"><span>UPI Ref</span><b class="ref mono">${r.ref}</b></div>
        <div class="r-row"><span>Date</span><b>${esc(r.dateLabel)}</b></div>
        <div class="r-row"><span>Time</span><b>${r.time}</b></div>
      </div>
      <div class="phone-cap">Customer's phone screen</div>
    </div>`;
  }
  return `<div class="phone">
    <div class="receipt">
      <div class="r-top"><span class="upi">UPI</span><span class="tick" aria-hidden="true">✓</span></div>
      <div class="r-title">${esc(r.title)}</div>
      <div class="r-amount">₹${r.amount}</div>
      <div class="r-row"><span>Paid to</span><b>${esc(r.payeeName)}</b></div>
      <div class="r-row"><span>UPI ID</span><b class="mono">${esc(r.payeeUpi)}</b></div>
      <div class="r-row"><span>UPI Ref</span><b class="ref mono">${r.ref}</b></div>
      <div class="r-row"><span>Date</span><b>${esc(r.dateLabel)}</b></div>
      <div class="r-row"><span>Time</span><b>${r.time}</b></div>
    </div>
    <div class="phone-cap">Customer's phone screen</div>
  </div>`;
}

function renderHome() {
  const weakTypes = Object.entries(state.weakness)
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);
  const adaptiveNote = weakTypes.length
    ? `<div class="adaptive">🎯 Adaptive next shift: extra weight on <b>${weakTypes
        .map(([k]) => esc(LABELS[k] || k))
        .join(", ")}</b> — that's where you slipped.</div>`
    : "";
  const best = loadJSON(BEST_KEY, null);
  const bestNote = best ? `<div class="best">Personal best so far: <b>${best.accuracy}%</b> accuracy · net ₹${best.net}</div>` : "";

  app.innerHTML = `
  <div class="home">
    <div class="home-top"><span>LARPATHON 2026 · 2D BROWSER GAME</span><span>CHAI · UPI · SOUNDBOX</span></div>
    <div class="hero">
      <h1 class="wordmark">AWAAZ<span class="bars" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span></h1>
      <p class="tagline">Awaaz aayi? <em>Phir chai.</em></p>
      <p class="lede">The screenshot is a claim. The soundbox is the truth. Run a chai stall through the 9 AM rush — customers flash “Payment Successful” screens, but some are fake. Check the soundbox ledger before you serve.</p>
      <div class="cta-row">
        <button class="btn-start" id="startBtn" type="button">Start the shift <span aria-hidden="true">→</span></button>
        <div class="cta-sub">30 customers · 3 waves · 90 seconds · every shift generated fresh</div>
      </div>
      ${adaptiveNote}
      <div class="how">
        <div class="how-card"><div class="how-n">01</div><h3>Read the screen</h3><p>Amount due, UPI ref, payee, date. A green tick on a phone is not proof.</p></div>
        <div class="how-card"><div class="how-n">02</div><h3>Check the soundbox</h3><p>Match the ref, the rupee amount and the status in today's credits ledger.</p></div>
        <div class="how-card"><div class="how-n">03</div><h3>Decide, fast</h3><p><b>Serve chai</b> only if the credit is real. Otherwise <b>Not received</b>. 90 seconds on the clock.</p></div>
      </div>
      <div class="proof">7 scam patterns · 10,020 generated cases verified against the rule engine · 100% verdict accuracy</div>
      ${bestNote}
      <div class="home-foot">Your best weapon is the beep, not the screenshot.</div>
    </div>
  </div>`;
  document.getElementById("startBtn").addEventListener("click", () => {
    beep("tick");
    startShift();
  });
}

function renderGame() {
  const { shift, idx, phase, remaining } = state;
  const c = shift.cases[idx];
  const total = shift.cases.length;
  const revealed = phase === "feedback";

  const ledgerRows = [...c.ledger]
    .reverse()
    .map((e) => {
      const match = revealed && e.ref === c.receipt.ref;
      return `<div class="lr ${e.status === "PENDING" ? "pending" : ""} ${match ? "ref-match" : ""}">
        <div class="lr-l"><span class="lr-amt">₹${e.amount}</span><span class="lr-payer">${esc(e.payer)}</span></div>
        <div class="lr-r"><span class="lr-ref mono">${e.ref}</span><span class="lr-time">${e.time}</span></div>
        <span class="lr-status">${e.status}</span>
      </div>`;
    })
    .join("");

  let actionHTML;
  if (phase === "decide") {
    actionHTML = `
      <button class="btn btn-reject" id="rejectBtn" type="button">✋ Not received <kbd>1</kbd></button>
      <button class="btn btn-serve" id="serveBtn" type="button">☕ Serve chai <kbd>2</kbd></button>`;
  } else {
    const { res } = state.last;
    const v = res.verdict;
    const good = res.correct;
    const pill =
      res.outcome === "collected"
        ? `+₹${res.amount} collected`
        : res.outcome === "saved"
          ? `₹${res.amount} saved`
          : res.outcome === "lost"
            ? `−₹${res.amount} lost`
            : `−₹${res.amount} missed sale`;
    const headline = good
      ? v.honest
        ? "Right — that payment was real"
        : "Right — fake caught"
      : v.honest
        ? "Wrong — that payment was real"
        : "Wrong — you served a fake";
    const done = idx >= total - 1;
    actionHTML = `<div class="feedback ${good ? "good" : "bad"}" role="status" aria-live="polite">
      <div class="fb-top">
        <span class="fb-verdict">${good ? "✅" : "❌"} ${headline}</span>
        <span class="fb-pill">${pill}</span>
      </div>
      <p class="fb-tell"><b>${esc(LABELS[v.type] || v.type)}:</b> ${esc(v.tell)}</p>
      <div class="fb-actions"><button class="btn-next" id="nextBtn" type="button">${done ? "See debrief →" : "Next customer →"} <kbd>↵</kbd></button></div>
    </div>`;
  }

  const initials = c.customer.slice(0, 1).toUpperCase();
  const orderText = c.order.map((it) => `${it.qty}× ${it.n}`).join(" + ");

  app.innerHTML = `
  <div class="gamewrap">
    <div class="topbar">
      <div class="brand">AWAAZ <small>Awaaz aayi? Phir chai.</small></div>
      <div class="hud">
        <span class="chip">Wave ${c.wave}/3</span>
        <span class="chip">Customer ${idx + 1}/${total}</span>
        <span class="chip timer ${remaining <= 15 ? "low" : ""}" id="timer" aria-label="Time remaining">${fmtClock(remaining)}</span>
      </div>
    </div>
    <div class="gamegrid">
      <section class="card" aria-label="Customer and payment screen">
        <div class="cust">
          <div class="avatar" aria-hidden="true">${esc(initials)}</div>
          <div>
            <div class="cust-name">${esc(c.customer)}</div>
            <div class="cust-order">${esc(orderText)}</div>
          </div>
          <div class="due"><span>Amount due</span><b>₹${c.due}</b></div>
        </div>
        <div class="stall-id"><span>Your stall's UPI</span><b>${esc(STALL.name)} · ${esc(STALL.upi)}</b></div>
        ${receiptHTML(c)}
      </section>
      <aside class="soundbox" aria-label="Soundbox ledger — today's credits">
        <div class="sb-head"><span class="led" aria-hidden="true"></span> Soundbox <span class="sb-sub">today's credits · ${c.ledger.length} entries</span></div>
        <div class="ledger">${ledgerRows}</div>
      </aside>
    </div>
    <div class="actionbar">${actionHTML}</div>
  </div>`;

  if (phase === "decide") {
    document.getElementById("rejectBtn").addEventListener("click", () => decide("reject"));
    document.getElementById("serveBtn").addEventListener("click", () => decide("serve"));
  } else {
    document.getElementById("nextBtn").addEventListener("click", nextCase);
  }
}

function renderDebrief() {
  const R = state.results;
  const total = state.shift.cases.length;
  const answered = R.length;
  const correct = R.filter((r) => r.correct).length;
  const acc = answered ? Math.round((100 * correct) / answered) : 0;
  const sumOutcome = (o) => R.filter((r) => r.outcome === o).reduce((s, r) => s + r.amount, 0);
  const collected = sumOutcome("collected");
  const saved = sumOutcome("saved");
  const lost = sumOutcome("lost");
  const missedSale = sumOutcome("missed_sale");
  const net = collected - lost;
  const rank =
    answered < 10
      ? "Too slow — chai got cold"
      : acc >= 95
        ? "Soundbox Sensei"
        : acc >= 85
          ? "Sharp Chaiwala"
          : acc >= 70
            ? "Getting there"
            : "Scam magnet";

  const byType = {};
  for (const r of R) {
    const t = (byType[r.type] ||= { total: 0, ok: 0 });
    t.total++;
    if (r.correct) t.ok++;
  }
  const breakdown = Object.entries(byType)
    .sort((a, b) => b[1].total - a[1].total)
    .map(([k, v]) => {
      const pct = Math.round((100 * v.ok) / v.total);
      return `<div class="bt"><span>${esc(LABELS[k] || k)} <small>· ${v.ok}/${v.total} caught</small></span><b>${pct}%</b><div class="bt-bar ${pct < 70 ? "low" : ""}"><i style="width:${pct}%"></i></div></div>`;
    })
    .join("");

  const mistakes = R.filter((r) => !r.correct);
  const mistakeHTML = mistakes.length
    ? mistakes
        .map(
          (r) => `<div class="miss"><div class="miss-ico" aria-hidden="true">✕</div><div><b>${esc(r.customer)} · ${esc(LABELS[r.type])} — ${
            r.outcome === "lost" ? `served a fake, lost ₹${r.amount}` : `rejected a real payment, missed ₹${r.amount}`
          }</b><p>${esc(r.tell)}</p></div></div>`,
        )
        .join("")
    : `<div class="miss"><div class="miss-ico" style="background:var(--green-soft);color:var(--green)" aria-hidden="true">✓</div><div><b>Clean shift. No mistakes.</b><p>Every customer was checked against the soundbox. The beep never lies.</p></div></div>`;

  const weakNext = Object.entries(state.weakness)
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);
  const drill = weakNext.length ? weakNext.map(([k]) => LABELS[k] || k).join(", ") : "a fresh mix of all 7 patterns";
  const unanswered = total - answered;

  app.innerHTML = `
  <div class="debrief">
    <div class="topbar">
      <div class="brand">AWAAZ <small>Shift debrief</small></div>
      <div class="hud">
        <span class="chip">${state.endReason === "time" ? "⏱ Time up" : "Shift complete"}</span>
        <span class="chip">${answered}/${total} answered</span>
      </div>
    </div>
    <div class="db-head">
      <div>
        <div class="db-kicker">The soundbox verdict</div>
        <h1 class="db-title">${esc(rank)}</h1>
        <p class="db-sub">${correct} of ${answered} decisions right${missedSale ? ` · missed real sales worth ₹${missedSale}` : ""}${unanswered ? ` · ${unanswered} customers walked away when time ran out` : ""}.</p>
      </div>
      <div class="db-score"><b>${acc}%</b><span>accuracy</span></div>
    </div>
    <div class="stats">
      <div class="stat pos"><span>Collected</span><b>₹${collected}</b></div>
      <div class="stat pos"><span>Saved from fakes</span><b>₹${saved}</b></div>
      <div class="stat neg"><span>Lost to fakes</span><b>−₹${lost}</b></div>
      <div class="stat"><span>Net till</span><b>₹${net}</b></div>
    </div>
    <div class="db-grid">
      <div>
        <div class="panel"><h3>How you read the soundbox</h3>${breakdown || `<p class="db-sub">No customers answered before the clock ran out.</p>`}</div>
        <div class="panel" style="margin-top:14px"><h3>What slipped through</h3>${mistakeHTML}</div>
      </div>
      <div>
        <div class="panel">
          <h3>The 5-second real-counter checklist</h3>
          <ul class="checklist">
            <li><b>Beep first.</b> The soundbox credit is the only proof. A screenshot is a claim.</li>
            <li><b>Match the UPI ref</b> — not just the amount and the name.</li>
            <li><b>Check the date.</b> A “yesterday” screenshot replayed today is not today's money.</li>
            <li><b>Pending is not paid.</b> “Collect request” means you are being asked to pay.</li>
            <li><b>Check the payee UPI ID</b> against the one printed at your stall.</li>
          </ul>
        </div>
        <div class="panel" style="margin-top:14px">
          <h3>Next shift adapts to you</h3>
          <p class="db-sub">The generator will drill <b>${esc(drill)}</b> more heavily. Missed patterns stay harder until you catch them.</p>
        </div>
      </div>
    </div>
    <div class="db-actions">
      <button class="btn btn-serve" id="againBtn" type="button">Play next shift →</button>
      <button class="btn btn-ghost" id="shareBtn" type="button">Share result</button>
      <button class="btn btn-ghost" id="homeBtn" type="button">Home</button>
    </div>
  </div>`;

  document.getElementById("againBtn").addEventListener("click", startShift);
  document.getElementById("homeBtn").addEventListener("click", () => {
    state.screen = "home";
    render();
  });
  document.getElementById("shareBtn").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    const text = `AWAAZ — Awaaz aayi? I got ${correct}/${answered} (${acc}%) on the chai-stall shift, net ₹${net}. Can you catch the fake UPI before serving? ${location.href}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "AWAAZ", text, url: location.href });
      } else {
        await navigator.clipboard.writeText(text);
        btn.textContent = "Copied ✓";
      }
    } catch {
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = "Copied ✓";
      } catch {}
    }
  });
}

/* ---------------- keyboard ---------------- */
window.addEventListener("keydown", (e) => {
  if (e.repeat) return;
  if (state.screen === "home") {
    if (e.key === "Enter") {
      e.preventDefault();
      startShift();
    }
    return;
  }
  if (state.screen !== "game") return;
  if (state.phase === "decide") {
    const k = e.key.toLowerCase();
    if (k === "1" || k === "arrowleft" || k === "r") decide("reject");
    else if (k === "2" || k === "arrowright" || k === "s") decide("serve");
  } else if (state.phase === "feedback" && (e.key === "Enter" || e.key === " " || e.key === "ArrowRight")) {
    e.preventDefault();
    nextCase();
  }
});

render();

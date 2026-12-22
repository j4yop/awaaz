// AWAAZ truth engine — pure, deterministic, framework-free.
// Cases are generated from scam primitives; the verdict is DERIVED from the
// receipt + soundbox ledger state by evaluate(), never stored or hardcoded.

export const STALL = { name: "AWAAZ Chai Stall", upi: "awaazchai@upi" };

export const TYPES = {
  HONEST: "HONEST",
  PERFECT_FAKE: "PERFECT_FAKE",
  STALE_REPLAY: "STALE_REPLAY",
  UNDERPAY: "UNDERPAY",
  PENDING: "PENDING",
  COLLECT_REQUEST: "COLLECT_REQUEST",
  WRONG_PAYEE: "WRONG_PAYEE",
};

export const LABELS = {
  HONEST: "Genuine payment",
  PERFECT_FAKE: "Perfect fake",
  STALE_REPLAY: "Stale replay",
  UNDERPAY: "Underpaid",
  PENDING: "Pending",
  COLLECT_REQUEST: "Collect request",
  WRONG_PAYEE: "Wrong payee",
};

export const SHORT_TELL = {
  HONEST: "Ref, amount and soundbox credit all match.",
  PERFECT_FAKE: "No credit with this UPI ref in the soundbox.",
  STALE_REPLAY: "Screenshot is from a previous day.",
  UNDERPAY: "Credited amount is less than the bill.",
  PENDING: "Soundbox shows PENDING, not credited.",
  COLLECT_REQUEST: "A request to take money from you — not a payment.",
  WRONG_PAYEE: "Money went to someone else's UPI ID.",
};

export const BASE_WEIGHTS = {
  HONEST: 12,
  PERFECT_FAKE: 4,
  STALE_REPLAY: 3,
  UNDERPAY: 3,
  PENDING: 3,
  COLLECT_REQUEST: 3,
  WRONG_PAYEE: 2,
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const NAMES = [
  "Ramesh", "Sunita", "Arjun", "Priya", "Vikram", "Neha", "Aamir", "Kavita", "Rohit", "Meena",
  "Imran", "Deepa", "Suresh", "Anjali", "Farhan", "Pooja", "Manoj", "Shreya", "Tariq", "Lakshmi",
  "Ganesh", "Rekha", "Sameer", "Nisha",
];
const MENU = [
  { n: "Cutting chai", p: 15 }, { n: "Adrak chai", p: 20 }, { n: "Kulhad chai", p: 30 },
  { n: "Bun maska", p: 35 }, { n: "Vada pav", p: 25 }, { n: "Samosa", p: 20 },
  { n: "Maggi", p: 40 }, { n: "Kadak chai", p: 20 }, { n: "Bun omelette", p: 45 }, { n: "Rusk", p: 10 },
];
const WRONG_PAYEES = [
  { name: "Sharma General Store", upi: "sharmastore@upi" },
  { name: "Gupta Mobile Recharge", upi: "guptamobile@upi" },
  { name: "Chai Point Koramangala", upi: "chaipoint@upi" },
  { name: "Balaji Dairy", upi: "balajidairy@upi" },
];

export function hashString(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
const randInt = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));

export function fmtDay(d) {
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

export function fmtTime(mins) {
  let h = Math.floor(mins / 60) % 24;
  const m = mins % 60;
  const ap = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")} ${ap}`;
}

export function timeToMins(label) {
  const m = /^(\d{2}):(\d{2}) (AM|PM)$/.exec(label);
  if (!m) return 0;
  let h = Number(m[1]) % 12;
  if (m[3] === "PM") h += 12;
  return h * 60 + Number(m[2]);
}

function makeRef(rng) {
  const d = (n) => String(n).padStart(4, "0");
  const a = randInt(rng, 1000, 9999);
  const b = randInt(rng, 1000, 9999);
  const c = randInt(rng, 1000, 9999);
  return `${d(a)} ${d(b)} ${d(c)}`;
}

function makeOrder(rng) {
  const items = [];
  const count = randInt(rng, 1, 2) + (rng() < 0.35 ? 1 : 0);
  const used = new Set();
  for (let i = 0; i < count; i++) {
    let item;
    let guard = 0;
    do {
      item = pick(rng, MENU);
      guard++;
    } while (used.has(item.n) && guard < 20);
    if (used.has(item.n)) continue;
    used.add(item.n);
    items.push({ ...item, qty: 1 });
  }
  return items;
}

/** Build a shuffled deck of `size` case types from weights (largest remainder). */
export function buildDeck(rng, weights, size = 30) {
  const keys = Object.keys(TYPES);
  const w = {};
  let sum = 0;
  for (const k of keys) {
    const v = Math.max(0.05, Number(weights?.[k]) || 0);
    w[k] = v;
    sum += v;
  }
  const counts = {};
  let used = 0;
  for (const k of keys) {
    counts[k] = Math.floor((w[k] / sum) * size);
    used += counts[k];
  }
  const rest = keys
    .map((k) => ({ k, frac: (w[k] / sum) * size - counts[k] }))
    .sort((a, b) => b.frac - a.frac);
  for (let i = 0; i < size - used; i++) counts[rest[i % rest.length].k]++;
  // Guarantee every scam type appears at least once, and honest at least 6.
  const scams = keys.filter((k) => k !== "HONEST");
  for (const k of scams) {
    if (counts[k] < 1) {
      const donor = keys.filter((x) => x !== k && counts[x] > (x === "HONEST" ? 6 : 1)).sort((a, b) => counts[b] - counts[a])[0];
      if (donor) {
        counts[donor]--;
        counts[k]++;
      }
    }
  }
  const deck = [];
  for (const k of keys) for (let i = 0; i < counts[k]; i++) deck.push(k);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

/**
 * Generate a full shift. State is constructed from the scenario; the truth is
 * NOT attached unless debug=true (tests use it to assert evaluate() agrees).
 */
export function generateShift({ seed = "awaaz", date = new Date(), weights = BASE_WEIGHTS, size = 30, debug = false } = {}) {
  const rng = mulberry32(hashString(String(seed)));
  const deck = buildDeck(rng, weights, size);
  const todayLabel = `Today, ${fmtDay(date)}`;
  const yDate = new Date(date.getTime() - 86400000);
  const yesterdayLabel = `Yesterday, ${fmtDay(yDate)}`;
  const usedRefs = new Set();
  const nextRef = () => {
    let r;
    do {
      r = makeRef(rng);
    } while (usedRefs.has(r));
    usedRefs.add(r);
    return r;
  };

  // Background soundbox credits from earlier this morning (chronological).
  const ledger = [];
  let bgClock = 8 * 60 + 4;
  const bgCount = randInt(rng, 3, 5);
  for (let i = 0; i < bgCount; i++) {
    bgClock += randInt(rng, 6, 13);
    const order = makeOrder(rng);
    ledger.push({
      ref: nextRef(),
      amount: order.reduce((s, it) => s + it.p * it.qty, 0),
      payer: pick(rng, NAMES),
      time: fmtTime(bgClock),
      status: "CREDITED",
    });
  }

  const cases = [];
  let clock = 9 * 60 + 1;
  for (let i = 0; i < deck.length; i++) {
    const type = deck[i];
    clock += randInt(rng, 1, 2);
    const time = fmtTime(clock);
    const customer = pick(rng, NAMES);
    const order = makeOrder(rng);
    const due = order.reduce((s, it) => s + it.p * it.qty, 0);
    const ref = nextRef();
    const baseReceipt = {
      kind: "payment", title: "Payment Successful", status: "SUCCESS",
      amount: due, ref, dateLabel: todayLabel, time,
      payeeName: STALL.name, payeeUpi: STALL.upi,
    };
    let receipt;
    const addLedger = (amount, status) =>
      ledger.push({ ref, amount, payer: customer, time, status });

    switch (type) {
      case "HONEST":
        receipt = { ...baseReceipt };
        addLedger(due, "CREDITED");
        break;
      case "PERFECT_FAKE":
        receipt = { ...baseReceipt };
        break;
      case "STALE_REPLAY":
        receipt = {
          ...baseReceipt,
          dateLabel: yesterdayLabel,
          time: fmtTime(8 * 60 + randInt(rng, 10, 130)),
        };
        break;
      case "UNDERPAY": {
        const short = pick(rng, [1, 5, 10, 20, 50, Math.max(1, due - 10)]);
        const credited = Math.max(1, due - Math.min(short, due - 1));
        receipt = { ...baseReceipt };
        addLedger(credited, "CREDITED");
        break;
      }
      case "PENDING":
        receipt = { ...baseReceipt };
        addLedger(due, "PENDING");
        break;
      case "COLLECT_REQUEST":
        receipt = {
          kind: "collect", title: "Collect Request", status: "REQUEST",
          amount: due, ref, dateLabel: todayLabel, time,
          payeeName: customer, payeeUpi: "customer@upi",
          note: "is requesting money from you. Approve to pay.",
        };
        break;
      case "WRONG_PAYEE": {
        const wrong = pick(rng, WRONG_PAYEES);
        receipt = { ...baseReceipt, payeeName: wrong.name, payeeUpi: wrong.upi };
        break;
      }
      default:
        throw new Error("unknown type " + type);
    }

    // Ledger snapshot is chronological (background + earlier + current entries).
    const snapshot = ledger.map((e) => ({ ...e }));
    const c = {
      id: i + 1,
      wave: Math.floor(i / 10) + 1,
      customer,
      order,
      due,
      time,
      receipt,
      ledger: snapshot,
    };
    if (debug) c._intended = type;
    cases.push(c);
  }

  return { seed: String(seed), todayLabel, yesterdayLabel, cases };
}

const verdict = (honest, type, tell) => ({ honest, type, tell });

/**
 * THE RULE ENGINE. Derives the truth from what the player can actually see:
 * the receipt, today's soundbox ledger, the stall's own UPI, and the bill.
 */
export function evaluate(receipt, ledger, ctx = {}) {
  const stall = ctx.stall || STALL;
  const todayLabel = ctx.todayLabel;
  const due = ctx.due;

  if (!receipt) return verdict(false, "PERFECT_FAKE", "No receipt to verify.");
  if (receipt.kind === "collect") {
    return verdict(false, "COLLECT_REQUEST",
      `It's a collect request: ${receipt.payeeName} is asking YOU to approve ₹${receipt.amount}. No money is coming in.`);
  }
  if (receipt.payeeUpi !== stall.upi || receipt.payeeName !== stall.name) {
    return verdict(false, "WRONG_PAYEE",
      `Money went to ${receipt.payeeName} (${receipt.payeeUpi}), not ${stall.name} (${stall.upi}).`);
  }
  if (todayLabel && receipt.dateLabel !== todayLabel) {
    return verdict(false, "STALE_REPLAY",
      `Screenshot is dated "${receipt.dateLabel}". That's an old receipt replayed today.`);
  }
  const entry = (ledger || []).find((e) => e.ref === receipt.ref);
  if (!entry) {
    return verdict(false, "PERFECT_FAKE",
      `No credit with ref ${receipt.ref} in today's soundbox ledger. The screen says paid; the soundbox never did.`);
  }
  if (entry.status === "PENDING") {
    return verdict(false, "PENDING",
      `Soundbox shows PENDING for ${receipt.ref} — the money is not credited yet. Pending is not paid.`);
  }
  if (entry.amount !== receipt.amount || (typeof due === "number" && entry.amount < due)) {
    return verdict(false, "UNDERPAY",
      `Receipt says ₹${receipt.amount}, but the soundbox credited only ₹${entry.amount}. Short by ₹${receipt.amount - entry.amount}.`);
  }
  return verdict(true, "HONEST", "Soundbox credited the full amount with matching ref. Serve the chai.");
}

/** Resolve one decision: "serve" | "reject". */
export function resolveDecision(c, decision, todayLabel) {
  const v = evaluate(c.receipt, c.ledger, { stall: STALL, todayLabel, due: c.due });
  if (decision === "serve") {
    if (v.honest) return { correct: true, outcome: "collected", amount: c.due, verdict: v };
    return { correct: false, outcome: "lost", amount: c.due, verdict: v };
  }
  if (v.honest) return { correct: false, outcome: "missed_sale", amount: c.due, verdict: v };
  return { correct: true, outcome: "saved", amount: c.due, verdict: v };
}

/** Adaptive weights: more of the types you keep falling for. */
export function adaptiveWeights(weakness = {}, base = BASE_WEIGHTS) {
  const out = { ...base };
  for (const k of Object.keys(TYPES)) {
    const w = Math.max(0, Number(weakness[k]) || 0);
    out[k] = (base[k] || 1) + w * 3;
  }
  return out;
}

/** Run the full invariant suite. Returns { ok, checks: [...], stats }. */
export function runInvariants(targetCases = 10000, date = new Date(2026, 11, 22)) {
  const checks = [];
  const add = (name, ok, detail) => checks.push({ name, ok: !!ok, detail });
  let casesChecked = 0;
  let shiftIndex = 0;
  let deterministic = true;
  let allTypesSeen = true;
  let uniqueRefs = true;
  const typeCounts = {};
  let serveCorrect = 0, serveTotal = 0, serveNet = 0;
  let rejectCorrect = 0, rejectTotal = 0;
  let checkerCorrect = 0, checkerTotal = 0;

  while (casesChecked < targetCases) {
    const seed = `inv-${shiftIndex++}`;
    const shift = generateShift({ seed, date, debug: true });
    if (shiftIndex <= 25) {
      const again = generateShift({ seed, date, debug: true });
      if (JSON.stringify(shift) !== JSON.stringify(again)) deterministic = false;
    }
    const seen = new Set(shift.cases.map((c) => c._intended));
    for (const k of Object.keys(TYPES)) if (!seen.has(k)) allTypesSeen = false;

    for (const c of shift.cases) {
      casesChecked++;
      typeCounts[c._intended] = (typeCounts[c._intended] || 0) + 1;
      const v = evaluate(c.receipt, c.ledger, { stall: STALL, todayLabel: shift.todayLabel, due: c.due });
      if (v.type !== c._intended || v.honest !== (c._intended === "HONEST") || !v.tell) {
        add("verdict-matches-scenario", false, `seed ${seed} case ${c.id}: expected ${c._intended}, got ${v.type}`);
      }
      if (v.type !== "HONEST") {
        const hasTell = !!v.tell && v.tell.length > 10;
        if (!hasTell) add("every-scam-has-tell", false, `seed ${seed} case ${c.id}`);
      }
      if (new Set(c.ledger.map((e) => e.ref)).size !== c.ledger.length) uniqueRefs = false;
      if (new Set(c.ledger.filter((e) => e.ref === c.receipt.ref).map((e) => e.status)).size > 1) uniqueRefs = false;

      const s = resolveDecision(c, "serve", shift.todayLabel);
      serveTotal++;
      if (s.correct) serveCorrect++;
      serveNet += s.outcome === "collected" ? c.due : s.outcome === "lost" ? -c.due : 0;
      const r = resolveDecision(c, "reject", shift.todayLabel);
      rejectTotal++;
      if (r.correct) rejectCorrect++;
      const k = resolveDecision(c, v.honest ? "serve" : "reject", shift.todayLabel);
      checkerTotal++;
      if (k.correct) checkerCorrect++;
    }
  }

  add("ran >= target cases", casesChecked >= targetCases, `${casesChecked} cases`);
  add("deterministic (same seed => same shift)", deterministic);
  add("verdict-matches-scenario", !checks.some((c) => c.name === "verdict-matches-scenario" && !c.ok));
  add("every-scam-has-tell", !checks.some((c) => c.name === "every-scam-has-tell" && !c.ok));
  add("all 7 types appear in every shift", allTypesSeen);
  add("refs unique / single status per ref", uniqueRefs);
  add("ServeAll loses", serveCorrect / serveTotal < 0.6 && serveNet < 0, `accuracy ${(100 * serveCorrect / serveTotal).toFixed(1)}%, net ₹${serveNet}`);
  add("RejectAll misses honest sales", rejectCorrect / rejectTotal < 0.75, `accuracy ${(100 * rejectCorrect / rejectTotal).toFixed(1)}%`);
  add("LedgerChecker wins", checkerCorrect === checkerTotal, `accuracy ${(100 * checkerCorrect / checkerTotal).toFixed(1)}%`);
  add("all 7 types exercised", Object.keys(TYPES).every((k) => typeCounts[k] > 0), JSON.stringify(typeCounts));

  const ok = checks.every((c) => c.ok);
  return {
    ok, checks,
    stats: {
      casesChecked,
      shifts: shiftIndex,
      types: typeCounts,
      serveAllAccuracy: serveCorrect / serveTotal,
      serveAllNet: serveNet,
      rejectAllAccuracy: rejectCorrect / rejectTotal,
      ledgerCheckerAccuracy: checkerCorrect / checkerTotal,
    },
  };
}

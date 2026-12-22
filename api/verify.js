// POST /api/verify — hybrid UPI payment-proof verifier (single serverless function).
//
// Body for real-world receipt checks:
//   { receipt?: string, credit?: string, amountDue?: number|string, ownUpi?: string, today?: string }
// Body for the in-game AI second opinion:
//   { mode: "game", game: { customer, due, order, stallName, stallUpi, todayLabel, receipt, ledger } }
//
// Response: structured verdict (or game suggestion) + fields + issues + safeActions + engine metadata.
// The Gemini key never leaves the server. No request logs, no storage beyond an in-memory cache.

import { createHash } from "node:crypto";
import { runVerify } from "./_lib/pipeline.js";

export const config = { maxDuration: 30 };

const WINDOW_MS = 60_000;
const LIMIT = 30;
const CACHE_MS = 5 * 60_000;
const hits = new Map();
const cache = new Map();

function clientIp(req) {
  const fwd = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  return fwd || req.socket?.remoteAddress || "unknown";
}

function rateLimited(ip) {
  const now = Date.now();
  const h = hits.get(ip);
  if (h && now < h.reset) {
    if (h.count >= LIMIT) return true;
    h.count++;
  } else {
    hits.set(ip, { count: 1, reset: now + WINDOW_MS });
  }
  if (hits.size > 4000) {
    for (const [k, v] of hits) if (now >= v.reset) hits.delete(k);
  }
  return false;
}

function send(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(obj));
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    send(res, 405, { ok: false, error: "method_not_allowed" });
    return;
  }

  let body = req.body;
  try {
    if (Buffer.isBuffer(body)) body = JSON.parse(body.toString("utf8") || "{}");
    else if (typeof body === "string") body = JSON.parse(body || "{}");
  } catch {
    send(res, 400, { ok: false, error: "invalid_json" });
    return;
  }
  if (!body || typeof body !== "object") {
    send(res, 400, { ok: false, error: "invalid_body" });
    return;
  }

  const mode = body.mode === "game" ? "game" : "receipt";
  let clean;

  if (mode === "game") {
    if (!body.game || typeof body.game !== "object") {
      send(res, 400, { ok: false, error: "missing_game" });
      return;
    }
    if (JSON.stringify(body.game).length > 40000) {
      send(res, 413, { ok: false, error: "too_large" });
      return;
    }
    clean = { mode: "game", game: body.game };
  } else {
    const receipt = typeof body.receipt === "string" ? body.receipt.slice(0, 4000) : "";
    const credit = typeof body.credit === "string" ? body.credit.slice(0, 4000) : "";
    if (!receipt.trim() && !credit.trim()) {
      send(res, 400, { ok: false, error: "empty_input" });
      return;
    }
    if (receipt.length + credit.length > 8000) {
      send(res, 413, { ok: false, error: "too_large" });
      return;
    }
    clean = {
      mode: "receipt",
      receipt,
      credit,
      amountDue: typeof body.amountDue === "number" || typeof body.amountDue === "string" ? body.amountDue : null,
      ownUpi: typeof body.ownUpi === "string" ? body.ownUpi.slice(0, 80) : null,
      today: typeof body.today === "string" ? body.today.slice(0, 32) : null,
    };
  }

  if (rateLimited(clientIp(req))) {
    send(res, 429, { ok: false, error: "rate_limited" });
    return;
  }

  const key = createHash("sha256").update(JSON.stringify(clean)).digest("hex");
  const now = Date.now();
  const cached = cache.get(key);
  if (cached && now - cached.at < CACHE_MS) {
    send(res, 200, { ...cached.value, cached: true });
    return;
  }

  try {
    const out = await runVerify(clean);
    if (out.ok === false) {
      send(res, 400, out);
      return;
    }
    if (cache.size > 400) cache.delete(cache.keys().next().value);
    cache.set(key, { at: now, value: out });
    send(res, 200, out);
  } catch {
    send(res, 500, { ok: false, error: "server_error" });
  }
}

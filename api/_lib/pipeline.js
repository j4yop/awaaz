// Pipeline: sanitize → deterministic rule guardrail → Gemini structured JSON → merge.
// Exported separately from the HTTP handler so it can be unit/eval tested in plain Node.
//
// Two modes:
//   mode "receipt" (default): real-world Payment Proof Checker. Rules-first hybrid:
//      deterministic guardrail decides known killers; the LLM reads messy language;
//      rules override the model whenever they are decisive.
//   mode "game": in-game AI second opinion. The model reads the visible state of a
//      generated customer (receipt + soundbox ledger + bill) and returns a suggestion.
//      There is no deterministic pre-verdict sent to the model — the client's own
//      evaluate() stays the source of truth for scoring.

import {
  sanitizeText,
  ruleAssess,
  buildPrompt,
  buildGamePrompt,
  mergeVerdicts,
  cleanGameLlm,
  sanitizeGame,
  RESPONSE_SCHEMA,
  GAME_SCHEMA,
  META,
  parseToday,
} from "./verify-core.js";
import { callGemini, DEFAULT_MODELS } from "./gemini.js";

export function envModels(env = process.env) {
  const list = [];
  if (env.GEMINI_MODEL) list.push(env.GEMINI_MODEL.trim());
  if (env.GEMINI_MODELS) {
    for (const m of String(env.GEMINI_MODELS).split(",")) {
      const v = m.trim();
      if (v && !list.includes(v)) list.push(v);
    }
  }
  for (const m of DEFAULT_MODELS) if (!list.includes(m)) list.push(m);
  return list;
}

function keyOf(opts, env) {
  return opts.apiKey !== undefined ? opts.apiKey : env.GEMINI_API_KEY;
}

export async function runGameCheck(input = {}, opts = {}) {
  const env = opts.env || process.env;
  const apiKey = keyOf(opts, env);
  const models = opts.models || envModels(env);
  const timeoutMs = opts.timeoutMs ?? 9000;
  const fetchImpl = opts.fetchImpl || fetch;
  const started = Date.now();

  const game = sanitizeGame(input.game);
  if (!game.receipt || game.receipt.amount == null || game.amountDue == null) {
    return { ok: false, mode: "game", error: "invalid_game" };
  }

  let suggestion = null;
  let llmError = null;
  if (!opts.skipLlm && apiKey) {
    const out = await callGemini({
      apiKey,
      models,
      prompt: buildGamePrompt({ game }),
      schema: GAME_SCHEMA,
      timeoutMs,
      fetchImpl,
    });
    if (out.ok) {
      suggestion = cleanGameLlm({ ...out.data, model: out.model });
      if (!suggestion) llmError = "invalid_shape";
    } else {
      llmError = out.error || "llm_failed";
    }
  } else {
    llmError = opts.skipLlm ? "llm_skipped" : "missing_key";
  }

  return {
    ok: true,
    mode: "game",
    suggestion, // null → the client falls back to its local deterministic rule check
    engine: suggestion ? "gemini" : "rules",
    degraded: !suggestion,
    model: suggestion?.model || null,
    llmError,
    latencyMs: Date.now() - started,
  };
}

export async function runVerify(input = {}, opts = {}) {
  if (input.mode === "game") return runGameCheck(input, opts);

  const env = opts.env || process.env;
  const apiKey = keyOf(opts, env);
  const models = opts.models || envModels(env);
  const timeoutMs = opts.timeoutMs ?? 9000;
  const fetchImpl = opts.fetchImpl || fetch;
  const started = Date.now();

  const receipt = sanitizeText(input.receipt);
  const credit = sanitizeText(input.credit);
  const amountDue = input.amountDue ?? input.due ?? null;
  const ownUpi = sanitizeText(input.ownUpi || "").toLowerCase().slice(0, 80) || null;
  const today = parseToday(input.today);
  const mode = "receipt";

  const rules = ruleAssess({ receipt, credit, amountDue, ownUpi, today });

  let llm = null;
  let llmError = null;
  if (!opts.skipLlm && apiKey && (receipt || credit)) {
    const prompt = buildPrompt({ receipt, credit, amountDue, ownUpi, today, rules });
    const out = await callGemini({
      apiKey,
      models,
      prompt,
      schema: RESPONSE_SCHEMA,
      timeoutMs,
      fetchImpl,
    });
    if (out.ok) {
      llm = { ...out.data, model: out.model };
    } else {
      llmError = out.error || "llm_failed";
    }
  } else if (opts.skipLlm) {
    llmError = "llm_skipped";
  } else if (!apiKey) {
    llmError = "missing_key";
  }

  const merged = mergeVerdicts({ rules, llm });
  const overridden = Boolean(merged.llmVerdict && merged.llmVerdict !== merged.verdict);

  return {
    ok: true,
    mode,
    verdict: merged.verdict,
    label: META[merged.verdict].label,
    tone: META[merged.verdict].tone,
    headline: merged.headline,
    summary: merged.summary,
    confidence: merged.confidence,
    issues: merged.issues,
    safeActions: merged.safeActions,
    fields: rules.fields,
    engine: merged.engine, // "gemini+rules" | "rules"
    model: merged.engine === "gemini+rules" ? merged.model || null : null,
    degraded: merged.degraded,
    llmVerdict: merged.llmVerdict,
    llmConfidence: merged.llmConfidence,
    overridden,
    llmError: llm ? null : llmError,
    latencyMs: Date.now() - started,
  };
}

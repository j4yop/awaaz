// Minimal Gemini generateContent client with model fallback, cooldowns, timeouts and JSON validation.
// The key stays server-side (process.env.GEMINI_API_KEY). Never logs the key or prompt.
//
// Free-tier quota is per model (e.g. 15 req/min on gemini-3.1-flash-lite, 15 on
// gemini-3.5-flash-lite, 5 on gemini-3-flash-preview), so trying the next fast model
// spreads load across separate buckets. A model that just returned 429/5xx is put in a
// short cooldown on this warm instance, so the next request doesn't waste time on it.
// If every model is cooling, we still try them in order (oldest cooldown first).

export const DEFAULT_MODELS = [
  "gemini-3.1-flash-lite",
  "gemini-3.5-flash-lite",
  "gemini-flash-lite-latest",
  "gemini-3-flash-preview",
];

const RATE_COOLDOWN_MS = 12_000;
const BUSY_COOLDOWN_MS = 8_000;
const cooldownUntil = new Map();

function isCooling(model) {
  return (cooldownUntil.get(model) || 0) > Date.now();
}

function cool(model, ms) {
  if (cooldownUntil.size > 100) cooldownUntil.clear();
  cooldownUntil.set(model, Date.now() + ms);
}

function modelsToTry(list) {
  const ready = list.filter((m) => !isCooling(m));
  if (ready.length) return ready;
  // Everything is cooling: try them anyway, oldest cooldown first.
  return [...list].sort((a, b) => (cooldownUntil.get(a) || 0) - (cooldownUntil.get(b) || 0));
}

function joinText(j) {
  const parts = j?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return "";
  return parts.map((p) => (typeof p?.text === "string" ? p.text : "")).join("");
}

export async function callGemini({
  apiKey,
  models,
  prompt,
  schema,
  timeoutMs = 9000,
  maxOutputTokens = 900,
  fetchImpl = fetch,
}) {
  if (!apiKey) return { ok: false, error: "missing_key", latencyMs: 0 };
  const list = [...new Set(Array.isArray(models) && models.length ? models : DEFAULT_MODELS)].slice(0, 5);
  const started = Date.now();
  let lastError = "unknown";

  for (const model of modelsToTry(list)) {
    const remaining = timeoutMs - (Date.now() - started);
    if (remaining < 700) return { ok: false, error: lastError === "unknown" ? "budget_exhausted" : lastError, latencyMs: Date.now() - started };
    try {
      const res = await fetchImpl(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0,
              topP: 0.9,
              maxOutputTokens,
              responseMimeType: "application/json",
              responseSchema: schema,
            },
          }),
          // Never let one slow attempt eat the whole fallback budget.
          signal: AbortSignal.timeout(Math.min(remaining, 6500)),
        },
      );
      if (!res.ok) {
        lastError = `http_${res.status}`;
        if ([400, 401, 403].includes(res.status)) return { ok: false, error: lastError, latencyMs: Date.now() - started };
        if (res.status === 429) cool(model, RATE_COOLDOWN_MS);
        else if (res.status >= 500) cool(model, BUSY_COOLDOWN_MS);
        continue;
      }
      const json = await res.json().catch(() => null);
      const text = joinText(json);
      if (!text) {
        lastError = "empty_response";
        continue;
      }
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        lastError = "invalid_json";
        continue;
      }
      return { ok: true, model, data, latencyMs: Date.now() - started };
    } catch (e) {
      lastError = e?.name === "TimeoutError" || e?.name === "AbortError" ? "timeout" : "network_error";
    }
  }
  return { ok: false, error: lastError, latencyMs: Date.now() - started };
}

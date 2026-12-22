// Node test runner: `node test-engine.mjs`
import { runInvariants, generateShift, evaluate, resolveDecision, STALL, TYPES } from "./engine.js";

const t0 = Date.now();
const r = runInvariants(10000);
for (const c of r.checks) console.log(`${c.ok ? "PASS" : "FAIL"}  ${c.name}${c.detail ? " — " + c.detail : ""}`);
console.log("\nStats:", JSON.stringify(r.stats, null, 2));
console.log(`\n${r.ok ? "ALL INVARIANTS HOLD" : "INVARIANT FAILURE"} in ${Date.now() - t0}ms`);
process.exit(r.ok ? 0 : 1);

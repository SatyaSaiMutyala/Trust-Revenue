// Batch 06 — Dropdown options. Self-cleaning: resets every list it touches at the end.
const API = process.env.API_URL || "http://localhost:5000/api";
const ADMIN = { email: "venkata@mytrustlab.com", password: "UBMWjYp74zaW" };
const TAG = "batch06";

let pass = 0, fail = 0;
const ok = (cond, label, detail = "") => {
  if (cond) { pass++; console.log(`  ✓ ${label}`); }
  else { fail++; console.log(`  ✗ ${label}${detail ? "  → " + detail : ""}`); }
};
const section = (t) => console.log(`\n${t}`);

async function call(method, path, { token, body } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  let json = null;
  try { json = await res.json(); } catch { /* ignore */ }
  return { status: res.status, json };
}

const token = (await call("POST", "/auth/login", { body: ADMIN })).json.token;
const LISTS = ["titles", "genders", "roles", "stages", "sources", "tests"];

// start from factory settings so the run is repeatable
for (const k of LISTS) await call("POST", `/options/${k}/reset`, { token });

/* ------------------------------------------------ read */
section("GET /api/options");
const initial = await call("GET", "/options", { token });
ok(initial.status === 200, "responds 200");
ok(LISTS.every((k) => Array.isArray(initial.json[k])), "returns every pick-list");
ok(initial.json.stages[0] === "New" && initial.json.stages.at(-1) === "Lost", "stages come back in pipeline order");
ok(initial.json.key === undefined && initial.json._id === undefined, "internal fields are stripped");
ok(initial.json.titles.length === 4, "titles has its four defaults");
ok(initial.json.tests.length === 0, "custom tests start empty");

/* ------------------------------------------------ add */
section("POST /api/options/:key");
const added = await call("POST", "/options/sources", { token, body: { value: `Radio ad ${TAG}` } });
ok(added.status === 200, "adds an option");
ok(added.json.sources.includes(`Radio ad ${TAG}`), "and returns the updated list");
ok((await call("GET", "/options", { token })).json.sources.includes(`Radio ad ${TAG}`), "the change persists");

ok((await call("POST", "/options/sources", { token, body: { value: `radio AD ${TAG}` } })).status === 409, "duplicate rejected case-insensitively");
ok((await call("POST", "/options/sources", { token, body: { value: "   " } })).status === 400, "whitespace-only value → 400");
ok((await call("POST", "/options/sources", { token, body: {} })).status === 400, "missing value → 400");
ok((await call("POST", "/options/sources", { token, body: { value: 42 } })).status === 400, "non-string value → 400");
ok((await call("POST", "/options/sources", { token, body: { value: "x".repeat(200) } })).status === 400, "over-long value → 400");
ok((await call("POST", "/options/nonsense", { token, body: { value: "x" } })).status === 400, "unknown list → 400");

const trimmed = await call("POST", "/options/titles", { token, body: { value: `  Dr. ${TAG}  ` } });
ok(trimmed.json.titles.includes(`Dr. ${TAG}`), "value is trimmed before storing");

/* ------------------------------------------------ remove */
section("DELETE /api/options/:key/:value");
const removed = await call("DELETE", `/options/titles/${encodeURIComponent(`Dr. ${TAG}`)}`, { token });
ok(removed.status === 200, "removes an option");
ok(!removed.json.titles.includes(`Dr. ${TAG}`), "and it's gone from the list");
ok((await call("DELETE", `/options/titles/${encodeURIComponent("Never Existed")}`, { token })).status === 404, "removing something absent → 404");

// the double-decode bug: a literal % used to throw
await call("POST", "/options/sources", { token, body: { value: `50% off camp ${TAG}` } });
const pct = await call("DELETE", `/options/sources/${encodeURIComponent(`50% off camp ${TAG}`)}`, { token });
ok(pct.status === 200, "a value containing % can be removed", `got ${pct.status}`);
ok(!pct.json.sources.some((s) => s.includes("50%")), "and is actually gone");

await call("POST", "/options/sources", { token, body: { value: `A&B / C ${TAG}` } });
const sym = await call("DELETE", `/options/sources/${encodeURIComponent(`A&B / C ${TAG}`)}`, { token });
ok(sym.status === 200, "so can one with & and /");

section("A pick-list can't be emptied");
const genders = (await call("GET", "/options", { token })).json.genders;
for (const g of genders.slice(0, -1)) await call("DELETE", `/options/genders/${encodeURIComponent(g)}`, { token });
const lastOne = await call("GET", "/options", { token });
ok(lastOne.json.genders.length === 1, "removed down to the last one");
const emptyAttempt = await call("DELETE", `/options/genders/${encodeURIComponent(lastOne.json.genders[0])}`, { token });
ok(emptyAttempt.status === 400, "removing the final option is refused");
ok((await call("GET", "/options", { token })).json.genders.length === 1, "so the list still has one");

/* ------------------------------------------------ reset (was broken) */
section("POST /api/options/:key/reset");
const reset = await call("POST", "/options/genders/reset", { token });
ok(reset.status === 200, "responds 200");
ok(Array.isArray(reset.json.genders), "genders is an array, not a function", typeof reset.json.genders);
ok(reset.json.genders.join() === "Male,Female,Other", "restores the factory values", reset.json.genders.join());

await call("POST", "/options/stages", { token, body: { value: `Extra ${TAG}` } });
ok((await call("GET", "/options", { token })).json.stages.length === 8, "added a stage");
await call("POST", "/options/stages/reset", { token });
ok((await call("GET", "/options", { token })).json.stages.length === 7, "reset drops it again");

// resetting twice must not mutate the shared defaults
await call("POST", "/options/titles", { token, body: { value: `Leak ${TAG}` } });
await call("POST", "/options/titles/reset", { token });
await call("POST", "/options/titles/reset", { token });
const afterTwo = (await call("GET", "/options", { token })).json.titles;
ok(afterTwo.join() === "Mr.,Ms.,Mrs.,Master", "repeated resets keep the defaults pristine", afterTwo.join());
ok((await call("POST", "/options/nonsense/reset", { token })).status === 400, "resetting an unknown list → 400");

/* ------------------------------------------------ knock-on effects */
section("Pick-lists drive the rest of the platform");
await call("POST", "/options/stages", { token, body: { value: `Pilot ${TAG}` } });
const lead = await call("POST", "/leads", { token, body: { channel: "corp", name: `Stage probe ${TAG}`, stage: `Pilot ${TAG}`, pincode: "500001" } });
ok(lead.status === 201, "a newly added stage is immediately usable on a lead");

const sumWith = await call("GET", "/leads/summary?channel=corp", { token });
ok(sumWith.json.byStage.some((s) => s.stage === `Pilot ${TAG}`), "and appears in the pipeline summary");

await call("DELETE", `/options/stages/${encodeURIComponent(`Pilot ${TAG}`)}`, { token });
const sumAfter = await call("GET", "/leads/summary?channel=corp", { token });
const orphan = sumAfter.json.byStage.find((s) => s.stage === `Pilot ${TAG}`);
ok(orphan && orphan.orphaned === true, "removing the stage leaves its leads visible as orphaned, not lost");
ok(orphan.count === 1, "with the right count");

await call("DELETE", `/leads/${lead.json.id}`, { token });
await call("POST", "/options/stages/reset", { token });

section("Adding a stage the leads pipeline validates against");
ok((await call("POST", "/leads", { token, body: { channel: "corp", name: `Bad stage ${TAG}`, stage: "Not A Stage", pincode: "500001" } })).status === 400, "a stage outside the pick-list is still rejected");

/* ------------------------------------------------ test registry */
section("GET /api/options/tests/registry");
const reg = await call("GET", "/options/tests/registry", { token });
ok(reg.status === 200, "responds 200");
ok(reg.json.popular.length === 10, "lists the ten predefined tests", `got ${reg.json.popular.length}`);
ok(reg.json.popular.every((p) => Array.isArray(p.conditions) && p.conditions.length), "each is mapped to conditions");
ok(reg.json.auto.length > 0, "picks up tests seen in the ledger");
ok(reg.json.auto.every((t) => typeof t.count === "number" && t.count > 0), "with usage counts");
ok(reg.json.auto.every((t) => !reg.json.popular.some((p) => p.name === t.name)), "auto excludes the predefined ones");
ok(reg.json.custom.length === 0, "no custom tests yet");

await call("POST", "/options/tests", { token, body: { value: `Bespoke Panel ${TAG}` } });
const reg2 = await call("GET", "/options/tests/registry", { token });
ok(reg2.json.custom.length === 1, "a custom test shows up");
ok(reg2.json.total === reg.json.total + 1, "and increments the registry total", `${reg.json.total} → ${reg2.json.total}`);

const ledgerTest = reg.json.auto[0].name;
ok((await call("POST", "/options/tests", { token, body: { value: ledgerTest } })).status === 200, "a custom test may duplicate a ledger test name");
const reg3 = await call("GET", "/options/tests/registry", { token });
ok(reg3.json.total === reg2.json.total, "but the merged total doesn't double-count it", `${reg2.json.total} vs ${reg3.json.total}`);

ok((await call("DELETE", `/options/tests/${encodeURIComponent(`Bespoke Panel ${TAG}`)}`, { token })).status === 200, "custom tests can be removed");
await call("POST", "/options/tests/reset", { token });
ok((await call("GET", "/options", { token })).json.tests.length === 0, "tests may be emptied entirely (unlike other lists)");

/* ------------------------------------------------ guards */
section("Role guards");
await call("POST", "/users", { token, body: { name: "Read Only", email: `viewer.${TAG}@trustlab.co.in`, role: "Viewer", channels: "all" } });
const vTok = (await call("POST", "/auth/login", { body: { email: `viewer.${TAG}@trustlab.co.in`, password: "trustlab123" } })).json.token;
ok((await call("GET", "/options", { token: vTok })).status === 200, "Viewer can read the pick-lists");
ok((await call("GET", "/options/tests/registry", { token: vTok })).status === 200, "Viewer can read the registry");
ok((await call("POST", "/options/sources", { token: vTok, body: { value: "No" } })).status === 403, "Viewer cannot add");
ok((await call("DELETE", "/options/sources/Website", { token: vTok })).status === 403, "Viewer cannot remove");
ok((await call("POST", "/options/sources/reset", { token: vTok })).status === 403, "Viewer cannot reset");
ok((await call("GET", "/options")).status === 401, "unauthenticated → 401");

section("Routing");
ok((await call("GET", "/options/tests/registry", { token })).status === 200, "the registry route isn't captured by /:key");

/* ------------------------------------------------ cleanup */
section("Cleanup");
for (const k of LISTS) await call("POST", `/options/${k}/reset`, { token });
const final = await call("GET", "/options", { token });
ok(!JSON.stringify(final.json).includes(TAG), "no test values left in any list");
ok(final.json.sources.length === 15 && final.json.stages.length === 7, "all lists back at factory settings");
const users = await call("GET", `/users?search=${TAG}`, { token });
for (const u of users.json.items) await call("DELETE", `/users/${u.id}`, { token });
ok((await call("GET", `/users?search=${TAG}`, { token })).json.total === 0, "no users left behind");
const leads = await call("GET", `/leads?search=${TAG}&limit=200`, { token });
for (const l of leads.json.items) await call("DELETE", `/leads/${l.id}`, { token });
ok((await call("GET", `/leads?search=${TAG}&limit=200`, { token })).json.total === 0, "no leads left behind");

console.log(`\n${"─".repeat(46)}\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);

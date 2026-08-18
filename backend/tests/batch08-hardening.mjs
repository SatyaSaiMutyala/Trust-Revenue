// Batch 08 — Hardening & ops: security headers, validation, rate limiting, seed data.
// Self-cleaning.
const API = process.env.API_URL || "http://localhost:5000/api";
const ROOT = API.replace(/\/api$/, "");
const ADMIN = { email: "venkata@mytrustlab.com", password: "UBMWjYp74zaW" };
const TAG = "batch08";

let pass = 0, fail = 0;
const ok = (cond, label, detail = "") => {
  if (cond) { pass++; console.log(`  ✓ ${label}`); }
  else { fail++; console.log(`  ✗ ${label}${detail ? "  → " + detail : ""}`); }
};
const section = (t) => console.log(`\n${t}`);

async function call(method, path, { token, body, rawBody, headers } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: {
      ...(body || rawBody ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    ...(rawBody !== undefined ? { body: rawBody } : body ? { body: JSON.stringify(body) } : {}),
  });
  let json = null;
  try { json = await res.json(); } catch { /* ignore */ }
  return { status: res.status, json, headers: res.headers };
}

const token = (await call("POST", "/auth/login", { body: ADMIN })).json.token;

const wipe = async () => {
  for (const p of ["/leads", "/accounts", "/influencers"]) {
    const r = await call("GET", `${p}?search=${TAG}&limit=200`, { token });
    for (const x of r.json.items || []) await call("DELETE", `${p}/${x.id}`, { token });
  }
  const u = await call("GET", `/users?search=${TAG}`, { token });
  for (const x of u.json.items || []) await call("DELETE", `/users/${x.id}`, { token });
};
await wipe();

/* ------------------------------------------------ security headers */
section("Security headers (helmet)");
const root = await fetch(ROOT + "/");
ok(root.headers.get("x-powered-by") === null, "the Express fingerprint is gone");
ok(root.headers.get("x-content-type-options") === "nosniff", "sends X-Content-Type-Options: nosniff");
ok(root.headers.get("x-frame-options") != null, "sends X-Frame-Options");
ok(root.headers.get("strict-transport-security") != null, "sends HSTS");
ok(root.headers.get("x-dns-prefetch-control") != null, "sends X-DNS-Prefetch-Control");
ok(root.headers.get("referrer-policy") != null, "sends Referrer-Policy");

/* ------------------------------------------------ body validation */
section("Body validation — shape");
ok((await call("POST", "/auth/login", { rawBody: '"just a string"' })).status === 400, "a non-object body → 400");
ok((await call("POST", "/auth/login", { rawBody: "[1,2,3]" })).status === 400, "an array body → 400");
const malformed = await call("POST", "/auth/login", { rawBody: "{not json" });
ok(malformed.status === 400, "malformed JSON → 400, not a 500", `got ${malformed.status}`);

section("Body validation — fields");
const noEmail = await call("POST", "/users", { token, body: { name: "No Email" } });
ok(noEmail.status === 400, "a missing required field → 400");
ok(typeof noEmail.json.error === "string", "the error names the problem", noEmail.json.error);
ok(Array.isArray(noEmail.json.fields), "and lists every failing field for a form to highlight");

const badEmail = await call("POST", "/users", { token, body: { name: "X", email: "not-an-email" } });
ok(badEmail.status === 400 && /email/i.test(badEmail.json.error), "a malformed email is caught", badEmail.json.error);

const badRole = await call("POST", "/users", { token, body: { name: "X", email: `role.${TAG}@t.co`, role: "Overlord" } });
ok(badRole.status === 400, "an unknown role is caught");

const badChannels = await call("POST", "/users", { token, body: { name: "X", email: `ch.${TAG}@t.co`, channels: ["mars"] } });
ok(badChannels.status === 400, "an unknown channel id is caught");

const shortPw = await call("POST", "/auth/change-password", { token, body: { currentPassword: "x", newPassword: "abc" } });
ok(shortPw.status === 400, "a too-short password is caught before it reaches the controller");

const badValue = await call("POST", "/leads", { token, body: { channel: "d2c", firstName: "X", value: "lots" } });
ok(badValue.status === 400, "a non-numeric money field is caught");

const badPin = await call("POST", "/leads", { token, body: { channel: "d2c", firstName: "X", pincode: "12" } });
ok(badPin.status === 400, "a malformed pincode is caught");

const badDob = await call("POST", "/leads", { token, body: { channel: "d2c", firstName: "X", dob: "20-01-1968" } });
ok(badDob.status === 400, "a non-ISO date is caught");

const badSlab = await call("POST", "/influencers", { token, body: { channel: "d2c", name: `X ${TAG}`, slabs: [{ upto: 100, rate: 500 }] } });
ok(badSlab.status === 400, "an out-of-range commission rate is caught");

const badOption = await call("POST", "/options/sources", { token, body: { value: 42 } });
ok(badOption.status === 400, "a non-string option value is caught");

section("Validation coerces and trims like a form expects");
const coerced = await call("POST", "/leads", { token, body: { channel: "corp", name: `  Padded ${TAG}  `, value: "50000" } });
ok(coerced.status === 201, "accepts a numeric string for money");
ok(coerced.json.value === 50000, "and coerces it to a number", typeof coerced.json.value);
ok(coerced.json.name === `Padded ${TAG}`, "trims surrounding whitespace");
await call("DELETE", `/leads/${coerced.json.id}`, { token });

section("Validation doesn't block valid extras");
const extra = await call("POST", "/leads", { token, body: { channel: "corp", name: `Extras ${TAG}`, somethingNew: "ignored" } });
ok(extra.status === 201, "an undeclared field doesn't cause a rejection");
ok(extra.json.somethingNew === undefined, "but is dropped rather than stored");
await call("DELETE", `/leads/${extra.json.id}`, { token });

/* ------------------------------------------------ rate limiting */
section("Rate limiting");
const limited = await call("POST", "/auth/login", { body: ADMIN });
ok(limited.headers.get("ratelimit-limit") != null, "sends standard RateLimit headers");
ok(limited.status === 200, "a successful sign-in still succeeds");

// The budget is per IP *and* account, so hammering one throwaway address must not
// lock out anyone else. Exhaust it and confirm both halves of that.
const victim = `bruteforce.${TAG}@trustlab.co.in`;
let sawLimit = null;
for (let i = 0; i < 25; i++) {
  const r = await call("POST", "/auth/login", { body: { email: victim, password: `guess-${i}` } });
  if (r.status === 429) { sawLimit = { attempt: i + 1, body: r.json }; break; }
}
ok(sawLimit !== null, "repeated failed sign-ins are eventually blocked", "never hit 429 in 25 tries");
ok(sawLimit && sawLimit.attempt <= 21, `blocked after ${sawLimit?.attempt} attempts`, `took ${sawLimit?.attempt}`);
ok(typeof sawLimit?.body?.error === "string", "the block explains itself", sawLimit?.body?.error);

ok((await call("POST", "/auth/login", { body: { email: victim, password: "guess-again" } })).status === 429, "and stays blocked for that account");
ok((await call("POST", "/auth/login", { body: ADMIN })).status === 200, "while a different account signs in unaffected");

ok((await fetch(ROOT + "/api/health")).headers.get("ratelimit-limit") === null, "health checks aren't metered");

/* ------------------------------------------------ seed */
section("Seed data");
const users = await call("GET", "/users?limit=50", { token });
ok(users.json.total >= 4, `seeded the team (${users.json.total} users)`);
ok(users.json.items.some((u) => u.role === "Admin" && u.channels === "all"), "including an Admin with full access");
ok(users.json.items.some((u) => u.active === false), "and a disabled account, to exercise that state");

const leads = await call("GET", "/leads?limit=200", { token });
ok(leads.json.total >= 11, `seeded the pipeline (${leads.json.total} leads)`);
const stages = new Set(leads.json.items.map((l) => l.stage));
ok(stages.size >= 5, "spread across several stages", [...stages].join(", "));
ok(leads.json.items.some((l) => l.channel === "d2c" && l.conditions?.length), "with a D2C patient carrying known conditions");

const accounts = await call("GET", "/accounts?limit=200", { token });
ok(accounts.json.total >= 8, `seeded accounts (${accounts.json.total})`);

const inf = await call("GET", "/influencers?limit=50", { token });
ok(inf.json.total >= 6, `seeded commission tiers (${inf.json.total} partners)`);
ok(inf.json.items.some((i) => i.baseOverride !== null), "including one with an attributed-revenue override");

const opts = await call("GET", "/options", { token });
ok(opts.json.stages.length === 7 && opts.json.sources.length === 15, "pick-lists at factory settings");

section("Seeded data works end to end");
const sum = await call("GET", "/leads/summary", { token });
ok(sum.json.total === leads.json.total, "the pipeline summary counts every seeded lead");
ok(sum.json.won >= 1 && sum.json.lost >= 1, "with at least one won and one lost, so win rate is meaningful");
const payout = await call("GET", "/influencers/payout?range=30", { token });
ok(payout.json.totals.payout > 0, "seeded tiers produce a real payout figure");
ok(payout.json.channels.every((c) => c.influencers.length >= 1), "every channel has at least one partner");

/* ------------------------------------------------ error shape */
section("Errors are uniform");
const shapes = [
  ["401", await call("GET", "/users")],
  ["403", await call("POST", "/transactions/import", { token: (await call("POST", "/auth/login", { body: ADMIN })).json.token, body: { rows: [] } })],
  ["404", await call("GET", "/leads/6a82d8b567f25681f8534a99", { token })],
  ["400", await call("GET", "/leads/not-an-id", { token })],
];
for (const [code, r] of shapes) {
  ok(typeof r.json?.error === "string", `a ${r.status} carries an { error } string`, JSON.stringify(r.json));
}
ok((await call("GET", "/nope", { token })).status === 404, "an unknown route → 404");

/* ------------------------------------------------ cleanup */
section("Cleanup");
await wipe();
ok((await call("GET", `/leads?search=${TAG}&limit=200`, { token })).json.total === 0, "no test records left behind");

console.log(`\n${"─".repeat(46)}\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);

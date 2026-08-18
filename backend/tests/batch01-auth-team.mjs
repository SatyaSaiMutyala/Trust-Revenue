// Batch 01 — Auth & Team. Exercises every endpoint plus the guards and edge cases.
// Every assertion is scoped to fixtures tagged `batch01`, so the suite passes
// whether or not the database already holds seeded records.
const API = process.env.API_URL || "http://localhost:5000/api";
const ADMIN = { email: "venkata@mytrustlab.com", password: "UBMWjYp74zaW" };
const TAG = "batch01";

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

// ---------------------------------------------------------------- auth
section("POST /api/auth/login");
const login = await call("POST", "/auth/login", { body: ADMIN });
ok(login.status === 200, "admin logs in", `got ${login.status}`);
ok(!!login.json?.token, "returns a token");
ok(login.json?.user?.role === "Admin", "returns the user with role");
ok(login.json?.user?.password === undefined, "never returns the password hash");
const token = login.json.token;

// clear anything a previous run left behind
const wipe = async () => {
  const prev = await call("GET", `/users?search=${TAG}&limit=200`, { token });
  for (const u of prev.json.items || []) await call("DELETE", `/users/${u.id}`, { token });
};
await wipe();

ok((await call("POST", "/auth/login", { body: { ...ADMIN, password: "nope" } })).status === 401, "wrong password → 401");
ok((await call("POST", "/auth/login", { body: { email: ADMIN.email } })).status === 400, "missing password → 400");
ok((await call("POST", "/auth/login", { body: { email: "ghost@x.com", password: "y" } })).status === 401, "unknown email → 401");

section("GET /api/auth/me");
const me = await call("GET", "/auth/me", { token });
ok(me.status === 200 && me.json.user.email === ADMIN.email, "returns the signed-in user");
ok((await call("GET", "/auth/me")).status === 401, "no token → 401");
ok((await call("GET", "/auth/me", { token: "garbage" })).status === 401, "bad token → 401");

section("POST /api/auth/bootstrap");
const boot = await call("POST", "/auth/bootstrap", { body: { name: "x", email: "x@y.com", password: "123456" } });
ok(boot.status === 403, "self-disabled once users exist", `got ${boot.status}`);

// ---------------------------------------------------------------- create fixtures
section("POST /api/users");
const fixtures = [
  { name: `Priya Probe ${TAG}`, email: `priya.${TAG}@trustlab.co.in`, role: "Manager", channels: ["d2c", "hosp"] },
  { name: `Rahul Probe ${TAG}`, email: `rahul.${TAG}@trustlab.co.in`, role: "Analyst", channels: ["b2b", "corp"] },
  { name: `Sneha Probe ${TAG}`, email: `sneha.${TAG}@trustlab.co.in`, role: "Viewer", channels: ["govt"] },
  { name: `Wide Probe ${TAG}`, email: `wide.${TAG}@trustlab.co.in`, role: "Manager", channels: "all" },
];
const made = [];
for (const f of fixtures) {
  const r = await call("POST", "/users", { token, body: f });
  ok(r.status === 201, `creates ${f.role} ${f.name}`, JSON.stringify(r.json));
  if (r.json?.id) made.push(r.json);
}
ok((await call("POST", "/users", { token, body: fixtures[0] })).status === 409, "duplicate email → 409");
ok((await call("POST", "/users", { token, body: { name: "No Email" } })).status === 400, "missing email → 400");

// ---------------------------------------------------------------- the retrofit
section("GET /api/users — pagination");
const all = await call("GET", `/users?search=${TAG}&limit=200`, { token });
ok(all.status === 200, "responds 200");
const env = all.json || {};
ok(["items", "total", "page", "limit", "pages"].every((k) => k in env), "returns the standard envelope", JSON.stringify(Object.keys(env)));
ok(env.total === 4, "total counts the four fixtures", `got ${env.total}`);

const p1 = await call("GET", `/users?search=${TAG}&limit=2&page=1`, { token });
const p2 = await call("GET", `/users?search=${TAG}&limit=2&page=2`, { token });
ok(p1.json.items.length === 2, "page 1 honours limit=2", `got ${p1.json.items.length}`);
ok(p2.json.items.length === 2, "page 2 returns the rest", `got ${p2.json.items.length}`);
ok(p1.json.pages === 2, "reports 2 pages", `got ${p1.json.pages}`);
const overlap = p1.json.items.filter((a) => p2.json.items.some((b) => b.id === a.id));
ok(overlap.length === 0, "pages don't overlap");
ok((await call("GET", `/users?search=${TAG}&limit=999`, { token })).json.limit === 200, "limit is capped at 200");

section("GET /api/users — search & filters");
const s = await call("GET", `/users?search=priya.${TAG}`, { token });
ok(s.json.total === 1 && s.json.items[0].name.startsWith("Priya Probe"), "search matches email", JSON.stringify(s.json.items.map((i) => i.name)));
ok((await call("GET", `/users?search=${encodeURIComponent(`Rahul Probe ${TAG}`)}`, { token })).json.total === 1, "search matches name");
ok((await call("GET", "/users?search=zzzznothing", { token })).json.total === 0, "no match → empty page, not an error");
ok((await call("GET", "/users?search=(unclosed", { token })).status === 200, "regex metacharacters are escaped, not fatal");
ok((await call("GET", `/users?role=Analyst&search=${TAG}`, { token })).json.total === 1, "filters by role");
ok((await call("GET", `/users?active=false&search=${TAG}`, { token })).json.total === 0, "filters by active=false");
const chan = await call("GET", `/users?channel=govt&search=${TAG}`, { token });
ok(chan.json.total === 2, "channel filter includes 'all'-access users", `got ${chan.json.total}`);
const combo = await call("GET", `/users?role=Manager&search=priya.${TAG}&page=1&limit=5`, { token });
ok(combo.json.total === 1, "filters combine");

// ---------------------------------------------------------------- mutations
section("PATCH /api/users/:id");
const target = made[2]; // Sneha, Viewer
const patched = await call("PATCH", `/users/${target.id}`, { token, body: { role: "Analyst", channels: ["govt", "corp"] } });
ok(patched.status === 200 && patched.json.role === "Analyst", "updates role");
ok(patched.json.channels.length === 2, "updates channel access");
ok((await call("PATCH", `/users/${target.id}`, { token, body: { channels: ["not-a-channel"] } })).status === 400, "rejects an invalid channel id");

section("PATCH /api/users/:id/toggle");
const off = await call("PATCH", `/users/${target.id}/toggle`, { token });
ok(off.json.active === false, "disables the account");
ok((await call("GET", `/users?active=false&search=${TAG}`, { token })).json.total === 1, "disabled user now matches active=false");
const disabledLogin = await call("POST", "/auth/login", { body: { email: target.email, password: "trustlab123" } });
ok(disabledLogin.status === 403, "a disabled user cannot log in", `got ${disabledLogin.status}`);
await call("PATCH", `/users/${target.id}/toggle`, { token }); // back on

section("POST /api/users/:id/reset-password");
ok((await call("POST", `/users/${target.id}/reset-password`, { token, body: { password: "abc" } })).status === 400, "rejects a short password");
ok((await call("POST", `/users/${target.id}/reset-password`, { token, body: { password: "NewPass!2026" } })).status === 200, "sets a new password");
ok((await call("POST", "/auth/login", { body: { email: target.email, password: "NewPass!2026" } })).status === 200, "user logs in with the new password");

// ---------------------------------------------------------------- guards
section("Role guards");
const analyst = await call("POST", "/auth/login", { body: { email: target.email, password: "NewPass!2026" } });
const aTok = analyst.json.token;
ok((await call("GET", "/users", { token: aTok })).status === 200, "Analyst can read the team");
ok((await call("POST", "/users", { token: aTok, body: { name: "Nope", email: "nope@x.com" } })).status === 403, "Analyst cannot create");
ok((await call("PATCH", `/users/${made[0].id}`, { token: aTok, body: { role: "Admin" } })).status === 403, "Analyst cannot edit");
ok((await call("DELETE", `/users/${made[0].id}`, { token: aTok })).status === 403, "Analyst cannot delete");

section("Self-protection");
const meId = login.json.user.id;
ok((await call("PATCH", `/users/${meId}/toggle`, { token })).status === 400, "admin cannot disable themselves");
ok((await call("DELETE", `/users/${meId}`, { token })).status === 400, "admin cannot delete themselves");

section("POST /api/auth/change-password");
ok((await call("POST", "/auth/change-password", { token: aTok, body: { currentPassword: "wrong", newPassword: "Another!2026" } })).status === 401, "wrong current password → 401");
ok((await call("POST", "/auth/change-password", { token: aTok, body: { currentPassword: "NewPass!2026", newPassword: "Another!2026" } })).status === 200, "changes own password");
ok((await call("POST", "/auth/login", { body: { email: target.email, password: "Another!2026" } })).status === 200, "logs in with it");

// ---------------------------------------------------------------- cleanup
section("DELETE /api/users/:id — cleanup");
for (const u of made) {
  const r = await call("DELETE", `/users/${u.id}`, { token });
  ok(r.status === 200, `removes ${u.name}`);
}
ok((await call("DELETE", `/users/${made[0].id}`, { token })).status === 404, "deleting a gone user → 404");
const final = await call("GET", `/users?search=${TAG}`, { token });
ok(final.json.total === 0, "no fixtures left behind", `got ${final.json.total}`);

console.log(`\n${"─".repeat(46)}\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);

// Batch 03 — Leads pipeline. Self-cleaning: every record it creates is removed at the end.
const API = process.env.API_URL || "http://localhost:5001/api";
const ADMIN = { email: "venkata@mytrustlab.com", password: "UBMWjYp74zaW" };
const TAG = "batch03"; // every fixture carries this so cleanup can find them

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

// ---- clear anything a previous run left behind
for (const ch of ["d2c", "b2b", "corp", "govt", "hosp"]) {
  const prev = await call("GET", `/leads?channel=${ch}&search=${TAG}&limit=200`, { token });
  for (const l of prev.json.items || []) await call("DELETE", `/leads/${l.id}`, { token });
  const accs = await call("GET", `/accounts?channel=${ch}&search=${TAG}&limit=200`, { token });
  for (const a of accs.json.items || []) await call("DELETE", `/accounts/${a.id}`, { token });
}

/* ------------------------------------------------ create */
section("POST /api/leads");
const d2cLead = await call("POST", "/leads", {
  token,
  body: {
    channel: "d2c", title: "Mr.", firstName: "Ravi", lastName: `Teja ${TAG}`,
    dob: "1968-01-20", gender: "Male", phone: "98480 11223", value: 8000,
    source: "Health camp", owner: "Priya Nair", stage: "Qualified",
    city: "Hyderabad", state: "Telangana", pincode: "500072", conditions: ["BP", "Sugar"],
  },
});
ok(d2cLead.status === 201, "creates a D2C patient lead", JSON.stringify(d2cLead.json));
ok(d2cLead.json.name === `Mr. Ravi Teja ${TAG}`, "composes the display name from title + first + last", d2cLead.json.name);
ok(d2cLead.json.conditions.length === 2, "stores known conditions");

const orgLead = await call("POST", "/leads", {
  token,
  body: { channel: "b2b", name: `Nova Reference Lab ${TAG}`, contact: "Dr. Rakesh Menon", phone: "90000 03003", value: 180000, source: "Partner outreach", owner: "Rahul Verma", stage: "Negotiation", pincode: "500081" },
});
ok(orgLead.status === 201 && orgLead.json.name.includes("Nova"), "creates an organization lead");

const defaulted = await call("POST", "/leads", { token, body: { channel: "corp", name: `Stageless ${TAG}` } });
ok(defaulted.json.stage === "New", "defaults to the first configured stage", defaulted.json.stage);

ok((await call("POST", "/leads", { token, body: { name: `No channel ${TAG}` } })).status === 400, "missing channel → 400");
ok((await call("POST", "/leads", { token, body: { channel: "d2c" } })).status === 400, "D2C with no name parts → 400");
ok((await call("POST", "/leads", { token, body: { channel: "d2c", firstName: "X", stage: "Imaginary" } })).status === 400, "unknown stage → 400");
ok((await call("POST", "/leads", { token, body: { channel: "d2c", firstName: "X", pincode: "12" } })).status === 400, "bad pincode → 400");

/* ------------------------------------------------ list */
section("GET /api/leads");
const all = await call("GET", `/leads?search=${TAG}&limit=200`, { token });
ok(["items", "total", "page", "limit", "pages"].every((k) => k in all.json), "standard envelope");
ok(all.json.total === 3, "returns the three fixtures", `got ${all.json.total}`);

const byChannel = await call("GET", `/leads?channel=d2c&search=${TAG}`, { token });
ok(byChannel.json.items.every((l) => l.channel === "d2c"), "channel filter");
ok((await call("GET", `/leads?stage=Qualified&search=${TAG}`, { token })).json.total === 1, "stage filter");
ok((await call("GET", `/leads?owner=Rahul%20Verma&search=${TAG}`, { token })).json.total === 1, "owner filter");
ok((await call("GET", `/leads?source=Health%20camp&search=${TAG}`, { token })).json.total === 1, "source filter");
ok((await call("GET", `/leads?search=${encodeURIComponent(`Nova Reference Lab ${TAG}`)}`, { token })).json.total === 1, "search matches name");
ok((await call("GET", "/leads?search=90000%2003003", { token })).json.total === 1, "search matches phone");
ok((await call("GET", "/leads?search=(unclosed", { token })).status === 200, "regex metacharacters escaped");

const p1 = await call("GET", `/leads?search=${TAG}&limit=2&page=1`, { token });
const p2 = await call("GET", `/leads?search=${TAG}&limit=2&page=2`, { token });
ok(p1.json.items.length === 2 && p2.json.items.length === 1, "paginates");
ok(p1.json.pages === 2, "reports page count");
ok(p1.json.items.filter((a) => p2.json.items.some((b) => b.id === a.id)).length === 0, "pages don't overlap");

/* ------------------------------------------------ summary */
section("GET /api/leads/summary");
const sum = await call("GET", "/leads/summary", { token });
ok(sum.status === 200, "responds 200");
ok(Array.isArray(sum.json.byStage), "returns per-stage breakdown");
ok(sum.json.byStage.length >= 7, "includes every configured stage, even empty ones", `got ${sum.json.byStage.length}`);
ok(sum.json.byStage[0].stage === "New", "stages come back in pipeline order");
ok(sum.json.total >= 3, "counts leads");
const stageSum = sum.json.byStage.reduce((t, s) => t + s.count, 0);
ok(stageSum === sum.json.total, "per-stage counts sum to the total", `${stageSum} vs ${sum.json.total}`);
ok(sum.json.open + sum.json.won + sum.json.lost === sum.json.total, "open + won + lost = total");
ok(typeof sum.json.winRate === "number", "returns a win rate");

const d2cSum = await call("GET", "/leads/summary?channel=d2c", { token });
ok(d2cSum.json.channel === "d2c" && d2cSum.json.total <= sum.json.total, "summary can be scoped to a channel");

/* ------------------------------------------------ stage moves */
section("PATCH /api/leads/:id/stage");
const moved = await call("PATCH", `/leads/${d2cLead.json.id}/stage`, { token, body: { stage: "Proposal" } });
ok(moved.status === 200 && moved.json.stage === "Proposal", "moves a card between columns");
ok(moved.json.name === d2cLead.json.name, "leaves the rest of the lead untouched");
ok((await call("PATCH", `/leads/${d2cLead.json.id}/stage`, { token, body: { stage: "Nope" } })).status === 400, "rejects an unconfigured stage");
ok((await call("PATCH", `/leads/${d2cLead.json.id}/stage`, { token, body: {} })).status === 400, "stage is required");

const afterMove = await call("GET", "/leads/summary?channel=d2c", { token });
ok(afterMove.json.byStage.find((s) => s.stage === "Proposal").count >= 1, "summary reflects the move");

/* ------------------------------------------------ update */
section("PATCH /api/leads/:id");
const upd = await call("PATCH", `/leads/${orgLead.json.id}`, { token, body: { value: 250000, owner: "Priya Nair" } });
ok(upd.json.value === 250000 && upd.json.owner === "Priya Nair", "updates fields");
const chAttempt = await call("PATCH", `/leads/${orgLead.json.id}`, { token, body: { channel: "govt" } });
ok(chAttempt.json.channel === "b2b", "channel is immutable");
const renamed = await call("PATCH", `/leads/${d2cLead.json.id}`, { token, body: { firstName: "Ravindra" } });
ok(renamed.json.name.includes("Ravindra"), "display name recomposes when the person's parts change", renamed.json.name);

/* ------------------------------------------------ convert */
section("POST /api/leads/:id/convert");
const conv = await call("POST", `/leads/${orgLead.json.id}/convert`, { token });
ok(conv.status === 201, "converts a lead");
ok(conv.json.account?.name === upd.json.name, "the account carries the lead's name");
ok(conv.json.account?.leadId === orgLead.json.id, "the account links back to the lead");
ok(/^\d{4}-\d{2}-\d{2}$/.test(conv.json.account?.since || ""), "stamps a customer-since date");
ok((await call("GET", `/leads?search=${encodeURIComponent(`Nova Reference Lab ${TAG}`)}`, { token })).json.total === 0, "the lead leaves the pipeline");
ok((await call("GET", `/accounts?search=${encodeURIComponent(`Nova Reference Lab ${TAG}`)}`, { token })).json.total === 1, "and appears under accounts");
ok((await call("POST", `/leads/${orgLead.json.id}/convert`, { token })).status === 404, "converting it twice → 404");

/* ------------------------------------------------ scoping (the bug this batch closed) */
section("Channel scoping");
await call("POST", "/users", { token, body: { name: "D2C Only", email: `d2conly.${TAG}@trustlab.co.in`, role: "Manager", channels: ["d2c"] } });
const lim = await call("POST", "/auth/login", { body: { email: `d2conly.${TAG}@trustlab.co.in`, password: "trustlab123" } });
const lTok = lim.json.token;

const lList = await call("GET", "/leads?limit=200", { token: lTok });
ok(lList.json.items.every((l) => l.channel === "d2c"), "sees only their own channel by default");
const bypass = await call("GET", "/leads?channel=corp", { token: lTok });
ok(bypass.status === 403, "asking for another channel is refused, not silently served", `got ${bypass.status}`);
ok((await call("GET", "/leads/summary?channel=corp", { token: lTok })).status === 403, "summary refuses it too");
ok((await call("POST", "/leads", { token: lTok, body: { channel: "corp", name: `Sneaky ${TAG}` } })).status === 403, "cannot create in another channel");
ok((await call("PATCH", `/leads/${defaulted.json.id}`, { token: lTok, body: { value: 1 } })).status === 403, "cannot edit another channel's lead");
ok((await call("DELETE", `/leads/${defaulted.json.id}`, { token: lTok })).status === 403, "cannot delete another channel's lead");

section("Role guards");
await call("POST", "/users", { token, body: { name: "Read Only", email: `viewer.${TAG}@trustlab.co.in`, role: "Viewer", channels: "all" } });
const vTok = (await call("POST", "/auth/login", { body: { email: `viewer.${TAG}@trustlab.co.in`, password: "trustlab123" } })).json.token;
ok((await call("GET", "/leads", { token: vTok })).status === 200, "Viewer can read the pipeline");
ok((await call("POST", "/leads", { token: vTok, body: { channel: "d2c", firstName: "No" } })).status === 403, "Viewer cannot create");
ok((await call("PATCH", `/leads/${d2cLead.json.id}/stage`, { token: vTok, body: { stage: "Won" } })).status === 403, "Viewer cannot move cards");

section("Not found");
ok((await call("GET", "/leads/summary", { token })).status === 200, "static route isn't captured by /:id");
ok((await call("PATCH", "/leads/6a82d8b567f25681f8534a99", { token, body: { value: 1 } })).status === 404, "unknown id → 404");
ok((await call("DELETE", "/leads/not-an-id", { token })).status === 400, "malformed id → 400");

/* ------------------------------------------------ cleanup */
section("Cleanup");
const leftLeads = await call("GET", `/leads?search=${TAG}&limit=200`, { token });
for (const l of leftLeads.json.items) await call("DELETE", `/leads/${l.id}`, { token });
const leftAccs = await call("GET", `/accounts?search=${TAG}&limit=200`, { token });
for (const a of leftAccs.json.items) await call("DELETE", `/accounts/${a.id}`, { token });
const leftUsers = await call("GET", `/users?search=${TAG}`, { token });
for (const u of leftUsers.json.items) await call("DELETE", `/users/${u.id}`, { token });

ok((await call("GET", `/leads?search=${TAG}&limit=200`, { token })).json.total === 0, "no leads left behind");
ok((await call("GET", `/accounts?search=${TAG}&limit=200`, { token })).json.total === 0, "no accounts left behind");
ok((await call("GET", `/users?search=${TAG}`, { token })).json.total === 0, "no users left behind");

console.log(`\n${"─".repeat(46)}\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);

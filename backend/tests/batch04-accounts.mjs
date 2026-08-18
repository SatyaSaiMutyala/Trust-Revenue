// Batch 04 — Accounts. Self-cleaning: every record it creates is removed at the end.
// Needs the sample ledger loaded so the metrics endpoint has something to aggregate.
const API = process.env.API_URL || "http://localhost:5000/api";
const ADMIN = { email: "venkata@mytrustlab.com", password: "UBMWjYp74zaW" };
const TAG = "batch04";

let pass = 0, fail = 0;
const ok = (cond, label, detail = "") => {
  if (cond) { pass++; console.log(`  ✓ ${label}`); }
  else { fail++; console.log(`  ✗ ${label}${detail ? "  → " + detail : ""}`); }
};
const section = (t) => console.log(`\n${t}`);
const near = (a, b, tol = 0.01) => Math.abs(a - b) <= tol;

async function call(method, path, { token, body, raw } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (raw) return { status: res.status, text: await res.text(), headers: res.headers };
  let json = null;
  try { json = await res.json(); } catch { /* ignore */ }
  return { status: res.status, json };
}

const token = (await call("POST", "/auth/login", { body: ADMIN })).json.token;

// clear anything a previous run left behind
const wipe = async () => {
  for (const path of ["/accounts", "/leads"]) {
    const prev = await call("GET", `${path}?search=${TAG}&limit=200`, { token });
    for (const r of prev.json.items || []) await call("DELETE", `${path}/${r.id}`, { token });
  }
  const users = await call("GET", `/users?search=${TAG}`, { token });
  for (const u of users.json.items || []) await call("DELETE", `/users/${u.id}`, { token });
};
await wipe();

/* ------------------------------------------------ create */
section("POST /api/accounts");
const b2b = await call("POST", "/accounts", {
  token,
  body: { channel: "b2b", name: `Sunrise Diagnostics ${TAG}`, contact: "Dr. Rakesh Menon", phone: "90000 04004", city: "Hyderabad", state: "Telangana", pincode: "500081", owner: "Rahul Verma", value: 180000, since: "2026-04-02" },
});
ok(b2b.status === 201, "creates an account", JSON.stringify(b2b.json));

const corp = await call("POST", "/accounts", {
  token, body: { channel: "corp", name: `Infosys Ltd ${TAG}`, contact: "HR Wellness", owner: "Rahul Verma", value: 250000 },
});
ok(corp.status === 201, "creates a second account on another channel");

ok((await call("POST", "/accounts", { token, body: { name: `No channel ${TAG}` } })).status === 400, "missing channel → 400");
ok((await call("POST", "/accounts", { token, body: { channel: "b2b" } })).status === 400, "missing name → 400");
ok((await call("POST", "/accounts", { token, body: { channel: "nope", name: "x" } })).status === 400, "invalid channel → 400");

/* ------------------------------------------------ list */
section("GET /api/accounts");
const all = await call("GET", `/accounts?search=${TAG}&limit=200`, { token });
ok(["items", "total", "page", "limit", "pages"].every((k) => k in all.json), "standard envelope");
ok(all.json.total === 2, "returns both fixtures", `got ${all.json.total}`);
ok((await call("GET", `/accounts?channel=b2b&search=${TAG}`, { token })).json.total === 1, "channel filter");
ok((await call("GET", `/accounts?owner=Rahul%20Verma&search=${TAG}`, { token })).json.total === 2, "owner filter");
ok((await call("GET", `/accounts?search=${encodeURIComponent(`Sunrise Diagnostics ${TAG}`)}`, { token })).json.total === 1, "search matches name");
ok((await call("GET", "/accounts?search=90000%2004004", { token })).json.total === 1, "search matches phone");
ok((await call("GET", "/accounts?search=(unclosed", { token })).status === 200, "regex metacharacters escaped");

const p1 = await call("GET", `/accounts?search=${TAG}&limit=1&page=1`, { token });
const p2 = await call("GET", `/accounts?search=${TAG}&limit=1&page=2`, { token });
ok(p1.json.items.length === 1 && p2.json.items.length === 1, "paginates");
ok(p1.json.pages === 2, "reports page count");
ok(p1.json.items[0].id !== p2.json.items[0].id, "pages don't overlap");

/* ------------------------------------------------ summary */
section("GET /api/accounts/summary");
const sum = await call("GET", "/accounts/summary", { token });
ok(sum.status === 200, "responds 200");
ok(sum.json.total >= 2, "counts accounts");
ok(near(sum.json.annualRunRate, sum.json.monthlyValue * 12, 1), "annual run-rate = monthly × 12");
ok(near(sum.json.avgPerAccount, sum.json.monthlyValue / sum.json.total, 0.01), "average = monthly / count");
ok(Array.isArray(sum.json.byChannel), "breaks down by channel");
const chTotal = sum.json.byChannel.reduce((t, c) => t + c.count, 0);
ok(chTotal === sum.json.total, "per-channel counts sum to the total", `${chTotal} vs ${sum.json.total}`);

const b2bSum = await call("GET", "/accounts/summary?channel=b2b", { token });
ok(b2bSum.json.channel === "b2b", "can be scoped to one channel");
ok(b2bSum.json.byChannel.length === 1, "a scoped summary rolls up only that channel");
ok(b2bSum.json.monthlyValue >= 180000, "scoped value reflects that channel only");

/* ------------------------------------------------ metrics */
section("GET /api/accounts/:id/metrics");
const empty = await call("GET", `/accounts/${b2b.json.id}/metrics`, { token });
ok(empty.status === 200, "responds 200");
ok(empty.json.series.length === 12, "returns 12 months", `got ${empty.json.series?.length}`);
ok(empty.json.series.every((s) => /^\d{4}-\d{2}$/.test(s.month)), "each point carries a yyyy-mm key");
ok(empty.json.series[11].month === new Date().toISOString().slice(0, 7), "the last point is the current month");
ok(empty.json.empty === true, "flags an account with nothing billed against it");
ok(empty.json.total === 0, "and totals zero rather than inventing a projection");

// an account named after a real client in the ledger should aggregate real revenue
const ledgerClient = (await call("GET", "/transactions?channel=b2b&limit=1", { token })).json.items[0].client;
const real = await call("POST", "/accounts", { token, body: { channel: "b2b", name: ledgerClient, owner: `${TAG} owner`, value: 1 } });
const realMetrics = await call("GET", `/accounts/${real.json.id}/metrics`, { token });
ok(realMetrics.json.empty === false, `aggregates real ledger revenue for "${ledgerClient}"`);
ok(realMetrics.json.total > 0, "total is non-zero");
const seriesSum = realMetrics.json.series.reduce((t, s) => t + s.v, 0);
ok(near(seriesSum, realMetrics.json.total, 1), "series sums to the total");
ok(near(realMetrics.json.avg, realMetrics.json.total / 12, 0.01), "avg = total / 12");
ok(realMetrics.json.best.v === Math.max(...realMetrics.json.series.map((s) => s.v)), "best month is the highest point");
ok(realMetrics.json.series.some((s) => s.n > 0), "reports transaction counts per month");

// cross-check against the ledger itself
const ledgerTotal = (await call("GET", `/transactions?channel=b2b&party=${encodeURIComponent(ledgerClient)}&range=400&limit=1`, { token })).json.revenue;
ok(near(realMetrics.json.total, ledgerTotal, 1), "matches the ledger's own total for that client", `${realMetrics.json.total} vs ${ledgerTotal}`);

// D2C must match on patient, not champion
const d2cRow = (await call("GET", "/transactions?channel=d2c&limit=1", { token })).json.items[0];
const patientAcct = await call("POST", "/accounts", { token, body: { channel: "d2c", name: d2cRow.patient, owner: `${TAG} owner`, value: 1 } });
const patientMetrics = await call("GET", `/accounts/${patientAcct.json.id}/metrics`, { token });
ok(patientMetrics.json.total > 0, "a D2C account aggregates on the patient column");
const championAcct = await call("POST", "/accounts", { token, body: { channel: "d2c", name: d2cRow.champion, owner: `${TAG} owner`, value: 1 } });
const championMetrics = await call("GET", `/accounts/${championAcct.json.id}/metrics`, { token });
ok(championMetrics.json.total === 0, "and not on the champion column", `champion "${d2cRow.champion}" returned ${championMetrics.json.total}`);

/* ------------------------------------------------ metrics export */
section("GET /api/accounts/:id/metrics/export");
const csv = await call("GET", `/accounts/${real.json.id}/metrics/export`, { token, raw: true });
ok(csv.status === 200, "responds 200");
ok((csv.headers.get("content-type") || "").includes("text/csv"), "sends text/csv");
ok((csv.headers.get("content-disposition") || "").includes("metrics_"), "sets a filename");
const lines = csv.text.trim().split("\n");
ok(lines[0] === "Month,Sales,Transactions", "has the header row", lines[0]);
ok(lines.length === 14, "12 months + header + total", `got ${lines.length}`);
ok(lines[13].startsWith("Total,"), "ends with a total row");
const csvTotal = Number(lines[13].split(",")[1]);
ok(near(csvTotal, realMetrics.json.total, 1), "CSV total matches the JSON total");

/* ------------------------------------------------ update / delete */
section("PATCH & DELETE");
const upd = await call("PATCH", `/accounts/${corp.json.id}`, { token, body: { value: 300000, owner: "Priya Nair" } });
ok(upd.json.value === 300000 && upd.json.owner === "Priya Nair", "updates fields");
ok((await call("PATCH", `/accounts/${corp.json.id}`, { token, body: { channel: "govt" } })).json.channel === "corp", "channel is immutable");
ok((await call("PATCH", "/accounts/6a82d8b567f25681f8534a99", { token, body: { value: 1 } })).status === 404, "unknown id → 404");
ok((await call("DELETE", "/accounts/not-an-id", { token })).status === 400, "malformed id → 400");

/* ------------------------------------------------ scoping & guards */
section("Channel scoping");
await call("POST", "/users", { token, body: { name: "B2B Only", email: `b2bonly.${TAG}@trustlab.co.in`, role: "Manager", channels: ["b2b"] } });
const lTok = (await call("POST", "/auth/login", { body: { email: `b2bonly.${TAG}@trustlab.co.in`, password: "trustlab123" } })).json.token;

ok((await call("GET", "/accounts?limit=200", { token: lTok })).json.items.every((a) => a.channel === "b2b"), "sees only their channel");
ok((await call("GET", "/accounts?channel=corp", { token: lTok })).status === 403, "asking for another channel is refused");
ok((await call("GET", "/accounts/summary?channel=corp", { token: lTok })).status === 403, "summary refuses it too");
ok((await call("GET", `/accounts/${corp.json.id}/metrics`, { token: lTok })).status === 403, "cannot read metrics outside their channels");
ok((await call("GET", `/accounts/${corp.json.id}/metrics/export`, { token: lTok })).status === 403, "cannot export them either");
ok((await call("POST", "/accounts", { token: lTok, body: { channel: "corp", name: `Sneaky ${TAG}` } })).status === 403, "cannot create in another channel");
ok((await call("PATCH", `/accounts/${corp.json.id}`, { token: lTok, body: { value: 1 } })).status === 403, "cannot edit another channel's account");
ok((await call("DELETE", `/accounts/${corp.json.id}`, { token: lTok })).status === 403, "cannot delete it");

section("Role guards");
await call("POST", "/users", { token, body: { name: "Read Only", email: `viewer.${TAG}@trustlab.co.in`, role: "Viewer", channels: "all" } });
const vTok = (await call("POST", "/auth/login", { body: { email: `viewer.${TAG}@trustlab.co.in`, password: "trustlab123" } })).json.token;
ok((await call("GET", "/accounts", { token: vTok })).status === 200, "Viewer can read accounts");
ok((await call("GET", `/accounts/${real.json.id}/metrics`, { token: vTok })).status === 200, "Viewer can read metrics");
ok((await call("POST", "/accounts", { token: vTok, body: { channel: "b2b", name: "No" } })).status === 403, "Viewer cannot create");
ok((await call("DELETE", `/accounts/${real.json.id}`, { token: vTok })).status === 403, "Viewer cannot delete");

section("Lead → account handover");
const lead = await call("POST", "/leads", { token, body: { channel: "hosp", name: `Handover Clinic ${TAG}`, contact: "Admin", value: 70000, pincode: "500018", owner: "Priya Nair" } });
const conv = await call("POST", `/leads/${lead.json.id}/convert`, { token });
ok(conv.status === 201, "a converted lead lands in accounts");
const found = await call("GET", `/accounts?search=Handover`, { token });
ok(found.json.total === 1 && found.json.items[0].value === 70000, "carrying its estimated value across");
ok(found.json.items[0].leadId === lead.json.id, "and a link back to the lead");

/* ------------------------------------------------ cleanup */
section("Cleanup");
for (const name of [ledgerClient, d2cRow.patient, d2cRow.champion]) {
  const hits = await call("GET", `/accounts?search=${encodeURIComponent(name)}&limit=50`, { token });
  for (const a of (hits.json.items || []).filter((x) => x.owner === `${TAG} owner`)) {
    await call("DELETE", `/accounts/${a.id}`, { token });
  }
}
await wipe();
ok((await call("GET", `/accounts?search=${TAG}&limit=200`, { token })).json.total === 0, "no accounts left behind");
ok((await call("GET", `/users?search=${TAG}`, { token })).json.total === 0, "no users left behind");
const strays = await call("GET", `/accounts?owner=${encodeURIComponent(`${TAG} owner`)}&limit=50`, { token });
ok(strays.json.total === 0, "no metric-probe accounts left behind", `${strays.json.total} remain`);

console.log(`\n${"─".repeat(46)}\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);

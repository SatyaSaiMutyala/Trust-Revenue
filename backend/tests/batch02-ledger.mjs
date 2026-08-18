// Batch 02 — Ledger & dashboard aggregates.
// Assumes the sample ledger is loaded: node scripts/load-sample-ledger.mjs
//
// The import tests write probe rows. There is deliberately no DELETE endpoint for
// transactions (the ledger is sourced data), so the suite clears its own probes
// straight from the collection — otherwise a second run would see them as updates
// rather than inserts and report false failures.
import "dotenv/config";
import mongoose from "mongoose";
import Transaction from "../src/models/Transaction.js";

const API = process.env.API_URL || "http://localhost:5000/api";
const ADMIN = { email: "venkata@mytrustlab.com", password: "UBMWjYp74zaW" };
const PROBES = { $or: [{ barcode: /^TEST-IMPORT-/ }, { barcode: /^BAD-/ }, { barcode: /^H\d+$/ }] };

await mongoose.connect(process.env.MONGO_URI);
await Transaction.deleteMany(PROBES);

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

/* ------------------------------------------------ import */
section("POST /api/transactions/import");
const sampleRow = {
  date: new Date().toISOString().slice(0, 10),
  channel: "d2c",
  barcode: "TEST-IMPORT-0001",
  patient: "Import Test Patient",
  doctor: "Dr. Test",
  champion: "Champion Test",
  test: "Batch02 Probe Test",
  mrp: 1000, l2l: 500, discount: 100, paid: 900,
};

const imp1 = await call("POST", "/transactions/import", { token, body: { rows: [sampleRow] } });
ok(imp1.status === 200 && imp1.json.inserted === 1, "inserts a new row", JSON.stringify(imp1.json));

const imp2 = await call("POST", "/transactions/import", { token, body: { rows: [sampleRow] } });
ok(imp2.json.inserted === 0, "re-sending the same row does not duplicate", JSON.stringify(imp2.json));

const imp3 = await call("POST", "/transactions/import", { token, body: { rows: [{ ...sampleRow, paid: 950 }] } });
ok(imp3.json.updated === 1, "re-sending with a changed value updates in place");

const bad = await call("POST", "/transactions/import", {
  token,
  body: { rows: [
    { ...sampleRow, barcode: "BAD-1", date: "12-08-2026" },
    { ...sampleRow, barcode: "BAD-2", channel: "nope" },
    { ...sampleRow, barcode: "BAD-3", mrp: "free" },
    { ...sampleRow, barcode: "" },
  ] },
});
ok(bad.json.rejected === 4, "rejects malformed rows individually", JSON.stringify(bad.json.invalid));
ok(bad.json.invalid.every((i) => typeof i.error === "string"), "each rejection says why");
ok(bad.json.inserted === 0, "nothing from a fully-invalid batch is written");

const mixed = await call("POST", "/transactions/import", {
  token,
  body: { rows: [{ ...sampleRow, barcode: "TEST-IMPORT-0002" }, { ...sampleRow, barcode: "BAD-4", date: "nope" }] },
});
ok(mixed.json.inserted === 1 && mixed.json.rejected === 1, "a mixed batch writes the good rows and reports the bad");

ok((await call("POST", "/transactions/import", { token, body: { rows: [] } })).status === 400, "empty rows → 400");
ok((await call("POST", "/transactions/import", { token, body: { rows: "nope" } })).status === 400, "non-array rows → 400");
const huge = { rows: Array.from({ length: 5001 }, (_, i) => ({ ...sampleRow, barcode: "H" + i })) };
ok((await call("POST", "/transactions/import", { token, body: huge })).status === 413, "over 5000 rows → 413");

/* ------------------------------------------------ list */
section("GET /api/transactions");
const base = await call("GET", "/transactions?range=30", { token });
ok(base.status === 200, "responds 200");
ok(["items", "total", "revenue", "page", "limit", "pages"].every((k) => k in base.json), "standard envelope + revenue");
ok(base.json.total > 1400, `has the sample ledger (${base.json.total} rows)`);
ok(base.json.items.length === 12, "default page size is 12", `got ${base.json.items.length}`);
ok(base.json.items.every((r) => r.id && !r._id), "items expose id, not _id");
ok(base.json.items.every((r) => "party" in r && "real" in r), "derived party + real are returned");

const pg1 = await call("GET", "/transactions?range=30&limit=25&page=1", { token });
const pg2 = await call("GET", "/transactions?range=30&limit=25&page=2", { token });
ok(pg1.json.items.length === 25, "honours limit");
const dupes = pg1.json.items.filter((a) => pg2.json.items.some((b) => b.id === a.id));
ok(dupes.length === 0, "pages don't overlap");
ok(pg1.json.pages === Math.ceil(pg1.json.total / 25), "page count is consistent");

section("GET /api/transactions — filters");
const d2c = await call("GET", "/transactions?range=30&channel=d2c", { token });
ok(d2c.json.items.every((r) => r.channel === "d2c"), "channel filter");
ok(d2c.json.total < base.json.total, "channel filter narrows the set");

const oneTest = base.json.items[0].test;
const byTest = await call("GET", `/transactions?range=30&test=${encodeURIComponent(oneTest)}`, { token });
ok(byTest.json.items.every((r) => r.test === oneTest), "test filter");

const oneDoc = base.json.items[0].doctor;
const byDoc = await call("GET", `/transactions?range=30&doctor=${encodeURIComponent(oneDoc)}`, { token });
ok(byDoc.json.items.every((r) => r.doctor === oneDoc), "doctor filter");

const oneParty = d2c.json.items[0].party;
const byParty = await call("GET", `/transactions?range=30&channel=d2c&party=${encodeURIComponent(oneParty)}`, { token });
ok(byParty.json.total > 0 && byParty.json.items.every((r) => r.party === oneParty), "party filter matches the derived column");

const today = new Date().toISOString().slice(0, 10);
const dated = await call("GET", `/transactions?from=${today}&to=${today}`, { token });
ok(dated.json.items.every((r) => r.date === today), "from/to date window");

const term = base.json.items[0].patient.split(" ")[0];
const searched = await call("GET", `/transactions?range=30&search=${encodeURIComponent(term)}`, { token });
ok(searched.json.total > 0, `search finds "${term}"`);
ok(searched.json.items.every((r) => (r.patient + r.barcode).toLowerCase().includes(term.toLowerCase())), "search matches patient or barcode");
ok((await call("GET", "/transactions?range=30&search=(unclosed", { token })).status === 200, "regex metacharacters are escaped");
ok((await call("GET", "/transactions?range=30&search=zzzznothing", { token })).json.total === 0, "no match → empty page");

const combo = await call("GET", `/transactions?range=30&channel=d2c&test=${encodeURIComponent(oneTest)}&limit=5`, { token });
ok(combo.json.items.every((r) => r.channel === "d2c" && r.test === oneTest), "filters combine");

section("GET /api/transactions — sorting");
const dDesc = (await call("GET", "/transactions?range=30&sort=date&dir=desc&limit=50", { token })).json.items.map((r) => r.date);
ok(dDesc.every((d, i) => i === 0 || dDesc[i - 1] >= d), "date desc is the default order");
const dAsc = (await call("GET", "/transactions?range=30&sort=date&dir=asc&limit=50", { token })).json.items.map((r) => r.date);
ok(dAsc.every((d, i) => i === 0 || dAsc[i - 1] <= d), "date asc");
const paid = (await call("GET", "/transactions?range=30&sort=paid&dir=desc&limit=50", { token })).json.items.map((r) => r.paid);
ok(paid.every((v, i) => i === 0 || paid[i - 1] >= v), "sorts by paid");
const real = (await call("GET", "/transactions?range=30&sort=real&dir=asc&limit=50", { token })).json.items.map((r) => r.real);
ok(real.every((v, i) => i === 0 || real[i - 1] <= v), "sorts by the derived realization");
const party = (await call("GET", "/transactions?range=30&channel=d2c&sort=party&dir=asc&limit=50", { token })).json.items.map((r) => r.party);
ok(party.every((v, i) => i === 0 || party[i - 1] <= v), "sorts by the derived party");
ok((await call("GET", "/transactions?range=30&sort=;drop", { token })).status === 200, "an unknown sort key falls back safely");

/* ------------------------------------------------ filters endpoint */
section("GET /api/transactions/filters");
const f = await call("GET", "/transactions/filters?range=30&channel=d2c", { token });
ok(f.status === 200, "responds 200");
ok(Array.isArray(f.json.tests) && f.json.tests.length > 5, "returns distinct tests");
ok(Array.isArray(f.json.doctors) && f.json.doctors.length > 0, "returns distinct doctors");
ok(Array.isArray(f.json.parties) && f.json.parties.length > 0, "returns distinct parties");
ok(!f.json.parties.includes("—"), "placeholder party is excluded");
ok(/^\d{4}-\d{2}-\d{2}$/.test(f.json.minDate) && f.json.maxDate >= f.json.minDate, "returns the date bounds");

/* ------------------------------------------------ summary */
section("GET /api/transactions/summary");
const sum = await call("GET", "/transactions/summary?range=7", { token });
ok(sum.status === 200, "responds 200");
ok(sum.json.current.n > 0, "current window has rows");
ok(sum.json.previous.n > 0, "previous window has rows (powers the deltas)");
ok(sum.json.byChannel.length === 5, "rolls up all five channels", `got ${sum.json.byChannel.length}`);
ok(sum.json.byDate.length > 0, "returns the daily series");
ok(sum.json.topTests.length > 0 && sum.json.topParties.length > 0, "returns top tests and parties");
ok(sum.json.volTests.length > 0, "returns test volume counts");

const chSum = sum.json.byChannel.reduce((t, c) => t + c.rev, 0);
ok(near(chSum, sum.json.current.rev, 1), "per-channel revenue sums to the total", `${chSum} vs ${sum.json.current.rev}`);
const dateSum = sum.json.byDate.reduce((t, d) => t + d.v, 0);
ok(near(dateSum, sum.json.current.rev, 1), "daily series sums to the total", `${dateSum} vs ${sum.json.current.rev}`);

const c = sum.json.current;
ok(near(c.margin, c.rev - c.l2l, 1), "margin = revenue − lab-to-lab cost");
ok(near(c.real, (100 * c.rev) / c.mrp, 0.001), "realization = revenue / MRP");
ok(near(c.avg, c.rev / c.n, 0.001), "avg ticket = revenue / txns");

const d2cSum = await call("GET", "/transactions/summary?range=7&channel=d2c", { token });
const d2cRow = sum.json.byChannel.find((x) => x.channel === "d2c");
ok(near(d2cSum.json.current.rev, d2cRow.rev, 1), "channel-scoped summary matches the rollup row");

/* ------------------------------------------------ export */
section("GET /api/transactions/export");
const csv = await call("GET", "/transactions/export?range=30&channel=govt", { token, raw: true });
ok(csv.status === 200, "responds 200");
ok((csv.headers.get("content-type") || "").includes("text/csv"), "sends text/csv");
ok((csv.headers.get("content-disposition") || "").includes("ledger_govt.csv"), "sets a filename");
const csvLines = csv.text.trim().split("\n");
ok(csvLines[0].startsWith("Date,Barcode,Patient,Party"), "has the header row");
const govt = await call("GET", "/transactions?range=30&channel=govt&limit=1", { token });
ok(csvLines.length - 1 === govt.json.total, "exports every filtered row, not just one page", `${csvLines.length - 1} vs ${govt.json.total}`);

/* ------------------------------------------------ single record */
section("GET /api/transactions/:id");
const oneId = base.json.items[0].id;
const one = await call("GET", `/transactions/${oneId}`, { token });
ok(one.status === 200 && one.json.id === oneId, "returns the record");
ok(one.json.party !== undefined, "includes the party virtual");
ok((await call("GET", "/transactions/6a82d8b567f25681f8534a99", { token })).status === 404, "unknown id → 404");
ok((await call("GET", "/transactions/not-an-id", { token })).status === 400, "malformed id → 400");
ok((await call("GET", "/transactions/summary", { token })).status === 200, "static routes aren't captured by /:id");

/* ------------------------------------------------ scoping & guards */
section("Channel scoping & role guards");
await call("POST", "/users", { token, body: { name: "Govt Only", email: "govtonly.batch02@trustlab.co.in", role: "Analyst", channels: ["govt"] } });
const limited = await call("POST", "/auth/login", { body: { email: "govtonly.batch02@trustlab.co.in", password: "trustlab123" } });
const lTok = limited.json.token;

const lList = await call("GET", "/transactions?range=30", { token: lTok });
ok(lList.json.items.every((r) => r.channel === "govt"), "a govt-only user sees only govt rows");
ok(lList.json.total < base.json.total, "their total is scoped too");
const lSum = await call("GET", "/transactions/summary?range=7", { token: lTok });
ok(lSum.json.byChannel.length === 1, "their summary rolls up only their channel");
ok((await call("GET", `/transactions/${oneId}`, { token: lTok })).status === 403, "cannot fetch a record outside their channels");
ok((await call("POST", "/transactions/import", { token: lTok, body: { rows: [sampleRow] } })).status === 403, "Analyst cannot import");

/* ------------------------------------------------ cleanup */
section("Cleanup");
const users = await call("GET", "/users?search=govtonly.batch02", { token });
for (const u of users.json.items) await call("DELETE", `/users/${u.id}`, { token });
ok((await call("GET", "/users?search=govtonly.batch02", { token })).json.total === 0, "removed the test user");

const removed = await Transaction.deleteMany(PROBES);
ok(removed.deletedCount >= 2, `removed ${removed.deletedCount} probe transactions`);
const finalCount = await Transaction.countDocuments();
ok(finalCount > 1400, `ledger left intact (${finalCount} rows)`);
await mongoose.disconnect();

console.log(`\n${"─".repeat(46)}\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);

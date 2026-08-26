// Batch 09 — the shared-key service API SalesPulse calls.
// Every fixture is tagged `batch09` and removed at the end, so the suite is safe
// to run against a database that already holds real records.
import "dotenv/config";

const API = process.env.API_URL || "http://localhost:5001/api";
const ADMIN = { email: "venkata@mytrustlab.com", password: "UBMWjYp74zaW" };
const KEY = process.env.SERVICE_API_KEY || "";
const TAG = "batch09";

let pass = 0, fail = 0;
const ok = (cond, label, detail = "") => {
  if (cond) { pass++; console.log(`  ✓ ${label}`); }
  else { fail++; console.log(`  ✗ ${label}${detail ? "  → " + detail : ""}`); }
};
const section = (t) => console.log(`\n${t}`);

async function call(method, path, { key, token, body } = {}) {
  const headers = {};
  if (body) headers["Content-Type"] = "application/json";
  if (key) headers["X-Api-Key"] = key;
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(API + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let json = null;
  try { json = await res.json(); } catch { /* some responses have no body */ }
  return { status: res.status, json };
}

if (!KEY) {
  console.log("  ✗ SERVICE_API_KEY is not set — run with it in the environment");
  process.exit(1);
}

/* ---------------------------------------------------------------- the guard */
section("X-Api-Key — the guard");

ok((await call("GET", "/service/accounts")).status === 401, "no key → 401");
ok((await call("GET", "/service/accounts", { key: "wrong-key" })).status === 401, "wrong key → 401");
ok((await call("GET", "/service/accounts", { key: KEY.slice(0, -1) })).status === 401, "almost-right key → 401");
ok((await call("GET", "/service/accounts", { key: "" })).status === 401, "empty key → 401");
{
  const r = await call("GET", "/service/accounts", { key: KEY });
  ok(r.status === 200, "the right key → 200", JSON.stringify(r.json));
}
// a dashboard login must not open this door, and the key must not open the dashboard's
{
  const login = await call("POST", "/auth/login", { body: ADMIN });
  const token = login.json.token;
  ok((await call("GET", "/service/accounts", { token })).status === 401, "a user's JWT does not work here");
  ok((await call("GET", "/accounts", { key: KEY })).status === 401, "the service key does not work on the dashboard routes");
}

/* ------------------------------------------------------------ the fixtures */
section("Fixtures");

const login = await call("POST", "/auth/login", { body: ADMIN });
const token = login.json.token;

const made = [];
for (const f of [
  { channel: "d2c", name: `Probe Patient ${TAG}`, value: 4000, since: "2026-01-10" },
  { channel: "b2b", name: `Probe Lab ${TAG}`, contact: "Dr Probe", value: 90000, since: "2026-02-01" },
]) {
  const r = await call("POST", "/accounts", { token, body: f });
  ok(r.status === 201, `created ${f.channel} account ${f.name}`, JSON.stringify(r.json));
  if (r.json?.id) made.push(r.json);
}

/* ------------------------------------------------------------- GET accounts */
section("GET /service/accounts");

{
  const r = await call("GET", `/service/accounts?search=${TAG}&limit=50`, { key: KEY });
  ok(r.status === 200, "lists accounts");
  ok(r.json.total >= 2, `finds the fixtures (${r.json.total})`);
  ok(["items", "total", "page", "limit", "pages"].every((k) => k in r.json), "paginated envelope");

  const d2c = r.json.items.find((a) => a.channel === "d2c");
  const b2b = r.json.items.find((a) => a.channel === "b2b");
  ok(d2c?.matchField === "patient", "a D2C account says to match on `patient`", d2c?.matchField);
  ok(b2b?.matchField === "client", "a B2B account says to match on `client`", b2b?.matchField);
  ok(d2c?.matchValue === d2c?.name, "matchValue is the exact string to write");
  ok(b2b?.partyLabel === "Lab / Franchisee", "carries the channel's party label", b2b?.partyLabel);
  ok(d2c?.channelName === "D2C", "carries a readable channel name");
}
ok((await call("GET", "/service/accounts?channel=nope", { key: KEY })).status === 400, "an unknown channel → 400");
{
  const r = await call("GET", `/service/accounts?search=${TAG}&channel=b2b`, { key: KEY });
  ok(r.json.items.every((a) => a.channel === "b2b"), "filters by channel");
}

/* ---------------------------------------------------------------- GET tests */
section("GET /service/tests");

{
  const r = await call("GET", "/service/tests", { key: KEY });
  ok(r.status === 200, "lists the tests a transaction can name");
  ok(Array.isArray(r.json.tests) && r.json.tests.length > 0, `returns ${r.json.tests?.length} tests`);
  ok(r.json.tests.includes("HbA1c"), "includes the standard list");
  ok(r.json.tests.every((t, i, a) => i === 0 || a[i - 1].localeCompare(t) <= 0), "sorted");
}

/* -------------------------------------------------------- POST transactions */
section("POST /service/transactions");

const d2cName = `Probe Patient ${TAG}`;
const b2bName = `Probe Lab ${TAG}`;
const row = (over = {}) => ({
  date: "2026-08-10",
  channel: "d2c",
  barcode: `BC-${TAG}-1`,
  patient: d2cName,
  test: "HbA1c",
  mrp: 750,
  l2l: 390,
  discount: 50,
  paid: 700,
  ...over,
});

ok((await call("POST", "/service/transactions", { key: KEY, body: {} })).status === 400, "no rows → 400");
ok((await call("POST", "/service/transactions", { key: KEY, body: { rows: [] } })).status === 400, "empty rows → 400");

{
  const r = await call("POST", "/service/transactions", { key: KEY, body: { rows: [row()] } });
  ok(r.status === 200 && r.json.inserted === 1, "adds a transaction", JSON.stringify(r.json));
}
{
  // the same barcode + test again must correct, never duplicate
  const r = await call("POST", "/service/transactions", { key: KEY, body: { rows: [row({ paid: 720 })] } });
  ok(r.status === 200 && r.json.inserted === 0 && r.json.updated === 1, "re-sending corrects instead of duplicating", JSON.stringify(r.json));
}
{
  const r = await call("GET", `/service/transactions?account=${encodeURIComponent(d2cName)}&channel=d2c`, { key: KEY });
  ok(r.json.total === 1, `still one row after the resend (${r.json.total})`);
  ok(r.json.items[0].paid === 720, "and it carries the corrected amount");
}

section("POST /service/transactions — what it refuses");
const bad = [
  [{ ...row(), date: "10-08-2026" }, "date must be yyyy-mm-dd"],
  [{ ...row(), channel: "mars" }, "channel"],
  [{ ...row(), barcode: "" }, "barcode is required"],
  [{ ...row(), test: "" }, "test is required"],
  [{ ...row(), patient: "" }, "patient is required for the d2c channel"],
  [{ ...row(), paid: "700" }, "paid must be a number"],
  [{ ...row(), mrp: -5 }, "mrp must be a number ≥ 0"],
];
for (const [r, expect] of bad) {
  const res = await call("POST", "/service/transactions", { key: KEY, body: { rows: [r] } });
  const msg = res.json?.invalid?.[0]?.error || "";
  ok(res.status === 400 && msg.includes(expect.split(" ")[0]), `rejects: ${expect}`, msg);
}
{
  // a b2b row needs `client`, not `patient` — the wrong column bills nobody
  const res = await call("POST", "/service/transactions", {
    key: KEY,
    body: { rows: [row({ channel: "b2b", barcode: `BC-${TAG}-b`, patient: b2bName, client: "" })] },
  });
  ok(res.status === 400 && /client is required/.test(res.json.invalid[0].error), "a B2B row without `client` is refused");
}
{
  // one good, one bad — the good one still lands
  const res = await call("POST", "/service/transactions", {
    key: KEY,
    body: {
      rows: [
        row({ barcode: `BC-${TAG}-2`, test: "Lipid Profile", paid: 810, mrp: 900, l2l: 470, discount: 90 }),
        { ...row(), date: "nope" },
      ],
    },
  });
  ok(res.status === 200 && res.json.accepted === 1 && res.json.rejected === 1, "a partial batch takes the good rows", JSON.stringify(res.json));
  ok(res.json.invalid[0].index === 1, "and reports which row failed by index");
}
{
  const rows = Array.from({ length: 501 }, (_, i) => row({ barcode: `BC-${TAG}-bulk-${i}` }));
  ok((await call("POST", "/service/transactions", { key: KEY, body: { rows } })).status === 413, "over 500 rows → 413");
}

/* --------------------------------------------------------- GET transactions */
section("GET /service/transactions");

{
  const r = await call("GET", `/service/transactions?account=${encodeURIComponent(d2cName)}`, { key: KEY });
  ok(r.status === 200, "reads back what was added");
  ok(r.json.total === 2, `both rows for the account (${r.json.total})`);
  ok(r.json.revenue === 1530, `sums what was collected (${r.json.revenue})`);
  ok(r.json.discount === 140, `sums the discount (${r.json.discount})`);
  ok(r.json.items[0].date >= r.json.items[1].date, "newest first");
}
{
  const r = await call("GET", `/service/transactions?account=${encodeURIComponent(d2cName)}&from=2026-09-01`, { key: KEY });
  ok(r.json.total === 0, "a date window outside the rows returns none");
}
ok((await call("GET", "/service/transactions?channel=nope", { key: KEY })).status === 400, "an unknown channel → 400");

/* ------------------------------------------------- it reaches the dashboard */
section("The whole point: it shows up in the dashboard");

{
  const acc = made.find((a) => a.channel === "d2c");
  const r = await call("GET", `/accounts/${acc.id}/metrics`, { token });
  ok(r.status === 200, "the account's Business Metrics loads");
  ok(r.json.empty === false, "and is no longer empty");
  ok(r.json.total === 1530, `showing the ₹${r.json.total} added through the service API`);
}

/* ----------------------------------------------------------------- cleanup */
section("Cleanup");

{
  const r = await call("GET", `/service/transactions?account=${encodeURIComponent(d2cName)}`, { key: KEY });
  ok(r.json.total > 0, "there are rows to clear");
}
for (const a of made) {
  const r = await call("DELETE", `/accounts/${a.id}`, { token });
  ok(r.status === 200, `removed ${a.name}`);
}
// the transactions themselves have no delete endpoint by design, so drop them the
// way the ledger's own suites do — straight through the database
{
  const { MongoClient } = await import("mongodb");
  const uri = process.env.MONGO_URI;
  if (uri) {
    const client = new MongoClient(uri);
    await client.connect();
    const { deletedCount } = await client.db().collection("transactions").deleteMany({ barcode: new RegExp(TAG) });
    await client.close();
    ok(deletedCount >= 2, `removed ${deletedCount} probe transactions`);
  } else {
    console.log("  · MONGO_URI not set, leaving probe transactions in place");
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

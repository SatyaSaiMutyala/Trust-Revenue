// Batch 05 — Influencer payouts. Self-cleaning.
// Needs the sample ledger loaded so payouts have real channel revenue to work from.
const API = process.env.API_URL || "http://localhost:5001/api";
const ADMIN = { email: "venkata@mytrustlab.com", password: "UBMWjYp74zaW" };
const TAG = "batch05";

let pass = 0, fail = 0;
const ok = (cond, label, detail = "") => {
  if (cond) { pass++; console.log(`  ✓ ${label}`); }
  else { fail++; console.log(`  ✗ ${label}${detail ? "  → " + detail : ""}`); }
};
const section = (t) => console.log(`\n${t}`);
const near = (a, b, tol = 0.01) => Math.abs(a - b) <= tol;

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

const wipe = async () => {
  const inf = await call("GET", `/influencers?search=${TAG}&limit=200`, { token });
  for (const i of inf.json.items || []) await call("DELETE", `/influencers/${i.id}`, { token });
  const users = await call("GET", `/users?search=${TAG}`, { token });
  for (const u of users.json.items || []) await call("DELETE", `/users/${u.id}`, { token });
};
await wipe();

const DEFAULT = [{ upto: 100000, rate: 10 }, { upto: 300000, rate: 15 }, { upto: null, rate: 20 }];

/* ------------------------------------------------ create */
section("POST /api/influencers");
const a = await call("POST", "/influencers", { token, body: { channel: "d2c", name: `Health Influencer ${TAG}` } });
ok(a.status === 201, "creates a partner", JSON.stringify(a.json));
ok(a.json.slabs.length === 3, "gets the default three tiers");
ok(a.json.baseOverride === null, "defaults to channel revenue as the base");
ok(Number.isInteger(a.json.order), "records an order for the settings screen", String(a.json.order));

const b = await call("POST", "/influencers", {
  token,
  body: { channel: "d2c", name: `Clinic Referral ${TAG}`, baseOverride: 150000, slabs: [{ upto: 50000, rate: 8 }, { upto: 150000, rate: 12 }, { upto: null, rate: 16 }] },
});
ok(b.status === 201 && b.json.order > a.json.order, "a second partner on the same channel is ordered after the first", a.json.order + " → " + b.json.order);
ok(b.json.baseOverride === 150000, "accepts an attributed-revenue override");

ok((await call("POST", "/influencers", { token, body: { name: `No channel ${TAG}` } })).status === 400, "missing channel → 400");
ok((await call("POST", "/influencers", { token, body: { channel: "d2c", name: "x", slabs: [{ upto: 300000, rate: 15 }, { upto: 100000, rate: 10 }] } })).status === 400, "descending tiers rejected at the API");
ok((await call("POST", "/influencers", { token, body: { channel: "d2c", name: "x", slabs: [{ upto: 100000, rate: 150 }] } })).status === 400, "rate above 100 rejected at the API");
ok((await call("POST", "/influencers", { token, body: { channel: "d2c", name: "x", slabs: [] } })).status === 400, "empty tier list rejected");

/* ------------------------------------------------ list */
section("GET /api/influencers");
const list = await call("GET", `/influencers?search=${TAG}&limit=200`, { token });
ok(["items", "total", "page", "limit", "pages"].every((k) => k in list.json), "standard envelope");
ok(list.json.total === 2, "returns both fixtures", `got ${list.json.total}`);
ok(list.json.items[0].order <= list.json.items[1].order, "comes back in display order");
ok((await call("GET", `/influencers?channel=d2c&search=${TAG}`, { token })).json.total === 2, "channel filter");
ok((await call("GET", `/influencers?channel=b2b&search=${TAG}`, { token })).json.total === 0, "another channel is empty");
ok((await call("GET", `/influencers?search=${encodeURIComponent(`Clinic Referral ${TAG}`)}`, { token })).json.total === 1, "search matches name");
ok((await call("GET", "/influencers?search=(unclosed", { token })).status === 200, "regex metacharacters escaped");
const pg = await call("GET", `/influencers?search=${TAG}&limit=1&page=2`, { token });
ok(pg.json.items.length === 1 && pg.json.pages === 2, "paginates");

/* ------------------------------------------------ payout maths */
section("GET /api/influencers/payout — one channel");
const d2cRev = (await call("GET", "/transactions/summary?channel=d2c&range=30", { token })).json.current.rev;
const pay = await call("GET", "/influencers/payout?channel=d2c&range=30", { token });
ok(pay.status === 200, "responds 200");
ok(pay.json.channels.length === 1, "scoped to the requested channel");

const ch = pay.json.channels[0];
ok(near(ch.revenue, d2cRev, 1), "channel revenue matches the ledger summary", `${ch.revenue} vs ${d2cRev}`);
ok(ch.influencers.filter((i) => i.name.includes(TAG)).length === 2, "lists both fixtures", String(ch.influencers.length));

const first = ch.influencers.find((i) => i.name === `Health Influencer ${TAG}`);
ok(near(first.base, d2cRev, 1), "a partner with no override is based on channel revenue");
const expectFirst = 100000 * 0.1 + 200000 * 0.15 + Math.max(0, d2cRev - 300000) * 0.2;
ok(near(first.total, expectFirst, 0.01), "its payout matches the hand-computed marginal figure", `${first.total} vs ${expectFirst}`);
ok(near(first.parts.reduce((t, p) => t + p.pay, 0), first.total, 0.01), "band payouts sum to the partner total");

const second = ch.influencers.find((i) => i.name === `Clinic Referral ${TAG}`);
ok(second.base === 150000, "an override replaces channel revenue as the base");
const expectSecond = 50000 * 0.08 + 100000 * 0.12; // 150k exactly fills the first two bands
ok(near(second.total, expectSecond, 0.01), "override payout is computed on the override", `${second.total} vs ${expectSecond}`);

ok(near(ch.payout, ch.influencers.reduce((t, i) => t + i.total, 0), 0.01), "channel payout sums its partners");
ok(near(ch.net, ch.revenue - ch.payout, 0.01), "net = revenue − payout");
ok(near(ch.eff, (100 * ch.payout) / ch.revenue, 0.01), "effective rate = payout / revenue");

section("GET /api/influencers/payout — all channels");
const allPay = await call("GET", "/influencers/payout?range=30", { token });
ok(allPay.json.channels.length === 5, "covers every channel the user can see", `got ${allPay.json.channels.length}`);
const sumRev = allPay.json.channels.reduce((t, c) => t + c.revenue, 0);
const sumPay = allPay.json.channels.reduce((t, c) => t + c.payout, 0);
ok(near(allPay.json.totals.revenue, sumRev, 1), "grand total revenue sums the channels");
ok(near(allPay.json.totals.payout, sumPay, 0.01), "grand total payout sums the channels");
ok(near(allPay.json.totals.net, sumRev - sumPay, 0.01), "grand total net = revenue − payout");
const overallRev = (await call("GET", "/transactions/summary?range=30", { token })).json.current.rev;
ok(near(allPay.json.totals.revenue, overallRev, 1), "and matches the dashboard's own revenue figure", `${allPay.json.totals.revenue} vs ${overallRev}`);
ok(allPay.json.channels.filter((c) => c.influencers.length === 0).every((c) => c.payout === 0), "a channel with no partners pays nothing");

section("Payout responds to edits");
await call("PATCH", `/influencers/${b.json.id}`, { token, body: { baseOverride: 0 } });
const zeroed = (await call("GET", "/influencers/payout?channel=d2c&range=30", { token })).json.channels[0];
ok(zeroed.influencers.find((i) => i.name === `Clinic Referral ${TAG}`).total === 0, "an override of 0 pays nothing (not a fallback to channel revenue)");

await call("PATCH", `/influencers/${b.json.id}`, { token, body: { baseOverride: null, slabs: [{ upto: 100000, rate: 10 }] } });
const capped = (await call("GET", "/influencers/payout?channel=d2c&range=30", { token })).json.channels[0];
const cappedPartner = capped.influencers.find((i) => i.name === `Clinic Referral ${TAG}`);
ok(near(cappedPartner.total, 10000, 0.01), "a closed top band caps the payout");
ok(cappedPartner.uncovered > 0, "and reports the revenue left uncovered", `${cappedPartner.uncovered}`);

const range7 = (await call("GET", "/influencers/payout?channel=d2c&range=7", { token })).json.channels[0];
ok(range7.revenue < ch.revenue, "a shorter window lowers the base");

/* ------------------------------------------------ update / delete */
section("PATCH & DELETE");
const renamed = await call("PATCH", `/influencers/${a.json.id}`, { token, body: { name: `Renamed ${TAG}` } });
ok(renamed.json.name === `Renamed ${TAG}`, "renames a partner");
ok((await call("PATCH", `/influencers/${a.json.id}`, { token, body: { channel: "b2b" } })).json.channel === "d2c", "channel is immutable");
ok((await call("PATCH", `/influencers/${a.json.id}`, { token, body: { slabs: [{ upto: 5, rate: 5 }, { upto: 3, rate: 9 }] } })).status === 400, "an invalid tier edit is rejected");
ok((await call("PATCH", `/influencers/${a.json.id}`, { token, body: { baseOverride: -5 } })).status === 400, "a negative override is rejected");
ok((await call("PATCH", "/influencers/6a82d8b567f25681f8534a99", { token, body: { name: "x" } })).status === 404, "unknown id → 404");
ok((await call("DELETE", "/influencers/not-an-id", { token })).status === 400, "malformed id → 400");

/* ------------------------------------------------ scoping & guards */
section("Channel scoping");
await call("POST", "/users", { token, body: { name: "B2B Only", email: `b2bonly.${TAG}@trustlab.co.in`, role: "Manager", channels: ["b2b"] } });
const lTok = (await call("POST", "/auth/login", { body: { email: `b2bonly.${TAG}@trustlab.co.in`, password: "trustlab123" } })).json.token;

ok((await call("GET", "/influencers?limit=200", { token: lTok })).json.items.every((i) => i.channel === "b2b"), "sees only their channel");
ok((await call("GET", "/influencers?channel=d2c", { token: lTok })).status === 403, "asking for another channel is refused");
ok((await call("GET", "/influencers/payout?channel=d2c", { token: lTok })).status === 403, "payout refuses another channel");
ok((await call("GET", "/influencers/payout", { token: lTok })).json.channels.length === 1, "an unscoped payout covers only their channels");
ok((await call("POST", "/influencers", { token: lTok, body: { channel: "d2c", name: "Sneaky" } })).status === 403, "cannot create on another channel");
ok((await call("PATCH", `/influencers/${a.json.id}`, { token: lTok, body: { name: "x" } })).status === 403, "cannot edit another channel's partner");
ok((await call("DELETE", `/influencers/${a.json.id}`, { token: lTok })).status === 403, "cannot delete it");

section("Role guards");
await call("POST", "/users", { token, body: { name: "Read Only", email: `viewer.${TAG}@trustlab.co.in`, role: "Viewer", channels: "all" } });
const vTok = (await call("POST", "/auth/login", { body: { email: `viewer.${TAG}@trustlab.co.in`, password: "trustlab123" } })).json.token;
ok((await call("GET", "/influencers", { token: vTok })).status === 200, "Viewer can read partners");
ok((await call("GET", "/influencers/payout", { token: vTok })).status === 200, "Viewer can read payouts");
ok((await call("POST", "/influencers", { token: vTok, body: { channel: "d2c", name: "No" } })).status === 403, "Viewer cannot create");
ok((await call("PATCH", `/influencers/${a.json.id}`, { token: vTok, body: { name: "No" } })).status === 403, "Viewer cannot edit tiers");

section("Routing");
ok((await call("GET", "/influencers/payout", { token })).status === 200, "static route isn't captured by /:id");

/* ------------------------------------------------ cleanup */
section("Cleanup");
await wipe();
ok((await call("GET", `/influencers?search=${TAG}&limit=200`, { token })).json.total === 0, "no partners left behind");
ok((await call("GET", `/users?search=${TAG}`, { token })).json.total === 0, "no users left behind");

console.log(`\n${"─".repeat(46)}\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);

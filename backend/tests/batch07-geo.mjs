// Batch 07 — Geo & condition analysis.
// Assumes the demographics are loaded: node scripts/load-sample-geo.mjs
// Self-cleaning: probe cells are removed straight from the collection (there is
// deliberately no DELETE endpoint — demographics are sourced data).
import "dotenv/config";
import mongoose from "mongoose";
import GeoCell from "../src/models/GeoCell.js";

const API = process.env.API_URL || "http://localhost:5000/api";
const ADMIN = { email: "venkata@mytrustlab.com", password: "UBMWjYp74zaW" };
const TAG = "batch07";
const PROBES = { city: /^ZZ Probe/ };

let pass = 0, fail = 0;
const ok = (cond, label, detail = "") => {
  if (cond) { pass++; console.log(`  ✓ ${label}`); }
  else { fail++; console.log(`  ✗ ${label}${detail ? "  → " + detail : ""}`); }
};
const section = (t) => console.log(`\n${t}`);
const near = (a, b, tol = 0.0001) => Math.abs(a - b) <= tol;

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

await mongoose.connect(process.env.MONGO_URI);
await GeoCell.deleteMany(PROBES);
const token = (await call("POST", "/auth/login", { body: ADMIN })).json.token;

/* ------------------------------------------------ meta */
section("GET /api/geo/meta");
const meta = await call("GET", "/geo/meta", { token });
ok(meta.status === 200, "responds 200");
ok(meta.json.conditions.length === 10, "lists the ten conditions");
ok(meta.json.tests.length === 12, "lists the twelve tests");
ok(meta.json.ages.length === 4 && meta.json.genders.length === 2, "lists age bands and genders");
ok(meta.json.districts.length === 18, "lists all eighteen districts");
ok(meta.json.districts.every((d) => d.short && Number.isInteger(d.r) && Number.isInteger(d.c)), "each district carries its tile coordinates");
ok(meta.json.cells > 700, `reports the loaded cell count (${meta.json.cells})`);
ok(meta.json.patients > 10000, `reports the patient total (${meta.json.patients})`);

/* ------------------------------------------------ map */
section("GET /api/geo/map");
const map = await call("GET", "/geo/map?mode=cond&key=Diabetes", { token });
ok(map.status === 200, "responds 200");
ok(map.json.metric === "prevalence", "condition mode reports prevalence");
ok(map.json.districts.length === 18, "returns every district, populated or not");
ok(map.json.districts.every((d) => d.short && "r" in d && "c" in d), "each tile has a code and coordinates");
ok(map.json.districts.every((d) => d.value >= 0 && d.value <= 1), "values are ratios between 0 and 1");
ok(map.json.min <= map.json.max, "reports the legend range");
ok(map.json.totalPatients === meta.json.patients, "district patients sum to the overall total", `${map.json.totalPatients} vs ${meta.json.patients}`);

const hyd = map.json.districts.find((d) => d.district === "Hyderabad");
ok(near(hyd.value, hyd.hits / hyd.patients), "value = hits / patients");

const testMap = await call("GET", "/geo/map?mode=test&key=CBC", { token });
ok(testMap.json.metric === "uptake", "test mode reports uptake");
ok(testMap.json.totalPatients === map.json.totalPatients, "the patient base is the same in either mode");

section("Map — demographic slicing");
const male = await call("GET", "/geo/map?mode=cond&key=Diabetes&gender=Male", { token });
const female = await call("GET", "/geo/map?mode=cond&key=Diabetes&gender=Female", { token });
ok(male.json.totalPatients + female.json.totalPatients === map.json.totalPatients, "male + female patients = everyone");
ok(male.json.totalPatients !== map.json.totalPatients, "a gender filter actually narrows the base");

const old = await call("GET", "/geo/map?mode=cond&key=Diabetes&age=60%2B", { token });
ok(old.json.totalPatients < map.json.totalPatients, "an age filter narrows it too");
const oldHyd = old.json.districts.find((d) => d.district === "Hyderabad");
ok(oldHyd.value > hyd.value, "diabetes reads higher among the over-60s than across all ages");

section("Map — validation");
ok((await call("GET", "/geo/map?mode=cond&key=Nonsense", { token })).status === 400, "unknown condition → 400");
ok((await call("GET", "/geo/map?mode=test&key=Diabetes", { token })).status === 400, "a condition name is not a valid test key");
ok((await call("GET", "/geo/map?gender=Alien", { token })).status === 400, "unknown gender → 400");
ok((await call("GET", "/geo/map?age=99", { token })).status === 400, "unknown age band → 400");
ok((await call("GET", "/geo/map", { token })).status === 200, "no key falls back to the first condition");

/* ------------------------------------------------ drill-down */
section("GET /api/geo/districts/:district");
const dist = await call("GET", "/geo/districts/Hyderabad?mode=cond&key=Diabetes", { token });
ok(dist.status === 200, "responds 200");
ok(dist.json.patients === hyd.patients, "district patients match the map tile", `${dist.json.patients} vs ${hyd.patients}`);
ok(dist.json.mandals.length === 3, "lists its mandals", `got ${dist.json.mandals.length}`);
ok(dist.json.mandals.every((m, i, a) => i === 0 || a[i - 1].value >= m.value), "mandals ranked by the selected key");
ok(dist.json.mandals.reduce((t, m) => t + m.patients, 0) === dist.json.patients, "mandal patients sum to the district");
ok(dist.json.profile.length === 10, "returns a profile across all conditions");
ok(dist.json.profile.every((p, i, a) => i === 0 || a[i - 1].value >= p.value), "profile sorted high to low");
ok(dist.json.top.key === dist.json.profile[0].key, "top matches the head of the profile");
ok((await call("GET", "/geo/districts/Atlantis", { token })).status === 404, "unknown district → 404");

section("GET /api/geo/mandals/:mandal");
const man = await call("GET", "/geo/mandals/Secunderabad?district=Hyderabad&mode=cond&key=Diabetes", { token });
ok(man.status === 200, "responds 200");
ok(man.json.cities.length === 3, "lists its cities", `got ${man.json.cities.length}`);
ok(man.json.cities.every((c, i, a) => i === 0 || a[i - 1].value >= c.value), "cities ranked");
ok(man.json.cities.reduce((t, c) => t + c.patients, 0) === man.json.patients, "city patients sum to the mandal");
const secFromDistrict = dist.json.mandals.find((m) => m.mandal === "Secunderabad");
ok(man.json.patients === secFromDistrict.patients, "matches the figure shown one level up");
ok(man.json.profile.length === 10, "returns the mandal profile");
ok((await call("GET", "/geo/mandals/Nowhere", { token })).status === 404, "unknown mandal → 404");
ok((await call("GET", "/geo/mandals/Secunderabad?district=Atlantis", { token })).status === 404, "unknown district on a mandal → 404");

// several districts name a mandal after their headquarters town
const ambiguous = await call("GET", "/geo/mandals/Nizamabad", { token });
ok(ambiguous.status === 200, "a mandal name shared with its district still resolves");
ok(ambiguous.json.cities.every((c) => c.district), "each city reports which district it's in");

/* ------------------------------------------------ demographics */
section("GET /api/geo/demographics");
const demo = await call("GET", "/geo/demographics?mode=cond&key=Diabetes", { token });
ok(demo.status === 200, "responds 200");
ok(demo.json.byAge.length === 4, "one row per age band");
ok(demo.json.byAge.every((r) => r.male && r.female), "each row splits male and female");
const demoPatients = demo.json.byAge.reduce((t, r) => t + r.male.patients + r.female.patients, 0);
ok(demoPatients === map.json.totalPatients, "every patient lands in exactly one cell", `${demoPatients} vs ${map.json.totalPatients}`);
ok(demo.json.male.patients + demo.json.female.patients === demoPatients, "gender totals reconcile");
ok(demo.json.byAge[3].male.value > demo.json.byAge[0].male.value, "diabetes rises with age");
ok(demo.json.peak.value === Math.max(...demo.json.byAge.flatMap((r) => [r.male.value, r.female.value])), "peak is the highest cell");

const demoScoped = await call("GET", "/geo/demographics?district=Hyderabad&mode=cond&key=Diabetes", { token });
ok(demoScoped.json.scope === "Hyderabad", "can be scoped to a district");
const scopedPatients = demoScoped.json.byAge.reduce((t, r) => t + r.male.patients + r.female.patients, 0);
ok(scopedPatients === hyd.patients, "and its cells sum to that district");

const demoIgnoresFilter = await call("GET", "/geo/demographics?mode=cond&key=Diabetes&gender=Male&age=60%2B", { token });
ok(demoIgnoresFilter.json.byAge.length === 4, "the breakdown ignores gender/age filters — it *is* the breakdown");
ok(demoIgnoresFilter.json.female.patients > 0, "so the female column is still populated");

const thyroid = await call("GET", "/geo/demographics?mode=cond&key=Thyroid", { token });
ok(thyroid.json.female.value > thyroid.json.male.value, "thyroid reads higher in women, as the data intends");

/* ------------------------------------------------ hotspots */
section("GET /api/geo/hotspots");
const hot = await call("GET", "/geo/hotspots?mode=cond", { token });
ok(hot.status === 200, "responds 200");
ok(hot.json.items.length === 10, "one hotspot per condition");
ok(hot.json.items.every((i) => i.city && i.mandal && i.district), "each names a city, mandal and district");
ok(hot.json.items.every((i) => i.patients >= hot.json.minPatients), "each clears the patient threshold");
ok(hot.json.minPatients === 70, "unfiltered threshold is 70");
ok(hot.json.items.every((i) => i.value >= 0 && i.value <= 1), "values are ratios");

const hotSliced = await call("GET", "/geo/hotspots?mode=cond&gender=Female", { token });
ok(hotSliced.json.minPatients === 25, "the threshold drops for a demographic slice");
const hotCustom = await call("GET", "/geo/hotspots?mode=cond&minPatients=500", { token });
ok(hotCustom.json.items.every((i) => !i.city || i.patients >= 500), "a custom threshold is honoured");
ok(hotCustom.json.items.length === 10, "keys with no qualifying locality still appear");

const hotTests = await call("GET", "/geo/hotspots?mode=test", { token });
ok(hotTests.json.items.length === 12, "test mode returns one per test");

// a hotspot must really be that locality's number
const probe = hot.json.items[0];
const probeMandal = await call("GET", `/geo/mandals/${encodeURIComponent(probe.mandal)}?district=${encodeURIComponent(probe.district)}&mode=cond&key=${encodeURIComponent(probe.key)}`, { token });
const probeCity = probeMandal.json.cities.find((c) => c.city === probe.city);
ok(probeCity && near(probeCity.value, probe.value), "a hotspot's value matches the city's own drill-down figure");

/* ------------------------------------------------ heatmap */
section("GET /api/geo/heatmap");
const heat = await call("GET", "/geo/heatmap?mode=cond", { token });
ok(heat.status === 200, "responds 200");
ok(heat.json.rows.length === 10, "one row per condition");
ok(heat.json.districts.length === 18, "one column per district");
ok(heat.json.rows.every((r) => r.cells.length === 18), "every row is complete");
ok(heat.json.rows.every((r) => r.min <= r.max), "each row reports its own range");
ok(heat.json.rows[0].cells.map((c) => c.short).join() === heat.json.districts.map((d) => d.short).join(), "cells align with the column headers");

const heatDiabetes = heat.json.rows.find((r) => r.key === "Diabetes");
const heatHyd = heatDiabetes.cells.find((c) => c.district === "Hyderabad");
ok(near(heatHyd.value, hyd.value), "a heatmap cell matches the map tile for the same key", `${heatHyd.value} vs ${hyd.value}`);

const heatTests = await call("GET", "/geo/heatmap?mode=test", { token });
ok(heatTests.json.rows.length === 12, "test mode returns twelve rows");

/* ------------------------------------------------ import */
section("POST /api/geo/import");
const cell = {
  district: "Hyderabad", mandal: "Secunderabad", city: "ZZ Probe Town",
  gender: "Male", ageBand: "20–39", patients: 100,
  conditions: { Diabetes: 25 }, tests: { CBC: 50 },
};
const imp1 = await call("POST", "/geo/import", { token, body: { cells: [cell] } });
ok(imp1.status === 200 && imp1.json.inserted === 1, "inserts a new cell", JSON.stringify(imp1.json));
ok((await call("POST", "/geo/import", { token, body: { cells: [cell] } })).json.inserted === 0, "re-sending the same cell doesn't duplicate");
ok((await call("POST", "/geo/import", { token, body: { cells: [{ ...cell, patients: 120 }] } })).json.updated === 1, "a changed value updates in place");

const badCells = await call("POST", "/geo/import", {
  token,
  body: { cells: [
    { ...cell, city: "ZZ Probe A", district: "Atlantis" },
    { ...cell, city: "ZZ Probe B", gender: "Other" },
    { ...cell, city: "ZZ Probe C", ageBand: "100+" },
    { ...cell, city: "ZZ Probe D", patients: -5 },
    { ...cell, city: "ZZ Probe E", conditions: { Imaginary: 3 } },
    { ...cell, city: "ZZ Probe F", conditions: { Diabetes: 500 } },
  ] },
});
ok(badCells.json.rejected === 6, "rejects malformed cells individually", JSON.stringify(badCells.json.invalid?.slice(0, 2)));
ok(badCells.json.invalid.some((i) => /exceeds patients/.test(i.error)), "a tally larger than the patient count is caught");
ok(badCells.json.invalid.some((i) => /unknown key/.test(i.error)), "an unknown condition name is caught");
ok(badCells.json.inserted === 0, "nothing from an all-bad batch is written");

ok((await call("POST", "/geo/import", { token, body: { cells: [] } })).status === 400, "empty cells → 400");
ok((await call("POST", "/geo/import", { token, body: { cells: "no" } })).status === 400, "non-array → 400");
const huge = { cells: Array.from({ length: 5001 }, (_, i) => ({ ...cell, city: `ZZ Probe H${i}` })) };
ok((await call("POST", "/geo/import", { token, body: huge })).status === 413, "over 5000 cells → 413");

const afterImport = await call("GET", "/geo/map?mode=cond&key=Diabetes", { token });
ok(afterImport.json.totalPatients === map.json.totalPatients + 120, "imported patients show up in the map immediately");

/* ------------------------------------------------ guards */
section("Role guards");
await call("POST", "/users", { token, body: { name: "Read Only", email: `viewer.${TAG}@trustlab.co.in`, role: "Viewer", channels: "all" } });
const vTok = (await call("POST", "/auth/login", { body: { email: `viewer.${TAG}@trustlab.co.in`, password: "trustlab123" } })).json.token;
ok((await call("GET", "/geo/map", { token: vTok })).status === 200, "Viewer can read the map");
ok((await call("GET", "/geo/heatmap", { token: vTok })).status === 200, "Viewer can read the heatmap");
ok((await call("POST", "/geo/import", { token: vTok, body: { cells: [cell] } })).status === 403, "Viewer cannot import");
ok((await call("GET", "/geo/map")).status === 401, "unauthenticated → 401");

section("Routing");
ok((await call("GET", "/geo/meta", { token })).status === 200, "static routes aren't captured by /districts/:district");
ok((await call("GET", "/geo/hotspots", { token })).status === 200, "nor is /hotspots");

/* ------------------------------------------------ cleanup */
section("Cleanup");
const removed = await GeoCell.deleteMany(PROBES);
ok(removed.deletedCount >= 1, `removed ${removed.deletedCount} probe cells`);
const users = await call("GET", `/users?search=${TAG}`, { token });
for (const u of users.json.items) await call("DELETE", `/users/${u.id}`, { token });
ok((await call("GET", `/users?search=${TAG}`, { token })).json.total === 0, "no users left behind");
const restored = await call("GET", "/geo/map?mode=cond&key=Diabetes", { token });
ok(restored.json.totalPatients === map.json.totalPatients, "patient total back where it started", `${restored.json.totalPatients} vs ${map.json.totalPatients}`);
await mongoose.disconnect();

console.log(`\n${"─".repeat(46)}\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);

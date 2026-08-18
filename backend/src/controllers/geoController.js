const GeoCell = require("../models/GeoCell");
const { asyncHandler } = require("../middleware/error");
const {
  CONDITIONS, TESTS, AGES, GENDERS,
  DISTRICTS, DISTRICT_BY_NAME,
  keysFor, fieldFor, metricFor,
} = require("../config/geo");

const MAX_IMPORT_ROWS = 5000;

/* ------------------------------------------------------------------ query parsing */

/**
 * Reads mode/key/gender/age off the query string, rejecting anything not in the
 * vocabulary. `key` reaches an aggregation `$getField`, so it must be whitelisted
 * rather than trusted.
 */
function parseScope(query) {
  const mode = query.mode === "test" ? "test" : "cond";
  const keys = keysFor(mode);

  const key = query.key || keys[0];
  if (!keys.includes(key)) {
    const err = new Error(`Unknown ${mode === "test" ? "test" : "condition"}: ${key}`);
    err.status = 400;
    throw err;
  }

  const gender = query.gender && query.gender !== "all" ? query.gender : null;
  if (gender && !GENDERS.includes(gender)) {
    const err = new Error(`gender must be one of: ${GENDERS.join(", ")}, or all`);
    err.status = 400;
    throw err;
  }

  const ageBand = query.age && query.age !== "all" ? query.age : null;
  if (ageBand && !AGES.includes(ageBand)) {
    const err = new Error(`age must be one of: ${AGES.join(", ")}, or all`);
    err.status = 400;
    throw err;
  }

  return { mode, key, gender, ageBand, keys, field: fieldFor(mode) };
}

/** Cell filter for a demographic slice, optionally narrowed to a place. */
function cellMatch({ gender, ageBand }, place = {}) {
  const match = {};
  if (gender) match.gender = gender;
  if (ageBand) match.ageBand = ageBand;
  if (place.district) match.district = place.district;
  if (place.mandal) match.mandal = place.mandal;
  if (place.city) match.city = place.city;
  return match;
}

/** Tally for one key, treating a missing entry as zero. */
const hitsExpr = (field, key) => ({ $ifNull: [{ $getField: { field: key, input: `$${field}` } }, 0] });

const ratio = (hits, patients) => (patients ? hits / patients : 0);

/* ------------------------------------------------------------------ endpoints */

/**
 * GET /api/geo/map?mode=cond&key=Diabetes&gender=&age=
 * One value per district for the tile map, plus the range the legend needs.
 */
const map = asyncHandler(async (req, res) => {
  const scope = parseScope(req.query);

  const rows = await GeoCell.aggregate([
    { $match: cellMatch(scope) },
    {
      $group: {
        _id: "$district",
        patients: { $sum: "$patients" },
        hits: { $sum: hitsExpr(scope.field, scope.key) },
      },
    },
  ]);

  const found = new Map(rows.map((r) => [r._id, r]));
  const districts = DISTRICTS.map((d) => {
    const row = found.get(d.name) || { patients: 0, hits: 0 };
    return {
      district: d.name,
      short: d.short,
      r: d.r,
      c: d.c,
      patients: row.patients,
      hits: row.hits,
      value: ratio(row.hits, row.patients),
    };
  });

  const values = districts.filter((d) => d.patients > 0).map((d) => d.value);
  res.json({
    mode: scope.mode,
    metric: metricFor(scope.mode),
    key: scope.key,
    gender: req.query.gender || "all",
    age: req.query.age || "all",
    districts,
    min: values.length ? Math.min(...values) : 0,
    max: values.length ? Math.max(...values) : 0,
    totalPatients: districts.reduce((t, d) => t + d.patients, 0),
  });
});

/** Every key's ratio for a place — the "All conditions" / "All tests" profile list. */
async function profileFor(scope, place) {
  const [result] = await GeoCell.aggregate([
    { $match: cellMatch(scope, place) },
    {
      $facet: {
        totals: [{ $group: { _id: null, patients: { $sum: "$patients" } } }],
        byKey: [
          { $project: { kv: { $objectToArray: `$${scope.field}` } } },
          { $unwind: "$kv" },
          { $group: { _id: "$kv.k", hits: { $sum: "$kv.v" } } },
        ],
      },
    },
  ]);

  const patients = result.totals[0]?.patients || 0;
  const hitsByKey = new Map(result.byKey.map((r) => [r._id, r.hits]));
  const profile = scope.keys
    .map((k) => ({ key: k, hits: hitsByKey.get(k) || 0, value: ratio(hitsByKey.get(k) || 0, patients) }))
    .sort((a, b) => b.value - a.value);

  return { patients, profile, top: profile[0] || null };
}

/**
 * GET /api/geo/districts/:district
 * Drill-down: the district's own numbers, its mandals ranked, and its full profile.
 */
const district = asyncHandler(async (req, res) => {
  const scope = parseScope(req.query);
  const name = req.params.district;
  if (!DISTRICT_BY_NAME[name]) return res.status(404).json({ error: `Unknown district: ${name}` });

  const [mandalRows, own] = await Promise.all([
    GeoCell.aggregate([
      { $match: cellMatch(scope, { district: name }) },
      {
        $group: {
          _id: "$mandal",
          patients: { $sum: "$patients" },
          hits: { $sum: hitsExpr(scope.field, scope.key) },
        },
      },
    ]),
    profileFor(scope, { district: name }),
  ]);

  const mandals = mandalRows
    .map((r) => ({ mandal: r._id, patients: r.patients, hits: r.hits, value: ratio(r.hits, r.patients) }))
    .sort((a, b) => b.value - a.value);

  res.json({
    mode: scope.mode, metric: metricFor(scope.mode), key: scope.key,
    district: name,
    patients: own.patients,
    top: own.top,
    mandals,
    profile: own.profile,
  });
});

/**
 * GET /api/geo/mandals/:mandal?district=
 * Cities within a mandal. `district` disambiguates — several districts share a
 * mandal name with their headquarters town.
 */
const mandal = asyncHandler(async (req, res) => {
  const scope = parseScope(req.query);
  const name = req.params.mandal;
  const place = { mandal: name };
  if (req.query.district) {
    if (!DISTRICT_BY_NAME[req.query.district]) {
      return res.status(404).json({ error: `Unknown district: ${req.query.district}` });
    }
    place.district = req.query.district;
  }

  const [cityRows, own] = await Promise.all([
    GeoCell.aggregate([
      { $match: cellMatch(scope, place) },
      {
        $group: {
          _id: { city: "$city", district: "$district" },
          patients: { $sum: "$patients" },
          hits: { $sum: hitsExpr(scope.field, scope.key) },
        },
      },
    ]),
    profileFor(scope, place),
  ]);

  if (!cityRows.length) return res.status(404).json({ error: `No data for mandal: ${name}` });

  const cities = cityRows
    .map((r) => ({
      city: r._id.city,
      district: r._id.district,
      patients: r.patients,
      hits: r.hits,
      value: ratio(r.hits, r.patients),
    }))
    .sort((a, b) => b.value - a.value);

  res.json({
    mode: scope.mode, metric: metricFor(scope.mode), key: scope.key,
    mandal: name,
    district: req.query.district || null,
    patients: own.patients,
    top: own.top,
    cities,
    profile: own.profile,
  });
});

/**
 * GET /api/geo/demographics?district=&mandal=&mode=&key=
 * Age band × gender for the current scope. Ignores the gender/age filters by
 * design — this view *is* the breakdown of them.
 */
const demographics = asyncHandler(async (req, res) => {
  const scope = parseScope({ ...req.query, gender: "all", age: "all" });
  const place = {};
  if (req.query.district) place.district = req.query.district;
  if (req.query.mandal) place.mandal = req.query.mandal;

  const rows = await GeoCell.aggregate([
    { $match: cellMatch(scope, place) },
    {
      $group: {
        _id: { age: "$ageBand", gender: "$gender" },
        patients: { $sum: "$patients" },
        hits: { $sum: hitsExpr(scope.field, scope.key) },
      },
    },
  ]);

  const cell = (age, gender) => {
    const r = rows.find((x) => x._id.age === age && x._id.gender === gender);
    return { patients: r?.patients || 0, hits: r?.hits || 0, value: ratio(r?.hits || 0, r?.patients || 0) };
  };

  const byAge = AGES.map((age) => ({
    age,
    male: cell(age, "Male"),
    female: cell(age, "Female"),
  }));

  const genderTotal = (gender) => {
    const rs = rows.filter((x) => x._id.gender === gender);
    const patients = rs.reduce((t, r) => t + r.patients, 0);
    const hits = rs.reduce((t, r) => t + r.hits, 0);
    return { patients, hits, value: ratio(hits, patients) };
  };

  res.json({
    mode: scope.mode, metric: metricFor(scope.mode), key: scope.key,
    scope: place.mandal || place.district || "Telangana (all districts)",
    byAge,
    male: genderTotal("Male"),
    female: genderTotal("Female"),
    peak: byAge
      .flatMap((r) => [{ age: r.age, gender: "Male", ...r.male }, { age: r.age, gender: "Female", ...r.female }])
      .reduce((best, c) => (c.value > (best?.value ?? -1) ? c : best), null),
  });
});

/**
 * GET /api/geo/hotspots?mode=&gender=&age=&minPatients=
 * The single worst locality for each condition/test — where to run the next camp.
 * A minimum patient count keeps a two-patient village off the top of the list.
 */
const hotspots = asyncHandler(async (req, res) => {
  const scope = parseScope(req.query);
  const sliced = Boolean(scope.gender || scope.ageBand);
  const min = req.query.minPatients != null
    ? Math.max(0, parseInt(req.query.minPatients, 10) || 0)
    : sliced ? 25 : 70; // a slice holds fewer patients, so the bar drops with it

  const rows = await GeoCell.aggregate([
    { $match: cellMatch(scope) },
    { $project: { district: 1, mandal: 1, city: 1, patients: 1, kv: { $objectToArray: `$${scope.field}` } } },
    { $unwind: "$kv" },
    {
      $group: {
        _id: { key: "$kv.k", city: "$city", mandal: "$mandal", district: "$district" },
        // every key appears in every cell, so this sums the locality's patients once per key
        patients: { $sum: "$patients" },
        hits: { $sum: "$kv.v" },
      },
    },
    { $match: { patients: { $gte: min } } },
  ]);

  const best = new Map();
  for (const r of rows) {
    const value = ratio(r.hits, r.patients);
    const current = best.get(r._id.key);
    if (!current || value > current.value) {
      best.set(r._id.key, {
        key: r._id.key,
        city: r._id.city,
        mandal: r._id.mandal,
        district: r._id.district,
        patients: r.patients,
        hits: r.hits,
        value,
      });
    }
  }

  res.json({
    mode: scope.mode,
    metric: metricFor(scope.mode),
    gender: req.query.gender || "all",
    age: req.query.age || "all",
    minPatients: min,
    items: scope.keys.map((k) => best.get(k) || { key: k, city: null, value: 0, patients: 0, hits: 0 }),
  });
});

/**
 * GET /api/geo/heatmap?mode=&gender=&age=
 * Every key against every district. Each row also reports its own min/max so the
 * UI can shade a row within its own range rather than the whole grid's.
 */
const heatmap = asyncHandler(async (req, res) => {
  const scope = parseScope(req.query);

  const [result] = await GeoCell.aggregate([
    { $match: cellMatch(scope) },
    {
      $facet: {
        patients: [{ $group: { _id: "$district", patients: { $sum: "$patients" } } }],
        hits: [
          { $project: { district: 1, kv: { $objectToArray: `$${scope.field}` } } },
          { $unwind: "$kv" },
          { $group: { _id: { k: "$kv.k", d: "$district" }, hits: { $sum: "$kv.v" } } },
        ],
      },
    },
  ]);

  const patientsBy = new Map(result.patients.map((r) => [r._id, r.patients]));
  const hitsBy = new Map(result.hits.map((r) => [`${r._id.k}|${r._id.d}`, r.hits]));

  const rows = scope.keys.map((k) => {
    const cells = DISTRICTS.map((d) => {
      const patients = patientsBy.get(d.name) || 0;
      const hits = hitsBy.get(`${k}|${d.name}`) || 0;
      return { district: d.name, short: d.short, patients, hits, value: ratio(hits, patients) };
    });
    const vals = cells.filter((c) => c.patients > 0).map((c) => c.value);
    return {
      key: k,
      cells,
      min: vals.length ? Math.min(...vals) : 0,
      max: vals.length ? Math.max(...vals) : 0,
    };
  });

  res.json({
    mode: scope.mode,
    metric: metricFor(scope.mode),
    districts: DISTRICTS.map((d) => ({ district: d.name, short: d.short })),
    rows,
  });
});

/* ------------------------------------------------------------------ ingestion */

const ISO_KEYS = { cond: CONDITIONS, test: TESTS };

/** Validates one incoming cell. Returns an error string, or null when it's good. */
function validateCell(c) {
  if (!c || typeof c !== "object") return "not an object";
  for (const f of ["district", "mandal", "city"]) {
    if (!c[f] || typeof c[f] !== "string") return `${f} is required`;
  }
  if (!DISTRICT_BY_NAME[c.district]) return `unknown district: ${c.district}`;
  if (!GENDERS.includes(c.gender)) return `gender must be one of: ${GENDERS.join(", ")}`;
  if (!AGES.includes(c.ageBand)) return `ageBand must be one of: ${AGES.join(", ")}`;
  if (typeof c.patients !== "number" || c.patients < 0) return "patients must be a number ≥ 0";

  for (const [mode, list] of Object.entries(ISO_KEYS)) {
    const field = fieldFor(mode === "test" ? "test" : "cond");
    const tally = c[field];
    if (tally == null) continue;
    if (typeof tally !== "object") return `${field} must be an object`;
    for (const [k, v] of Object.entries(tally)) {
      if (!list.includes(k)) return `${field}: unknown key "${k}"`;
      if (typeof v !== "number" || v < 0) return `${field}.${k} must be a number ≥ 0`;
      if (v > c.patients) return `${field}.${k} (${v}) exceeds patients (${c.patients})`;
    }
  }
  return null;
}

/**
 * POST /api/geo/import   { cells: [...] }
 * Upserts on district+mandal+city+gender+ageBand, so re-sending a feed corrects
 * rows instead of duplicating them — same contract as the ledger import.
 */
const importCells = asyncHandler(async (req, res) => {
  const cells = req.body?.cells;
  if (!Array.isArray(cells)) return res.status(400).json({ error: "Body must be { cells: [...] }" });
  if (!cells.length) return res.status(400).json({ error: "cells is empty" });
  if (cells.length > MAX_IMPORT_ROWS) {
    return res.status(413).json({ error: `Send at most ${MAX_IMPORT_ROWS} cells per request`, received: cells.length });
  }

  const invalid = [];
  const ops = [];
  cells.forEach((c, index) => {
    const error = validateCell(c);
    if (error) return invalid.push({ index, city: c?.city ?? null, error });
    ops.push({
      updateOne: {
        filter: { district: c.district, mandal: c.mandal, city: c.city, gender: c.gender, ageBand: c.ageBand },
        update: {
          $set: {
            district: c.district, mandal: c.mandal, city: c.city,
            gender: c.gender, ageBand: c.ageBand,
            patients: c.patients,
            conditions: c.conditions || {},
            tests: c.tests || {},
          },
        },
        upsert: true,
      },
    });
  });

  let inserted = 0;
  let updated = 0;
  if (ops.length) {
    const result = await GeoCell.bulkWrite(ops, { ordered: false });
    inserted = result.upsertedCount || 0;
    updated = result.modifiedCount || 0;
  }

  res.status(invalid.length && !ops.length ? 400 : 200).json({
    received: cells.length,
    inserted,
    updated,
    unchanged: ops.length - inserted - updated,
    rejected: invalid.length,
    invalid: invalid.slice(0, 50),
  });
});

/** GET /api/geo/meta — the vocabulary the filter bar is built from. */
const meta = asyncHandler(async (req, res) => {
  const [counts] = await GeoCell.aggregate([
    { $group: { _id: null, cells: { $sum: 1 }, patients: { $sum: "$patients" } } },
  ]);
  res.json({
    conditions: CONDITIONS,
    tests: TESTS,
    ages: AGES,
    genders: GENDERS,
    districts: DISTRICTS,
    cells: counts?.cells || 0,
    patients: counts?.patients || 0,
  });
});

module.exports = { map, district, mandal, demographics, hotspots, heatmap, importCells, meta };

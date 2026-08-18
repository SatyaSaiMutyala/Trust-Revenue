const Transaction = require("../models/Transaction");
const { asyncHandler } = require("../middleware/error");
const { parsePage } = require("../utils/paginate");
const { CHANNELS, CHANNEL_IDS } = require("../config/constants");
const { channelScope, searchRegex } = require("../utils/scope");

const SORTABLE = ["date", "barcode", "patient", "doctor", "test", "mrp", "l2l", "discount", "paid", "party", "real"];
const MAX_IMPORT_ROWS = 5000;

function isoDaysAgo(n) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
}

/**
 * Filters that hit indexed fields directly. Runs *before* $addFields so Mongo can
 * still use the { channel, date } index instead of scanning the whole collection.
 */
function primaryMatch(query, user) {
  const { channel, test, doctor, from, to, search } = query;
  const match = {};

  match.channel = channelScope(user, channel);
  if (test) match.test = test;
  if (doctor) match.doctor = doctor;

  if (from || to) {
    match.date = {};
    if (from) match.date.$gte = from;
    if (to) match.date.$lte = to;
  } else if (query.range) {
    match.date = { $gte: isoDaysAgo(Math.max(1, parseInt(query.range, 10) || 30)) };
  }

  if (search) {
    const rx = searchRegex(search);
    match.$or = [{ patient: rx }, { barcode: rx }];
  }
  return match;
}

/** `party` and `real` don't exist on the document — derive them so they can be sorted and filtered. */
const DERIVED = {
  $addFields: {
    party: { $ifNull: [{ $cond: [{ $eq: ["$channel", "d2c"] }, "$champion", "$client"] }, "—"] },
    real: { $cond: [{ $gt: ["$mrp", 0] }, { $multiply: [{ $divide: ["$paid", "$mrp"] }, 100] }, 0] },
  },
};

/** Full pipeline prefix: indexed match → derived fields → derived-field match. */
function basePipeline(query, user) {
  const stages = [{ $match: primaryMatch(query, user) }, DERIVED];
  if (query.party) stages.push({ $match: { party: query.party } });
  return stages;
}

const withId = (d) => {
  const { _id, ...rest } = d;
  return { id: String(_id), ...rest };
};

/**
 * GET /api/transactions
 *   ?search=&page=2&limit=12&channel=&test=&doctor=&party=&from=&to=&range=&sort=&dir=
 */
const list = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePage(req.query);
  const sortKey = SORTABLE.includes(req.query.sort) ? req.query.sort : "date";
  const dir = req.query.dir === "asc" ? 1 : -1;

  const [result] = await Transaction.aggregate([
    ...basePipeline(req.query, req.user),
    {
      $facet: {
        items: [{ $sort: { [sortKey]: dir, _id: 1 } }, { $skip: skip }, { $limit: limit }],
        // powers the "Filtered: N txns · ₹X collected" strip
        totals: [{ $group: { _id: null, total: { $sum: 1 }, revenue: { $sum: "$paid" } } }],
      },
    },
  ]);

  const totals = result.totals[0] || { total: 0, revenue: 0 };
  res.json({
    items: result.items.map(withId),
    total: totals.total,
    revenue: totals.revenue,
    page,
    limit,
    pages: Math.max(1, Math.ceil(totals.total / limit)),
    // this endpoint builds its own envelope rather than going through paginate();
    // carry hasMore too, so every list in the API answers with the same shape
    hasMore: skip + result.items.length < totals.total,
  });
});

/** GET /api/transactions/filters — distinct values for the ledger's dropdowns. */
const filters = asyncHandler(async (req, res) => {
  const [result] = await Transaction.aggregate([
    ...basePipeline(req.query, req.user),
    {
      $facet: {
        tests: [{ $group: { _id: "$test" } }, { $sort: { _id: 1 } }],
        doctors: [{ $group: { _id: "$doctor" } }, { $sort: { _id: 1 } }],
        parties: [{ $group: { _id: "$party" } }, { $sort: { _id: 1 } }],
        dates: [{ $group: { _id: null, min: { $min: "$date" }, max: { $max: "$date" } } }],
      },
    },
  ]);
  const pick = (arr) => arr.map((x) => x._id).filter((v) => v && v !== "—");
  res.json({
    tests: pick(result.tests),
    doctors: pick(result.doctors),
    parties: pick(result.parties),
    minDate: result.dates[0]?.min || null,
    maxDate: result.dates[0]?.max || null,
  });
});

/** The KPI block every dashboard card is built from. */
const METRICS = {
  n: { $sum: 1 },
  rev: { $sum: "$paid" },
  disc: { $sum: "$discount" },
  mrp: { $sum: "$mrp" },
  l2l: { $sum: "$l2l" },
};

function shape(row = {}) {
  const { n = 0, rev = 0, disc = 0, mrp = 0, l2l = 0 } = row;
  return {
    n, rev, disc, mrp, l2l,
    margin: rev - l2l,
    real: mrp ? (100 * rev) / mrp : 0,
    discPct: mrp ? (100 * disc) / mrp : 0,
    marginPct: rev ? (100 * (rev - l2l)) / rev : 0,
    avg: n ? rev / n : 0,
  };
}

/**
 * GET /api/transactions/summary?channel=overall&range=30
 * One round trip for a whole dashboard: KPIs, the previous-period comparison behind
 * the ▲/▼ deltas, the per-channel rollup, the daily series and the top lists.
 */
const summary = asyncHandler(async (req, res) => {
  const range = Math.max(1, parseInt(req.query.range, 10) || 30);
  const { channel } = req.query;
  const allowed = req.user.allowedChannels();
  const scope = channelScope(req.user, channel);

  const fromISO = isoDaysAgo(range);
  const prevFromISO = isoDaysAgo(range * 2);
  const inWindow = { $match: { date: { $gte: fromISO } } };

  const [result] = await Transaction.aggregate([
    { $match: { channel: scope, date: { $gte: prevFromISO } } },
    {
      $facet: {
        current: [inWindow, { $group: { _id: null, ...METRICS } }],
        previous: [{ $match: { date: { $lt: fromISO } } }, { $group: { _id: null, ...METRICS } }],
        byChannel: [inWindow, { $group: { _id: "$channel", ...METRICS } }],
        byDate: [
          inWindow,
          { $group: { _id: { d: "$date", c: "$channel" }, v: { $sum: "$paid" } } },
          { $sort: { "_id.d": 1 } },
        ],
        topTests: [
          inWindow,
          { $group: { _id: "$test", v: { $sum: "$paid" }, count: { $sum: 1 } } },
          { $sort: { v: -1 } },
          { $limit: 10 },
        ],
        topParties: [
          inWindow,
          {
            $group: {
              _id: { $ifNull: [{ $cond: [{ $eq: ["$channel", "d2c"] }, "$patient", "$client"] }, "—"] },
              v: { $sum: "$paid" },
            },
          },
          { $sort: { v: -1 } },
          { $limit: 10 },
        ],
        volTests: [
          inWindow,
          { $group: { _id: "$test", v: { $sum: 1 } } },
          { $sort: { v: -1 } },
          { $limit: 10 },
        ],
      },
    },
  ]);

  // scoped to one channel → roll up only that one, not five rows of zeros
  const rollupIds = channel && channel !== "overall" ? [channel] : allowed;
  const byChannel = CHANNELS.filter((c) => rollupIds.includes(c.id)).map((c) => {
    const row = result.byChannel.find((r) => r._id === c.id);
    return { channel: c.id, name: c.name, full: c.full, ...shape(row) };
  });

  res.json({
    range,
    from: fromISO,
    current: shape(result.current[0]),
    previous: shape(result.previous[0]),
    byChannel,
    byDate: result.byDate.map((r) => ({ date: r._id.d, channel: r._id.c, v: r.v })),
    topTests: result.topTests.map((r) => ({ k: r._id, v: r.v, count: r.count })),
    topParties: result.topParties.map((r) => ({ k: r._id, v: r.v })),
    volTests: result.volTests.map((r) => ({ k: r._id, v: r.v })),
  });
});

/** GET /api/transactions/export — CSV of the filtered set, unpaginated. */
const exportCsv = asyncHandler(async (req, res) => {
  const rows = await Transaction.aggregate([
    ...basePipeline(req.query, req.user),
    { $sort: { date: -1 } },
  ]);

  const quote = (s) => (/[",\n]/.test(String(s)) ? `"${String(s).replace(/"/g, '""')}"` : String(s));
  const header = ["Date", "Barcode", "Patient", "Party", "Doctor", "Test", "MRP", "Lab-to-Lab Price", "Discount", "Paid Amount", "Realization %"];
  const lines = [header.join(",")];
  for (const r of rows) {
    lines.push(
      [r.date, r.barcode, r.patient, r.party, r.doctor, r.test, r.mrp, r.l2l, r.discount, r.paid, r.real.toFixed(1)]
        .map(quote)
        .join(",")
    );
  }

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="ledger_${req.query.channel || "all"}.csv"`);
  res.send(lines.join("\n"));
});

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Validates one incoming row. Returns an error string, or null when the row is good. */
function validateRow(r) {
  if (!r || typeof r !== "object") return "not an object";
  if (!ISO_DATE.test(r.date || "")) return "date must be yyyy-mm-dd";
  if (!CHANNEL_IDS.includes(r.channel)) return `channel must be one of ${CHANNEL_IDS.join(", ")}`;
  if (!r.barcode) return "barcode is required";
  if (!r.patient) return "patient is required";
  if (!r.test) return "test is required";
  for (const f of ["mrp", "l2l", "paid"]) {
    if (typeof r[f] !== "number" || Number.isNaN(r[f]) || r[f] < 0) return `${f} must be a number ≥ 0`;
  }
  if (r.discount != null && (typeof r.discount !== "number" || r.discount < 0)) return "discount must be a number ≥ 0";
  return null;
}

/**
 * POST /api/transactions/import   { rows: [...] }
 *
 * Bulk upsert keyed on barcode + test, so re-sending the same feed corrects rows
 * instead of duplicating them. This is the seam the LIS / billing integration plugs
 * into — the shape stays the same whether rows arrive by sync, upload or script.
 */
const importRows = asyncHandler(async (req, res) => {
  const rows = req.body?.rows;
  if (!Array.isArray(rows)) return res.status(400).json({ error: "Body must be { rows: [...] }" });
  if (!rows.length) return res.status(400).json({ error: "rows is empty" });
  if (rows.length > MAX_IMPORT_ROWS) {
    return res.status(413).json({ error: `Send at most ${MAX_IMPORT_ROWS} rows per request`, received: rows.length });
  }

  const invalid = [];
  const ops = [];
  rows.forEach((r, index) => {
    const error = validateRow(r);
    if (error) return invalid.push({ index, barcode: r?.barcode ?? null, error });
    if (!req.user.canAccess(r.channel)) {
      return invalid.push({ index, barcode: r.barcode, error: `no access to the ${r.channel} channel` });
    }
    const doc = {
      date: r.date,
      channel: r.channel,
      barcode: String(r.barcode),
      patient: r.patient,
      doctor: r.doctor || "",
      champion: r.champion || "",
      client: r.client || "",
      test: r.test,
      mrp: r.mrp,
      l2l: r.l2l,
      discount: r.discount || 0,
      paid: r.paid,
    };
    ops.push({
      updateOne: { filter: { barcode: doc.barcode, test: doc.test }, update: { $set: doc }, upsert: true },
    });
  });

  let inserted = 0;
  let updated = 0;
  if (ops.length) {
    const result = await Transaction.bulkWrite(ops, { ordered: false });
    inserted = result.upsertedCount || 0;
    updated = result.modifiedCount || 0;
  }

  res.status(invalid.length && !ops.length ? 400 : 200).json({
    received: rows.length,
    inserted,
    updated,
    unchanged: ops.length - inserted - updated,
    rejected: invalid.length,
    invalid: invalid.slice(0, 50), // cap the echo so a bad feed can't flood the response
  });
});

/** GET /api/transactions/:id — one record, for a detail drawer. */
const getOne = asyncHandler(async (req, res) => {
  const txn = await Transaction.findById(req.params.id);
  if (!txn) return res.status(404).json({ error: "Transaction not found" });
  if (!req.user.canAccess(txn.channel)) {
    return res.status(403).json({ error: `No access to the ${txn.channel} channel` });
  }
  res.json(txn.toJSON());
});

module.exports = { list, filters, summary, exportCsv, importRows, getOne };

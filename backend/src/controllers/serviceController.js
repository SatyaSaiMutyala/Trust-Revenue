const Account = require("../models/Account");
const Transaction = require("../models/Transaction");
const Options = require("../models/Options");
const { asyncHandler } = require("../middleware/error");
const { paginate, parsePage } = require("../utils/paginate");
const { searchRegex } = require("../utils/scope");
const { CHANNEL_IDS, CHANNELS, PARTY } = require("../config/constants");
const { POPULAR_TESTS } = require("./optionsController");

/**
 * The slice of the API another server is allowed to touch.
 *
 * SalesPulse is where a transaction is actually entered — this dashboard has no
 * screen for it — so these endpoints exist to let it pick an account, see the
 * tests on offer, and post what was billed.
 *
 * There is no `req.user` here: the caller authenticated with a shared key, not a
 * login, so nothing is channel-scoped by a person's permissions. That is why this
 * is a separate, deliberately small controller rather than a reuse of the ones the
 * dashboard drives.
 */

const MAX_IMPORT_ROWS = 500;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Which ledger column identifies this account's transactions.
 *
 * A D2C account *is* the patient; every other channel bills an organisation. Getting
 * this wrong is the difference between an account showing its real revenue and
 * showing nothing, so the account list hands the caller the answer rather than
 * leaving it to guess.
 */
const matchFieldFor = (channel) => (channel === "d2c" ? "patient" : "client");

// GET /api/service/accounts?search=&channel=&page=1&limit=25
const accounts = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.channel) {
    if (!CHANNEL_IDS.includes(req.query.channel)) {
      return res.status(400).json({ error: `channel must be one of: ${CHANNEL_IDS.join(", ")}` });
    }
    filter.channel = req.query.channel;
  }
  if (req.query.search) {
    const rx = searchRegex(req.query.search);
    filter.$or = [{ name: rx }, { contact: rx }, { phone: rx }, { city: rx }];
  }

  const { page, limit } = parsePage({ ...req.query, limit: req.query.limit || 25 });
  const result = await paginate(Account, filter, {
    page,
    limit,
    sort: { name: 1 },
    // hand back exactly what a transaction row needs, so the caller never has to
    // reconstruct the matching name by hand
    map: (doc) => {
      const a = doc.toJSON();
      const field = matchFieldFor(a.channel);
      return {
        id: a.id,
        name: a.name,
        channel: a.channel,
        channelName: CHANNELS.find((c) => c.id === a.channel)?.name || a.channel,
        contact: a.contact || "",
        phone: a.phone || "",
        city: a.city || "",
        since: a.since || null,
        // copy this string into the field named below when posting a transaction
        matchField: field,
        matchValue: a.name,
        partyLabel: PARTY[a.channel]?.label || "Party",
      };
    },
  });

  res.json(result);
});

// GET /api/service/tests — everything the ledger has seen, plus the standard list
const tests = asyncHandler(async (req, res) => {
  const [options, seen] = await Promise.all([
    Options.get(),
    Transaction.distinct("test"),
  ]);

  const names = new Set([...Object.keys(POPULAR_TESTS), ...seen, ...options.tests]);
  res.json({
    total: names.size,
    tests: [...names].filter(Boolean).sort((a, b) => a.localeCompare(b)),
  });
});

/** Rejects a row that would produce a nonsense ledger entry. */
function validateRow(r) {
  if (!r || typeof r !== "object") return "not an object";
  if (!ISO_DATE.test(r.date || "")) return "date must be yyyy-mm-dd";
  if (!CHANNEL_IDS.includes(r.channel)) return `channel must be one of: ${CHANNEL_IDS.join(", ")}`;
  if (!r.barcode) return "barcode is required";
  if (!r.test) return "test is required";
  // whichever column identifies the account on this channel has to be filled in,
  // otherwise the row is billed to nobody and never shows on an account
  const field = matchFieldFor(r.channel);
  if (!r[field]) return `${field} is required for the ${r.channel} channel`;
  for (const f of ["mrp", "l2l", "paid"]) {
    if (typeof r[f] !== "number" || Number.isNaN(r[f]) || r[f] < 0) return `${f} must be a number ≥ 0`;
  }
  if (r.discount != null && (typeof r.discount !== "number" || r.discount < 0)) {
    return "discount must be a number ≥ 0";
  }
  return null;
}

/**
 * POST /api/service/transactions   { rows: [...] }
 *
 * Upserts on barcode + test, so re-sending the same row corrects it rather than
 * creating a duplicate — a retry after a dropped connection is safe.
 */
const addTransactions = asyncHandler(async (req, res) => {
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

    const doc = {
      date: r.date,
      channel: r.channel,
      barcode: String(r.barcode),
      patient: r.patient || "",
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

  // a batch where every row was bad is a failed request; a partial one is not
  res.status(invalid.length && !ops.length ? 400 : 200).json({
    received: rows.length,
    accepted: ops.length,
    inserted,
    updated,
    unchanged: ops.length - inserted - updated,
    rejected: invalid.length,
    invalid,
  });
});

// GET /api/service/transactions?account=&channel=&from=&to=&page=1&limit=25
const transactions = asyncHandler(async (req, res) => {
  const filter = {};
  const { channel, account, from, to } = req.query;

  if (channel) {
    if (!CHANNEL_IDS.includes(channel)) {
      return res.status(400).json({ error: `channel must be one of: ${CHANNEL_IDS.join(", ")}` });
    }
    filter.channel = channel;
  }

  // "what has already been recorded for this account?" — the caller passes the
  // account name and, when it knows it, the channel that says which column to read
  if (account) {
    filter.$or = channel
      ? [{ [matchFieldFor(channel)]: account }]
      : [{ patient: account }, { client: account }];
  }

  if (from || to) {
    filter.date = {};
    if (from) filter.date.$gte = from;
    if (to) filter.date.$lte = to;
  }

  const { page, limit } = parsePage({ ...req.query, limit: req.query.limit || 25 });
  const result = await paginate(Transaction, filter, { page, limit, sort: { date: -1, _id: -1 } });

  const [totals] = await Transaction.aggregate([
    { $match: filter },
    { $group: { _id: null, revenue: { $sum: "$paid" }, discount: { $sum: "$discount" } } },
  ]);

  res.json({ ...result, revenue: totals?.revenue || 0, discount: totals?.discount || 0 });
});

module.exports = { accounts, tests, addTransactions, transactions };

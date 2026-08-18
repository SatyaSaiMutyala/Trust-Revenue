const Account = require("../models/Account");
const Transaction = require("../models/Transaction");
const { asyncHandler } = require("../middleware/error");
const { paginate, parsePage } = require("../utils/paginate");
const { channelScope, searchRegex } = require("../utils/scope");
const { CHANNELS } = require("../config/constants");

/** Accounts lists are short, so they page larger than the ledger. */
const DEFAULT_LIMIT = 100;

/** Loads an account and refuses if it sits in a channel the caller can't reach. */
async function findScoped(req, res) {
  const account = await Account.findById(req.params.id);
  if (!account) {
    res.status(404).json({ error: "Account not found" });
    return null;
  }
  if (!req.user.canAccess(account.channel)) {
    res.status(403).json({ error: `No access to the ${account.channel} channel` });
    return null;
  }
  return account;
}

// GET /api/accounts?search=&page=1&limit=100&channel=&owner=
const list = asyncHandler(async (req, res) => {
  const { search, owner } = req.query;

  const filter = { channel: channelScope(req.user, req.query.channel) };
  if (owner) filter.owner = owner;
  if (search) {
    const rx = searchRegex(search);
    filter.$or = [{ name: rx }, { contact: rx }, { phone: rx }, { city: rx }];
  }

  const { page, limit } = parsePage({ ...req.query, limit: req.query.limit || DEFAULT_LIMIT });
  res.json(await paginate(Account, filter, { page, limit, sort: { createdAt: -1 } }));
});

/**
 * GET /api/accounts/summary?channel=d2c
 * The four KPI tiles: count, combined monthly value, annual run-rate, average.
 */
const summary = asyncHandler(async (req, res) => {
  const scope = channelScope(req.user, req.query.channel);
  const rows = await Account.aggregate([
    { $match: { channel: scope } },
    { $group: { _id: "$channel", count: { $sum: 1 }, value: { $sum: "$value" } } },
  ]);

  const total = rows.reduce((t, r) => t + r.count, 0);
  const monthlyValue = rows.reduce((t, r) => t + r.value, 0);

  const found = new Map(rows.map((r) => [r._id, r]));
  const scopeIds = typeof scope === "string" ? [scope] : req.user.allowedChannels();
  const byChannel = CHANNELS.filter((c) => scopeIds.includes(c.id)).map((c) => ({
    channel: c.id,
    name: c.name,
    count: found.get(c.id)?.count || 0,
    value: found.get(c.id)?.value || 0,
  }));

  res.json({
    channel: req.query.channel || "overall",
    total,
    monthlyValue,
    annualRunRate: monthlyValue * 12,
    avgPerAccount: total ? monthlyValue / total : 0,
    byChannel,
  });
});

// POST /api/accounts
const create = asyncHandler(async (req, res) => {
  if (!req.body.channel) return res.status(400).json({ error: "channel is required" });
  if (!req.body.name) return res.status(400).json({ error: "name is required" });
  const account = await Account.create(req.body);
  res.status(201).json(account.toJSON());
});

// PATCH /api/accounts/:id
const update = asyncHandler(async (req, res) => {
  const account = await findScoped(req, res);
  if (!account) return undefined;
  // channel is immutable — an account belongs to the channel it was won in
  const { channel, ...changes } = req.body;
  Object.assign(account, changes);
  await account.save();
  res.json(account.toJSON());
});

// DELETE /api/accounts/:id
const remove = asyncHandler(async (req, res) => {
  const account = await findScoped(req, res);
  if (!account) return undefined;
  await account.deleteOne();
  res.json({ ok: true, id: req.params.id });
});

/**
 * Last 12 calendar months of billed revenue for one account.
 *
 * Which ledger column identifies the account depends on the channel: a D2C account
 * *is* the patient, everything else is the client organisation. (Matching D2C on
 * `champion` would credit a field agent's entire book to one patient.)
 */
async function monthlySeries(account) {
  const start = new Date();
  start.setDate(1);
  start.setMonth(start.getMonth() - 11);
  const startISO = start.toISOString().slice(0, 10);

  const field = account.channel === "d2c" ? "patient" : "client";
  const rows = await Transaction.aggregate([
    { $match: { channel: account.channel, [field]: account.name, date: { $gte: startISO } } },
    { $group: { _id: { $substr: ["$date", 0, 7] }, v: { $sum: "$paid" }, n: { $sum: 1 } } },
  ]);

  const byMonth = new Map(rows.map((r) => [r._id, r]));
  const series = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - i);
    const key = d.toISOString().slice(0, 7);
    series.push({
      month: key,
      label: d.toLocaleDateString("en-IN", { month: "short", year: "2-digit" }),
      v: byMonth.get(key)?.v || 0,
      n: byMonth.get(key)?.n || 0,
    });
  }
  return series;
}

// GET /api/accounts/:id/metrics
const metrics = asyncHandler(async (req, res) => {
  const account = await findScoped(req, res);
  if (!account) return undefined;

  const series = await monthlySeries(account);
  const total = series.reduce((t, s) => t + s.v, 0);
  const best = series.reduce((b, s) => (s.v > (b?.v ?? -1) ? s : b), null);
  const first = series[0].v;
  const last = series[series.length - 1].v;

  res.json({
    account: account.toJSON(),
    series,
    total,
    avg: total / 12,
    best,
    growth: first ? (100 * (last - first)) / first : 0,
    // nothing billed against this account yet — the UI should say so rather than draw a flat line
    empty: total === 0,
  });
});

// GET /api/accounts/:id/metrics/export — CSV of the same 12 months
const metricsExport = asyncHandler(async (req, res) => {
  const account = await findScoped(req, res);
  if (!account) return undefined;

  const series = await monthlySeries(account);
  const quote = (s) => (/[",\n]/.test(String(s)) ? `"${String(s).replace(/"/g, '""')}"` : String(s));
  const lines = ["Month,Sales,Transactions"];
  for (const s of series) lines.push([s.label, s.v, s.n].map(quote).join(","));
  lines.push(["Total", series.reduce((t, s) => t + s.v, 0), series.reduce((t, s) => t + s.n, 0)].join(","));

  const safe = account.name.replace(/[^a-z0-9]+/gi, "_");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="metrics_${safe}.csv"`);
  res.send(lines.join("\n"));
});

module.exports = { list, summary, create, update, remove, metrics, metricsExport };

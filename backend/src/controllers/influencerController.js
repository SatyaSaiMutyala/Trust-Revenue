const Influencer = require("../models/Influencer");
const Transaction = require("../models/Transaction");
const { asyncHandler } = require("../middleware/error");
const { paginate, parsePage } = require("../utils/paginate");
const { channelScope, searchRegex } = require("../utils/scope");
const { CHANNELS } = require("../config/constants");

const isOpenEnded = (s) => s.upto === null || s.upto === undefined || s.upto === "";

/**
 * Puts tiers in ascending order with the open-ended band last.
 *
 * slabCalc walks the bands in sequence, so an out-of-order list silently pays the
 * overlapping slice twice. Writes are validated, but normalising here keeps the
 * maths correct for anything already in the database or arriving from an import.
 */
function normalizeSlabs(slabs = []) {
  const closed = slabs.filter((s) => !isOpenEnded(s)).sort((a, b) => Number(a.upto) - Number(b.upto));
  const open = slabs.filter(isOpenEnded);
  return [...closed, ...open.slice(0, 1)];
}

/**
 * Incremental (marginal) slab payout — each rate applies only to the slice of
 * revenue inside its own band, like income-tax slabs.
 *
 * Revenue above the highest closed band earns nothing unless an open-ended tier
 * is present; that is deliberate, and `uncovered` reports it so the UI can say so.
 */
function slabCalc(base, slabs = []) {
  const ordered = normalizeSlabs(slabs);
  let lo = 0;
  let total = 0;
  const parts = [];

  for (const s of ordered) {
    const hi = isOpenEnded(s) ? Infinity : Number(s.upto);
    const rate = Number(s.rate) || 0;
    const amt = Math.max(0, Math.min(base, hi) - lo);
    const pay = (amt * rate) / 100;
    parts.push({ from: lo, to: hi === Infinity ? null : hi, rate, amt, pay });
    total += pay;
    lo = hi;
    if (hi === Infinity) break;
  }

  return {
    total,
    parts,
    eff: base ? (100 * total) / base : 0,
    // revenue that fell above every configured band
    uncovered: Math.max(0, base - lo),
  };
}

/**
 * Rejects a tier list that would produce nonsense payouts.
 * Returns an error string, or null when the list is sound.
 */
function validateSlabs(slabs) {
  if (!Array.isArray(slabs) || slabs.length === 0) return "slabs must be a non-empty array";

  let prev = 0;
  for (let i = 0; i < slabs.length; i++) {
    const s = slabs[i];
    if (!s || typeof s !== "object") return `tier ${i + 1}: must be an object`;

    const rate = Number(s.rate);
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
      return `tier ${i + 1}: rate must be a number between 0 and 100`;
    }

    if (isOpenEnded(s)) {
      if (i !== slabs.length - 1) return "only the last tier may be open-ended";
      continue;
    }

    const upto = Number(s.upto);
    if (!Number.isFinite(upto) || upto <= 0) return `tier ${i + 1}: "up to" must be a positive number`;
    if (upto <= prev) return `tier ${i + 1}: "up to" must be greater than the previous tier (${prev})`;
    prev = upto;
  }
  return null;
}

/** Loads an influencer and refuses if it sits in a channel the caller can't reach. */
async function findScoped(req, res) {
  const influencer = await Influencer.findById(req.params.id);
  if (!influencer) {
    res.status(404).json({ error: "Influencer not found" });
    return null;
  }
  if (!req.user.canAccess(influencer.channel)) {
    res.status(403).json({ error: `No access to the ${influencer.channel} channel` });
    return null;
  }
  return influencer;
}

function isoDaysAgo(n) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
}

// GET /api/influencers?search=&page=1&limit=50&channel=
const list = asyncHandler(async (req, res) => {
  const filter = { channel: channelScope(req.user, req.query.channel) };
  if (req.query.search) filter.name = searchRegex(req.query.search);

  const { page, limit } = parsePage({ ...req.query, limit: req.query.limit || 50 });
  res.json(await paginate(Influencer, filter, { page, limit, sort: { channel: 1, order: 1, createdAt: 1 } }));
});

// POST /api/influencers  { channel, name?, slabs?, baseOverride? }
const create = asyncHandler(async (req, res) => {
  const { channel, slabs } = req.body;
  if (!channel) return res.status(400).json({ error: "channel is required" });
  if (!req.user.canAccess(channel)) {
    return res.status(403).json({ error: `No access to the ${channel} channel` });
  }
  if (slabs) {
    const error = validateSlabs(slabs);
    if (error) return res.status(400).json({ error });
  }

  const count = await Influencer.countDocuments({ channel });
  const influencer = await Influencer.create({
    ...req.body,
    name: req.body.name || "New Influencer",
    order: count,
  });
  res.status(201).json(influencer.toJSON());
});

// PATCH /api/influencers/:id  { name?, baseOverride?, slabs?, order? }
const update = asyncHandler(async (req, res) => {
  if (req.body.slabs !== undefined) {
    const error = validateSlabs(req.body.slabs);
    if (error) return res.status(400).json({ error });
  }
  if (req.body.baseOverride !== undefined && req.body.baseOverride !== null) {
    const b = Number(req.body.baseOverride);
    if (!Number.isFinite(b) || b < 0) {
      return res.status(400).json({ error: "baseOverride must be null or a number ≥ 0" });
    }
  }

  const influencer = await findScoped(req, res);
  if (!influencer) return undefined;

  // channel is immutable — a partner's tiers belong to the channel they earn on
  const { channel, ...changes } = req.body;
  Object.assign(influencer, changes);
  await influencer.save();
  res.json(influencer.toJSON());
});

// DELETE /api/influencers/:id
const remove = asyncHandler(async (req, res) => {
  const influencer = await findScoped(req, res);
  if (!influencer) return undefined;
  await influencer.deleteOne();
  res.json({ ok: true, id: req.params.id });
});

/**
 * GET /api/influencers/payout?channel=&range=30
 *
 * What every partner is owed for the window. Omit `channel` to get the whole
 * picture — the overview dashboard needs a payout figure per channel plus a
 * grand total, not one channel at a time.
 */
const payout = asyncHandler(async (req, res) => {
  const scope = channelScope(req.user, req.query.channel);
  const range = Math.max(1, parseInt(req.query.range, 10) || 30);
  const fromISO = isoDaysAgo(range);

  const channelIds = typeof scope === "string" ? [scope] : req.user.allowedChannels();

  const [revenueRows, influencers] = await Promise.all([
    Transaction.aggregate([
      { $match: { channel: { $in: channelIds }, date: { $gte: fromISO } } },
      { $group: { _id: "$channel", revenue: { $sum: "$paid" } } },
    ]),
    Influencer.find({ channel: { $in: channelIds } }).sort({ channel: 1, order: 1, createdAt: 1 }),
  ]);

  const revenueByChannel = new Map(revenueRows.map((r) => [r._id, r.revenue]));

  const channels = CHANNELS.filter((c) => channelIds.includes(c.id)).map((c) => {
    const revenue = revenueByChannel.get(c.id) || 0;
    const items = influencers
      .filter((i) => i.channel === c.id)
      .map((inf) => {
        // an explicit override wins, including a deliberate 0
        const base = inf.baseOverride != null ? inf.baseOverride : revenue;
        const calc = slabCalc(base, inf.slabs);
        return {
          id: inf.id,
          name: inf.name,
          baseOverride: inf.baseOverride,
          base,
          total: calc.total,
          eff: calc.eff,
          uncovered: calc.uncovered,
          parts: calc.parts,
          slabs: inf.slabs,
        };
      });

    const p = items.reduce((t, i) => t + i.total, 0);
    return {
      channel: c.id,
      name: c.name,
      revenue,
      payout: p,
      net: revenue - p,
      eff: revenue ? (100 * p) / revenue : 0,
      influencers: items,
    };
  });

  const revenue = channels.reduce((t, c) => t + c.revenue, 0);
  const totalPayout = channels.reduce((t, c) => t + c.payout, 0);

  res.json({
    range,
    from: fromISO,
    totals: {
      revenue,
      payout: totalPayout,
      net: revenue - totalPayout,
      eff: revenue ? (100 * totalPayout) / revenue : 0,
    },
    channels,
  });
});

module.exports = { list, create, update, remove, payout, slabCalc, validateSlabs, normalizeSlabs };

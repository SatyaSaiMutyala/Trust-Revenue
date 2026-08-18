const Lead = require("../models/Lead");
const Account = require("../models/Account");
const Options = require("../models/Options");
const { asyncHandler } = require("../middleware/error");
const { paginate, parsePage } = require("../utils/paginate");
const { channelScope, searchRegex } = require("../utils/scope");

const todayISO = () => new Date().toISOString().slice(0, 10);

/** The board renders whole columns, so leads page larger than a table would. */
const DEFAULT_LIMIT = 100;

/** Loads a lead and refuses if it sits in a channel the caller can't reach. */
async function findScoped(req, res) {
  const lead = await Lead.findById(req.params.id);
  if (!lead) {
    res.status(404).json({ error: "Lead not found" });
    return null;
  }
  if (!req.user.canAccess(lead.channel)) {
    res.status(403).json({ error: `No access to the ${lead.channel} channel` });
    return null;
  }
  return lead;
}

/** D2C leads are people — build the display name from the parts the form collects. */
function composeName(body) {
  if (body.name) return String(body.name).trim();
  const parts = [body.title, body.firstName, body.lastName].filter(Boolean).map((s) => String(s).trim());
  return parts.join(" ");
}

// GET /api/leads?search=&page=1&limit=100&channel=&stage=&owner=&source=
const list = asyncHandler(async (req, res) => {
  const { stage, owner, source, search } = req.query;

  const filter = { channel: channelScope(req.user, req.query.channel) };
  if (stage) filter.stage = stage;
  if (owner) filter.owner = owner;
  if (source) filter.source = source;
  if (search) {
    const rx = searchRegex(search);
    filter.$or = [{ name: rx }, { contact: rx }, { phone: rx }, { city: rx }];
  }

  const { page, limit } = parsePage({ ...req.query, limit: req.query.limit || DEFAULT_LIMIT });
  res.json(await paginate(Lead, filter, { page, limit, sort: { createdAt: -1 } }));
});

/**
 * GET /api/leads/summary?channel=d2c
 * The four KPI tiles plus per-stage counts, in the configured pipeline order.
 */
const summary = asyncHandler(async (req, res) => {
  const scope = channelScope(req.user, req.query.channel);
  const [rows, options] = await Promise.all([
    Lead.aggregate([
      { $match: { channel: scope } },
      { $group: { _id: "$stage", count: { $sum: 1 }, value: { $sum: "$value" } } },
    ]),
    Options.get(),
  ]);

  const found = new Map(rows.map((r) => [r._id, r]));
  // walk the configured stages so empty columns still appear, in the right order
  const byStage = options.stages.map((k) => ({
    stage: k,
    count: found.get(k)?.count || 0,
    value: found.get(k)?.value || 0,
  }));
  // any stage on a lead that has since been removed from the pick-list
  for (const r of rows) {
    if (!options.stages.includes(r._id)) {
      byStage.push({ stage: r._id, count: r.count, value: r.value, orphaned: true });
    }
  }

  const pick = (k) => byStage.find((s) => s.stage === k) || { count: 0, value: 0 };
  const won = pick("Won");
  const lost = pick("Lost");
  const open = byStage
    .filter((s) => s.stage !== "Won" && s.stage !== "Lost")
    .reduce((t, s) => ({ count: t.count + s.count, value: t.value + s.value }), { count: 0, value: 0 });

  const closed = won.count + lost.count;
  res.json({
    channel: req.query.channel || "overall",
    total: byStage.reduce((t, s) => t + s.count, 0),
    open: open.count,
    openValue: open.value,
    won: won.count,
    wonValue: won.value,
    lost: lost.count,
    winRate: closed ? (100 * won.count) / closed : 0,
    byStage,
  });
});

// POST /api/leads   { channel, ...fields }
const create = asyncHandler(async (req, res) => {
  const body = { ...req.body };
  if (!body.channel) return res.status(400).json({ error: "channel is required" });
  if (!req.user.canAccess(body.channel)) {
    return res.status(403).json({ error: `No access to the ${body.channel} channel` });
  }

  body.name = composeName(body);
  if (!body.name) {
    return res.status(400).json({
      error: body.channel === "d2c" ? "firstName (or name) is required" : "name is required",
    });
  }

  const options = await Options.get();
  if (body.stage && !options.stages.includes(body.stage)) {
    return res.status(400).json({ error: `stage must be one of: ${options.stages.join(", ")}` });
  }
  if (!body.stage) body.stage = options.stages[0];

  const lead = await Lead.create(body);
  res.status(201).json(lead.toJSON());
});

// PATCH /api/leads/:id
const update = asyncHandler(async (req, res) => {
  const lead = await findScoped(req, res);
  if (!lead) return undefined;

  // channel is immutable — a lead belongs to the pipeline it was created in
  const { channel, ...changes } = req.body;

  if (changes.stage) {
    const options = await Options.get();
    if (!options.stages.includes(changes.stage)) {
      return res.status(400).json({ error: `stage must be one of: ${options.stages.join(", ")}` });
    }
  }
  Object.assign(lead, changes);
  // keep the display name in step when the person's parts change
  if (lead.channel === "d2c" && (changes.firstName || changes.lastName || changes.title)) {
    lead.name = composeName({ title: lead.title, firstName: lead.firstName, lastName: lead.lastName });
  }

  await lead.save();
  res.json(lead.toJSON());
});

/**
 * PATCH /api/leads/:id/stage   { stage }
 * Dragging a card between columns is one small write, not a whole-lead round trip.
 */
const setStage = asyncHandler(async (req, res) => {
  const { stage } = req.body;
  if (!stage) return res.status(400).json({ error: "stage is required" });

  const options = await Options.get();
  if (!options.stages.includes(stage)) {
    return res.status(400).json({ error: `stage must be one of: ${options.stages.join(", ")}` });
  }

  const lead = await findScoped(req, res);
  if (!lead) return undefined;

  lead.stage = stage;
  await lead.save();
  res.json(lead.toJSON());
});

// DELETE /api/leads/:id
const remove = asyncHandler(async (req, res) => {
  const lead = await findScoped(req, res);
  if (!lead) return undefined;
  await lead.deleteOne();
  res.json({ ok: true, id: req.params.id });
});

/**
 * POST /api/leads/:id/convert
 * Promotes a lead into an account and takes it out of the pipeline.
 */
const convert = asyncHandler(async (req, res) => {
  const lead = await findScoped(req, res);
  if (!lead) return undefined;

  const account = await Account.create({
    channel: lead.channel,
    name: lead.name,
    contact: lead.contact,
    phone: lead.phone,
    title: lead.title,
    firstName: lead.firstName,
    lastName: lead.lastName,
    dob: lead.dob,
    gender: lead.gender,
    conditions: lead.conditions,
    addr1: lead.addr1,
    addr2: lead.addr2,
    city: lead.city,
    mandal: lead.mandal,
    district: lead.district,
    state: lead.state,
    pincode: lead.pincode,
    owner: lead.owner,
    value: lead.value,
    since: todayISO(),
    leadId: lead._id,
  });

  await lead.deleteOne();
  res.status(201).json({ account: account.toJSON(), removedLeadId: req.params.id });
});

module.exports = { list, summary, create, update, setStage, remove, convert };

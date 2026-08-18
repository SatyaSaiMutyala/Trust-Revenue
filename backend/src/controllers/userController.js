const User = require("../models/User");
const { asyncHandler } = require("../middleware/error");
const { paginate, parsePage } = require("../utils/paginate");
const { seedPassword } = require("../config/env");
const { CHANNEL_IDS } = require("../config/constants");

// GET /api/users?search=&page=1&limit=12&role=&active=&channel=
const list = asyncHandler(async (req, res) => {
  const { search, role, active, channel } = req.query;
  const filter = {};

  if (search) {
    // escape regex metacharacters so a stray "(" can't 500 the endpoint
    const rx = new RegExp(String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ name: rx }, { email: rx }];
  }
  if (role) filter.role = role;
  if (active === "true" || active === "false") filter.active = active === "true";
  // users with "all" access match any channel filter
  if (channel && CHANNEL_IDS.includes(channel)) {
    filter.$and = [...(filter.$and || []), { $or: [{ channels: "all" }, { channels: channel }] }];
  }

  const { page, limit } = parsePage(req.query);
  res.json(await paginate(User, filter, { page, limit, sort: { createdAt: 1 } }));
});

// POST /api/users  { name, email, role, channels, password? }
const create = asyncHandler(async (req, res) => {
  const { name, email, role, channels, password } = req.body;
  if (!name || !email) return res.status(400).json({ error: "name and email are required" });

  const user = await User.create({
    name: String(name).trim(),
    email: String(email).toLowerCase().trim(),
    // a new teammate gets the default password and is expected to change it
    password: password || seedPassword,
    role,
    channels: channels ?? [],
    active: true,
  });
  res.status(201).json(user.toJSON());
});

// PATCH /api/users/:id  { name, email, role, channels }
const update = asyncHandler(async (req, res) => {
  const { name, email, role, channels } = req.body;
  const user = await User.findById(req.params.id);
  if (!user) return res.status(404).json({ error: "User not found" });

  if (name !== undefined) user.name = String(name).trim();
  if (email !== undefined) user.email = String(email).toLowerCase().trim();
  if (role !== undefined) user.role = role;
  if (channels !== undefined) user.channels = channels;
  await user.save();
  res.json(user.toJSON());
});

// PATCH /api/users/:id/toggle — enable / disable
const toggle = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) return res.status(404).json({ error: "User not found" });
  if (user.id === req.user.id) {
    return res.status(400).json({ error: "You cannot disable your own account" });
  }
  user.active = !user.active;
  await user.save();
  res.json(user.toJSON());
});

// DELETE /api/users/:id
const remove = asyncHandler(async (req, res) => {
  if (req.params.id === req.user.id) {
    return res.status(400).json({ error: "You cannot remove your own account" });
  }
  const user = await User.findByIdAndDelete(req.params.id);
  if (!user) return res.status(404).json({ error: "User not found" });
  res.json({ ok: true, id: req.params.id });
});

// POST /api/users/:id/reset-password  { password }
const resetPassword = asyncHandler(async (req, res) => {
  const { password } = req.body;
  if (!password || String(password).length < 6) {
    return res.status(400).json({ error: "Password must be at least 6 characters" });
  }
  const user = await User.findById(req.params.id).select("+password");
  if (!user) return res.status(404).json({ error: "User not found" });
  user.password = password;
  await user.save();
  res.json({ ok: true });
});

module.exports = { list, create, update, toggle, remove, resetPassword };

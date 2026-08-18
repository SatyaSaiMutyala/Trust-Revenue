const jwt = require("jsonwebtoken");
const User = require("../models/User");
const { jwt: jwtCfg } = require("../config/env");
const { asyncHandler } = require("../middleware/error");

function signToken(user) {
  return jwt.sign({ id: user.id, role: user.role }, jwtCfg.secret, { expiresIn: jwtCfg.expiresIn });
}

// POST /api/auth/login  { email, password }
const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: "Email and password are required" });
  }
  // password has select:false, so ask for it explicitly
  const user = await User.findOne({ email: String(email).toLowerCase().trim() }).select("+password");
  if (!user || !(await user.comparePassword(password))) {
    return res.status(401).json({ error: "Invalid email or password" });
  }
  if (!user.active) {
    return res.status(403).json({ error: "That account is disabled. Contact an administrator." });
  }
  res.json({ token: signToken(user), user: user.toJSON() });
});

// GET /api/auth/me   (protected)
const me = asyncHandler(async (req, res) => {
  res.json({ user: req.user.toJSON() });
});

// POST /api/auth/change-password  { currentPassword, newPassword }   (protected)
const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (!currentPassword || !newPassword) {
    return res.status(400).json({ error: "currentPassword and newPassword are required" });
  }
  if (String(newPassword).length < 6) {
    return res.status(400).json({ error: "Password must be at least 6 characters" });
  }
  const user = await User.findById(req.user.id).select("+password");
  if (!(await user.comparePassword(currentPassword))) {
    return res.status(401).json({ error: "Current password is incorrect" });
  }
  user.password = newPassword;
  await user.save();
  res.json({ ok: true });
});

/**
 * POST /api/auth/bootstrap  { name, email, password }
 * One-time setup: creates the first Admin. Self-disables once any user exists,
 * so it is safe to leave mounted.
 */
const bootstrap = asyncHandler(async (req, res) => {
  if (await User.countDocuments()) {
    return res.status(403).json({ error: "Users already exist. Bootstrap is disabled." });
  }
  const { name, email, password } = req.body;
  if (!name || !email || !password) {
    return res.status(400).json({ error: "name, email and password are required" });
  }
  if (String(password).length < 6) {
    return res.status(400).json({ error: "Password must be at least 6 characters" });
  }
  const user = await User.create({
    name: String(name).trim(),
    email: String(email).toLowerCase().trim(),
    password,
    role: "Admin",
    channels: "all",
    active: true,
  });
  res.status(201).json({ token: signToken(user), user: user.toJSON() });
});

module.exports = { login, me, changePassword, bootstrap };

const jwt = require("jsonwebtoken");
const { jwt: jwtCfg } = require("../config/env");
const User = require("../models/User");

// Verifies the Bearer token and attaches the live user document to req.user
async function protect(req, res, next) {
  try {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: "Not authenticated" });

    const payload = jwt.verify(token, jwtCfg.secret);
    const user = await User.findById(payload.id);
    if (!user) return res.status(401).json({ error: "User no longer exists" });
    if (!user.active) return res.status(403).json({ error: "This account is disabled" });

    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
}

/** Route guard: only the listed roles may pass. requireRole("Admin") */
function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user?.role)) {
      return res.status(403).json({ error: `Requires one of: ${roles.join(", ")}` });
    }
    next();
  };
}

/**
 * Blocks a request for a channel the user has no access to.
 * Reads the channel from the route param, the body, or ?channel=.
 */
function requireChannel(req, res, next) {
  const channel = req.params.channel || req.body?.channel || req.query?.channel;
  if (!channel || channel === "overall") return next();
  if (req.user.canAccess(channel)) return next();
  return res.status(403).json({ error: `No access to the ${channel} channel` });
}

module.exports = { protect, requireRole, requireChannel };

require("dotenv").config();

module.exports = {
  port: process.env.PORT || 5000,
  // one origin, or a comma-separated list → array (cors accepts either)
  clientOrigin: (process.env.CLIENT_ORIGIN || "http://localhost:3000")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean),
  mongoUri: process.env.MONGO_URI || "",
  jwt: {
    secret: process.env.JWT_SECRET || "dev-secret-change-me",
    expiresIn: process.env.JWT_EXPIRES_IN || "7d",
  },
  seedPassword: process.env.SEED_PASSWORD || "trustlab123",
  service: {
    // shared secret another server sends as X-Api-Key. Unset means the service
    // routes stay switched off rather than open.
    apiKey: (process.env.SERVICE_API_KEY || "").trim(),
  },
  rateLimit: {
    windowMs: Number(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000, // 15 minutes
    // only failed sign-ins count, so these can stay tight without annoying anyone
    maxLoginAttempts: Number(process.env.RATE_LIMIT_LOGIN_MAX) || 20, // per IP + account
    maxLoginAttemptsPerIp: Number(process.env.RATE_LIMIT_LOGIN_IP_MAX) || 100, // spray protection
    // Ceiling for everything else. A dashboard opens many panels at once and a user
    // may sit on it all afternoon, so this is deliberately far above real usage —
    // it exists to stop a runaway client, not to ration normal work. 0 turns it off.
    maxRequests: process.env.RATE_LIMIT_API_MAX != null ? Number(process.env.RATE_LIMIT_API_MAX) : 5000,
  },
};

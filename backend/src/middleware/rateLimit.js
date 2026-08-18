const { rateLimit, ipKeyGenerator } = require("express-rate-limit");
const { rateLimit: cfg } = require("../config/env");

/** Same JSON shape as every other error the API returns. */
const jsonHandler = (req, res, _next, options) => res.status(options.statusCode).json(options.message);

const clientIp = (req) => ipKeyGenerator(req.ip || "");

/**
 * Password auth with no limiter is a brute-force target. Two limits, because there
 * are two different attacks:
 *
 *  1. Guessing ONE account's password  → keyed on IP + email
 *  2. Spraying one password across MANY accounts → keyed on IP alone
 *
 * Only *failed* attempts count (`skipSuccessfulRequests`), so a busy team signing
 * in normally is never throttled — the counter only moves when someone is guessing.
 *
 * Note: the store is in-process. Behind more than one instance this limits per
 * instance, which still slows an attacker but needs a shared store (Redis) to be
 * exact. Fine for a single node; revisit when this scales out.
 */
const perAccountLimiter = rateLimit({
  windowMs: cfg.windowMs,
  max: cfg.maxLoginAttempts,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `${clientIp(req)}|${String(req.body?.email || "").toLowerCase().trim()}`,
  message: { error: "Too many failed sign-in attempts for this account. Try again in a few minutes." },
  handler: jsonHandler,
});

const perIpLimiter = rateLimit({
  windowMs: cfg.windowMs,
  max: cfg.maxLoginAttemptsPerIp,
  skipSuccessfulRequests: true,
  standardHeaders: false, // the per-account headers are the useful ones to surface
  legacyHeaders: false,
  keyGenerator: clientIp,
  message: { error: "Too many failed sign-in attempts from this address. Try again later." },
  handler: jsonHandler,
});

/** Order matters: the per-account limit should be the one a normal user ever sees. */
const loginLimiter = [perIpLimiter, perAccountLimiter];

/** A wider net for the rest of the API — catches runaway clients, not real usage. */
const apiLimiter = rateLimit({
  windowMs: cfg.windowMs,
  max: cfg.maxRequests,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: clientIp,
  message: { error: "Too many requests. Slow down and try again shortly." },
  handler: jsonHandler,
  skip: () => cfg.maxRequests <= 0, // 0 disables it
});

module.exports = { loginLimiter, apiLimiter };

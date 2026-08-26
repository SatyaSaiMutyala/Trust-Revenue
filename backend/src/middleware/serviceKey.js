const crypto = require("crypto");
const { service } = require("../config/env");

/**
 * Guards the endpoints another server calls — today that is SalesPulse, adding
 * transactions against accounts.
 *
 * The caller is a machine, not a person: it holds no user account and cannot
 * complete a login, so these routes authenticate on a shared secret in a header
 * instead of on a JWT. Sent as `X-Api-Key`, matched against SERVICE_API_KEY.
 *
 * Deliberately mirrors SalesPulse's own VerifyReportKey so both sides of the
 * integration follow one convention rather than two.
 *
 * Leave SERVICE_API_KEY unset and these routes are off — they answer 503 rather
 * than serving company figures to anyone who finds the URL.
 */
function verifyServiceKey(req, res, next) {
  const expected = service.apiKey;

  if (!expected) {
    return res.status(503).json({
      error: "The service API is not configured on this server.",
    });
  }

  const provided = req.get("X-Api-Key");
  if (typeof provided !== "string" || !provided) {
    return res.status(401).json({ error: "Invalid or missing API key." });
  }

  // timingSafeEqual throws on a length mismatch, so compare digests of a fixed
  // width — that also stops the check leaking the key's length.
  const a = crypto.createHash("sha256").update(provided).digest();
  const b = crypto.createHash("sha256").update(expected).digest();
  if (!crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ error: "Invalid or missing API key." });
  }

  return next();
}

module.exports = { verifyServiceKey };

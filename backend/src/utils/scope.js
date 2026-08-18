/**
 * Resolves the `channel` filter for a list query while enforcing the caller's
 * access list.
 *
 * Without this, `?channel=govt` would happily return govt records to a user who
 * has no govt access — the default `{ $in: allowed }` only applies when the caller
 * omits the parameter, so passing one silently bypassed the scope.
 *
 * Returns a value to drop straight into a Mongo filter, or throws 403.
 */
function channelScope(user, requested) {
  const allowed = user.allowedChannels();
  if (!requested || requested === "overall") return { $in: allowed };
  if (!allowed.includes(requested)) {
    const err = new Error(`No access to the ${requested} channel`);
    err.status = 403;
    throw err;
  }
  return requested;
}

/** Escapes regex metacharacters so a stray "(" in a search box can't 500 the endpoint. */
const searchRegex = (term) => new RegExp(String(term).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");

module.exports = { channelScope, searchRegex };

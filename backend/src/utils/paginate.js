// Shared page/limit pagination for list endpoints — matches the frontend's
// ledger query shape: ?search=&page=1&limit=12
function parsePage(q = {}) {
  const page = Math.max(1, parseInt(q.page, 10) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(q.limit, 10) || 12));
  return { page, limit, skip: (page - 1) * limit };
}

async function paginate(model, filter, { page, limit, sort = { createdAt: -1 }, map } = {}) {
  const p = Math.max(1, parseInt(page, 10) || 1);
  const l = Math.min(200, Math.max(1, parseInt(limit, 10) || 12));
  const skip = (p - 1) * l;
  const [docs, total] = await Promise.all([
    model.find(filter).sort(sort).skip(skip).limit(l),
    model.countDocuments(filter),
  ]);
  const transform = map || ((d) => (typeof d.toJSON === "function" ? d.toJSON() : d));
  const items = await Promise.all(docs.map(transform));
  return {
    items,
    total,
    page: p,
    limit: l,
    pages: Math.max(1, Math.ceil(total / l)),
    hasMore: skip + docs.length < total,
  };
}

/** Strips undefined/empty values so they don't become `field: undefined` filters. */
function clean(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined && v !== null && v !== "") out[k] = v;
  }
  return out;
}

module.exports = { parsePage, paginate, clean };

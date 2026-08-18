/**
 * Body validation at the edge, so controllers stop hand-checking shapes and every
 * rejection comes back in the same form.
 *
 * Schemas are deliberately `.passthrough()`: they validate the fields they declare
 * and let anything else through. Mongoose's strict mode already drops unknown paths
 * on write, so stripping here would buy little and would silently swallow a field
 * the day someone adds one to a model but forgets the schema.
 */
function validateBody(schema) {
  return (req, res, next) => {
    if (req.body == null || typeof req.body !== "object" || Array.isArray(req.body)) {
      return res.status(400).json({ error: "Request body must be a JSON object" });
    }

    const result = schema.safeParse(req.body);
    if (!result.success) {
      const first = result.error.issues[0];
      const field = first.path.join(".");
      return res.status(400).json({
        error: field ? `${field}: ${first.message}` : first.message,
        // every problem, so a form can highlight more than the first field
        fields: result.error.issues.map((i) => ({ field: i.path.join("."), message: i.message })),
      });
    }

    req.body = result.data;
    next();
  };
}

module.exports = { validateBody };

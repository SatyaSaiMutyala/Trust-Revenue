const Options = require("../models/Options");
const Transaction = require("../models/Transaction");
const Lead = require("../models/Lead");
const { asyncHandler } = require("../middleware/error");

const EDITABLE = ["titles", "genders", "roles", "stages", "sources", "tests"];
const MAX_VALUE_LENGTH = 80;

// Popular predefined tests, each tied to one of the 10 tracked conditions.
const POPULAR_TESTS = {
  HbA1c: ["Diabetes"],
  "Fasting Blood Sugar": ["Diabetes"],
  "Kidney Function Test (KFT)": ["Kidney", "Hypertension"],
  "Thyroid Profile (T3 T4 TSH)": ["Thyroid"],
  "Lipid Profile": ["Cholesterol", "Cardiac"],
  "CRP (C-Reactive Protein)": ["Cardiac", "Respiratory"],
  "PSA (Prostate)": ["Cancer"],
  "Complete Blood Count (CBC)": ["Anemia"],
  "Iron Studies": ["Anemia"],
  "Liver Function Test (LFT)": ["Liver"],
};

/** Returns the list key if it's editable, otherwise sends 400 and returns null. */
function editableKey(req, res) {
  const { key } = req.params;
  if (!EDITABLE.includes(key)) {
    res.status(400).json({ error: `Unknown option list: ${key}. Expected one of: ${EDITABLE.join(", ")}` });
    return null;
  }
  return key;
}

// GET /api/options
const get = asyncHandler(async (req, res) => {
  const options = await Options.get();
  res.json(options.toJSON());
});

// POST /api/options/:key   { value }   — append one option
const addOption = asyncHandler(async (req, res) => {
  const key = editableKey(req, res);
  if (!key) return undefined;

  const raw = req.body?.value;
  if (typeof raw !== "string") return res.status(400).json({ error: "value must be a string" });
  const value = raw.trim();
  if (!value) return res.status(400).json({ error: "value is required" });
  if (value.length > MAX_VALUE_LENGTH) {
    return res.status(400).json({ error: `value must be ${MAX_VALUE_LENGTH} characters or fewer` });
  }

  const options = await Options.get();
  if (options[key].some((v) => v.toLowerCase() === value.toLowerCase())) {
    return res.status(409).json({ error: "That option already exists" });
  }
  options[key].push(value);
  await options.save();
  res.json(options.toJSON());
});

/**
 * DELETE /api/options/:key/:value
 *
 * Express has already URL-decoded the route param — decoding it again would
 * throw on a value containing a literal "%" (e.g. a "50% discount" source).
 */
const removeOption = asyncHandler(async (req, res) => {
  const key = editableKey(req, res);
  if (!key) return undefined;
  const value = req.params.value;

  const options = await Options.get();
  if (!options[key].includes(value)) {
    return res.status(404).json({ error: `"${value}" is not in ${key}` });
  }
  // a pick-list with nothing in it would break the form that reads it
  if (options[key].length <= 1 && key !== "tests") {
    return res.status(400).json({ error: "Keep at least one option" });
  }

  options[key] = options[key].filter((v) => v !== value);
  await options.save();

  // Removing a stage doesn't rewrite the leads already sitting in it; the pipeline
  // summary surfaces those as `orphaned` rather than losing them.
  const body = options.toJSON();
  if (key === "stages") {
    body.orphanedLeads = await Lead.countDocuments({ stage: value });
  }
  res.json(body);
});

// POST /api/options/:key/reset — back to factory defaults
const resetOption = asyncHandler(async (req, res) => {
  const key = editableKey(req, res);
  if (!key) return undefined;

  const options = await Options.get();
  options[key] = Options.defaultFor(key); // a fresh copy, never the shared array
  await options.save();
  res.json(options.toJSON());
});

/**
 * GET /api/options/tests/registry
 * The merged test registry: popular predefined ∪ seen in the ledger ∪ custom.
 */
const testRegistry = asyncHandler(async (req, res) => {
  const [options, seen] = await Promise.all([
    Options.get(),
    Transaction.aggregate([{ $group: { _id: "$test", count: { $sum: 1 } } }, { $sort: { _id: 1 } }]),
  ]);

  const popular = Object.entries(POPULAR_TESTS).map(([name, conditions]) => ({ name, conditions }));
  const auto = seen.filter((s) => !POPULAR_TESTS[s._id]).map((s) => ({ name: s._id, count: s.count }));
  const custom = options.tests.map((name) => ({ name }));

  const all = new Set([...Object.keys(POPULAR_TESTS), ...seen.map((s) => s._id), ...options.tests]);
  res.json({ popular, auto, custom, total: all.size });
});

module.exports = { get, addOption, removeOption, resetOption, testRegistry, POPULAR_TESTS, EDITABLE };

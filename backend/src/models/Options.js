const mongoose = require("mongoose");

/**
 * The factory settings for every pick-list. Declared once here so the schema
 * defaults and the "Reset" action can't drift apart.
 *
 * Always hand out a copy — sharing the array would let a later push mutate the
 * defaults themselves.
 */
const DEFAULTS = {
  titles: ["Mr.", "Ms.", "Mrs.", "Master"],
  genders: ["Male", "Female", "Other"],
  roles: ["Admin", "Manager", "Analyst", "Viewer"],
  stages: ["New", "Contacted", "Qualified", "Proposal", "Negotiation", "Won", "Lost"],
  sources: [
    "Champion referral", "Health camp", "Website", "Walk-in enquiry", "Doctor referral",
    "Partner outreach", "Referral", "Cold call", "Trade event", "Corporate outreach",
    "Broker", "Tender portal", "Government RFP", "Hospital outreach", "Event",
  ],
  // custom tests only — the full registry = popular ∪ seen-in-transactions ∪ these
  tests: [],
};

const listField = (key) => ({ type: [String], default: () => [...DEFAULTS[key]] });

/** Single document holding every pick-list; enforced as a singleton via the fixed `key`. */
const optionsSchema = new mongoose.Schema(
  {
    key: { type: String, default: "global", unique: true },
    titles: listField("titles"),
    genders: listField("genders"),
    roles: listField("roles"),
    stages: listField("stages"),
    sources: listField("sources"),
    tests: listField("tests"),
  },
  { timestamps: true }
);

/** Always returns the singleton, creating it with defaults on first call. */
optionsSchema.statics.get = async function get() {
  return this.findOneAndUpdate(
    { key: "global" },
    { $setOnInsert: { key: "global" } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );
};

optionsSchema.statics.DEFAULTS = DEFAULTS;
optionsSchema.statics.defaultFor = (key) => [...(DEFAULTS[key] || [])];

optionsSchema.set("toJSON", {
  transform: (_doc, ret) => {
    delete ret._id;
    delete ret.__v;
    delete ret.key;
    return ret;
  },
});

module.exports = mongoose.model("Options", optionsSchema);
module.exports.DEFAULTS = DEFAULTS;

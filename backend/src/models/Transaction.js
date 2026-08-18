const mongoose = require("mongoose");
const { CHANNEL_IDS } = require("../config/constants");

/**
 * One lab test billed to one patient — the atom every dashboard number is built from.
 *
 * NOTE: today these are seeded with generated sample data. When the LIS / billing
 * integration lands, this collection becomes either the sync target or a read-model
 * over it; the shape below is what the frontend already consumes.
 */
const transactionSchema = new mongoose.Schema(
  {
    date: { type: String, required: true, index: true }, // ISO yyyy-mm-dd (billing day, no timezone)
    channel: { type: String, enum: CHANNEL_IDS, required: true, index: true },
    barcode: { type: String, required: true, index: true },

    patient: { type: String, required: true },
    doctor: String,
    champion: String, // D2C field agent
    client: String, // partner / corporate / govt body / hospital
    test: { type: String, required: true, index: true },

    mrp: { type: Number, required: true }, // list price
    l2l: { type: Number, required: true }, // lab-to-lab cost of running it
    discount: { type: Number, default: 0 },
    paid: { type: Number, required: true }, // what was actually collected
  },
  { timestamps: true }
);

// the ledger's default view: newest first, filtered by channel
transactionSchema.index({ channel: 1, date: -1 });
// natural key for the import feed — re-sending a row corrects it instead of duplicating
transactionSchema.index({ barcode: 1, test: 1 }, { unique: true });

/** Party column varies by channel — champion for D2C, client for everything else. */
transactionSchema.virtual("party").get(function () {
  return (this.channel === "d2c" ? this.champion : this.client) || "—";
});

transactionSchema.set("toJSON", {
  virtuals: true,
  transform: (_doc, ret) => {
    ret.id = ret._id;
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

module.exports = mongoose.model("Transaction", transactionSchema);

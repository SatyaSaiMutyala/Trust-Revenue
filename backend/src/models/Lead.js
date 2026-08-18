const mongoose = require("mongoose");
const { CHANNEL_IDS } = require("../config/constants");

/**
 * A prospect in the sales pipeline. D2C leads are individual patients
 * (title/first/last/dob/gender/conditions); the other channels are organizations
 * (name + contact person).
 */
const leadSchema = new mongoose.Schema(
  {
    channel: { type: String, enum: CHANNEL_IDS, required: true, index: true },

    // display name — built from the person's parts for D2C, typed directly otherwise
    name: { type: String, required: true, trim: true },

    // person fields (D2C)
    title: String,
    firstName: String,
    lastName: String,
    dob: String, // ISO yyyy-mm-dd; kept as a string so no timezone drift on a date of birth
    gender: String,
    conditions: { type: [String], default: [] },

    // organization fields (B2B / corporate / govt / hospital)
    contact: String,

    phone: String,
    value: { type: Number, default: 0 }, // estimated monthly value
    source: String,
    owner: String, // user name — kept denormalised so the pipeline reads without a join
    stage: { type: String, default: "New", index: true },
    notes: String,

    addr1: String,
    addr2: String,
    city: String,
    mandal: String,
    district: String,
    state: String,
    pincode: { type: String, match: [/^\d{6}$/, "Pincode must be a 6-digit number"] },
  },
  { timestamps: true }
);

leadSchema.index({ channel: 1, stage: 1 });

leadSchema.set("toJSON", {
  virtuals: true,
  transform: (_doc, ret) => {
    ret.id = ret._id;
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

module.exports = mongoose.model("Lead", leadSchema);

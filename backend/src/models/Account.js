const mongoose = require("mongoose");
const { CHANNEL_IDS } = require("../config/constants");

/** A won lead that became a recurring customer. */
const accountSchema = new mongoose.Schema(
  {
    channel: { type: String, enum: CHANNEL_IDS, required: true, index: true },
    name: { type: String, required: true, trim: true },
    contact: String,
    phone: String,

    // carried over from the lead when converted
    title: String,
    firstName: String,
    lastName: String,
    dob: String,
    gender: String,
    conditions: { type: [String], default: [] },

    addr1: String,
    addr2: String,
    city: String,
    mandal: String,
    district: String,
    state: String,
    pincode: String,

    owner: String,
    value: { type: Number, default: 0 }, // estimated monthly value
    since: String, // ISO yyyy-mm-dd — customer since
    leadId: { type: mongoose.Schema.Types.ObjectId, ref: "Lead" },
  },
  { timestamps: true }
);

accountSchema.set("toJSON", {
  virtuals: true,
  transform: (_doc, ret) => {
    ret.id = ret._id;
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

module.exports = mongoose.model("Account", accountSchema);

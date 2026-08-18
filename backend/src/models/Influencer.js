const mongoose = require("mongoose");
const { CHANNEL_IDS } = require("../config/constants");

/** One commission tier. `upto: null` means "and above". */
const slabSchema = new mongoose.Schema(
  {
    upto: { type: Number, default: null },
    rate: { type: Number, default: 0 },
  },
  { _id: false }
);

const influencerSchema = new mongoose.Schema(
  {
    channel: { type: String, enum: CHANNEL_IDS, required: true, index: true },
    name: { type: String, required: true, trim: true },
    // null → attribute the whole channel's revenue; a number overrides it
    baseOverride: { type: Number, default: null },
    slabs: {
      type: [slabSchema],
      default: () => [
        { upto: 100000, rate: 10 },
        { upto: 300000, rate: 15 },
        { upto: null, rate: 20 },
      ],
    },
    order: { type: Number, default: 0 },
  },
  { timestamps: true }
);

influencerSchema.set("toJSON", {
  virtuals: true,
  transform: (_doc, ret) => {
    ret.id = ret._id;
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

module.exports = mongoose.model("Influencer", influencerSchema);

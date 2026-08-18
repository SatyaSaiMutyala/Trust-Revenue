const mongoose = require("mongoose");
const { AGES, GENDERS } = require("../config/geo");

/**
 * One demographic cell: the patients screened in a single city, of one gender and
 * one age band, with how many were flagged for each condition and received each test.
 *
 * City × gender × age is the smallest slice the dashboard ever asks for, so it is
 * the natural atom — every map tile, drill-down, hotspot and heatmap value is a
 * sum over these.
 *
 * `conditions` and `tests` are name-keyed tallies rather than positional arrays so
 * adding a condition later doesn't silently shift every stored row.
 */
const geoCellSchema = new mongoose.Schema(
  {
    district: { type: String, required: true, index: true },
    mandal: { type: String, required: true },
    city: { type: String, required: true },

    gender: { type: String, enum: GENDERS, required: true },
    ageBand: { type: String, enum: AGES, required: true },

    patients: { type: Number, required: true, min: 0 },
    conditions: { type: Object, default: () => ({}) },
    tests: { type: Object, default: () => ({}) },
  },
  { timestamps: true }
);

// natural key for the import feed — re-sending a cell corrects it, never duplicates
geoCellSchema.index({ district: 1, mandal: 1, city: 1, gender: 1, ageBand: 1 }, { unique: true });
// the common drill-down path
geoCellSchema.index({ district: 1, mandal: 1, city: 1 });

geoCellSchema.set("toJSON", {
  transform: (_doc, ret) => {
    ret.id = ret._id;
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

module.exports = mongoose.model("GeoCell", geoCellSchema);

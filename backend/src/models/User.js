const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const { ROLES, CHANNEL_IDS } = require("../config/constants");

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true, select: false }, // never returned by default
    role: { type: String, enum: ROLES, default: "Analyst" },
    // "all" grants every channel; otherwise an explicit list of channel ids
    channels: {
      type: mongoose.Schema.Types.Mixed,
      default: () => [],
      validate: {
        validator: (v) => v === "all" || (Array.isArray(v) && v.every((c) => CHANNEL_IDS.includes(c))),
        message: 'channels must be "all" or an array of valid channel ids',
      },
    },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

// Hash the password whenever it is set/changed
userSchema.pre("save", async function () {
  if (!this.isModified("password")) return;
  this.password = await bcrypt.hash(this.password, 10);
});

userSchema.methods.comparePassword = function (plain) {
  return bcrypt.compare(plain, this.password);
};

userSchema.methods.canAccess = function (channelId) {
  if (this.channels === "all") return true;
  return Array.isArray(this.channels) && this.channels.includes(channelId);
};

/** Channels this user may read — used to scope list queries. */
userSchema.methods.allowedChannels = function () {
  return this.channels === "all" ? [...CHANNEL_IDS] : [...(this.channels || [])];
};

userSchema.set("toJSON", {
  virtuals: true,
  transform: (_doc, ret) => {
    ret.id = ret._id;
    delete ret._id;
    delete ret.__v;
    delete ret.password;
    return ret;
  },
});

userSchema.statics.ROLES = ROLES;

module.exports = mongoose.model("User", userSchema);

const { z } = require("zod");
const { CHANNEL_IDS, ROLES } = require("../config/constants");

/* ------------------------------------------------------------------ primitives */

const trimmed = (max = 200) => z.string().trim().max(max);
const requiredText = (label, max = 200) => trimmed(max).min(1, `${label} is required`);
const email = z.string().trim().toLowerCase().email("must be a valid email address");
const password = z.string().min(6, "must be at least 6 characters");
const money = z.coerce.number().min(0, "must be 0 or more");
const channel = z.enum(CHANNEL_IDS, { message: `must be one of: ${CHANNEL_IDS.join(", ")}` });
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "must be yyyy-mm-dd");
const pincode = z.string().regex(/^\d{6}$/, "must be a 6-digit number");

/** "all", or a list of valid channel ids. */
const channelAccess = z.union([z.literal("all"), z.array(channel)]);

/* ------------------------------------------------------------------ auth */

const login = z.object({
  email: z.string().trim().min(1, "email is required"),
  password: z.string().min(1, "password is required"),
}).passthrough();

const bootstrap = z.object({
  name: requiredText("name"),
  email,
  password,
}).passthrough();

const changePassword = z.object({
  currentPassword: z.string().min(1, "currentPassword is required"),
  newPassword: password,
}).passthrough();

/* ------------------------------------------------------------------ users */

const createUser = z.object({
  name: requiredText("name"),
  email,
  role: z.enum(ROLES).optional(),
  channels: channelAccess.optional(),
  password: password.optional(),
}).passthrough();

const updateUser = z.object({
  name: requiredText("name").optional(),
  email: email.optional(),
  role: z.enum(ROLES).optional(),
  channels: channelAccess.optional(),
}).passthrough();

const resetPassword = z.object({ password }).passthrough();

/* ------------------------------------------------------------------ leads & accounts */

// shared contact/address fields — same on both, so declared once
const partyFields = {
  contact: trimmed().optional(),
  phone: trimmed(40).optional(),
  value: money.optional(),
  source: trimmed(80).optional(),
  owner: trimmed(120).optional(),
  notes: trimmed(2000).optional(),
  title: trimmed(20).optional(),
  firstName: trimmed(80).optional(),
  lastName: trimmed(80).optional(),
  dob: z.union([isoDate, z.literal("")]).optional(),
  gender: trimmed(20).optional(),
  conditions: z.array(trimmed(60)).optional(),
  addr1: trimmed().optional(),
  addr2: trimmed().optional(),
  city: trimmed(80).optional(),
  mandal: trimmed(80).optional(),
  district: trimmed(80).optional(),
  state: trimmed(80).optional(),
  pincode: z.union([pincode, z.literal("")]).optional(),
};

const createLead = z.object({
  channel,
  name: trimmed().optional(),
  stage: trimmed(60).optional(),
  ...partyFields,
}).passthrough();

const updateLead = z.object({
  name: trimmed().optional(),
  stage: trimmed(60).optional(),
  ...partyFields,
}).passthrough();

const setStage = z.object({
  stage: requiredText("stage", 60),
}).passthrough();

const createAccount = z.object({
  channel,
  name: requiredText("name"),
  since: z.union([isoDate, z.literal("")]).optional(),
  ...partyFields,
}).passthrough();

const updateAccount = z.object({
  name: requiredText("name").optional(),
  since: z.union([isoDate, z.literal("")]).optional(),
  ...partyFields,
}).passthrough();

/* ------------------------------------------------------------------ influencers */

// Nullable-first in every union below: z.coerce.number() turns null into 0, so a
// coercing branch placed first would silently convert "clear this value" into "zero".
const slab = z.object({
  upto: z.union([z.null(), z.coerce.number().positive("must be a positive number")]).optional(),
  rate: z.coerce.number().min(0, "must be 0 or more").max(100, "must be 100 or less"),
});

const createInfluencer = z.object({
  channel,
  name: trimmed(120).optional(),
  baseOverride: z.union([z.null(), money]).optional(),
  slabs: z.array(slab).min(1, "needs at least one tier").optional(),
}).passthrough();

const updateInfluencer = z.object({
  name: requiredText("name", 120).optional(),
  baseOverride: z.union([z.null(), money]).optional(),
  slabs: z.array(slab).min(1, "needs at least one tier").optional(),
  order: z.coerce.number().int().min(0).optional(),
}).passthrough();

/* ------------------------------------------------------------------ options */

const addOption = z.object({
  value: z.string({ message: "value must be a string" }).trim().min(1, "value is required").max(80),
}).passthrough();

module.exports = {
  login, bootstrap, changePassword,
  createUser, updateUser, resetPassword,
  createLead, updateLead, setStage,
  createAccount, updateAccount,
  createInfluencer, updateInfluencer,
  addOption,
};

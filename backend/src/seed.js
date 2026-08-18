/**
 * Reproducible starting data, so a fresh clone has something to look at.
 *
 *   npm run seed           add anything missing, leave existing records alone
 *   npm run seed -- --fresh   wipe the editable collections first
 *
 * Writes through the models (so passwords hash and validation runs) rather than
 * the API, because this has to work before any user exists to sign in with.
 *
 * The ledger and demographics are separate — they're sourced feeds, not seed data:
 *   npm run load:ledger      npm run load:geo
 */
require("dotenv").config();
const mongoose = require("mongoose");
const connectDB = require("./config/db");
const { seedPassword } = require("./config/env");

const User = require("./models/User");
const Lead = require("./models/Lead");
const Account = require("./models/Account");
const Influencer = require("./models/Influencer");
const Options = require("./models/Options");
const { CHANNELS } = require("./config/constants");

const FRESH = process.argv.includes("--fresh");
const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL || "venkata@mytrustlab.com";
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || "UBMWjYp74zaW";

const TEAM = [
  { name: "Venkata Suman Cherukuri", email: ADMIN_EMAIL, role: "Admin", channels: "all", password: ADMIN_PASSWORD },
  { name: "Priya Nair", email: "priya.nair@trustlab.co.in", role: "Manager", channels: ["d2c", "hosp"] },
  { name: "Rahul Verma", email: "rahul.verma@trustlab.co.in", role: "Analyst", channels: ["b2b", "corp"] },
  { name: "Sneha Rao", email: "sneha.rao@trustlab.co.in", role: "Viewer", channels: ["govt"], active: false },
];

const LEADS = [
  { channel: "d2c", title: "Mr.", firstName: "Ravi", lastName: "Teja", name: "Mr. Ravi Teja", dob: "1968-01-20", gender: "Male", phone: "98480 11223", value: 8000, source: "Health camp", owner: "Priya Nair", stage: "Qualified", notes: "From society camp", city: "Hyderabad", district: "Medchal-Malkajgiri", state: "Telangana", pincode: "500072", conditions: ["BP", "Sugar"] },
  { channel: "d2c", title: "Mrs.", firstName: "Lakshmi", lastName: "Devi", name: "Mrs. Lakshmi Devi", dob: "1975-09-30", gender: "Female", phone: "99890 44556", value: 6000, source: "Champion referral", owner: "Priya Nair", stage: "Proposal", notes: "Full body checkup interest", city: "Hyderabad", district: "Hyderabad", state: "Telangana", pincode: "500016", conditions: ["Thyroid"] },
  { channel: "d2c", title: "Mr.", firstName: "Karthik", lastName: "Srinivas", name: "Mr. Karthik Srinivas", dob: "1990-04-12", gender: "Male", phone: "90000 77889", value: 3000, source: "Website", owner: "Priya Nair", stage: "New", city: "Hyderabad", district: "Rangareddy", state: "Telangana", pincode: "500032" },
  { channel: "b2b", name: "Nova Reference Lab", contact: "Dr. Rakesh Menon", phone: "98111 22334", value: 180000, source: "Partner outreach", owner: "Rahul Verma", stage: "Negotiation", notes: "Rate card under discussion" },
  { channel: "b2b", name: "City Path Labs — Warangal", contact: "Suresh Babu", phone: "97000 55667", value: 120000, source: "Referral", owner: "Rahul Verma", stage: "Contacted" },
  { channel: "corp", name: "Tech Mahindra — Annual Health", contact: "HR Wellness Team", phone: "040 6677 8899", value: 250000, source: "Corporate outreach", owner: "Rahul Verma", stage: "Proposal", notes: "~2,000 employees AHC" },
  { channel: "corp", name: "HDFC Bank — Exec Checkup", contact: "Admin Dept", phone: "040 2233 4455", value: 90000, source: "Referral", owner: "Rahul Verma", stage: "Won", notes: "Signed for Q3" },
  { channel: "govt", name: "District Hospital Board Tender", contact: "Procurement Cell", phone: "040 2345 6789", value: 400000, source: "Tender portal", owner: "Sneha Rao", stage: "Qualified", notes: "EMD submitted" },
  { channel: "govt", name: "ESIC Scheme Expansion", contact: "Regional Office", phone: "040 8765 4321", value: 150000, source: "Government RFP", owner: "Sneha Rao", stage: "Lost", notes: "L2 by price" },
  { channel: "hosp", name: "Rainbow Children's — OPD", contact: "Dr. Deepa Krishnan", phone: "040 1122 3344", value: 110000, source: "Hospital outreach", owner: "Priya Nair", stage: "Negotiation" },
  { channel: "hosp", name: "Sunshine Nursing Home", contact: "Admin Office", phone: "040 5566 7788", value: 70000, source: "Doctor referral", owner: "Priya Nair", stage: "Contacted" },
];

const ACCOUNTS = [
  { channel: "d2c", name: "Apollo Pharmacy — KPHB Counter", contact: "Lakshmi Devi", phone: "99890 44556", city: "Hyderabad", state: "Telangana", pincode: "500072", owner: "Priya Nair", value: 60000, since: "2026-05-10" },
  { channel: "b2b", name: "Sunrise Diagnostics", contact: "Dr. Rakesh Menon", phone: "98111 22334", city: "Hyderabad", state: "Telangana", pincode: "500081", owner: "Rahul Verma", value: 180000, since: "2026-04-02" },
  { channel: "b2b", name: "City Path Labs", contact: "Suresh Babu", phone: "97000 55667", city: "Warangal", state: "Telangana", pincode: "506002", owner: "Rahul Verma", value: 120000, since: "2026-06-15" },
  { channel: "corp", name: "HDFC Bank — Exec Checkup", contact: "Admin Dept", phone: "040 2233 4455", city: "Hyderabad", state: "Telangana", pincode: "500034", owner: "Rahul Verma", value: 90000, since: "2026-07-20" },
  { channel: "corp", name: "Infosys Ltd — Annual Health", contact: "HR Wellness", phone: "040 6677 8899", city: "Hyderabad", state: "Telangana", pincode: "500032", owner: "Rahul Verma", value: 250000, since: "2026-03-11" },
  { channel: "govt", name: "ESIC Scheme — Zone A", contact: "Regional Office", phone: "040 8765 4321", city: "Hyderabad", state: "Telangana", pincode: "500038", owner: "Sneha Rao", value: 150000, since: "2026-02-01" },
  { channel: "hosp", name: "Apollo Clinic — Kondapur", contact: "Dr. Deepa Krishnan", phone: "040 1122 3344", city: "Hyderabad", state: "Telangana", pincode: "500084", owner: "Priya Nair", value: 110000, since: "2026-05-22" },
  { channel: "hosp", name: "Sunshine Nursing Home", contact: "Admin Office", phone: "040 5566 7788", city: "Hyderabad", state: "Telangana", pincode: "500018", owner: "Priya Nair", value: 70000, since: "2026-06-30" },
];

const INFLUENCER_NAMES = {
  d2c: "Health Influencer A",
  b2b: "Lab Network Lead",
  corp: "Corporate Broker",
  govt: "Tender Agent",
  hosp: "Hospital Liaison",
};

async function main() {
  await connectDB();
  const log = (label, added, skipped) =>
    console.log(`  ${label.padEnd(14)} +${String(added).padStart(3)} new${skipped ? `, ${skipped} already there` : ""}`);

  if (FRESH) {
    console.log("--fresh: clearing editable collections (the ledger and demographics are left alone)");
    await Promise.all([Lead.deleteMany({}), Account.deleteMany({}), Influencer.deleteMany({}), Options.deleteMany({})]);
  }

  // --- team -------------------------------------------------------------
  let added = 0, skipped = 0;
  for (const t of TEAM) {
    const exists = await User.findOne({ email: t.email });
    if (exists) { skipped++; continue; }
    await User.create({ ...t, password: t.password || seedPassword, active: t.active !== false });
    added++;
  }
  log("users", added, skipped);

  // --- pick-lists -------------------------------------------------------
  await Options.get();
  console.log("  options        ready");

  // --- pipeline ---------------------------------------------------------
  added = 0; skipped = 0;
  for (const l of LEADS) {
    const exists = await Lead.findOne({ channel: l.channel, name: l.name });
    if (exists) { skipped++; continue; }
    await Lead.create(l);
    added++;
  }
  log("leads", added, skipped);

  added = 0; skipped = 0;
  for (const a of ACCOUNTS) {
    const exists = await Account.findOne({ channel: a.channel, name: a.name });
    if (exists) { skipped++; continue; }
    await Account.create(a);
    added++;
  }
  log("accounts", added, skipped);

  // --- commission tiers -------------------------------------------------
  added = 0; skipped = 0;
  for (const c of CHANNELS) {
    const exists = await Influencer.findOne({ channel: c.id });
    if (exists) { skipped++; continue; }
    await Influencer.create({ channel: c.id, name: INFLUENCER_NAMES[c.id], order: 0 });
    added++;
  }
  // the D2C channel carries a second partner with its own tiers, to show the shape
  if (!(await Influencer.findOne({ channel: "d2c", name: "Clinic Referral B" }))) {
    await Influencer.create({
      channel: "d2c",
      name: "Clinic Referral B",
      baseOverride: 150000,
      order: 1,
      slabs: [{ upto: 50000, rate: 8 }, { upto: 150000, rate: 12 }, { upto: null, rate: 16 }],
    });
    added++;
  }
  log("influencers", added, skipped);

  console.log(`\n✓ seed complete. Sign in as ${ADMIN_EMAIL}`);
  console.log("  Ledger and demographics load separately:  npm run load:ledger   npm run load:geo");
  await mongoose.disconnect();
}

main().catch(async (e) => {
  console.error("✗ seed failed:", e.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});

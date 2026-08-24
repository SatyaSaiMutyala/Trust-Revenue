/**
 * Empties the business data so you can start from nothing.
 *
 *   npm run wipe            clears leads, accounts, influencers, the ledger and the geo cells
 *   npm run wipe -- --keep-ledger    leaves the transactions and demographics alone
 *
 * Deliberately never touches two things:
 *   - users, because deleting them locks you out of the app
 *   - options, because the pick-lists behind every form would come back empty
 *
 * The seed data can be put back afterwards:
 *   npm run seed && npm run load:ledger && npm run load:geo
 */
require("dotenv").config();
const mongoose = require("mongoose");
const connectDB = require("../src/config/db");

const Lead = require("../src/models/Lead");
const Account = require("../src/models/Account");
const Influencer = require("../src/models/Influencer");
const Transaction = require("../src/models/Transaction");
const GeoCell = require("../src/models/GeoCell");
const User = require("../src/models/User");
const Options = require("../src/models/Options");

const KEEP_LEDGER = process.argv.includes("--keep-ledger");

async function main() {
  await connectDB();

  const targets = [
    ["leads", Lead],
    ["accounts", Account],
    ["influencers", Influencer],
    ...(KEEP_LEDGER ? [] : [["transactions (ledger)", Transaction], ["geo cells", GeoCell]]),
  ];

  console.log("before:");
  for (const [label, Model] of targets) {
    console.log(`  ${label.padEnd(22)} ${await Model.countDocuments()}`);
  }

  console.log("");
  for (const [label, Model] of targets) {
    const { deletedCount } = await Model.deleteMany({});
    console.log(`  cleared ${label.padEnd(22)} ${deletedCount} removed`);
  }

  // proof that the two protected collections came through untouched
  console.log("");
  console.log("kept:");
  console.log(`  users                  ${await User.countDocuments()}  (you can still sign in)`);
  const options = await Options.findOne();
  const lists = options
    ? Object.entries(options.toJSON())
        .filter(([k, v]) => Array.isArray(v))
        .map(([k, v]) => `${k}:${v.length}`)
        .join(" ")
    : "(none)";
  console.log(`  options                ${lists}`);
  if (KEEP_LEDGER) {
    console.log(`  transactions           ${await Transaction.countDocuments()}`);
    console.log(`  geo cells              ${await GeoCell.countDocuments()}`);
  }

  await mongoose.connection.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

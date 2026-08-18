/**
 * Confirms every field the API filters or sorts on is actually indexed.
 *
 *   node scripts/audit-indexes.mjs
 *
 * An unindexed filter is invisible on a demo dataset and crippling on a real one,
 * so this is worth running whenever a new query parameter is added.
 */
import "dotenv/config";
import mongoose from "mongoose";

const EXPECTED = [
  { model: "User", file: "User", indexes: [["email"]] },
  { model: "Lead", file: "Lead", indexes: [["channel"], ["channel", "stage"]] },
  { model: "Account", file: "Account", indexes: [["channel"]] },
  { model: "Influencer", file: "Influencer", indexes: [["channel"]] },
  { model: "Transaction", file: "Transaction", indexes: [["channel", "date"], ["barcode", "test"], ["date"], ["test"]] },
  { model: "GeoCell", file: "GeoCell", indexes: [["district"], ["district", "mandal", "city"], ["district", "mandal", "city", "gender", "ageBand"]] },
  { model: "Options", file: "Options", indexes: [["key"]] },
];

const keyOf = (spec) => Object.keys(spec).join(",");

await mongoose.connect(process.env.MONGO_URI);

let missing = 0;
for (const { model, file, indexes } of EXPECTED) {
  const Model = (await import(`../src/models/${file}.js`)).default;
  const existing = await Model.collection.indexes();
  const have = new Set(existing.map((i) => keyOf(i.key)));

  console.log(`\n${model}`);
  for (const i of existing) {
    const flags = [i.unique ? "unique" : null].filter(Boolean).join(" ");
    console.log(`  · ${keyOf(i.key).padEnd(42)} ${flags}`);
  }
  for (const want of indexes) {
    const key = want.join(",");
    // a compound index also serves queries on its leading fields
    const covered = [...have].some((h) => h === key || h.startsWith(key + ","));
    if (!covered) {
      console.log(`  ✗ MISSING index for: ${key}`);
      missing++;
    }
  }
}

console.log(missing ? `\n✗ ${missing} expected index(es) missing\n` : "\n✓ every filtered field is indexed\n");
await mongoose.disconnect();
process.exit(missing ? 1 : 0);

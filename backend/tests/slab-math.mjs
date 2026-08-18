// Pure unit tests for the marginal slab maths — no server, no database.
// Every expected figure below is worked out by hand in the comment beside it.
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const { slabCalc, validateSlabs, normalizeSlabs } = require("../src/controllers/influencerController.js");

let pass = 0, fail = 0;
const ok = (cond, label, detail = "") => {
  if (cond) { pass++; console.log(`  ✓ ${label}`); }
  else { fail++; console.log(`  ✗ ${label}${detail ? "  → " + detail : ""}`); }
};
const eq = (actual, expected, label) => ok(Math.abs(actual - expected) < 0.001, label, `got ${actual}, expected ${expected}`);
const section = (t) => console.log(`\n${t}`);

// the product default: 10% to 1L, 15% from 1L–3L, 20% above 3L
const DEFAULT = [{ upto: 100000, rate: 10 }, { upto: 300000, rate: 15 }, { upto: null, rate: 20 }];

section("Marginal bands");
eq(slabCalc(0, DEFAULT).total, 0, "zero revenue pays nothing");
eq(slabCalc(50000, DEFAULT).total, 5000, "50,000 → 10% of 50,000");
eq(slabCalc(100000, DEFAULT).total, 10000, "exactly 1,00,000 → 10,000 (band boundary)");
eq(slabCalc(100001, DEFAULT).total, 10000.15, "one rupee past the boundary is taxed at the next rate");
eq(slabCalc(200000, DEFAULT).total, 25000, "2,00,000 → 10,000 + 15% of 1,00,000");
eq(slabCalc(300000, DEFAULT).total, 40000, "exactly 3,00,000 → 10,000 + 30,000");
eq(slabCalc(500000, DEFAULT).total, 80000, "5,00,000 → 10,000 + 30,000 + 20% of 2,00,000");

section("It is marginal, not flat");
const flat = 500000 * 0.2;
ok(slabCalc(500000, DEFAULT).total < flat, `5,00,000 pays 80,000, not a flat 20% (${flat})`);
eq(slabCalc(500000, DEFAULT).eff, 16, "effective rate on 5,00,000 is 16%");
eq(slabCalc(50000, DEFAULT).eff, 10, "effective rate inside the first band equals that band's rate");

section("Band breakdown");
const parts = slabCalc(500000, DEFAULT).parts;
ok(parts.length === 3, "returns one part per band");
eq(parts[0].amt, 100000, "band 1 covers 1,00,000");
eq(parts[1].amt, 200000, "band 2 covers 2,00,000");
eq(parts[2].amt, 200000, "band 3 covers the remaining 2,00,000");
eq(parts.reduce((t, p) => t + p.amt, 0), 500000, "bands account for the whole base");
eq(parts.reduce((t, p) => t + p.pay, 0), 80000, "band payouts sum to the total");
ok(parts[2].to === null, "the open band reports no upper bound");

section("Out-of-order tiers (the double-pay bug)");
const jumbled = [{ upto: 300000, rate: 15 }, { upto: 100000, rate: 10 }, { upto: null, rate: 20 }];
eq(slabCalc(500000, jumbled).total, 80000, "an out-of-order list produces the same answer as a sorted one");
ok(normalizeSlabs(jumbled).map((s) => s.upto).join() === "100000,300000,", "tiers are reordered ascending, open band last");
const naive = 500000 * 0.15 + (500000 - 100000) * 0.2; // what the unsorted walk used to produce
ok(slabCalc(500000, jumbled).total < naive, `and is not the ${naive} an unsorted walk would over-pay`);

section("Closed top band");
const capped = [{ upto: 100000, rate: 10 }];
eq(slabCalc(500000, capped).total, 10000, "revenue above the last closed band earns nothing");
eq(slabCalc(500000, capped).uncovered, 400000, "the uncovered amount is reported");
eq(slabCalc(500000, DEFAULT).uncovered, 0, "an open band leaves nothing uncovered");

section("Edge cases");
eq(slabCalc(500000, [{ upto: null, rate: 12 }]).total, 60000, "a single open band is a flat rate");
eq(slabCalc(500000, [{ upto: 100000, rate: 0 }, { upto: null, rate: 20 }]).total, 80000, "a 0% band pays nothing for its slice");
eq(slabCalc(500000, []).total, 0, "no tiers → no payout");
eq(slabCalc(-100, DEFAULT).total, 0, "negative revenue can't produce a payout");
eq(slabCalc(1e9, DEFAULT).total, 40000 + (1e9 - 300000) * 0.2, "very large revenue stays in the open band");

section("Tier validation");
ok(validateSlabs(DEFAULT) === null, "the default tiers are valid");
ok(validateSlabs([]) !== null, "empty list rejected");
ok(validateSlabs("nope") !== null, "non-array rejected");
ok(validateSlabs([{ upto: 100000, rate: 150 }]) !== null, "rate above 100 rejected");
ok(validateSlabs([{ upto: 100000, rate: -5 }]) !== null, "negative rate rejected");
ok(validateSlabs([{ upto: -1, rate: 10 }]) !== null, "negative ceiling rejected");
ok(validateSlabs([{ upto: 0, rate: 10 }]) !== null, "zero ceiling rejected");
ok(validateSlabs([{ upto: 300000, rate: 15 }, { upto: 100000, rate: 10 }]) !== null, "descending ceilings rejected");
ok(validateSlabs([{ upto: 100000, rate: 10 }, { upto: 100000, rate: 15 }]) !== null, "duplicate ceilings rejected");
ok(validateSlabs([{ upto: null, rate: 10 }, { upto: 100000, rate: 15 }]) !== null, "open band before the end rejected");
ok(validateSlabs([{ upto: 100000, rate: 10 }, { upto: null, rate: 15 }]) === null, "open band last is fine");
ok(validateSlabs([{ upto: "100000", rate: "10" }]) === null, "numeric strings accepted (form inputs)");
ok(validateSlabs([{ upto: 100000, rate: "abc" }]) !== null, "non-numeric rate rejected");

console.log(`\n${"─".repeat(46)}\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);

/**
 * Dev helper: generates a Telangana demographics dataset and pushes it through
 * POST /api/geo/import — the same path a real LIS extract would take.
 *
 *   node scripts/load-sample-geo.mjs
 *
 * Deterministic, so re-running corrects the existing cells rather than duplicating.
 */
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const { CONDITIONS, TESTS, AGES, GENDERS } = require("../src/config/geo.js");

const API = process.env.API_URL || "http://localhost:5000/api";
const EMAIL = process.env.SEED_EMAIL || "venkata@mytrustlab.com";
const PASSWORD = process.env.SEED_PASSWORD_LOGIN || "UBMWjYp74zaW";

/* ---------------- deterministic RNG ---------------- */
function seeded(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}
const between = (r, a, b) => a + r() * (b - a);

/* ---------------- places ---------------- */
const PLACES = {
  Hyderabad: { Secunderabad: ["Begumpet", "Marredpally", "Trimulgherry"], Charminar: ["Falaknuma", "Bahadurpura"], Khairatabad: ["Banjara Hills", "Jubilee Hills", "Somajiguda"] },
  Rangareddy: { Serilingampally: ["Gachibowli", "Kondapur", "Madhapur"], Rajendranagar: ["Attapur", "Shamshabad"], Ibrahimpatnam: ["Ibrahimpatnam", "Yacharam"] },
  "Medchal-Malkajgiri": { Kukatpally: ["KPHB Colony", "Bachupally"], Malkajgiri: ["Alwal", "Neredmet"], Medchal: ["Medchal", "Shamirpet"] },
  Sangareddy: { Patancheru: ["Patancheru", "Bollaram"], Sangareddy: ["Sangareddy", "Kandi"], Zaheerabad: ["Zaheerabad"] },
  Medak: { Medak: ["Medak", "Havelighanpur"], Narsapur: ["Narsapur", "Kowdipally"] },
  Siddipet: { Siddipet: ["Siddipet", "Chinnakodur"], Gajwel: ["Gajwel", "Jagadevpur"], Husnabad: ["Husnabad"] },
  Kamareddy: { Kamareddy: ["Kamareddy", "Domakonda"], Banswada: ["Banswada", "Bichkunda"] },
  Nizamabad: { Nizamabad: ["Nizamabad", "Dichpally"], Bodhan: ["Bodhan", "Rudrur"], Armoor: ["Armoor"] },
  Nirmal: { Nirmal: ["Nirmal", "Soan"], Bhainsa: ["Bhainsa", "Kubeer"] },
  Adilabad: { Adilabad: ["Adilabad", "Jainad"], Utnoor: ["Utnoor", "Indervelly"] },
  Karimnagar: { Karimnagar: ["Karimnagar", "Kothapally"], Huzurabad: ["Huzurabad", "Jammikunta"], Choppadandi: ["Choppadandi"] },
  Warangal: { Warangal: ["Hanamkonda", "Kazipet", "Warangal Fort"], Narsampet: ["Narsampet", "Duggondi"], Parkal: ["Parkal"] },
  Jangaon: { Jangaon: ["Jangaon", "Ghanpur"], Palakurthi: ["Palakurthi", "Raghunathpally"] },
  Khammam: { Khammam: ["Khammam", "Wyra"], Kothagudem: ["Kothagudem", "Palvancha"], Sathupalli: ["Sathupalli"] },
  Nalgonda: { Nalgonda: ["Nalgonda", "Kanagal"], Miryalaguda: ["Miryalaguda", "Damaracherla"], Devarakonda: ["Devarakonda"] },
  Suryapet: { Suryapet: ["Suryapet", "Atmakur"], Kodad: ["Kodad", "Huzurnagar"] },
  Mahbubnagar: { Mahbubnagar: ["Mahbubnagar", "Hanwada"], Jadcherla: ["Jadcherla", "Balanagar"], Narayanpet: ["Narayanpet"] },
  Nagarkurnool: { Nagarkurnool: ["Nagarkurnool", "Bijinapally"], Kollapur: ["Kollapur", "Pentlavelli"] },
};

/* ---------------- epidemiology ---------------- */
// base prevalence by [conditionIndex][ageIndex], then scaled by a gender factor
const COND_BY_AGE = [
  [0.04, 0.18, 0.52, 0.72], // Diabetes
  [0.03, 0.13, 0.40, 0.62], // Hypertension
  [0.04, 0.17, 0.13, 0.09], // Thyroid
  [0.01, 0.04, 0.16, 0.28], // Cardiac
  [0.01, 0.02, 0.05, 0.09], // Cancer
  [0.10, 0.22, 0.10, 0.09], // Anemia
  [0.16, 0.10, 0.11, 0.18], // Respiratory
  [0.02, 0.05, 0.10, 0.16], // Kidney
  [0.03, 0.08, 0.16, 0.14], // Liver
  [0.06, 0.24, 0.50, 0.64], // Cholesterol
];
const COND_GENDER = [1.0, 1.0, 2.4, 0.65, 0.9, 2.1, 1.0, 0.8, 0.55, 0.95]; // female multiplier

const TEST_BY_AGE = [
  [0.56, 0.50, 0.47, 0.52], // CBC
  [0.06, 0.20, 0.42, 0.52], // Lipid Profile
  [0.05, 0.18, 0.14, 0.08], // Thyroid Profile
  [0.06, 0.16, 0.40, 0.55], // HbA1c
  [0.06, 0.14, 0.28, 0.28], // LFT
  [0.05, 0.09, 0.19, 0.28], // KFT
  [0.10, 0.15, 0.12, 0.11], // Vitamin D
  [0.09, 0.14, 0.12, 0.12], // Vitamin B12
  [0.09, 0.08, 0.09, 0.10], // CRP
  [0.05, 0.12, 0.16, 0.11], // Full Body Checkup
  [0.05, 0.05, 0.04, 0.04], // COVID RT-PCR
  [0.08, 0.06, 0.05, 0.05], // Dengue NS1
];
const TEST_GENDER = [1, 0.95, 2.3, 0.95, 0.85, 0.85, 1.3, 1.2, 1, 0.9, 1, 1];

// urban districts screen more patients
const URBAN = { Hyderabad: 3.0, "Medchal-Malkajgiri": 2.4, Rangareddy: 2.3, Warangal: 1.6, Karimnagar: 1.3, Khammam: 1.25, Nizamabad: 1.2 };
const AGE_WEIGHT = [0.19, 0.31, 0.31, 0.19];

function generate() {
  const cells = [];
  for (const [district, mandals] of Object.entries(PLACES)) {
    const dRand = seeded("bias:" + district);
    const condBias = CONDITIONS.map(() => between(dRand, 0.68, 1.42));
    const testBias = TESTS.map(() => between(dRand, 0.75, 1.3));

    for (const [mandal, cities] of Object.entries(mandals)) {
      for (const city of cities) {
        const rand = seeded(`${district}|${mandal}|${city}`);
        const scale = (URBAN[district] || 1) * between(rand, 0.7, 1.35);

        GENDERS.forEach((gender, g) => {
          AGES.forEach((ageBand, a) => {
            const patients = Math.max(6, Math.round(52 * scale * AGE_WEIGHT[a] * between(rand, 0.75, 1.3)));

            const conditions = {};
            CONDITIONS.forEach((name, ci) => {
              const base = COND_BY_AGE[ci][a] * (g === 1 ? COND_GENDER[ci] : 1) * condBias[ci];
              conditions[name] = Math.min(patients, Math.round(patients * Math.min(0.95, base) * between(rand, 0.82, 1.18)));
            });

            const tests = {};
            TESTS.forEach((name, ti) => {
              const base = TEST_BY_AGE[ti][a] * (g === 1 ? TEST_GENDER[ti] : 1) * testBias[ti];
              tests[name] = Math.min(patients, Math.round(patients * Math.min(0.95, base) * between(rand, 0.82, 1.18)));
            });

            cells.push({ district, mandal, city, gender, ageBand, patients, conditions, tests });
          });
        });
      }
    }
  }
  return cells;
}

async function main() {
  const loginRes = await fetch(`${API}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  });
  if (!loginRes.ok) {
    console.error("✗ login failed:", (await loginRes.json()).error);
    process.exit(1);
  }
  const { token } = await loginRes.json();

  const cells = generate();
  const patients = cells.reduce((t, c) => t + c.patients, 0);
  console.log(`generated ${cells.length} cells · ${patients.toLocaleString("en-IN")} patients`);

  const CHUNK = 2000;
  const tally = { received: 0, inserted: 0, updated: 0, unchanged: 0, rejected: 0 };
  for (let i = 0; i < cells.length; i += CHUNK) {
    const res = await fetch(`${API}/geo/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ cells: cells.slice(i, i + CHUNK) }),
    });
    const j = await res.json();
    if (!res.ok) {
      console.error("✗ import failed:", j.error, j.invalid?.slice(0, 3));
      process.exit(1);
    }
    for (const k of Object.keys(tally)) tally[k] += j[k] || 0;
    console.log(`  chunk ${Math.floor(i / CHUNK) + 1}: +${j.inserted} new, ${j.updated} updated`);
    if (j.rejected) console.warn("   rejected:", j.invalid.slice(0, 3));
  }

  console.log("\n✓ done:", tally);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

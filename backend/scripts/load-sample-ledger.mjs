/**
 * Dev helper: generates a realistic 30-day ledger and pushes it through
 * POST /api/transactions/import — the same path a real LIS feed would take.
 *
 *   node scripts/load-sample-ledger.mjs [--days=30] [--clear]
 *
 * Deterministic: the same day produces the same rows, so re-running corrects
 * the existing records rather than piling up duplicates.
 */
const API = process.env.API_URL || "http://localhost:5000/api";
const EMAIL = process.env.SEED_EMAIL || "venkata@mytrustlab.com";
const PASSWORD = process.env.SEED_PASSWORD_LOGIN || "UBMWjYp74zaW";

const arg = (k, d) => {
  const hit = process.argv.find((a) => a.startsWith(`--${k}=`));
  return hit ? hit.split("=")[1] : d;
};
const DAYS = Math.max(1, parseInt(arg("days", "30"), 10));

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
const pick = (r, a) => a[Math.floor(r() * a.length)];
const between = (r, a, b) => a + r() * (b - a);
const intBetween = (r, a, b) => Math.floor(between(r, a, b + 1));

/* ---------------- catalogue ---------------- */
const TESTS = [
  { name: "Complete Blood Count (CBC)", mrp: 450, l2l: 245 },
  { name: "HbA1c (Glycated Hb)", mrp: 650, l2l: 360 },
  { name: "Lipid Profile", mrp: 900, l2l: 470 },
  { name: "Thyroid Profile (T3 T4 TSH)", mrp: 700, l2l: 380 },
  { name: "Liver Function Test (LFT)", mrp: 1100, l2l: 580 },
  { name: "Kidney Function Test (KFT)", mrp: 1000, l2l: 550 },
  { name: "Vitamin D (25-OH)", mrp: 1600, l2l: 820 },
  { name: "Vitamin B12", mrp: 1200, l2l: 620 },
  { name: "CRP (C-Reactive Protein)", mrp: 750, l2l: 400 },
  { name: "Full Body Checkup — Advanced", mrp: 3500, l2l: 1750 },
  { name: "COVID RT-PCR", mrp: 1200, l2l: 550 },
  { name: "Dengue NS1 Antigen", mrp: 950, l2l: 500 },
  { name: "Iron Studies", mrp: 1400, l2l: 730 },
  { name: "Fasting Blood Sugar", mrp: 200, l2l: 95 },
  { name: "PSA (Prostate)", mrp: 1300, l2l: 690 },
];
const DOCTORS = ["Dr. Rakesh Menon", "Dr. Kavitha Reddy", "Dr. Suresh Babu", "Dr. Arvind Patel", "Dr. Imran Sheikh", "Dr. Vivek Nair", "Dr. Deepa Krishnan", "Dr. Anand Rao", "Dr. Meera Joshi", "Dr. Farhan Ali"];
const CHAMPIONS = ["Pramod Yadav", "Rehman Khan", "Anjali Menon", "Karthik S", "Lakshmi Devi", "Naveen Kumar", "Sridevi Rao", "Imran Baig"];
const FIRST = ["Rohan", "Reyansh", "Priya", "Kiran", "Aarav", "Kabir", "Suresh", "Ananya", "Divya", "Manoj", "Sneha", "Vikram", "Pooja", "Rahul", "Nisha", "Arjun", "Meera", "Sanjay", "Ritu", "Harsha", "Swathi", "Vamsi", "Deepika", "Tarun"];
const LAST = ["Kulkarni", "Das", "Singh", "Joshi", "Sinha", "Gupta", "Jain", "Reddy", "Sharma", "Naidu", "Rao", "Verma", "Patel", "Chowdary", "Nair", "Iyer"];
const CLIENTS = {
  b2b: ["Sunrise Diagnostics", "City Path Labs — Warangal", "Nova Reference Lab", "Medlife Collection Hub", "Prime Pathology — Nizamabad", "Vijaya Diagnostics Franchise"],
  corp: ["Tech Mahindra", "HDFC Bank", "Infosys Ltd", "Deloitte India", "Cyient Ltd", "Genpact Hyderabad"],
  govt: ["ESIC Scheme — Zone A", "District Hospital Board", "Ayushman Bharat Camp", "TS Health Dept — Screening", "Municipal Corp Health Drive"],
  hosp: ["Rainbow Children's Hospital", "Sunshine Nursing Home", "Apollo Clinic — Kondapur", "KIMS — OPD Tie-up", "Yashoda Hospital — Somajiguda", "Care Clinic — Miyapur"],
};

// volume + pricing behaviour per channel, so the dashboard shows a realistic spread
const PROFILE = {
  d2c: { perDay: [16, 30], discount: [0.02, 0.12], l2lFactor: [0.5, 0.62] },
  b2b: { perDay: [7, 14], discount: [0.18, 0.34], l2lFactor: [0.52, 0.66] },
  corp: { perDay: [4, 10], discount: [0.12, 0.26], l2lFactor: [0.48, 0.6] },
  govt: { perDay: [3, 8], discount: [0.25, 0.42], l2lFactor: [0.55, 0.7] },
  hosp: { perDay: [5, 12], discount: [0.08, 0.2], l2lFactor: [0.5, 0.63] },
};

function isoDaysAgo(n) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
}

function generate() {
  const dates = Array.from({ length: DAYS }, (_, i) => isoDaysAgo(DAYS - i));
  const rows = [];
  dates.forEach((date, di) => {
    const dow = new Date(date + "T00:00").getDay();
    const dayFactor = dow === 0 ? 0.55 : dow === 6 ? 0.8 : 1; // weekends run lighter

    for (const [channel, p] of Object.entries(PROFILE)) {
      const rand = seeded(`${channel}:${date}`);
      const count = Math.max(1, Math.round(intBetween(rand, p.perDay[0], p.perDay[1]) * dayFactor));
      for (let i = 0; i < count; i++) {
        const test = pick(rand, TESTS);
        const mrp = Math.round((test.mrp * between(rand, 0.92, 1.14)) / 10) * 10;
        const l2l = Math.round((mrp * between(rand, p.l2lFactor[0], p.l2lFactor[1])) / 5) * 5;
        const discount = Math.round((mrp * between(rand, p.discount[0], p.discount[1])) / 10) * 10;
        rows.push({
          date,
          channel,
          barcode: `SLH-${date.slice(2).replace(/-/g, "")}-${String(1000 + ((di * 137 + i * 7) % 9000))}-${channel}-${i}`,
          patient: `${pick(rand, FIRST)} ${pick(rand, LAST)}`,
          doctor: pick(rand, DOCTORS),
          champion: channel === "d2c" ? pick(rand, CHAMPIONS) : "",
          client: channel === "d2c" ? "" : pick(rand, CLIENTS[channel]),
          test: test.name,
          mrp,
          l2l,
          discount,
          paid: Math.max(0, mrp - discount),
        });
      }
    }
  });
  return rows;
}

/* ---------------- push it through the API ---------------- */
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

  const rows = generate();
  console.log(`generated ${rows.length} rows across ${DAYS} days`);

  const CHUNK = 2000;
  const tally = { received: 0, inserted: 0, updated: 0, unchanged: 0, rejected: 0 };
  for (let i = 0; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK);
    const res = await fetch(`${API}/transactions/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ rows: chunk }),
    });
    const j = await res.json();
    if (!res.ok) {
      console.error("✗ import failed:", j.error, j.invalid?.slice(0, 3));
      process.exit(1);
    }
    for (const k of Object.keys(tally)) tally[k] += j[k] || 0;
    process.stdout.write(`  chunk ${i / CHUNK + 1}: +${j.inserted} new, ${j.updated} updated\n`);
    if (j.rejected) console.warn("   rejected:", j.invalid.slice(0, 3));
  }

  console.log("\n✓ done:", tally);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

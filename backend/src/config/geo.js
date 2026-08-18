// Vocabulary and map layout for the geo/condition analysis.
// The tile coordinates are presentation, not data — they belong here rather than
// on every stored cell.

const CONDITIONS = [
  "Diabetes", "Hypertension", "Thyroid", "Cardiac", "Cancer",
  "Anemia", "Respiratory", "Kidney", "Liver", "Cholesterol",
];

const TESTS = [
  "CBC", "Lipid Profile", "Thyroid Profile", "HbA1c", "Liver Function Test",
  "Kidney Function Test", "Vitamin D", "Vitamin B12", "CRP", "Full Body Checkup",
  "COVID RT-PCR", "Dengue NS1",
];

const AGES = ["0–19", "20–39", "40–59", "60+"];
const GENDERS = ["Male", "Female"];

/** [name, shortCode, row, col] — arranged to read like Telangana on a grid. */
const DISTRICTS = [
  ["Hyderabad", "HYD", 4, 2],
  ["Rangareddy", "RR", 5, 1],
  ["Medchal-Malkajgiri", "MDL", 3, 2],
  ["Sangareddy", "SGR", 4, 1],
  ["Medak", "MDK", 3, 1],
  ["Siddipet", "SDP", 2, 2],
  ["Kamareddy", "KMR", 2, 1],
  ["Nizamabad", "NZB", 2, 0],
  ["Nirmal", "NRM", 1, 1],
  ["Adilabad", "ADB", 0, 1],
  ["Karimnagar", "KRM", 1, 2],
  ["Warangal", "WGL", 2, 3],
  ["Jangaon", "JGN", 3, 3],
  ["Khammam", "KMM", 4, 3],
  ["Nalgonda", "NLG", 5, 2],
  ["Suryapet", "SRP", 5, 3],
  ["Mahbubnagar", "MBN", 6, 1],
  ["Nagarkurnool", "NKL", 6, 2],
].map(([name, short, r, c]) => ({ name, short, r, c }));

const DISTRICT_NAMES = DISTRICTS.map((d) => d.name);
const DISTRICT_BY_NAME = Object.fromEntries(DISTRICTS.map((d) => [d.name, d]));

/** Which list a mode draws its keys from. */
const keysFor = (mode) => (mode === "test" ? TESTS : CONDITIONS);
/** Which stored field holds a mode's tallies. */
const fieldFor = (mode) => (mode === "test" ? "tests" : "conditions");
/** What the ratio is called in that mode. */
const metricFor = (mode) => (mode === "test" ? "uptake" : "prevalence");

module.exports = {
  CONDITIONS, TESTS, AGES, GENDERS,
  DISTRICTS, DISTRICT_NAMES, DISTRICT_BY_NAME,
  keysFor, fieldFor, metricFor,
};

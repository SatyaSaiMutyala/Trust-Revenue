// Shared vocabulary — mirrors src/data/catalog.js in the frontend.

const CHANNELS = [
  { id: "d2c", name: "D2C", full: "Direct-to-Consumer (Walk-in)" },
  { id: "b2b", name: "B2B", full: "B2B (Partner / Reference Labs)" },
  { id: "corp", name: "Corporate", full: "Corporate Contracts" },
  { id: "govt", name: "Government", full: "Government Contracts" },
  { id: "hosp", name: "Hospitals & Clinics", full: "Hospitals, Clinics & Others" },
];

const CHANNEL_IDS = CHANNELS.map((c) => c.id);

const ROLES = ["Admin", "Manager", "Analyst", "Viewer"];

// Which party column a channel is keyed by, and what to call it in the UI.
const PARTY = {
  d2c: { label: "Champion", key: "champion" },
  b2b: { label: "Lab / Franchisee", key: "client" },
  corp: { label: "Corporate", key: "client" },
  govt: { label: "Govt Body / Contract", key: "client" },
  hosp: { label: "Hospital / Clinic", key: "client" },
};

module.exports = { CHANNELS, CHANNEL_IDS, ROLES, PARTY };

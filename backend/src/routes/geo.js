const express = require("express");
const c = require("../controllers/geoController");
const { protect, requireRole } = require("../middleware/auth");

const router = express.Router();
router.use(protect);

// Aggregate views — not lists, so no pagination envelope.
router.get("/meta", c.meta);
router.get("/map", c.map);
router.get("/demographics", c.demographics);
router.get("/hotspots", c.hotspots);
router.get("/heatmap", c.heatmap);
router.get("/districts/:district", c.district);
router.get("/mandals/:mandal", c.mandal);

// Demographics come from the LIS, not from data entry: the only write is the feed.
router.post("/import", requireRole("Admin", "Manager"), c.importCells);

module.exports = router;

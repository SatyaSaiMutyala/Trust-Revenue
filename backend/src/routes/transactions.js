const express = require("express");
const c = require("../controllers/transactionController");
const { protect, requireRole } = require("../middleware/auth");

const router = express.Router();
router.use(protect);

// Static paths first — otherwise "/filters" would be captured by "/:id".
router.get("/", c.list);
router.get("/filters", c.filters);
router.get("/summary", c.summary);
router.get("/export", c.exportCsv);

// The ledger is sourced data, not typed in: the only write is the bulk feed.
router.post("/import", requireRole("Admin", "Manager"), c.importRows);

router.get("/:id", c.getOne);

module.exports = router;

const express = require("express");
const c = require("../controllers/accountController");
const { protect, requireRole, requireChannel } = require("../middleware/auth");
const { validateBody } = require("../middleware/validate");
const s = require("../validation/schemas");

const router = express.Router();
router.use(protect);

const canEdit = requireRole("Admin", "Manager");

// Static paths first — otherwise "/summary" would be captured by "/:id".
router.get("/", c.list);
router.get("/summary", c.summary);
router.get("/:id/metrics/export", c.metricsExport);
router.get("/:id/metrics", c.metrics);

router.post("/", canEdit, validateBody(s.createAccount), requireChannel, c.create);
router.patch("/:id", canEdit, validateBody(s.updateAccount), c.update);
router.delete("/:id", canEdit, c.remove);

module.exports = router;

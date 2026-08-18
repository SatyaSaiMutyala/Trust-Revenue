const express = require("express");
const c = require("../controllers/leadController");
const { protect, requireRole } = require("../middleware/auth");
const { validateBody } = require("../middleware/validate");
const s = require("../validation/schemas");

const router = express.Router();
router.use(protect);

const canEdit = requireRole("Admin", "Manager");

// Static paths first — otherwise "/summary" would be captured by "/:id".
router.get("/", c.list);
router.get("/summary", c.summary);

router.post("/", canEdit, validateBody(s.createLead), c.create);
router.patch("/:id", canEdit, validateBody(s.updateLead), c.update);
router.patch("/:id/stage", canEdit, validateBody(s.setStage), c.setStage);
router.post("/:id/convert", canEdit, c.convert);
router.delete("/:id", canEdit, c.remove);

module.exports = router;

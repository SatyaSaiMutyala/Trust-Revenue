const express = require("express");
const c = require("../controllers/influencerController");
const { protect, requireRole } = require("../middleware/auth");
const { validateBody } = require("../middleware/validate");
const s = require("../validation/schemas");

const router = express.Router();
router.use(protect);

const canEdit = requireRole("Admin", "Manager");

// Static paths first — otherwise "/payout" would be captured by "/:id".
router.get("/", c.list);
router.get("/payout", c.payout);

router.post("/", canEdit, validateBody(s.createInfluencer), c.create);
router.patch("/:id", canEdit, validateBody(s.updateInfluencer), c.update);
router.delete("/:id", canEdit, c.remove);

module.exports = router;

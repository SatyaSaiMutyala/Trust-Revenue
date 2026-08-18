const express = require("express");
const c = require("../controllers/optionsController");
const { protect, requireRole } = require("../middleware/auth");
const { validateBody } = require("../middleware/validate");
const s = require("../validation/schemas");

const router = express.Router();
router.use(protect);

const canEdit = requireRole("Admin", "Manager");

router.get("/", c.get);
router.get("/tests/registry", c.testRegistry);
router.post("/:key", canEdit, validateBody(s.addOption), c.addOption);
router.post("/:key/reset", canEdit, c.resetOption);
router.delete("/:key/:value", canEdit, c.removeOption);

module.exports = router;

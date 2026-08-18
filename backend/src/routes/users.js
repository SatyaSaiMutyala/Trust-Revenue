const express = require("express");
const c = require("../controllers/userController");
const { protect, requireRole } = require("../middleware/auth");
const { validateBody } = require("../middleware/validate");
const s = require("../validation/schemas");

const router = express.Router();
router.use(protect);

const admin = requireRole("Admin");

router.get("/", c.list);
// only Admins may change the team
router.post("/", admin, validateBody(s.createUser), c.create);
router.patch("/:id", admin, validateBody(s.updateUser), c.update);
router.patch("/:id/toggle", admin, c.toggle);
router.post("/:id/reset-password", admin, validateBody(s.resetPassword), c.resetPassword);
router.delete("/:id", admin, c.remove);

module.exports = router;

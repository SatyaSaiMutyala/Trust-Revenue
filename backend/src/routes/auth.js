const express = require("express");
const { login, me, changePassword, bootstrap } = require("../controllers/authController");
const { protect } = require("../middleware/auth");
const { validateBody } = require("../middleware/validate");
const { loginLimiter } = require("../middleware/rateLimit");
const s = require("../validation/schemas");

const router = express.Router();

router.post("/login", ...loginLimiter, validateBody(s.login), login);
router.post("/bootstrap", validateBody(s.bootstrap), bootstrap); // self-disables once any user exists
router.get("/me", protect, me);
router.post("/change-password", protect, validateBody(s.changePassword), changePassword);

module.exports = router;

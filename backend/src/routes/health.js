const express = require("express");
const { dbStatus } = require("../config/db");

const router = express.Router();

// GET /api/health — liveness + DB state. No auth, safe to poll.
router.get("/", (req, res) => {
  res.json({ status: "ok", service: "trust-revenue-backend", db: dbStatus(), uptime: process.uptime() });
});

module.exports = router;

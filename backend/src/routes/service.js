const express = require("express");
const c = require("../controllers/serviceController");
const { verifyServiceKey } = require("../middleware/serviceKey");

/**
 * Server-to-server endpoints, authenticated with a shared key rather than a login.
 *
 * Mounted separately from the dashboard's routes on purpose: this is a small,
 * explicit surface, and widening it should take a deliberate edit here rather than
 * happening by accident because a controller was reused.
 */
const router = express.Router();
router.use(verifyServiceKey);

// who can a transaction be billed to
router.get("/accounts", c.accounts);
// what tests can be billed
router.get("/tests", c.tests);
// what has already been recorded
router.get("/transactions", c.transactions);
// record what was billed
router.post("/transactions", c.addTransactions);

module.exports = router;

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const { clientOrigin } = require("./config/env");
const { notFound, errorHandler } = require("./middleware/error");
const { apiLimiter } = require("./middleware/rateLimit");

const healthRouter = require("./routes/health");
const authRouter = require("./routes/auth");
const usersRouter = require("./routes/users");
const leadsRouter = require("./routes/leads");
const accountsRouter = require("./routes/accounts");
const influencersRouter = require("./routes/influencers");
const optionsRouter = require("./routes/options");
const transactionsRouter = require("./routes/transactions");
const geoRouter = require("./routes/geo");
const serviceRouter = require("./routes/service");

const app = express();

// Behind a proxy/load balancer, trust its X-Forwarded-For so the rate limiter
// keys on the real client rather than every request looking like one IP.
app.set("trust proxy", 1);

// Security headers. This is a JSON API — it serves no HTML, so the CSP and
// cross-origin resource policies that protect a page would only get in the way.
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: false,
  })
);

// Allow the configured origin(s) plus any localhost port (dev convenience).
// A browser can't forge the Origin header, so permitting localhost is safe.
const allowed = new Set(Array.isArray(clientOrigin) ? clientOrigin : [clientOrigin]);
app.use(
  cors({
    origin(origin, cb) {
      if (!origin) return cb(null, true); // curl / same-origin / server-to-server
      if (allowed.has(origin)) return cb(null, true);
      if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return cb(null, true);
      return cb(new Error(`Origin not allowed by CORS: ${origin}`));
    },
  })
);

app.use(express.json({ limit: "1mb" }));
app.use(morgan("dev"));

// Health stays unmetered so a monitor can poll it without eating the budget.
app.use("/api/health", healthRouter);
app.use("/api", apiLimiter);

app.use("/api/auth", authRouter);
app.use("/api/users", usersRouter);
app.use("/api/leads", leadsRouter);
app.use("/api/accounts", accountsRouter);
app.use("/api/influencers", influencersRouter);
app.use("/api/options", optionsRouter);
app.use("/api/transactions", transactionsRouter);
app.use("/api/geo", geoRouter);
// server-to-server, shared-key: SalesPulse adds transactions against accounts here
app.use("/api/service", serviceRouter);

app.get("/", (req, res) => {
  res.json({ service: "trust-revenue-backend", status: "ok" });
});

// 404 + error handling (must be last)
app.use(notFound);
app.use(errorHandler);

module.exports = app;

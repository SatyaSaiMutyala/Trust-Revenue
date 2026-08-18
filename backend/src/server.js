const app = require("./app");
const connectDB = require("./config/db");
const { port } = require("./config/env");

async function start() {
  try {
    await connectDB();
  } catch (err) {
    // Start anyway so /api/health can report *why* the DB is unreachable
    console.error("✗ MongoDB connection failed:", err.message);
  }

  const server = app.listen(port, () => {
    console.log(`Trust Revenue backend listening on http://localhost:${port}`);
  });

  // Node closes idle sockets after 5s by default. A client that has already picked
  // a pooled connection can then hit ECONNRESET mid-request. Holding sockets open
  // longer than the caller's own idle timeout avoids that race, and matches what
  // load balancers (ALB 60s, nginx 75s) expect from an upstream.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
}

start();

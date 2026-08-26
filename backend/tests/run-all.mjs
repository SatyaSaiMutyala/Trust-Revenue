/**
 * Runs every suite in order and summarises.
 *
 *   npm start        # in another terminal
 *   npm run test:all
 */
import { spawn } from "child_process";
import { fileURLToPath } from "url";
import path from "path";

const here = path.dirname(fileURLToPath(import.meta.url));

const SUITES = [
  ["slab maths", "slab-math.mjs"],
  ["01 auth & team", "batch01-auth-team.mjs"],
  ["02 ledger", "batch02-ledger.mjs"],
  ["03 leads", "batch03-leads.mjs"],
  ["04 accounts", "batch04-accounts.mjs"],
  ["05 influencers", "batch05-influencers.mjs"],
  ["06 options", "batch06-options.mjs"],
  ["07 geo", "batch07-geo.mjs"],
  ["08 hardening", "batch08-hardening.mjs"],
  ["09 service api", "batch09-service.mjs"],
];

const run = (file) =>
  new Promise((resolve) => {
    const p = spawn(process.execPath, [path.join(here, file)], { cwd: path.join(here, "..") });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    p.on("close", (code) => {
      const m = out.match(/(\d+) passed, (\d+) failed/);
      resolve({ code, passed: m ? +m[1] : 0, failed: m ? +m[2] : 0, out });
    });
  });

let passed = 0, failed = 0, broken = 0;
console.log("");
for (const [label, file] of SUITES) {
  const r = await run(file);
  passed += r.passed;
  failed += r.failed;
  const status = r.code === 0 ? "✓" : "✗";
  console.log(`  ${status} ${label.padEnd(18)} ${String(r.passed).padStart(3)} passed${r.failed ? `, ${r.failed} failed` : ""}`);
  if (r.code !== 0) {
    broken++;
    // show only the failures, not the whole log
    r.out.split("\n").filter((l) => l.includes("✗") || /Error|error:/i.test(l)).slice(0, 8)
      .forEach((l) => console.log(`      ${l.trim()}`));
  }
}

console.log(`\n${"─".repeat(46)}`);
console.log(`  ${passed} passed, ${failed} failed across ${SUITES.length} suites\n`);
process.exit(broken ? 1 : 0);

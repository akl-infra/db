// [LDB-W2] Every D1 statement goes through the storage port (design/aws-port.md
// §4.1, the P1 gate in design/p1-briefs.md). Outside src/store/d1/, nothing
// calls `.prepare(` or `.batch(`, in source or in tests -- except the D1 test
// inspector and the tests that exist to test D1 itself: migrations, query
// plans, round-trip counts, and atomic rollbacks proven with D1 trigger fault
// injection. The list is exact both ways, so a new raw-SQL test fails, and so
// does an entry left behind after a test stops needing D1 (design/
// p1-briefs.md "Carried to P2": several of these get DynamoDB equivalents).
// Comment lines are ignored.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const DB_ROOT = path.resolve(import.meta.dirname, "..", "..");
const SQL_CALL = /\.prepare\(|\.batch\(/;

const D1_ONLY = [
  "tests/api/authors-count.test.ts",
  "tests/api/authors-validator-d1.test.ts",
  "tests/api/changes-longpoll-d1.test.ts",
  "tests/api/cron-probe.test.ts",
  "tests/api/cutover.test.ts",
  "tests/api/l8-roundtrips.test.ts",
  "tests/api/list-plan.test.ts",
  "tests/api/me-d1.test.ts",
  "tests/api/mf-l2-unlike-race.test.ts",
  "tests/api/migration-0016.test.ts",
  "tests/api/migration-0017.test.ts",
  "tests/api/moderation-reopen-d1.test.ts",
  "tests/api/p1-a-equivalence.test.ts",
  "tests/auth/modqueue-migration-d1.test.ts",
  "tests/auth/rejection-dm-d1.test.ts",
  "tests/harness/d1.ts",
  // Phase A (design A): the lab server replays the fuzzer's reset script statement by statement and exports tables.
  "src/platform/node-lab-server.ts",
  // Phase A (design A): the D1 bind/read-back parity file runs raw D1 under both the workers and the shim projects.
  "tests/api/d1-bind-parity.test.ts",
  "tests/api/d1-meta-parity.test.ts",
  // [LDB-ST1] the stress scenarios check table invariants with read-only joins/aggregates (layout_revs against events, gap
  // checks) that no port method expresses; runs under both the workers and the shim projects.
  "tests/api/stress.test.ts",
  // [LDB-ST2] wraps the D1 binding to interleave a real write between two table reads of a dump.
  "tests/api/dump-settle.test.ts",
  // [LDB-TG17] wraps the D1 binding the same way, to land a withdrawal between a dump's donations and retired-id reads.
  "tests/api/typegg.test.ts",
  // [LDB-A21] [LDB-A22] wraps the D1 binding to count a request's statements and to land a rename between the author read and its update.
  "tests/auth/actor-name.test.ts",
];

function walk(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (/\.(ts|mjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function callsSql(file: string): boolean {
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .some((line) => {
      const code = line.trimStart();
      if (code.startsWith("//") || code.startsWith("*") || code.startsWith("/*")) return false;
      return SQL_CALL.test(code.replace(/\/\/.*$/, ""));
    });
}

describe("storage port boundary", () => {
  it("[LDB-W2] no .prepare(/.batch( outside src/store/d1/, except the exact D1-only list", () => {
    const files = [...walk(path.join(DB_ROOT, "src")), ...walk(path.join(DB_ROOT, "tests"))].map((f) => path.relative(DB_ROOT, f));
    expect(files.length).toBeGreaterThan(0);
    const hits = files
      // The D1 implementations: store/d1 (SQL on D1) and, under design A, the shim and replica that ARE the database.
      .filter((f) => ![["src", "store", "d1"], ["src", "store", "shim"], ["src", "replica"]].some((dir) => f.startsWith(dir.join(path.sep) + path.sep)))
      .filter((f) => f !== path.join("tests", "tools", "sql-boundary.test.ts"))
      // Phase A (design A): tests/shim/ tests the D1 shim itself, so all of it speaks raw D1 by design; one exemption, not a list.
      .filter((f) => !f.startsWith(`tests${path.sep}shim${path.sep}`))
      // Phase B (design A): tests/replica/ tests snapshots, boot, spill and retention of that same replica; same exemption.
      .filter((f) => !f.startsWith(`tests${path.sep}replica${path.sep}`))
      // Phase E (design A): tests/cutover/ drives node:sqlite databases as a fake D1 (the cutover's loaded image, its proofs and dumps); same exemption.
      .filter((f) => !f.startsWith(`tests${path.sep}cutover${path.sep}`))
      .filter((f) => callsSql(path.join(DB_ROOT, f)))
      .sort();
    expect(hits).toEqual([...D1_ONLY].sort());
  });
});

#!/usr/bin/env node
// `npm run rehost -- --dump <file|url> [--local|--remote] [--force] [--wipe=akl-db] [--accept-loss] [--accept-missing-retired]`
// (07-implementation-phase1.md §6 S7; 04-governance.md §4's rehost drill).
// Applies migrations, then restores a dump's full event log into D1 via
// `wrangler d1 execute --file` -- `restoreSql()` (src/store/d1/dump.ts)
// renders the exact SQL text this runs. `--remote` points at the real
// akl-db; this agent proved the flow with `--local` only, against a fresh
// local D1 seeded by `npm run import -- --once --fixture` (README.md's
// rehost procedure covers the `--remote` drill). There is one akldb: the
// old `--env preview` target (D1 `akl-db-preview`) was deleted 2026-11-02,
// and `--env` is now refused rather than ignored, so a stale command line
// never lands on production unguarded.
//
// akldb is no longer disposable (docs/decisions/21-formats.md D8, amended
// 2026-09-14) -- a `--remote` run targets PRODUCTION `akl-db` directly, so
// it gets two extra guards `--local` doesn't need:
//   1. `--wipe=akl-db` (the literal database name) must be passed, checked
//      BEFORE anything else runs (no dump load, no migrations) -- a typo'd
//      or missing flag refuses loudly instead of silently overwriting prod.
//   2. Before restoring, the live production `/v1/meta` is fetched and its
//      `seq` compared against the dump's own `meta.seq` -- if the live
//      service has moved on since the dump was taken, restoring it would
//      lose real event history. Refused unless `--accept-loss` is passed;
//      both numbers are always printed either way.
//
// A third guard applies to every run (LDB-TG17): a dump that carries TypeGG
// donations but no `typegg_retired` (written before migrations/0045's dump
// change) cannot tell which donations were withdrawn or replaced since, so on a
// fresh database it could republish a withdrawn donor; it is refused before
// anything runs unless `--accept-missing-retired` is passed. (A dump of the
// unreleased 0044 code carries `typegg_withdrawals` instead, which restoreSql
// still reads as retired ids, so it passes.) Donations retired AFTER the dump
// was written are in no dump at all: a restore in place keeps them (the table
// is never deleted), a fresh database cannot have them.
//
// Imports `../src/store/d1/dump.ts` directly -- Node 24's native TypeScript
// support strips its (purely erasable) type annotations at load time, no
// build step needed for this plain-Node script.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import url from "node:url";
import zlib from "node:zlib";
import { restoreSql } from "../src/store/d1/dump.ts";

const SCRIPTS_DIR = path.dirname(url.fileURLToPath(import.meta.url));
const DB_ROOT = path.join(SCRIPTS_DIR, "..");
const RESTORE_SQL_PATH = path.join(DB_ROOT, ".rehost-restore.sql");

export function parseArgs(argv) {
  const out = { dump: null, remote: false, force: false, wipe: null, acceptLoss: false, acceptMissingRetired: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--dump") out.dump = argv[++i];
    else if (argv[i] === "--remote") out.remote = true;
    else if (argv[i] === "--local") out.remote = false;
    else if (argv[i] === "--force") out.force = true;
    else if (argv[i] === "--env" || argv[i].startsWith("--env=")) throw new Error("rehost.mjs: --env is gone (akl-db-preview was deleted 2026-11-02); the targets are --local and --remote (production akl-db, guarded)");
    else if (argv[i] === "--wipe") out.wipe = argv[++i];
    else if (argv[i].startsWith("--wipe=")) out.wipe = argv[i].slice("--wipe=".length);
    else if (argv[i] === "--accept-loss") out.acceptLoss = true;
    else if (argv[i] === "--accept-missing-retired") out.acceptMissingRetired = true;
  }
  return out;
}

// The production-target guards below (docs/decisions/21-formats.md D8,
// amended 2026-09-14) apply to every `--remote` run -- that's the only
// invocation that touches production `akl-db` (`--local` is unaffected).
// Exported so tests/tools/rehost-guard.test.ts can drive these decisions
// directly, with no wrangler/fetch involved.
export function isProductionTarget(remote) {
  return remote === true;
}

// Guard 1: refused before the dump is even loaded, let alone migrations
// applied -- `wipe` must be the literal database name, not just any truthy
// flag, so this can't be fat-fingered into a no-op.
export function checkWipeFlag(remote, wipe) {
  if (!isProductionTarget(remote)) return null;
  if (wipe !== "akl-db") {
    return (
      "rehost.mjs: refusing -- a --remote run targets PRODUCTION 'akl-db' directly. " +
      "Pass --wipe=akl-db to confirm you mean to overwrite it. " +
      "(Would have applied every migration to akl-db and then restored the dump into it.)"
    );
  }
  return null;
}

// Guard 2: refused only when the LIVE service is strictly ahead of the
// dump being restored -- an equal or behind live seq means the dump is at
// least as fresh, nothing to lose. `--accept-loss` overrides.
export function checkSeqLoss(remote, liveSeq, dumpSeq, acceptLoss) {
  if (!isProductionTarget(remote)) return null;
  if (liveSeq > dumpSeq && !acceptLoss) {
    return (
      `rehost.mjs: refusing -- live akl-db is at seq ${liveSeq}, ahead of this dump's seq ${dumpSeq}. ` +
      `Restoring would lose ${liveSeq - dumpSeq} event(s) of real history. Pass --accept-loss to restore anyway.`
    );
  }
  return null;
}

// Guard 3 (every target, LDB-TG17): the source must be able to say which
// TypeGG donations are retired (withdrawn or replaced). A dump with donation
// rows and no `typegg_retired` array (nor the unreleased 0044 code's
// `typegg_withdrawals`, which restoreSql reads as retired ids) cannot, so
// restoring it onto a database without those ids (a fresh one: a disaster
// rehost) could republish a withdrawn donor's row and username. A dump with no
// donations has nothing to resurrect.
export function checkTypeggRetired(dump, acceptMissing) {
  const donations = Array.isArray(dump?.typegg_donations) ? dump.typegg_donations.length : 0;
  if (donations === 0 || Array.isArray(dump?.typegg_retired) || Array.isArray(dump?.typegg_withdrawals) || acceptMissing) return null;
  return (
    `rehost.mjs: refusing -- this dump carries ${donations} TypeGG donation(s) but no typegg_retired ` +
    "(it was written before retired donations were dumped), so a donor who withdrew could be published again. " +
    "Restore a newer dump, or pass --accept-missing-retired if the target database still holds its own " +
    "typegg_retired (a restore in place keeps it) or you have checked the donors by hand."
  );
}

// `DB_BASE_URL` (same env var `diff-upstream.mjs`/`reseed-magic.mjs` read)
// names the origin; this always appends `/v1/meta`. Defaults to the real
// production origin -- there is no local equivalent to default to, since
// this URL is only ever fetched for the production-target guard above.
export function metaUrlFor(dbBaseUrl) {
  const base = (dbBaseUrl ?? "https://api.akldb.org").replace(/\/+$/, "");
  return `${base}/v1/meta`;
}

async function loadDump(spec) {
  let bytes;
  if (/^https?:\/\//.test(spec)) {
    const res = await fetch(spec);
    if (!res.ok) throw new Error(`GET ${spec} -> ${res.status}`);
    bytes = Buffer.from(await res.arrayBuffer());
  } else {
    bytes = fs.readFileSync(spec);
  }
  const looksGzipped = spec.endsWith(".gz") || (bytes[0] === 0x1f && bytes[1] === 0x8b);
  const json = looksGzipped ? zlib.gunzipSync(bytes) : bytes;
  return JSON.parse(json.toString("utf8"));
}

function wrangler(args) {
  return execFileSync("npx", ["wrangler", ...args, "--config", "wrangler.toml"], {
    cwd: DB_ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
}

// `wrangler d1 execute <db> --command "..." --json` prints one JSON array
// (one entry per statement in the command; ours is always a single SELECT).
function d1Query(d1Name, remote, sql) {
  const out = wrangler(["d1", "execute", d1Name, remote ? "--remote" : "--local", "--command", sql, "--json"]);
  const parsed = JSON.parse(out);
  return parsed[0]?.results ?? [];
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
  if (!args.dump) {
    console.log("usage: npm run rehost -- --dump <file|url> [--local|--remote] [--force] [--wipe=akl-db] [--accept-loss] [--accept-missing-retired]");
    console.log("  (07-implementation-phase1.md §6 S7 / 04-governance.md §4)");
    console.log("  --wipe=akl-db and --accept-loss are required only for a --remote run (production akl-db).");
    console.log("  --accept-missing-retired restores a dump with TypeGG donations but no typegg_retired (LDB-TG17).");
    process.exit(1);
  }
  const mode = args.remote ? "--remote" : "--local";
  const d1Name = "akl-db";

  // Guard 1 (production only): refused before the dump is loaded or a
  // single migration is applied.
  const wipeRefusal = checkWipeFlag(args.remote, args.wipe);
  if (wipeRefusal) {
    console.error(wipeRefusal);
    process.exit(1);
  }

  console.log(`rehost.mjs: loading dump from ${args.dump}`);
  const dump = await loadDump(args.dump);
  console.log(
    `rehost.mjs: dump version ${dump.version}, date ${dump.date}, ${dump.records.length} records, ${dump.events.length} events`,
  );

  // Guard 3 (every target): refused before a single migration is applied.
  const retiredRefusal = checkTypeggRetired(dump, args.acceptMissingRetired);
  if (retiredRefusal) {
    console.error(retiredRefusal);
    process.exit(1);
  }

  console.log(`rehost.mjs: applying migrations (${mode})`);
  wrangler(["d1", "migrations", "apply", d1Name, mode]);

  const existing = d1Query(d1Name, args.remote, "SELECT COUNT(*) AS n FROM layouts");
  const existingCount = existing[0]?.n ?? 0;
  if (existingCount > 0 && !args.force) {
    console.error(
      `rehost.mjs: refusing -- 'layouts' (${mode}) already has ${existingCount} row(s). Pass --force to restore over it anyway.`,
    );
    process.exit(1);
  }

  // Guard 2 (production only): compare the LIVE service's seq against the
  // dump's own meta.seq before restoring -- printed either way, whether or
  // not it ends up refusing.
  if (isProductionTarget(args.remote)) {
    const metaUrl = metaUrlFor(process.env.DB_BASE_URL);
    console.log(`rehost.mjs: checking live seq before restoring production akl-db (${metaUrl})`);
    const metaRes = await fetch(metaUrl);
    if (!metaRes.ok) throw new Error(`GET ${metaUrl} -> ${metaRes.status}`);
    const liveMeta = await metaRes.json();
    const liveSeq = liveMeta.seq;
    const dumpSeq = dump.meta.seq;
    console.log(`rehost.mjs: live seq=${liveSeq} dump seq=${dumpSeq}`);
    const seqRefusal = checkSeqLoss(args.remote, liveSeq, dumpSeq, args.acceptLoss);
    if (seqRefusal) {
      console.error(seqRefusal);
      process.exit(1);
    }
  }

  const statements = restoreSql(dump);
  fs.writeFileSync(RESTORE_SQL_PATH, statements.join(";\n") + ";\n");
  console.log(`rehost.mjs: wrote ${statements.length} statements to ${path.relative(DB_ROOT, RESTORE_SQL_PATH)}`);

  try {
    console.log(`rehost.mjs: restoring (${mode})`);
    wrangler(["d1", "execute", d1Name, mode, "--file", path.relative(DB_ROOT, RESTORE_SQL_PATH)]);
  } finally {
    fs.rmSync(RESTORE_SQL_PATH, { force: true });
  }

  const [layoutRow] = d1Query(d1Name, args.remote, "SELECT COUNT(*) AS n FROM layouts WHERE deleted = 0");
  const [authorRow] = d1Query(d1Name, args.remote, "SELECT COUNT(*) AS n FROM authors");
  const [eventRow] = d1Query(d1Name, args.remote, "SELECT MAX(seq) AS seq FROM events");
  console.log("rehost.mjs: restored -- /v1/meta-equivalent counts:");
  console.log(
    JSON.stringify({ layout_count: layoutRow?.n ?? 0, author_count: authorRow?.n ?? 0, seq: eventRow?.seq ?? 0 }, null, 2),
  );
}

// Guarded so tests/tools/rehost-guard.test.ts can import this module for
// its exported pure functions without running the CLI (same convention
// scripts/reseed-magic.mjs's own `main()` guard uses).
if (process.argv[1] && import.meta.url === url.pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

// [LDB-F86] migrations/0041_name_fold.sql backfills name_fold with SQLite lower(), which is only right for ASCII:
// the backfill must FAIL (not write a wrong fold) if any stored name has a non-ASCII character, and must equal
// foldName on the ASCII names that exist.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { foldName } from "../../src/core/names";
import { freshReplica, MIGRATIONS_DIR, shimOf } from "./support";

const BACKFILL = fs
  .readFileSync(path.join(MIGRATIONS_DIR, "0041_name_fold.sql"), "utf8")
  .split("\n").map((l) => l.replace(/--.*$/, "")).join("\n")
  .split(";").map((s) => s.trim()).find((s) => s.startsWith("UPDATE layouts SET name_fold"))!;

const t = "2026-11-02T00:00:00Z";
const insert = (db: D1Database, id: string, name: string) =>
  db.prepare("INSERT INTO layouts (id, name, owner, n, layout_rev, created_at, modified_at) VALUES (?, ?, 'o', 1, 1, ?, ?)").bind(id, name, t, t).run();

describe("[LDB-F86] migration 0041 backfill", () => {
  it("[LDB-F86] ASCII names backfill to foldName", async () => {
    const db = shimOf((await freshReplica()).replica);
    await insert(db, "A1", "Graphite-V2_(x)");
    await db.prepare(BACKFILL).run();
    const row = await db.prepare("SELECT name_fold FROM layouts WHERE id = 'A1'").first<{ name_fold: string }>();
    expect(row!.name_fold).toBe(foldName("Graphite-V2_(x)"));
  });

  it("[LDB-F86] a non-ASCII name (live, tombstone or imported alike) makes the backfill fail", async () => {
    const db = shimOf((await freshReplica()).replica);
    await insert(db, "A1", "plain");
    await insert(db, "A2", "Гладкий");
    await expect(db.prepare(BACKFILL).run()).rejects.toThrow(/integer overflow/);
  });
});

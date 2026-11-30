// [LDB-AD1] migrations/0040_author_modified_at.sql is purely additive: one nullable column on `layouts`, no
// default, no backfill (no UPDATE, no INSERT). Complements LDB-G15's forbidden-statement scan with a positive
// allow-list, like migration-0037-additive.test.ts.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("[LDB-AD1] migration 0040 is purely additive", () => {
  it("[LDB-AD1] is exactly one ALTER TABLE layouts ADD COLUMN author_modified_at TEXT NULL; nothing is backfilled", () => {
    const sql = fs
      .readFileSync(path.resolve(import.meta.dirname, "../../migrations/0040_author_modified_at.sql"), "utf8")
      .split("\n")
      .map((l) => l.replace(/--.*$/, ""))
      .join("\n");
    const statements = sql.split(";").map((s) => s.trim()).filter((s) => s.length > 0);
    expect(statements).toEqual(["ALTER TABLE layouts ADD COLUMN author_modified_at TEXT NULL"]);
  });
});

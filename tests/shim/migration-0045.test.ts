// [LDB-TG17] migrations/0045_typegg_retired.sql on a database 0044 left with withdrawals in it: every recorded
// withdrawal becomes a retired donation id, 0044's per-user trigger is replaced by the retired-id trigger, and nothing
// left in typegg_withdrawals names a donor (its user ids and times are blanked; LDB-G15 keeps the table and its rows).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MemoryLog } from "../../src/replica/log-memory";
import { applyMigrations } from "../../src/replica/migrations";
import { Replica } from "../../src/replica/replica";
import { FAST, MIGRATIONS_DIR, shimOf } from "./support";

const WITHDRAWN = "01JA0000000000000000000000";
const DONOR = "typegg-user-0045";

describe("migration 0045: retired donation ids replace per-user withdrawals", () => {
  it("[LDB-TG17] 0044's withdrawals become retired ids, the user ids and times are blanked, and only the retired-id trigger skips a restored row", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "akldb-0045-"));
    try {
      const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort();
      expect(files).toContain("0045_typegg_retired.sql");
      for (const f of files.filter((f) => f < "0045")) fs.copyFileSync(path.join(MIGRATIONS_DIR, f), path.join(dir, f));
      const log = new MemoryLog();
      const replica = new Replica(log, FAST);
      await applyMigrations(replica, dir);
      const db = shimOf(replica);
      await db.prepare("INSERT INTO typegg_withdrawals (donation_id, typegg_user_id, withdrawn_at) VALUES (?, ?, ?)").bind(WITHDRAWN, DONOR, "2026-12-19T12:00:00.000Z").run();

      fs.copyFileSync(path.join(MIGRATIONS_DIR, "0045_typegg_retired.sql"), path.join(dir, "0045_typegg_retired.sql"));
      expect(await applyMigrations(replica, dir)).toEqual(["0045_typegg_retired.sql"]);

      expect((await db.prepare("SELECT * FROM typegg_retired").all()).results).toEqual([{ donation_id: WITHDRAWN }]);
      const left = (await db.prepare("SELECT * FROM typegg_withdrawals").all<Record<string, unknown>>()).results;
      expect(left).toEqual([{ donation_id: WITHDRAWN, typegg_user_id: "", withdrawn_at: "" }]);
      expect(JSON.stringify(left)).not.toContain(DONOR);

      const schema = (await db.prepare("SELECT type, name, sql FROM sqlite_master WHERE type IN ('trigger', 'index') AND (sql LIKE '%typegg_withdrawals%' OR sql LIKE '%typegg_retired%')").all<{ type: string; name: string }>()).results;
      expect(schema.map((s) => `${s.type}:${s.name}`)).toEqual(["trigger:typegg_retired_stays_retired"]);

      // the trigger: a retired id is never inserted; any other id (a re-donation of the same donor) is
      const row = (id: string): string =>
        `INSERT INTO typegg_donations (typegg_user_id, donation_id, username, races, first_race_at, last_race_at, segments_json, files_json, clean_engine, via, created_at) VALUES ('${DONOR}', '${id}', 'n', 1, NULL, NULL, '[]', '{}', NULL, 'client:t', '2026-12-19T12:00:00.000Z')`;
      await db.prepare(row(WITHDRAWN)).run();
      expect((await db.prepare("SELECT donation_id FROM typegg_donations").all()).results).toEqual([]);
      await db.prepare(row("01JB0000000000000000000000")).run();
      expect((await db.prepare("SELECT donation_id FROM typegg_donations").all()).results).toEqual([{ donation_id: "01JB0000000000000000000000" }]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

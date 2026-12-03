-- docs/decisions/33-unicode-names.md (LDB-N1..): layout names may use any
-- script; identity (uniqueness and by-name lookup) is `name_fold` =
-- foldName(name) (NFC + lowercase, src/core/names.ts), stored NEXT TO the
-- name, which keeps the case it was typed in. The old `name ... COLLATE
-- NOCASE` only folds ASCII, so it can no longer be the uniqueness space.
--
-- BACKFILL PRECONDITION: SQLite lower() folds ASCII only and cannot NFC, so
-- `lower(name)` equals foldName(name) ONLY while every stored name is ASCII.
-- That held when this was written (db-backup snapshot 2026-12-02: 0 of 5,185
-- names with a non-ASCII byte; no writer could store one before this change).
-- The backfill below makes the migration FAIL (abs() of the smallest integer
-- raises "integer overflow"; deliberately no json_*(), which the shim lint
-- LDB-SH9 reserves for data migrations) rather than write a wrong fold if any
-- name (live, tombstone or imported) has a multi-byte character:
-- length(CAST(name AS BLOB)) counts bytes, length(name) counts characters,
-- equal only for ASCII.
-- (No guard table: migrations stay free of DROP TABLE, LDB-G15.)
ALTER TABLE layouts ADD COLUMN name_fold TEXT NULL;
UPDATE layouts SET name_fold = CASE
  WHEN length(CAST(name AS BLOB)) <> length(name) THEN abs(-9223372036854775807 - 1)
  ELSE lower(name) END;

-- Uniqueness moves to the fold. `layouts_name_live` stays (same name) as a
-- plain NOCASE-ordered (name, id) index, as it is no longer unique: the
-- list's `ORDER BY name COLLATE NOCASE` walks it (tests/api/list-plan.test.ts).
DROP INDEX layouts_name_live;
CREATE INDEX layouts_name_live ON layouts(name, id) WHERE deleted = 0;
CREATE UNIQUE INDEX layouts_name_fold_live ON layouts(name_fold) WHERE deleted = 0;

-- tombstoneLikers reads the latest tombstone by fold.
DROP INDEX layouts_tombstones_by_name;
CREATE INDEX layouts_tombstones_by_fold ON layouts(name_fold, modified_at, layout_rev) WHERE deleted = 1;

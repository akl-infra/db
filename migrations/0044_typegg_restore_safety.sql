-- TypeGG donations across a restore, and the reconcile's rotation and pause
-- (docs/decisions/34-typegg-donations.md, LDB-TG10, LDB-TG14, LDB-TG16).
-- PURELY ADDITIVE: two columns on typegg_trash (0043), two new tables, an
-- index and one trigger; no existing row changes meaning.

-- [LDB-TG14] A failed delete is noted on its pending row, and the reconcile
-- drains never-tried rows first, then the least recently tried (SQLite sorts
-- NULL first), so rows whose deletes keep failing cannot starve newer ones.
--   attempts  -- failed reconcile deletes so far
--   tried_at  -- when the last one failed, NULL while none has
ALTER TABLE typegg_trash ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE typegg_trash ADD COLUMN tried_at TEXT;
CREATE INDEX typegg_trash_rotation ON typegg_trash(tried_at, created_at, key);

-- [LDB-TG16] Every withdrawal, written in the withdraw's own batch when the
-- row goes. Private and operational: never dumped, never deleted by a
-- restore. A restore (or any insert) of a donation row whose donation id is
-- not newer than a withdrawal recorded for the same user is skipped by the
-- trigger below, so restoring a dump written before a donor withdrew can
-- never bring that donor back. A re-donation after a withdrawal has a newer
-- ULID and is unaffected.
--   donation_id     -- the withdrawn donation (ULID)
--   typegg_user_id  -- whose it was
--   withdrawn_at
CREATE TABLE typegg_withdrawals (
  donation_id TEXT PRIMARY KEY,
  typegg_user_id TEXT NOT NULL,
  withdrawn_at TEXT NOT NULL
);
CREATE INDEX typegg_withdrawals_user ON typegg_withdrawals(typegg_user_id, donation_id);

-- RAISE(IGNORE) in a BEFORE trigger drops just that row (and fires none of
-- typegg_head's AFTER triggers for it); the rest of a multi-row INSERT goes
-- on. Per statement, so a restore that dies midway never inserted one either.
CREATE TRIGGER typegg_withdrawn_stays_withdrawn BEFORE INSERT ON typegg_donations
WHEN EXISTS (SELECT 1 FROM typegg_withdrawals w WHERE w.typegg_user_id = NEW.typegg_user_id AND w.donation_id >= NEW.donation_id)
BEGIN
  SELECT RAISE(IGNORE);
END;

-- [LDB-TG14] Operational key/value state of the TypeGG reconcile. Never
-- dumped, never deleted by a restore.
--   sweep_pause  -- 'restore' (written by a restore as its FIRST statement,
--                   before it deletes anything) or the ISO instant until
--                   which the sweep deletes nothing
CREATE TABLE typegg_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

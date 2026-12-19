-- TypeGG donations: retired donation ids replace per-user withdrawals
-- (docs/decisions/34-typegg-donations.md, LDB-TG16, LDB-TG17).
--
-- migrations/0044 recorded every withdrawal as (donation id, TypeGG user id,
-- time), and the dump carried (user id, donation id) -- publishing, in the
-- ONE public dump (LDB-MD8), the user id of everyone who withdrew. A
-- withdrawal must leave no public trace naming the donor. So from here on the
-- store keeps only RETIRED donation ids: every donation that stops being
-- current -- replaced by a newer one (the swap) or withdrawn -- gets a row,
-- written in the same batch as the swap or the delete. A row holds the
-- donation id (a ULID) and nothing else: no user id, no reason, no time
-- beyond what the ULID itself holds, so a retired id does not say whether
-- the donor withdrew or donated again.
--
--   donation_id  -- the donation that is no longer current (ULID)
--
-- Kept across a restore (never deleted), dumped (LDB-TG17), and a restore
-- adds the dump's ids before it inserts any donation, so the trigger below
-- skips a retired donation's row on any database, a fresh one too. A
-- re-donation has a new id and is restored; a donation replaced since the
-- dump was written is NOT (it is retired), so restoring an older dump never
-- brings back a superseded donation as current, nor a withdrawn donor.
CREATE TABLE typegg_retired (
  donation_id TEXT PRIMARY KEY
);

-- Every withdrawal 0044 recorded is a retired donation id. (A donation
-- REPLACED before this migration was never recorded anywhere, so it is not
-- retired; 0044 shipped with no release, so no production database holds one.)
INSERT OR IGNORE INTO typegg_retired (donation_id) SELECT donation_id FROM typegg_withdrawals;

-- The per-user trigger of 0044 goes; the retired-id trigger replaces it.
-- RAISE(IGNORE) in a BEFORE trigger drops just that row (and fires none of
-- typegg_head's AFTER triggers for it); the rest of a multi-row INSERT goes
-- on. Per statement, so a restore that dies midway never inserted one either.
DROP TRIGGER typegg_withdrawn_stays_withdrawn;
CREATE TRIGGER typegg_retired_stays_retired BEFORE INSERT ON typegg_donations
WHEN EXISTS (SELECT 1 FROM typegg_retired r WHERE r.donation_id = NEW.donation_id)
BEGIN
  SELECT RAISE(IGNORE);
END;

-- typegg_withdrawals is no longer written, read or dumped. Migrations stay
-- additive (LDB-G15: no table or row is dropped), so the table stays, but
-- nothing in it may name a donor any longer: the user ids and times are
-- blanked in place (the donation ids are in typegg_retired above).
DROP INDEX typegg_withdrawals_user;
UPDATE typegg_withdrawals SET typegg_user_id = '', withdrawn_at = '';

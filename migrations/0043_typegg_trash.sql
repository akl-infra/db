-- TypeGG donation files waiting to be deleted (docs/decisions/34-typegg-donations.md,
-- LDB-TG14). A replace or a withdraw writes one row per file of the donation
-- it removes IN THE SAME BATCH as the row swap or delete, so a crash or a
-- failed DeleteObject after it can never leave raw donor data in the bucket
-- with nothing pointing at it. The commit and the withdraw delete the files
-- inline and clear their rows; anything left is retried by the nightly
-- `typegg-reconcile` job (core/typegg.ts's `reconcileTypegg`). Operational:
-- never dumped, emptied by a restore. PURELY ADDITIVE: one new table and its
-- index; nothing existing is touched.
--   key         -- relative to the bucket's typegg/ prefix: donations/<user>/<donationId>/<kind>.ndjson.gz
--   created_at  -- when the delete became due
CREATE TABLE typegg_trash (
  key TEXT PRIMARY KEY,
  created_at TEXT NOT NULL
);
CREATE INDEX typegg_trash_created ON typegg_trash(created_at, key);

-- docs/decisions/32-author-modified-at.md (LDB-AD1..): `layouts.author_modified_at`,
-- the last time a PERSON changed what a layout is (created it, renamed it, or
-- saved a format payload that differed from the stored one). `modified_at`
-- stays as it was; it also moves on system writes (magic seed, thumb
-- relabel, revert), which is why clients wanted a date of their own.
-- PURELY ADDITIVE: one nullable column, no default, no backfill. NULL means
-- "no person write has been recorded since this column existed"; clients fall
-- back to max(record, format modified_at).
ALTER TABLE layouts ADD COLUMN author_modified_at TEXT NULL;

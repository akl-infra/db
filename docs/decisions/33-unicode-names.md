# 33: layout names in any script (akl-infra/db#67, saltorbit 2026-12-02)

Decisions (not to be relitigated):

- A name is letters (`\p{L}`), combining marks (`\p{M}`) and digits (`\p{N}`) of any script, plus the
  punctuation allowed before: `_'()-:~`. Everything else stays refused: whitespace, symbols, emoji, and
  invisible/format characters (zero-width, bidi controls). Min 3, max 64, counted in code points.
- Names keep the case they were typed in, as ASCII names always did. Case is folded only for identity:
  uniqueness and by-name lookup. `Гладкий` and `гладкий` are one name, like `Graphite`/`graphite`.
- POST and rename (PATCH `{name}`, restore's optional `{name}`) NFC-normalize the name before checking and
  storing, so `й` composed and `и`+U+0306 are the same name.
- No lookalike/confusable checks (akldb stays permissive, see 31's spirit).
- Imported and tombstone names are never checked (LDB-I5), as before.

Mechanism: `foldName(s) = s.normalize("NFC").toLowerCase()` (`src/core/names.ts`), the one identity function;
for ASCII it equals SQLite NOCASE exactly. `layouts.name_fold` (migrations/0041) holds it, written by every
writer of `layouts.name` (`commitWrite`, the shadow follower, restore-from-dump; `name` itself is untouched).
Uniqueness is the live partial UNIQUE index `layouts_name_fold_live`; by-name reads and `tombstoneLikers`
compare `name_fold = foldName(input)`. `layouts_name_live` stays as a non-unique `(name, id)` index because
the name-sorted list walks it; `ORDER BY name COLLATE NOCASE` is unchanged (ASCII-only collation, so
non-ASCII names sort by code point, accepted).

Backfill: SQLite `lower()` folds ASCII only and cannot NFC. The migration may use it only because no
non-ASCII name exists (db-backup snapshot 2026-12-02: 0 of 5,185), and it FAILS (malformed-JSON error) if one does.
Ids: LDB-F83 (checkName), LDB-F84 (foldName), LDB-F85 (store identity), LDB-F86 (API and migration).

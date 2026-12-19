# 34 — TypeGG donations: race histories people give to the dataset

*2026-12-19 · scope: akldb's HTTP API (five routes under `/v1/typegg/`),
`migrations/0042_typegg_donations.sql`, a new extra client cap
`typegg:donate`, the `typegg/` prefix of the data bucket, the dump. The
portal that collects donations is NOT part of akldb: it runs as its own AWS
stack with its code in its own repository, and is one registered client of
this API. The contract between the two is the portal project's
`CONTRACT.md`; this record is akldb's side of it.*

## Decision

A TypeGG user can donate their race history (TypeGG's own race JSON,
keystrokes included) together with which layout, at which revision, they
typed on over which dates. akldb stores the metadata and hands out the
files; the files never pass through its API.

- **One current donation per TypeGG user.** Donating again replaces it;
  withdrawing deletes it (row and files). There is no history of earlier
  donations.
- **Published under the donor's TypeGG username, always.** The list and the
  file links name the donor; the dataset is CC0 (the portal says so to the
  donor; akldb only serves it).
- **akldb gets this data read/write and the dump, nothing else.** No feed
  event, no moderation, no Discord, no new job: a donation is not a layout
  change, and every existing consumer of `/v1/changes` stays as it was.

## The flow

1. `POST /v1/typegg/uploads` `{typeggUserId, files: [{kind, bytes, sha256}]}`
   records an upload row (private, never dumped) that expires in 15 minutes,
   and answers one presigned S3 PUT per file under
   `typegg/staging/<uploadId>/<kind>.ndjson.gz`. The URL signs
   `Content-Length`, `Content-Type` and `x-amz-checksum-sha256`, so S3 itself
   refuses any other length or bytes. A file is at most 512 MiB (a single
   PUT; S3's limit for one is 5 GiB).
2. The portal PUTs the files straight to S3.
3. `POST /v1/typegg/donations` commits. In this order, and nothing is
   written until all of it passed:
   - the upload exists, is the same user's and has not expired
     (`409 upload_expired`);
   - the fields make sense (dates, `alts` only and always with `custom`,
     `cleanEngine` only with a clean file; `400`);
   - every segment's layout revision exists (`422 unknown_layout_rev`) and a
     `custom` segment's alts validate on it (`422 invalid_alts`);
   - every staged object has the declared size and SHA-256 (HeadObject in
     checksum mode; `409 upload_mismatch`).

   Then the files are copied to `typegg/donations/<user>/<donationId>/`, the
   row is swapped in one conditional statement (the upload still valid and
   the previous donation still the one read: else `409 donation_conflict`),
   and only after the swap are the staged files and the previous donation's
   files deleted. A failed copy deletes EVERY target (a copy our side gave
   up on can still land later) and records them as pending deletes, then
   answers `503`. If the swap call itself throws, the outcome is ambiguous:
   the commit reads the user's row back, and if it holds the new donation the
   commit succeeded; otherwise the error stands and the new files are NOT
   deleted inline (the write might still land) but recorded as pending.
4. `DELETE /v1/typegg/donations/:typeggUserId` deletes the row and the
   user's pending upload rows and records the files as pending deletes, in
   one batch, then deletes the files. It is `204` whether or not there was
   one.

### Deletes are never lost (`typegg_trash`, migrations/0043)

Withdraw means the raw data goes, so no crash or failed `DeleteObject` may
leave it behind. The swap and the withdraw write one `typegg_trash` row per
file of the donation they remove in the SAME batch as the row change; the
inline deletes clear the rows of the files that went. A row is never written
for a key under a current donation's folder (the SQL checks it). The nightly
job set (`core/nightly.ts`) runs `typegg-reconcile` (`reconcileTypegg`):

1. drain: up to 500 pending rows, never-tried first and then the least
   recently tried (migrations/0044's `attempts`/`tried_at`, so rows whose
   deletes keep failing rotate behind newer ones instead of starving them):
   delete each pending key unless its donation id is current (then just
   forget the row: an ambiguous commit landed after all), clear the rows of
   the deletes that went, and note the failures;
2. sweep: list `typegg/donations/` (ListObjectsV2, the role's existing
   bucket-wide `DataList` grant; a page that says it is truncated but gives
   no continuation token counts as truncated) and group it by folder
   (`<user>/<donationId>/`). Only an OLD folder (its newest object more than
   a day old: a commit copies seconds before its swap) whose donation id is
   OLDER than the same user's current donation id is deleted -- it was
   superseded (ULIDs sort by time). A folder whose user has no row, or whose
   id is newer than the user's row (a commit that never landed; a table
   restored from an older dump), is never deleted by the sweep: it is named
   in one `akldb-alarm: typegg-sweep:` line for a person to look at. The
   whole sweep deletes nothing, with an alarm line, when the listing was cut
   short (more than 20,000 objects), when there is no donation row at all
   while folders exist, or when the old unreferenced folders are more than
   10% of the listed folders (at least one is always allowed) or more than
   100 -- a stale, partial or empty database must never wipe the bucket.

Staged objects are not recorded: the `typegg-staging-expiry` lifecycle rule
deletes them after a day. `typegg_trash` is operational, like
`typegg_uploads`: it is never dumped (its keys name objects of the bucket
the source ran on), and a restore KEEPS it -- the deletes still have to
happen.

### Restores (migrations/0044, 0045)

A restore is many batches (chunks of 100 statements), so it is not atomic,
and it may restore an OLDER dump. Three things keep it from losing or
resurrecting donor data:

- Its first statement, before any delete, writes the sweep's pause marker
  (`typegg_state.sweep_pause = 'restore'`). The reconcile turns it into a
  pause of three days from the first run that sees it, and re-checks it
  before each folder it deletes, so neither a restore in progress, nor one
  that died midway, nor the days after one (time to copy files back or
  restore again) ever sees the sweep run against a half-restored or older
  table. While the marker is set the drain deletes only the pending files of
  RETIRED donations (replaced or withdrawn: no restore brings one back, so a
  donor's take-back is never delayed); every other pending row waits,
  because during a restore "not current" proves nothing (the table is empty
  or older) and the restore may bring the donation back -- an ambiguous
  commit that landed. The reconcile reads the marker before the drain and
  again after each row's current-row check (a restore writes it before it
  deletes a row), and a commit's inline delete of the replaced donation's
  files is skipped while it is set (they stay pending for the drain).
- Every donation that stops being current is RETIRED (`typegg_retired`,
  migrations/0045): the swap retires the replaced donation id and the
  withdraw the withdrawn one, each in its own batch and only when the row
  changed. A retired row is the donation id (a ULID) and nothing else -- no
  user id, no reason, no time beyond the ULID's own -- so the table cannot
  say who withdrew, or whether a donor withdrew or donated again. It is
  kept by a restore. A `BEFORE INSERT` trigger on `typegg_donations` skips
  (`RAISE(IGNORE)`) any row whose donation id is retired, row by row inside
  each INSERT -- so restoring a dump written before a donor withdrew never
  brings them back, even half-way, and restoring an older dump never brings
  back a donation that was replaced since (its files are gone anyway). A
  re-donation has a new id and is unaffected. The ids are kept indefinitely.
- The dump carries the retired ids too, and a restore adds them to the kept
  ones BEFORE it inserts any donation, so the trigger also holds on a FRESH
  database -- a disaster rehost, where nothing was kept -- and for a dump
  whose donations were read just before a withdrawal and its retired ids
  just after (no event guards that, LDB-ST2): the dump reads the retired
  ids strictly after the last donations page, never alongside it, so they
  cover every row it holds. `scripts/rehost.mjs` refuses a
  dump that carries donations but no retired ids (written before this)
  unless `--accept-missing-retired`. What no dump can hold is a retirement
  made after the newest dump: a restore in place keeps it; a database lost
  with it cannot.
- Why ids and not withdrawals: migrations/0044 first recorded withdrawals as
  (donation id, user id, time) and dumped (user id, donation id). The dump
  is ONE public artifact (LDB-MD8), so that published the TypeGG user id of
  everyone who withdrew -- and a withdrawal must leave no public trace
  naming the donor. 0045 replaced it before any release: 0044's withdrawals
  became retired ids, its per-user trigger went, and `typegg_withdrawals`'
  user ids and times were blanked in place (migrations stay additive,
  LDB-G15, so the emptied table stays; nothing reads, writes or dumps it). A
  dump written by the 0044 code still restores: its donation ids are taken
  as retired, its user ids are stored nowhere. What the retired list cannot
  hide is what any two public dumps already show: a donor named in an older
  dump and absent from a newer one has withdrawn. Copies of the older dumps
  (the db-backup repository commits every nightly dump to git) keep what
  they held; a withdrawal removes the donor from every dump written after
  it.
- The sweep never deletes a folder newer than its user's (restored) row, or
  one whose user has no row, so the files of donations made after an older
  dump stay in the bucket, held with an alarm, until a person restores the
  newer state or deletes them by hand. A donor whose dumped donation was
  replaced since has no row after such a restore (the replaced id is
  retired, and its files went with the replace) until the newer state is
  restored or they donate again.

Reads are public: `GET /v1/typegg/donations` (every current donation,
newest first, ETag'd on `typegg_head.version`, which triggers move on every
insert, swap and delete) and `GET /v1/typegg/donations/:username/:kind`, a
`302` to a 5-minute presigned GET of the newest donation under that name.

## Who may write: the service lane

The donor is a TypeGG user, not a Discord user, so these writes take no
Discord actor. The portal is a registered SERVICE client (Ed25519,
`auth/client.ts`): its caps are `typegg:donate` and nothing else -- no scope
cap (`act-as-user`/`act-as-owner-only`), no other extra cap; registration
refuses a service cap beside anything (`400 /caps`). It signs these three requests
with no `X-Akl-Actor` header (the signing string's actor line is empty). The
signature, the timestamp window and the nonce work exactly as on the acting
lane.

`requireActorOnWrites` consults `auth/service.ts`'s `SERVICE_ROUTES` (the
three routes, exact match) and nothing else: only a request to one of them
with a client signature, no actor and no bearer takes the service lane.
Everything else resolves an actor as before, and a typegg write reached that
way is refused by the route (`403 missing_cap`): a Discord user, an admin, or
a scope-cap client. The acting lane itself refuses the portal: a client
holding a service cap -- or, fail-closed, any client with no scope cap --
that signs WITH `X-Akl-Actor` is `403 actor_not_allowed` on every route,
before its nonce is spent, so a leaked portal key can never act as a Discord
user, its owner included. (Before this, the portal had to carry a scope cap
to pass registration, which let its key act on the acting lane.) The portal
proves the donor's identity itself (TypeGG OAuth, on its own server); the
cap is akldb's trust in the portal.

Uploads and commits for one TypeGG user are limited to 20 an hour
(`scope: "typegg_user"`), on top of the usual per-actor and per-client
counters. A withdraw is never limited by it: a donor can always take their
data back.

## Storage

The bucket is the existing data bucket, prefix `typegg/`. The Lambda role
gains one statement, `TypeggObjects` (get, put and delete on exactly
`typegg/staging/*` and `typegg/donations/*`); `snap/`, `dumps/` and `log/`
keep their grants. Two lifecycle rules: uncommitted staged objects expire
after a day, and noncurrent `typegg/` versions after a day (the bucket is
versioned; a withdrawn donation should not linger as an old version for 35
days). The object port (`platform/typegg.ts`) is separate from `BlobStore`,
which stays `dumps/`-only; the Workers host has none, and there every
typegg write and the file redirect answer `503 typegg_unavailable`.

## The dump

`typegg_donations` joins the nightly dump (the metadata rows, whole) and its
restore, and so does `typegg_retired` (retired donation ids only, never a
user id; see Restores). File bodies are never in the dump, and neither are upload rows. A
restore onto another bucket keeps the rows, whose file links then 404 until
the files are copied. The portal, not akldb, builds the clean files and a
nightly bundle of all the files (in its own bucket); akldb already accepts
both file kinds, `raw` and `clean`.

## Invariants

LDB-TG1..LDB-TG17 (`INVARIANTS.md`), tested in `tests/api/typegg.test.ts`,
`tests/platform/typegg-s3.test.ts`, `tests/infra/akldb.test.ts`,
`tests/tools/rehost-guard.test.ts` and `tests/shim/migration-0045.test.ts`.

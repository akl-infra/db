# 32. `author_modified_at` and the dates correction

Status: implemented (API 1.42), 2026-11-29. Decided by the owner. Invariants `LDB-AD1..`.

**Why.** A layout's "updated" date mixed author edits with system work. The record's
`modified_at` moves only on layout-part writes (`commitWrite`, `src/store/d1/events.ts`); a
format's `modified_at` moves on every write to it, including `system:magic-seed` and
`system:relabel-magic-thumbs`; clients showed `max(record, format)`. Separately, about 4,200
records imported from cmini carry wrong `created_at` / `modified_at`.

## A. `author_modified_at`

A nullable `layouts.author_modified_at` (migration 0040: one `ALTER TABLE ... ADD COLUMN`, no
default, no backfill), exposed on the record wire as an ISO string or `null`, and carried on the
event snapshots, the dump, the restore and the shadow follower.

**Bump rule** (`isAuthorEdit`, `src/core/events.ts`, applied inside `commitWrite` so no verb can
forget it). It is set to the write's timestamp when the actor is not `system:*` AND the write is

| write | bumps? |
|---|---|
| create | yes |
| rename to a different name | yes (a rename to the same name is not a change) |
| format write (PUT, PATCH, add) whose payload or stored format id differs from the current one for that lineage; adding a lineage the layout lacked | yes |
| the same payload sent again | no |
| delete, restore, transfer | no |
| like, link, comment, WPM | no (they never reach `commitWrite`) |
| any `system:*` actor: magic seed, thumb relabel, bulk revert, import | no |
| the dates correction (B) | no, it sets the column itself |

Judgment call: an **admin person editing someone else's layout** bumps. The rule asks who the
actor is, not whether they own the layout, so a moderator's key fix shows as an edit; a typo fix by
an admin is a change to the layout whoever made it.

Null means "no person write recorded since the column existed". Clients fall back to the old
`max(record modified_at, format modified_at)` while it is null. Nothing else changes meaning:
`modified_at`, format `modified_at`, `since=`, `sort=`, `/v1/meta` and the ETag scheme are as before
(`WIRE_VERSION` moves to 42 like any wire addition, which refreshes cached bodies once).

Event snapshots: a layout-scope snapshot always carries `author_modified_at` (the value after the
event); a format-scope snapshot carries it only when that write set it. The fold and the shadow
applier read both; a snapshot without the key (an event from before the column) means "unchanged".

## B. The dates correction

`POST /v1/admin/layouts/dates`, admin only (the same gate as the other admin routes), body
`{items: [{id, created_at?, modified_at?, author_modified_at?, expect?}], dry_run?}`, 1 to 50 items
(the `revert` route's default page). `author_modified_at: null` clears it; the other two cannot be
null.

- Validation: each new value is UTC ISO-8601 in whole seconds with a trailing `Z`, a real calendar
  time, not in the future. After merging with the stored values: `created_at <= modified_at` and
  `created_at <= author_modified_at`. (Stored values may still carry milliseconds; orderings compare
  instants, not strings.) A malformed body is `400`; a per-record problem is that item's `invalid`.
- `expect`: optional compare-and-set on the current values. Any named key that differs makes the
  item `stale` and nothing is written.
- An item whose merged values equal the stored ones is a `no_op` with no event. The check runs
  before `expect`, so a retried batch (whose `expect` is now out of date) reports `no_op`, never
  `stale`: the call is idempotent.
- The answer is `{dry_run, counts, items: [{id, outcome, before, after, seq?, layout_rev?, reason?}]}`.
  One bad item never fails the others; `conflict` (the record changed under the correction three
  times running) is safe to retry.

**The event.** Each changed record commits ONE `dates_corrected` event, INFORMATIONAL like
`link_approved`: `rev` and `format` null, no `layout_rev` bump, no `layout_revs` row. One batch holds
the `layouts` UPDATE (guarded by the three before-dates, so a lost race changes nothing and appends
nothing; the route re-reads up to three times, then reports `conflict`) and the event, whose
`before_json`/`after_json` are `{scope: "dates", created_at, modified_at, author_modified_at}` and whose
`detail` repeats them. `foldLayout` and the shadow follower apply it from its `after`, exactly as they
apply a link event; the dump and restore carry the columns and the event row verbatim.

**Why informational (design change, same day).** No client shows these dates, and Spark evicts and
recomputes stats on every rev-bumping event while ignoring unknown informational kinds: about 4,900
corrections must not mean 4,900 recomputes or `409 stale` errors. The first cut bumped `layout_rev`
(so record caches keyed on it would refresh); that was dropped for this reason.

**Caches and detectors.**

- List, `full=1`, `/v1/changes` and `/v1/meta` ETags embed the head `seq`; the new event moves it, so
  a conditional GET with an old ETag is a 200 with the new dates.
- A single record has no HTTP ETag; a client keyed on `layout_rev` will not notice a correction until
  it re-reads. That is accepted: the dates are not shown.
- `/v1/meta.layouts_modified_at` (the max live `modified_at`) may move backwards after a correction.
  `seq` and `revision` (the head event's `at`) still advance, which is what change detectors watch.
- `since=` filters on `modified_at`, so a record corrected to an earlier date does not reappear in an
  incremental `since=` listing; `/v1/changes?kinds=dates_corrected` is the incremental channel.
- A later rev-bumping write carries the corrected `created_at` forward and sets `modified_at` itself;
  the corrected `author_modified_at` stays until a person's write moves it.

Format rows keep their own `created_at` / `modified_at`: the correction is record-level, as asked.
A client that shows `max(record, format)` while `author_modified_at` is null will therefore still
show a format's date where it is later.

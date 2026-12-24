# Integrating with akldb

**`db/docs/adoption.md` is the primary guide for building a client** — a
Discord bot, a web app, a script, or an agent — written to be followed by a
human or handed whole to an agent, and machine-checked against the live
router and the error factories (`LDB-G10`). This file is the older,
narrower integration note: it exists now for the generated error-code
appendix (§8, checked by `LDB-G8`) that the adoption guide's own §6 points
back at as "the same table `db/INTEGRATION.md` carries". Where a section
below would otherwise repeat the guide, it links to the guide's section
instead of restating it.

A guide for a new client — a bot, a site, a script — that wants to read or
write keyboard layouts through `akl-db`, the community-owned akldb. No
prior familiarity with this repo needed: every claim below is tied to a
route, a source file, or a test.

```
production   https://api.akldb.org   <- the one akldb
```

There is one akldb, production. **Develop against production**, and ask
before writing there.

## 1. What this is

A Cloudflare Worker + D1 database mirroring cmini's keyboard layouts,
extended with ownership, likes and full history, open to any client that
authenticates as a Discord user. JSON in and out, UTF-8, `/v1` prefix, CORS
`*` on every read (writes are gated by identity, not CORS).

**Several formats per layout, one stored today.** A layout can hold more
than one format, each its own row (`layout_formats`) with its own rev,
independent of every other format the layout has and of the layout's own
name/owner/deletion (`layout_rev`). `spark/1` is the one **stored** format
today; `mana2/1` is an **output-only, derived** shape: produced from
whichever ONE stored lineage reaches it (`spark/1` today) on a read that
names it explicitly (`?format=mana2/1`), never stored — a write naming it
is `400 format_not_writable`. cmini is an import *source*, not a format
lineage: the importer converts each upstream detail to spark on arrival,
touching the layout's own fields and lineage `spark` only. `?format=` is
the one query parameter that names a format, everywhere, and it is
**required** on every route that returns a payload — no default. **Every
client reads and writes `spark/1` by name, explicitly, every time.**

**Versioning and compatibility.** `/v1` changes only on a breaking change to
the record envelope (`id/name/owner/layout_rev/formats/…`) — never happened
yet. A registered format major is never removed, its schema never
tightened, its fixtures never edited (`LDB-F6`); an incompatible shape is a
new major (`spark/2`), not a break of `/v1` — the adoption guide §8 covers
how a client detects and migrates across one. Every read that returns a
payload **requires** `?format=<format>` — no default; a layout that doesn't
have (and can't derive) the format you asked for is `404 format_absent`; a
record whose stored content can't be translated to the format you asked
for comes back `409 { error: "held", held: true, format, see? }`
(`held()` in `src/core/errors.ts`) instead of an error that looks like your
request was wrong — the record exists, your format just can't show it yet.
Read and write `spark/1` if you have no opinion; `GET /v1/formats` is the
live registry (adoption guide §3).

## 1b. Versioning

`design/layout-db/25-api-versioning.md` is the full audit + policy;
this is the short version a client actually needs. Every response —
success or error, every route — carries `X-AKLDB-API: <major>.<minor>`.
Every response also carries `X-Request-ID` (send your own, 8–64 of `A-Za-z0-9._:-`, or akldb mints one; quote it in bug reports) and `Server-Timing: akldb;dur=<ms>`.
`GET /v1/meta` carries the same numbers, plus a deprecation list:

```json
"api": { "major": 1, "minor": 7 },
"deprecations": []
```

`major` (the `/v1` in the URL) is the compatibility promise: only
additive changes land under it (a new optional field, a new route, a new
tolerated enum value — §1's own reader obligations, "ignore unknown
fields; use PATCH if you don't understand every field"). A removal,
rename, or meaning change under an unchanged shape is a NEW major,
registered beside `/v1`, never edited in place — none exists yet. `minor`
increments on every additive change; `db/CHANGELOG-API.md` has one dated
line per minor, and `db/tests/contract/route-table.golden.json` is the
machine-checked proof that a shape change can't land without one (a diff
against it fails the build with the exact bump/changelog steps to take,
or says outright that the change is breaking and needs a `/v2` instead).

A `deprecations` entry (none today) would carry `{route, since, sunset,
message}` and its route's own responses would carry `Deprecation`/
`Sunset` HTTP-date headers, at least 90 days apart — stop building
against a route once its `Sunset` date is reached.

This is a different version from a stored FORMAT's own major (`spark/1`,
§1 above, `GET /v1/formats` — that's the payload one record's `formats`
map carries; this is the envelope and route surface every response, of
any format, rides in). The two change independently.

## 2. Reading (no auth, ever)

Every route, its real trimmed request/response shapes, and the required
`?format=<format>` / `held` / `format_absent` mechanics are in the adoption
guide §3 — not repeated here. In
short: `GET /v1/meta` is the one call a poller makes on a quiet tick (`seq`
is the event-log head, `revision` that event's timestamp);
`GET /v1/layouts` lists records (list rows carry every field except
`payload`; params below); `GET /v1/layouts?full=1&format=<format>` streams
every live record with its translated payload and sorted `likes` — the
sync route a mirror uses (§6) — a held record there carries `held: true`
and no `payload` rather than erroring the whole response; `{ref}` in a path
is an id (ULID) or a name, case-insensitive in every script (a ULID-shaped ref is tried as
an id first) — an unknown ref is `404 not_found` (never a 200 with an
empty body), and a tombstoned name is `404` by name, `200` by id,
restorable (§4).

Params (`src/routes/layouts.ts`):

| param | meaning |
|---|---|
| `owner=<id>`, `format=<f>`, `has_magic=true\|false`, `since=<iso>` (`modified_at >`) | filters |
| `liked_by=<user_id>` | composes with any filter, and with `full=1` |
| `sort=name\|modified_at\|created_at\|like_count` | default `name` asc, case-insensitive; `like_count` is desc |
| `limit=<n>` (≤ 1000, default 100), `cursor=<opaque>` | a full keyset walk visits every live record exactly once (`LDB-R4`) |
| `format=<format>` | required with `full=1` too — a list row never carries a payload |

**ETag/304.** `/v1/meta`, `/v1/layouts` (list and `full=1`), `/v1/changes` and
`/v1/authors` carry `Cache-Control: public, max-age=10` and a strong `ETag`
(`"<seq>:<hash(query)>"`) that changes iff the event head, the wire version,
or the query does (`LDB-R1`). Author changes append no event, so
`/v1/authors` keys on the authors version instead of the seq, and `/v1/meta`
folds it in beside the seq: their tags move iff what they show does
(`LDB-R9`). A matching `If-None-Match` gets `304` after one D1 query:

```bash
etag=$(curl -sD - -o /dev/null …/v1/meta | grep -i '^etag:')
curl -s -o /dev/null -w '%{http_code}\n' -H "If-None-Match: ${etag#etag: }" …/v1/meta   # 304
```

## 3. Identity: two lanes, one Discord user id

Every request resolves to one `Actor` (`src/auth/actor.ts`): `{ user_id,
via, admin, source_client }` — every authorization rule reads only
`user_id`. `source_client` is the proven provenance every rev-bumping
write's event (and the record's own latest one) now carries as
`source: {client, version}` (adoption guide §1.3) — never a header or body
field a caller controls.

- **User lane** — a person, through their own client:
  `Authorization: Bearer <discord access token>` (scope `identify` is
  enough). The DB confirms it by calling Discord's own `GET
  /oauth2/@me` with the same header and caches the answer (`resolveBearer`,
  `LDB-A2`; adoption guide §1.2, §2.2). Discord 401 → `401 token_invalid`;
  unreachable → `503 identity_unavailable`. Web apps: sign the user into
  your own Discord app, hold their token server-side, proxy writes through
  your backend — never hand a browser tab the raw token.

  ```bash
  curl -s -H 'Authorization: Bearer <token>' …/v1/me     # {"user_id":"…","name":"…","via":"discord","admin":false}
  curl -s …/v1/me   # no header -> 401 {"error":"unauthorized","message":"authentication required"}
  ```

- **Client lane** — a bot asserting a user it already trusts: a Discord bot
  already knows which user sent a message; it can't present that user's
  token, so it presents *itself* (an admin-registered Ed25519 key) and
  *asserts* the user id. **Registration is admin-only** (`POST
  /v1/admin/clients { name, pubkey, owner_user_id, caps, discord_app_id? }`)
  — no self-service sign-up; ask an admin (§7) for a client with your
  public key, an `owner_user_id`, and the `caps` you need — a
  comma-separated set: exactly one of `act-as-user` (may assert any
  Discord user id — a real multi-user bot) or `act-as-owner-only` (only its
  own `owner_user_id` — a personal script), either of which may long-poll
  `GET /v1/changes?wait=` (`db/docs/adoption.md` §4; no extra cap). Every
  write is attributed to your client id on the public feed and changelog
  (`GET /admin/changelog`, both via `source.client` and the write's own
  `actor`) — a compromised key is one query to find and one call to revoke
  (`DELETE /v1/admin/clients/{id}`), effective immediately (`clients.status`
  is read every request, never cached, `LDB-A9`).

  The five-header signing recipe (`signingString` in `src/auth/client.ts`),
  the server's ordered checks (`verifyClientRequest`), and working, tested
  JS/Python signers are all in the adoption guide §2.1 — don't re-derive the
  recipe by hand; build your signer against the frozen vector file,
  `db/tests/vectors/client-signing.json` (`LDB-A4`), and diff.

  Optional, unsigned (like `X-Request-ID`; the signing string and vectors are unchanged): `X-Akl-Actor-Name:
  <the actor's current Discord username>`, `^[a-z0-9_.]{2,32}$`. A client holding `act-as-user` may send it with
  any request; once every check has passed, a name that differs from the stored one (ignoring ASCII case) and is
  not admin-set becomes the author's name, the same rename a sign-in does (`LDB-A20`..`A22`). Any other value,
  or none, and every other client, is ignored: never an error.
  `scripts/client-sign.mjs` in this repo wraps the same signer as a CLI
  (prints one `Name: value` header line per signed header, for `curl -H`);
  `scripts/ops-call.sh` wraps that for a maintainer's own signed admin
  calls — both read `CLIENT_ID`/`CLIENT_PRIVATE_KEY`/`OPS_ACTOR` from the
  environment, never a flag.

## 4. Writing

```
POST   /v1/layouts                  { name, format, payload }                              → 201
PUT    /v1/layouts/{ref}            { format, payload }        If-Match (replace) or          → 200
                                                                 If-None-Match: * (add)
PATCH  /v1/layouts/{ref}            { name } If-Match: "layout:<n>", or                       → 200
                                     { format, fingermap?/magic? } If-Match: "<lineage>:<n>"
DELETE /v1/layouts/{ref}                                    If-Match: "layout:<n>"           → 200 (tombstone)
POST   /v1/layouts/{ref}/transfer   { to }                  If-Match: "layout:<n>" or *      → 200
POST   /v1/layouts/{ref}/restore    { name? }  (owner or admin, no time limit)                → 200
PUT / DELETE /v1/layouts/{ref}/like                                                           → 200 { like_count }
```

**The scoped `If-Match` rule (`LDB-P2`/`MF-11`, `db/docs/technical-reference.md`):** every
write to an *existing* SCOPE — `PUT`/format-`PATCH`/`DELETE`/`transfer`/
name-`PATCH` — refuses with `400 if_match_required` if `If-Match` is
absent, checked before any read or mutation. `restore` and likes take none
(no prior version to name); creation takes none either. `If-Match:
"layout:<n>"` (a layout-scope write) or `If-Match: "<lineage>:<rev>"` (a
format-scope write), or `If-Match: *` (overwrite on purpose, any scope,
stated explicitly), are the only legal values — a bare unscoped number or
the WRONG scope's token is `400 bad_request`. **Retry pattern on `409
stale`:** the error body already carries the current record (and which
scope raced) — re-read isn't even a second request — so re-apply your
change to it and resend with `If-Match` set to that scope's current rev.
**Every write should also carry `X-Client-Version`** — not enforced by the
schema, but it's what lets an operator later find every write a given
build of your client made (adoption guide §1.3, §5).

**`Idempotency-Key` (L3): retry any write safely.** Every route above (plus
likes) accepts an optional `Idempotency-Key` header, 1–128 printable ASCII
characters, your own choice (a UUID is fine). Scope is per caller — your
own client id on the Ed25519 lane, your own Discord user id on the bearer
lane — so your key can never collide with anyone else's. Send the SAME key
again within 24h for the SAME method+path+body and you get back the exact
same response (status and body, byte-for-byte) with `Idempotency-Replayed:
true`, and nothing is written a second time. Reuse the key for a
DIFFERENT method/path/body and you get `422 idempotency_mismatch` instead
— pick a fresh key per logical write. A key older than 24h is simply
ignored (as if never sent). The rate limit is charged once, on the
request that actually lands — a replay never spends another write.

A key is claimed the instant the first request carrying it arrives, before
that request's own write even runs — so a second, truly concurrent request
with the SAME key (a client that fired a retry a little too eagerly, in
flight at the same time as the original) gets `409
idempotency_in_progress` rather than racing it. This clears itself up:
either wait a moment and retry, or just wait for the original request's
own response. A claim that's gone quiet for about a minute (the reserving
request's own process died, most likely) is treated as abandoned and a new
attempt with that key takes over.

**The retry recipe:** generate one key per logical write attempt, before
the first try. On a timeout, a `5xx`, or any other "I don't know if that
landed" outcome, resend the EXACT same request with the SAME key — you
either get the original success back (nothing double-applied) or, if it
genuinely never landed, a fresh attempt runs for the first time. Never
reuse a key for what is semantically a different write (a `swap!` after
you've re-fetched a new rev is a NEW write — mint a new key), and never
resend an old key with a changed body just to "fix" something — that's
`422`, not a way to amend a prior write.

```bash
curl -sX PATCH …/v1/layouts/01M245…YFRJ -H 'Idempotency-Key: 4f2c-swap-1' \
  -H 'If-Match: "spark:1"' -d '{"format":"spark/1","fingermap":{"a":"LM"}}' <signed>
# 200 { …, "formats":{"spark/1":{"rev":2}} }        (request timed out client-side; landed anyway)

curl -sX PATCH …/v1/layouts/01M245…YFRJ -H 'Idempotency-Key: 4f2c-swap-1' \
  -H 'If-Match: "spark:1"' -d '{"format":"spark/1","fingermap":{"a":"LM"}}' <signed>  # retry, same key+body
# 200 { …, "formats":{"spark/1":{"rev":2}} }  Idempotency-Replayed: true   (rev did NOT bump to 3)

curl -sX PATCH …/v1/layouts/01M245…YFRJ -H 'Idempotency-Key: 4f2c-swap-1' \
  -H 'If-Match: "spark:1"' -d '{"format":"spark/1","fingermap":{"a":"RP"}}' <signed>  # same key, different body
# 422 {"error":"idempotency_mismatch","message":"this 'Idempotency-Key' was already used for a different request"}
```

```bash
curl -sX POST …/v1/layouts -H 'X-Client-Version: my-bot/1.0' -d '{"name":"ldb-integration-doc-demo",
  "format":"spark/1","payload":{"keys":[{"char":"a","row":1,"col":1,"finger":"LI"}]}}' <signed>
# 201 {"id":"01M245Q4J76A4PKAP2QX02YFRJ","name":"ldb-integration-doc-demo","layout_rev":1,
#      "formats":{"spark/1":{"rev":1,"…":"…"}},"format":"spark/1","payload":{"keys":[{"char":"a", …}]}}

curl -sX PATCH …/v1/layouts/01M245…YFRJ -H 'If-Match: "spark:1"' -d '{"format":"spark/1","fingermap":{"a":"LM"}}' <signed>
# 200 { …, "format":"spark/1", "payload":{"keys":[{"char":"a","row":1,"col":1,"finger":"LM"}]} }

curl -sX PATCH …/v1/layouts/01M245…YFRJ -H 'If-Match: "spark:1"' -d '{"format":"spark/1","fingermap":{"a":"LI"}}' <signed>  # replayed
# 409 {"error":"stale","scope":"spark","rev":2,"record":{ …,"formats":{"spark/1":{"rev":2}} },
#      "last_write":{"seq":6259,"actor":"999999999999999999","via":"client:01M245NRV…","kind":"fingermap"}}

curl -sX PATCH …/v1/layouts/01M245…YFRJ -H 'If-Match: "spark:2"' -d '{"format":"spark/1","fingermap":{"a":"LI"}}' <signed>  # retry
# 200 { …, "formats":{"spark/1":{"rev":3}} }

curl -sX PUT …/v1/layouts/01M245…YFRJ/like <signed>                              # 200 {"like_count":1}
curl -sX DELETE …/v1/layouts/01M245…YFRJ -H 'If-Match: "layout:1"' <signed>      # 200 {"deleted":true,"layout_rev":2}
curl -sX POST …/v1/layouts/01M245…YFRJ/restore <signed>                          # 200 {"deleted":false,"layout_rev":3}
```

`db/tests/conformance/layouts-write/` freezes the current shapes as CI
fixtures (`patch-409-stale.json`, `patch-200-renamed.json`, etc.) — read
those for a byte-exact, machine-verified body rather than this hand-typed
sequence.

**Other write errors:**

- `400 invalid_name` — a name is 3–64 characters (code points) of letters, combining marks and digits of any script plus `_'()-:~`; it cannot start with `_`, look like a layout id, or contain whitespace, symbols, emoji or invisible/format characters (zero-width, bidi controls). It is NFC-normalized and stored in the case typed (`Гладкий` stays `Гладкий`).
- `409 name_taken` — names are unique case-insensitively in every script (`Гладкий` and `гладкий` are one name; so are `й` as one code point and as `и`+U+0306, by NFC); `holder: { id,
  owner }` says whether it's your own record under a different id or a
  stranger's. `curl -sX POST …/v1/layouts -d '{"name":"graphite", …}' <signed>`
  → `409 {"error":"name_taken","holder":{"id":"01M23DDW…","owner":"130544188818194432"}}`
- `400 magic_collision` — two lowered rows fire on the same trigger (an idiom
  vs an idiom, or vs a raw `rules[]` entry); `from` names both sources,
  `hint` (when one side is a scaffold row) suggests the `except` fix. Live
  proof (adaptive swap `t:[h,e]` vs a raw `th→te` rule):
  `400 {"error":"magic_collision","inputs":"th","from":["adaptive_swaps[0]","rules[0]"],"path":"/magic/rules/0"}`
- `400 invalid_payload` — the format's own `validate()` refused it, with a
  JSON-pointer `path`. Check locally, same function the server runs (or
  `import { validate } from '@akl/layout-formats/spark/1'` from JS):
  `echo '{"keys":[{"row":9,"col":1,"finger":"LI"}]}' | node
  db/scripts/validate-akl1-payload.mjs` →
  `{"ok":false,"error":{"error":"invalid_payload","message":"payload/keys/0/row must be <= 4","path":"/keys/0/row"}}`
  (against `spark/1`'s schema).
- `400 format_not_writable` / `409 format_behind` — `mana2/1` can never be
  written (it's produced on read only), and a blind `PUT` in an older major
  that has genuinely outgrown it is refused rather than silently losing
  content (adoption guide §5, §8).
- **Rate limits** (`LDB-R6`/`R7`): 1000 writes/10 min per actor, plus —
  client lane only — 5000/10 min per client id. `429 rate_limited` carries
  `Retry-After` (seconds) and `scope` (`"actor"`/`"client"`, naming which
  counter tripped): `{"error":"rate_limited","limit":1000,"window_seconds":600,"retry_after":600,"scope":"actor"}`

## 5. Staying in sync

**The change feed is ground truth**; everything else is a shortcut around
polling it. `since` is exclusive (`since=0` = everything); pass back `next`
as your next `since`. A write appends one event per scope it touches (two
for a create or an import) — each event's own `format` field says which:
`null` for a layout-scope kind (`created`/`renamed`/`transferred`/
`deleted`/`restored`/`upstream_deleted`), a format id for a format-scope
one (`format_added`/`updated`/`fingermap`/`imported`) — carrying
`before`/`after` (scope-shaped: layout fields, or that one format's own; a layout-scope `before` also carries the internal `n`, `like_count` and `link` — ignore `n`)
plus per-event `source`; `liked`/`unliked` move only `like_count`;
`upstream_changed`/`import_conflict`/`import_error`/`admin.*` are
informational. `kinds=` filters to a comma list. Every layout also carries
a top-level `upstream` field — **transitional**, tied to the one-time
cmini import, layout-level (a write to lineage `spark` or the layout
itself moves it; any other format never does); don't build client
behavior on it (adoption guide §4).

```bash
curl -s '…/v1/changes?since=6260&limit=3'
# {"next":6263,"items":[{"seq":6261,"kind":"liked","layout_id":"01M245…","format":null,"rev":null, …},
#                        {"seq":6262,"kind":"deleted","format":null, …,"before":{"scope":"layout", …,"layout_rev":3},"after":{"scope":"layout", …,"layout_rev":4}}, …]}
```

**Regular poll** — the call above, on a timer; cache the `ETag` and send it
back as `If-None-Match` to get a cheap `304` on a quiet tick (adoption
guide §4, §2's ETag/304 note above).

**Long-poll** — `GET /v1/changes?since=<seq>&wait=<seconds>`, signed on the
client lane (§3): the Worker holds the request open, checking the event
head about once a second, and answers with the normal `/v1/changes` page as
soon as `since` is exceeded or `wait` elapses (whichever first; `wait` is
clamped to 25s). Any registered client gets this, no extra cap; any other
caller naming `wait` gets the immediate, unheld answer instead, plus
`X-Wait-Ignored: unauthorized` (never an error). Full mechanics and a
signed example: adoption guide §4.

**The nightly dump** (`GET /v1/dump/latest.json`, 03:00 UTC) is the full
state — every table, the **whole** event log, not a tail:
`curl -s …/v1/dump/latest.json` → `{"date":"2026-09-09",
"key":"dump-2026-09-09.json.gz","url":"/v1/dump/dump-2026-09-09.json.gz",
"sha256":"baf8c25e…","bytes":1240439,"layout_count":4176,"seq":6213}`.
**Fold-after-dump**: load the dump, then `GET /v1/changes?since=<dump's
seq>` to catch up — never re-fetch the whole corpus over the API.
**Verify-then-serve:** if you cache `/v1/meta` yourself, `GET` it with
`If-None-Match: "<your cached etag>"` — a `304` proves your cache is still
current for free (one indexed read).

## 6. Recipes

- **A bot answering `!view <name>`.** No durable cache beyond your own
  `changes` cursor. `GET /v1/layouts/{name}?format=<your format>`; `404` →
  "no such layout" (or `format_absent` if the layout exists but never
  stored that format); render `payload`. Keep a local cache warm by
  long-polling `/v1/changes?wait=` (or polling `since=` on a timer),
  applying `before`/`after`.
- **Mirroring the whole DB.** `GET /v1/dump/latest.json` → fetch+gunzip the
  named object → load `records`/`likes`/`authors`/`events` → remember its
  `seq` → `GET /v1/changes?since=<seq>` in a loop, applying each rev-bumping
  event's own `after` to converge to the live head. `like_count` is NOT
  part of any event's `after` (a writer's own pre-read of it can go stale,
  and a mirror reading it off an event would see a wrong, frozen count the
  moment a like/unlike lands after) — keep your own running tally purely
  from `liked`/`unliked` events instead, the same way `foldLayout` does.
- **Publishing from a web app.** Discord OAuth the user server-side (never
  the browser), hold their token, proxy `POST`/`PATCH`/`PUT` through your
  backend with `Authorization: Bearer <their token>` — user lane, no client
  registration. Validate client-side first with `@akl/layout-formats` so a
  malformed submit never round-trips just to bounce.

## 7. Governance & etiquette

Imports from cmini keep a record's stored `upstream.state` at `"following"`
until a person writes it — any rev-bumping user write forks it, magic edits
included. `upstream` is a stored field folded from events
(`core/upstream.ts`'s `nextUpstream`), not derived from `via` — and it is
**transitional**: it exists only while the one-time cmini import runs, and
is removed once that import is retired (adoption guide §4). Admins (a D1
table, never a code constant, `LDB-G2`) can register/revoke clients,
add/remove other admins (never below 2, `LDB-A6`), force-transfer or
delete/restore any record, and pause the cmini import — every admin action
is a public event (`admin: true`) on the same feed and changelog everyone
else's writes are on. **To register a client**, reach an admin with your
public key and the `owner_user_id`/`caps` you need (§3 above) — there's no
other path. **Etiquette:** read the API, don't scrape the site's HTML for
what `/v1/layouts` already serves; respect `Retry-After` on a `429` rather
than retrying immediately; prefer long-polling over tight regular polling
once you're past prototyping.

## 8. Error-code appendix

Generated from `src/core/errors.ts`'s own `ApiError` factories
(`db/scripts/gen-error-table.mjs`) — `db/tests/tools/error-table.test.ts`
(`LDB-G8`) fails the build if this table drifts from that source, so it is
never hand-edited. Two more codes exist in the *format* layer (a stored
format's own `validate()`, e.g. `db/formats/spark/1/index.ts`), not here:
`invalid_payload` (any stored format's `validate()`) and `magic_collision`
(a `spark/1` payload's lowered magic rows) — both always `400`, shown with
real examples in §4.

<!-- BEGIN GENERATED ERROR TABLE (db/scripts/gen-error-table.mjs) -->
| status | error | message | thrown by |
|---|---|---|---|
| 400 | `bad_request` | *(caller-supplied -- this function's own `message` parameter)* | `badRequest(message, param)` |
| 400 | `unknown_format` | unknown format '${format}' | `unknownFormat(format, known)` |
| 400 | `format_not_writable` | format '${format}' cannot be written (it is produced on read only) | `formatNotWritable(format)` |
| 404 | `not_found` | *(caller-supplied -- this function's own `message` parameter)* | `notFound(message, ref)` |
| 409 | `name_taken` | name '${name}' is already taken | `nameTaken(name, holder)` |
| 409 | `held` | record cannot be translated to '${format}' | `held(format, see)` |
| 409 | `format_behind` | this record uses ${see} features that ${format} cannot show; write it as ${see}, or PATCH the field you mean to change | `formatBehind(format, see, rev)` |
| 500 | `internal` | internal error | `internal()` |
| 400 | `format_required` | a 'format' parameter is required | `formatRequired()` |
| 404 | `format_absent` | this layout has no '${format}' format | `formatAbsent(format)` |
| 409 | `format_exists` | this layout already has a '${format}' format | `formatExists(format)` |
| 400 | `mixed_patch` | a PATCH may change the layout's name, or one format's payload, never both at once | `mixedPatch()` |
| 409 | `already_liked` | you've already liked this layout | `alreadyLiked()` |
| 409 | `not_liked` | you haven't liked this layout | `notLiked()` |
| 401 | `unauthorized` | authentication required | `unauthorized()` |
| 401 | `token_invalid` | *(caller-supplied -- this function's own `message` parameter)* | `tokenInvalid(message)` |
| 400 | `invalid_client_version` | invalid 'X-Client-Version' header '${raw}' (expected <= 64 chars of [A-Za-z0-9._+/:-]) | `invalidClientVersion(raw)` |
| 503 | `identity_unavailable` | could not verify identity with Discord | `identityUnavailable(retryAfter)` |
| 403 | `not_owner` | you don't own a layout named '${name}' | `notOwner(name, owner)` |
| 403 | `not_admin` | admin only | `notAdmin()` |
| 400 | `invalid_name` | *(caller-supplied -- this function's own `message` parameter)* | `invalidName(name, message)` |
| 400 | `if_match_required` | an 'If-Match' header naming the record's current rev is required | `ifMatchRequired()` |
| 409 | `stale` | '${scope}' is at rev ${rev}, not the version you edited | `stale(scope, rev, record, lastWrite)` |
| 409 | `last_admins` | removing this admin would leave fewer than 2 admins | `lastAdmins(count)` |
| 400 | `unsupported_for_format` | '${verb}' is not supported for format '${format}' | `unsupportedForFormat(format, verb)` |
| 401 | `bad_signature` | the client signature is missing or invalid | `badSignature()` |
| 401 | `unknown_client` | unknown client | `unknownClient()` |
| 401 | `client_revoked` | this client has been revoked | `clientRevoked()` |
| 403 | `client_suspended` | this client is suspended (an admin can reactivate it) | `clientSuspended()` |
| 409 | `client_already_revoked` | this client is revoked; revoke is terminal and cannot be undone by suspend/reactivate | `clientAlreadyRevoked()` |
| 401 | `stale_timestamp` | request timestamp is outside the accepted window | `staleTimestamp(skew)` |
| 401 | `replay` | nonce already used | `replay()` |
| 403 | `actor_not_allowed` | this client may not act as this user | `actorNotAllowed(actor, owner)` |
| 403 | `client_read_only` | this client is read-only: it may send only GET and HEAD requests | `clientReadOnly(method)` |
| 422 | `idempotency_mismatch` | this 'Idempotency-Key' was already used for a different request | `idempotencyMismatch()` |
| 409 | `idempotency_in_progress` | a request with this 'Idempotency-Key' is already being processed | `idempotencyInProgress()` |
| 403 | `banned` | this account is banned from writing | `banned()` |
| 409 | `cannot_ban_admin` | an admin cannot be banned | `cannotBanAdmin()` |
| 400 | `invalid_link` | *(caller-supplied -- this function's own `message` parameter)* | `invalidLink(message)` |
| 400 | `invalid_wpm` | *(caller-supplied -- this function's own `message` parameter)* | `invalidWpm(message)` |
| 400 | `invalid_proof` | *(caller-supplied -- this function's own `message` parameter)* | `invalidProof(message)` |
| 400 | `own_comment` | you can't like your own comment | `ownComment()` |
| 400 | `invalid_comment` | *(caller-supplied -- this function's own `message` parameter)* | `invalidComment(message)` |
| 409 | `magic_edited` | this record's magic was last written by ${client}; a seed never overwrites a person's edit | `magicEdited(client)` |
| 429 | `rate_limited` | rate limit exceeded: ${limit} writes per ${windowSeconds}s | `rateLimited(limit, windowSeconds, retryAfter, scope)` |
| 409 | `review_conflict` | This review has changed or can no longer be reopened. Refresh the queue. | `reviewConflict(id)` |
| 409 | `source_message_conflict` | this WPM submission already has an original Discord message | `sourceMessageConflict()` |
| 503 | `read_only` | akldb is read-only for a moment (a planned switch); retry the write shortly | `readOnly()` |
| 403 | `missing_cap` | this route needs a registered client holding the '${cap}' cap, signing without X-Akl-Actor | `missingCap(cap)` |
| 503 | `typegg_unavailable` | TypeGG donation files are not available on this host | `typeggUnavailable()` |
| 409 | `upload_expired` | upload '${uploadId}' has expired or was already committed | `uploadExpired(uploadId)` |
| 409 | `upload_mismatch` | the staged files are not what the upload declared | `uploadMismatch(files)` |
| 422 | `unknown_layout_rev` | a segment names a layout or revision that does not exist | `unknownLayoutRev(segments)` |
| 422 | `invalid_alts` | *(caller-supplied -- this function's own `message` parameter)* | `invalidAlts(segment, message)` |
| 409 | `donation_conflict` | the donation of TypeGG user '${typeggUserId}' changed while this request ran; try again | `donationConflict(typeggUserId)` |
<!-- END GENERATED ERROR TABLE -->

Every route × status/code above has a frozen request/response fixture under
`db/tests/conformance/` (`LDB-R3`: a changed fixture is a documented API
change) — read the one for your case for an exact body shape.

# Adopting the akldb API

A guide for a new client of `akl-db` — a Discord bot, a web app, a script,
or an AI agent building any of those — written to be followed by a human or
handed whole to an agent. Every claim below names the source file it comes
from; every request/response shown is either a real conformance fixture
(`tests/conformance/`, trimmed) or built directly from the same error
factory / schema the server runs, never invented. A fenced block marked
` ```json spark-payload ` is a literal `spark/1` payload, checked by
`tests/tools/adoption-examples.test.ts` against the real `validate()`.

```
production   https://api.akldb.org   <- the one akldb
```

There is one akldb, production. Develop against production, and ask
before writing there.

## 0. Quickstart

One short example per basic operation. `?format=` is required on every
route that returns a payload — there is no default, and omitting it is
`400 format_required`. Full mechanics for each are in the sections named
below.

**1. Read a layout** — no auth, ever (§3):

```bash
curl -s 'https://api.akldb.org/v1/layouts/io?format=spark/1'
```

**2. List / search** — no auth, ever; filters and paging in §3:

```bash
curl -s 'https://api.akldb.org/v1/layouts?format=spark/1&sort=modified_at&limit=20'
```

**3. Write as a signed-in user** — hold their Discord access token
server-side (scope `identify`), proxy the write through your backend (§1.2,
§5):

```bash
TOKEN='<discord access token>'
curl -sX POST https://api.akldb.org/v1/layouts -H "Authorization: Bearer $TOKEN" \
  -H 'X-Client-Version: my-app/1.0' \
  -d '{"name":"my-layout","format":"spark/1","payload":{"keys":[]}}'
# 201 {"id":"...", "formats":{"spark/1":{"rev":1,"..."}}, ...}; to edit later,
# read the layout for its current rev, then:
curl -sX PUT https://api.akldb.org/v1/layouts/<id> -H "Authorization: Bearer $TOKEN" \
  -H 'If-Match: "spark:<rev>"' \
  -d '{"format":"spark/1","payload":{"keys":[]}}'
```

**4. Read, then write, as a trusted client** — an Ed25519 keypair stands in
for a Discord token (§1.1, §2.1). This builds the five signed headers
exactly as the Worker verifies them, then `PUT`s the layout back unchanged
(a real edit would change `payload` first):

```js
// Node 20+ (Web Crypto is a global); no Buffer, so this runs in a Worker too.
const CLIENT_ID = "<client id>";
const CLIENT_PRIVATE_KEY = "<base64url pkcs8 private key>"; // saltorbit/aklgg's bot/scripts/gen-key.mjs mints one
const LAYOUT = "<id-or-name>";
const ACTOR = "<discord user id>";

const b64url = (b) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64url = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

async function signedFetch(method, pathWithQuery, bodyText, extraHeaders = {}) {
  const key = await crypto.subtle.importKey("pkcs8", unb64url(CLIENT_PRIVATE_KEY), { name: "Ed25519" }, false, ["sign"]);
  const bodyHash = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(bodyText ?? ""))));
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = b64url(crypto.getRandomValues(new Uint8Array(16)));
  const signingString = `akl-v1\n${method}\n${pathWithQuery}\n${timestamp}\n${nonce}\n${ACTOR}\n${bodyHash}`;
  const signature = b64url(new Uint8Array(await crypto.subtle.sign("Ed25519", key, new TextEncoder().encode(signingString))));
  return fetch(`https://api.akldb.org${pathWithQuery}`, {
    method,
    headers: { "X-Akl-Client": CLIENT_ID, "X-Akl-Timestamp": timestamp, "X-Akl-Nonce": nonce,
               "X-Akl-Actor": ACTOR, "X-Akl-Signature": signature, ...extraHeaders,
               ...(bodyText ? { "Content-Type": "application/json" } : {}) },
    body: bodyText,
  });
}

const current = await (await fetch(`https://api.akldb.org/v1/layouts/${LAYOUT}?format=spark/1`)).json();
const rev = current.formats["spark/1"].rev;
const body = JSON.stringify({ format: "spark/1", payload: current.payload });
const res = await signedFetch("PUT", `/v1/layouts/${LAYOUT}`, body, { "If-Match": `"spark:${rev}"` });
```

The signature itself is checked against `tests/vectors/client-signing.json`
(§2.1) — build your signer against that file and you know it's correct
before ever calling the live service.

**5. Regular poll** — no auth; cache the `ETag` to skip empty answers (§4):

```bash
curl -sD - -o /dev/null 'https://api.akldb.org/v1/changes?since=0&limit=100'   # note the ETag header
curl -s -o /dev/null -w '%{http_code}\n' -H 'If-None-Match: "<etag from above>"' \
  'https://api.akldb.org/v1/changes?since=0&limit=100'   # 304 once nothing changed
```

**6. Long poll** — a registered client only, signed the same way as #4; the
Worker holds the request open instead of you polling on a timer (§4):

```bash
curl -s 'https://api.akldb.org/v1/changes?since=<seq>&wait=25' \
  -H 'X-Akl-Client: <client id>' -H 'X-Akl-Timestamp: <unix seconds>' \
  -H 'X-Akl-Nonce: <16 random bytes, base64url>' -H 'X-Akl-Actor: <discord user id>' \
  -H 'X-Akl-Signature: <base64url ed25519 signature>'
```

**7. Like / unlike** — needs an authenticated actor, never an `If-Match`
(§5):

```bash
curl -sX PUT https://api.akldb.org/v1/layouts/<id>/like -H "Authorization: Bearer $TOKEN"      # 200 {"like_count":1}
curl -sX DELETE https://api.akldb.org/v1/layouts/<id>/like -H "Authorization: Bearer $TOKEN"   # 200 {"like_count":0}
```

**8. Head sequence** — the cheapest poll of all, no auth (§4):

```bash
curl -s https://api.akldb.org/v1/meta
```

**Where the machine-readable pieces live**, so an agent never has to guess a
shape:

| what | where |
|---|---|
| Payload schemas (JSON Schema, draft 2020-12) | `GET /v1/formats/{name}/{N}/schema.json` — `spark/1`, `mana2/1` today |
| The full endpoint table (method, path, auth, body, statuses) | §9 below |
| The full error-code table | §6 below (generated from `src/core/errors.ts`, same table `INTEGRATION.md` carries) |
| Client-lane signing test vectors | `tests/vectors/client-signing.json` |
| Real request/response shapes, one file per (route, status) | `tests/conformance/` — every example in this guide is trimmed from one of these |
| The registry itself, machine-readable | `GET /v1/formats` (§3) |

## 1. Pick a lane

Every request ends up as one `Actor` (`src/auth/actor.ts`): `{ user_id, name,
via, admin, banned, source_client }` (plus `client_caps` on the client
lane). `user_id` is a Discord snowflake and every authorization rule reads
only that field. There are two ways to become one.

### 1.1 Client lane — a Discord bot (or any program acting for many users)

You (the bot) present *yourself* — an Ed25519 keypair: you generate it and
keep the **private** key, using it to sign each request's headers; an
admin registers only the matching **public** key for you (§2.1). The
public key is not a secret — anyone may see it; only the private key,
which never leaves your host, can produce a signature it accepts. You also
*assert* which Discord user the request is for. This is right when your
program already trusts `message.author.id` (Discord delivered the
message) and cannot present that user's own token.

**What it proves**: that the request really came from your registered key
(replay- and forgery-resistant, `src/auth/client.ts`'s `verifyClientRequest`)
and, if your registration's `caps` is `act-as-owner-only`, that the asserted
actor is your own `owner_user_id` — nothing about whether that Discord user
actually sent you anything; that trust is yours to keep, and every write you
make is permanently attributed to your client id on the public feed and
changelog (`GET /admin/changelog`) so a compromised key is one query to spot
and one call to revoke (§2.1).

### 1.2 User lane — a web app, or a personal script run as yourself

The person signs into Discord through *your* application (OAuth `identify`
scope is enough) and you hold their access token server-side; every request
carries `Authorization: Bearer <that token>`. Right for a browser-facing
app: proxy writes through your backend, never hand a browser tab the raw
token.

**What it proves**: that a real Discord user, right now, holds a token your
Discord application issued — the DB confirms this by calling Discord's own
`GET /oauth2/@me` with the same header and caching the answer
(`src/auth/discord.ts`, ≤ 1 hour on success, ≤ 60 s on a Discord 401).

### 1.3 Every edit records its source client

Every rev-bumping write's event — and the record's own latest one — carries
`source: { client, version }`. `client` is **proven**, never a header or
body field you control: `` `client:<your client id>` `` on the client lane, `` `discord-app:<your
Discord application id>` `` on the user lane (from `GET /oauth2/@me`'s
`application.id`, not anything you assert). `version` is exactly what you
declare in `X-Client-Version` on every non-`GET`/`HEAD`/`OPTIONS` request —
≤ 64 characters of `[A-Za-z0-9._+/:-]`, or `null` if you send none; a
longer or out-of-charset value is `400 invalid_client_version`. It never
influences `client` — it exists so an operator can later find every write a
given build of your client made, which is the whole point of sending a real
one (a build id, a semver tag, anything that changes when you ship).

### 1.4 The API's own version

Every response carries `X-AKLDB-API: <major>.<minor>` — the HTTP API's
own version, distinct from a stored FORMAT's own major (`spark/1`,
`GET /v1/formats` — §3). `GET /v1/meta` carries the same numbers under
`api: {major, minor}`, plus `deprecations: []` (a list of `{route,
since, sunset, message}` — always present, even empty).

`/v1`'s major never changes without a `/v2` registering beside it — a
pinned `/v1` integration never breaks in place. The minor increments on
every additive change (a new optional field, a new route, a new
tolerated enum value); `CHANGELOG-API.md` has one dated line per
minor. A client that only reads fields it knows about, and never
assumes a payload contains ONLY the fields it expects (§7's reader
obligations), needs nothing from this section to keep working — the
version numbers are for debugging ("which server build answered this")
and for noticing a real breaking change coming, via a future `/v2`, well
before you'd hit one by surprise.

A route entry may also carry `Deprecation: <date>` and `Sunset: <date>`
headers (RFC 8594-style) — at least 90 days apart. Nothing carries them
today; if a route ever does, stop building against it before its
`Sunset` date.

## 2. Register

### 2.1 Client lane: registration and the signing recipe

**Registration is admin-only** — there is no self-service sign-up. Reach an
admin with your Ed25519 public key (raw 32 bytes, base64url), the
`owner_user_id` you'll act for by default, and the `caps` you need. `caps`
is a comma-separated set: exactly one SCOPE cap —
`act-as-user` to assert any Discord user id (a real multi-user bot), or
`act-as-owner-only` to assert only your own `owner_user_id` (a personal
script). Every registered client may long-poll `GET /v1/changes?wait=`
(§4); no extra cap is needed. Add the extra cap `read-only`
(`act-as-user,read-only`) for a client that must never write: it may send
only `GET` and `HEAD`, anything else is refused `403 client_read_only`
before the nonce is spent, and it never creates an `authors` row (an
unknown actor's name reads as its id). A SERVICE client (API 1.45, the
TypeGG portal) is the one exception to the scope cap: its caps are exactly
`typegg:donate`, nothing beside it, it signs only with no `X-Akl-Actor`, and
the acting lane refuses it (`403 actor_not_allowed`), as it refuses any client
with no scope cap. Caps never change in place: revoke
and re-register. The admin runs:

```bash
POST /v1/admin/clients
{ "name": "my-bot", "pubkey": "<base64url 32-byte Ed25519 public key>",
  "owner_user_id": "<your discord user id>", "caps": "act-as-user" }
```

Real response shape (`tests/conformance/admin-clients/post-201.json`,
trimmed):

```json
{ "id": "01ARZ3NDEKTSV4RRFFQ69G5FAV", "name": "conformance test bot",
  "pubkey": "KsG4a3kPQ2f74uSL0Ra4QRWDq84lNtJ63mhZ9OLNU1c",
  "owner_user_id": "800000000000000020", "caps": "act-as-user",
  "discord_app_id": null, "status": "active",
  "created_at": "2026-06-20T00:00:00.000Z", "revoked_at": null }
```

`id` is your **client id** — the value you send back as `X-Akl-Client` on
every signed request. The private key never leaves your host; rotation is
"register a new key, revoke the old" (`DELETE /v1/admin/clients/{id}`,
effective immediately — `clients.status` is read fresh on every request,
never cached).

**Signing a request** — five headers, one string
(`signingString` in `src/auth/client.ts`):

```
X-Akl-Client:    <client id>
X-Akl-Timestamp: <unix seconds>
X-Akl-Nonce:     <16 random bytes, base64url>
X-Akl-Actor:     <the Discord user id this request acts for>
X-Akl-Signature: base64url( Ed25519_sign( sk, signing_string ) )

signing_string = "akl-v1\n" + METHOD + "\n" + PATH_WITH_QUERY + "\n"
               + TIMESTAMP + "\n" + NONCE + "\n" + ACTOR + "\n"
               + base64url( sha256( body bytes, or empty ) )
```

`METHOD` upper-cased; `PATH_WITH_QUERY` exactly as sent, no
canonicalisation; an absent body hashes as zero bytes. `X-Client-Version`
(§1.3) is sent alongside these five but takes no part in the signature.

The server's checks, in order, each throwing before the route ever runs
(`verifyClientRequest`):

| step | failure |
|---|---|
| the 5 headers are present and shaped right (nonce/signature decode, actor is a 17-20-digit id) | `401 bad_signature` |
| the client id is known | `401 unknown_client` |
| `clients.status != "revoked"` | `401 client_revoked` |
| `clients.status != "suspended"` (an admin can reactivate) | `403 client_suspended` |
| `\|now − timestamp\| <= 300s` | `401 stale_timestamp` (`skew` in the body) |
| the Ed25519 signature verifies under the registered key | `401 bad_signature` |
| `read-only` cap ⇒ the method is `GET` or `HEAD` (checked before the nonce is spent, so a refused request writes nothing) | `403 client_read_only` |
| the nonce has never been used by this client (a D1 INSERT's own primary key; used nonces are kept at least 15 minutes, pruned nightly) | `401 replay` |
| `act-as-owner-only` ⇒ `X-Akl-Actor == owner_user_id` | `403 actor_not_allowed` |

(every `401` above, and the `403 client_suspended`, also carries `WWW-Authenticate: Bearer`.)

**Optional `X-Akl-Actor-Name`** (unsigned, takes no part in the signature): the actor's current Discord username, `^[a-z0-9_.]{2,32}$`. Read only after every check passed and only for an `act-as-user` client: a name that differs from the stored one (ASCII case ignored) on a row an admin has not named replaces it (`name_source` `user`, as a sign-in does) and a new author is created with it instead of the id. Absent, malformed, or sent by any other client: ignored, never an error. Costs no extra statement when the name is unchanged.

After the checks, the actor's `authors` row is created on first sight (never by a `read-only` client). Its `last_seen_at` (visible only in the dump) is refreshed at most once an hour: requests inside the hour after the stored value write no `authors` row.

**Interop is a frozen vector file**: `tests/vectors/client-signing.json`
holds thirteen `(key, request, expected signing_string, expected signature)`
tuples every signer — the Worker's own verifier, the bot's TS client, a
brand-new one you write — must reproduce byte for byte. One real vector
(the key's seed is also in the file, so you can sign it yourself and diff):

```json
{
  "name": "patch-layouts-body",
  "client_id": "01ARZ3NDEKTSV4RRFFQ69G5FAV",
  "method": "PATCH", "path": "/v1/layouts/01ARZ3NDEKTSV4RRFFQ69G5FAV",
  "timestamp": "1788000000", "nonce": "_F5pXcvw_2-49CoZJqwsXA",
  "actor": "184412255822020608",
  "body": "{\"name\":\"renamed-layout\"}",
  "signing_string": "akl-v1\nPATCH\n/v1/layouts/01ARZ3NDEKTSV4RRFFQ69G5FAV\n1788000000\n_F5pXcvw_2-49CoZJqwsXA\n184412255822020608\ngVabpvsqzaXjDjtgiOJN6e_Cmqg5auvNNCqC1_e6_bA",
  "signature_b64url": "nVoDtwRiMmNZCOHOJQ3P-CmgMOTUC1Euqjr71hpFC7aRcCmiUdJOhNbGDVQVUtkK2cGumNO40NViVsWpElcHDw"
}
```

The vector's own seed key is `tests/vectors/client-signing.json`'s
`keys[0]`: `seed_hex` (raw Ed25519 private seed) and `pkcs8_b64url` (the same
key, PKCS8-wrapped — what Web Crypto's `crypto.subtle.importKey('pkcs8', …)`
takes). `saltorbit/aklgg`'s `bot/src/client/sign.ts` and
`bot/src/client/http.ts` are a real, tested implementation of this whole
recipe worth reading end to end — a Web-Crypto-only signer (Node, a
Worker, or a browser, unchanged) that:

1. builds `signingString(method, pathWithQuery, timestamp, nonce, actor,
   bodyHashB64url)` exactly as above;
2. sends it plus `X-Client-Version` (`clientVersionFor(cfg)`, keyed on the
   bot's own build id) on every request, never `Authorization` (the two
   lanes are mutually exclusive — sending both is `400 bad_request`);
3. sends `If-Match` whenever the caller supplies one, quoted exactly;
4. on a request timeout, returns a synthetic `{status: 0, error: "timeout"}`
   rather than throwing, so a caller's generic error-body handling covers it
   for free (`saltorbit/aklgg`'s `bot/src/client/http.ts`'s own header
   comment has the full reasoning, including the operator-alerting hooks
   around it — not part of the protocol itself, but a good model for a
   production client).

### 2.2 User lane: Discord OAuth

Register your own Discord application, request the `identify` scope, and
hold the resulting access token server-side. No registration with `akl-db`
itself is needed — any Discord access token with `identify` works the
moment you send it:

```bash
curl -s -H 'Authorization: Bearer <discord access token>' \
  https://api.akldb.org/v1/me
# {"user_id":"800000000000000001","name":"conformance-owner","via":"discord","admin":false,"banned":false}
```

No header, or a token Discord rejects:

```json
// no Authorization header
{"error":"unauthorized","message":"authentication required"}
// Discord itself says the token is invalid/expired
{"error":"token_invalid","message":"the bearer token is invalid or expired"}
```

`GET /v1/me` is the cheapest way to prove your whole auth chain works before
writing anything.

### 2.3 Becoming a trusted client

The client lane (§2.1) is for a program that already trusts its own source
of Discord identities — a bot reading `message.author.id`, an importer, any
automation — and needs to write to akldb *as that user* without ever
holding that user's own Discord token. It buys you two things a bearer
token cannot: acting for a user (or, with `act-as-user`, any user) who
never signed in to your app at all, and long-polling on `GET
/v1/changes?wait=` (§4) instead of polling on a timer.

**Registration is manual — there is no self-service sign-up** (§2.1 has the
full mechanics). To become a trusted client, reach an akldb admin with:

- an Ed25519 public key (raw 32 bytes, base64url) — the private key never
  leaves your host, ever;
- your client's name;
- your Discord application id, if you have one (`discord_app_id`, optional
  — lets an admin cross-reference your bot in Discord's own developer
  portal; it plays no part in verifying any request);
- the Discord user id of whoever maintains this client (`owner_user_id` —
  see §2.1 for what this constrains under `act-as-owner-only`);
- which scope cap you need: `act-as-user` for a real multi-user bot, or
  `act-as-owner-only` for a personal script that only ever acts for
  yourself. Long-polling comes with any registration.

[contact: ask an akldb admin — channel TBD]

The admin runs `POST /v1/admin/clients` (§2.1) and hands back your client
id (`X-Akl-Client` on every signed request from then on). Before calling
the live service, build your signer against
`tests/vectors/client-signing.json` (§2.1) and confirm it reproduces
every vector byte for byte — that file, not this guide's prose, is the
interop contract.

## 3. Read (no auth, ever)

```bash
GET /v1/meta
GET /v1/layouts?owner=&format=<REQUIRED>&has_magic=&has_alts=&has_combos=&since=<iso>&liked_by=&sort=&limit=&cursor=
GET /v1/layouts?full=1&format=<REQUIRED>          # every live record, streamed
GET /v1/layouts/{ref}?format=<REQUIRED>            # {ref} = id (ULID) or name, case-insensitive
GET /v1/layouts/{ref}/likes
GET /v1/layouts/{ref}/history?format=<optional filter>
GET /v1/layouts/{ref}/rev/{n}?format=<REQUIRED>
GET /v1/authors
GET /v1/authors/{user_id}
GET /v1/formats
GET /v1/formats/{name}/{N}/schema.json
```
`GET /v1/formats` and the schema routes carry no `ETag`/`304`: the registry changes only when akldb is deployed, not with the event log, so there is no head to key one on (the polled routes above do carry them).

**From a web page, call these directly** (LDB-CORS1): every GET/HEAD
answer carries `Access-Control-Allow-Origin: *` (and exposes `ETag`,
`Retry-After`, `X-AKLDB-API`, `CF-Ray`, `X-Request-ID`, `Server-Timing`), so a browser `fetch()` needs no
proxy, and `Cross-Origin-Resource-Policy: cross-origin`, so a page with
`Cross-Origin-Embedder-Policy: require-corp` may read it too (LDB-CORS3).
Send it plain: the only preflight akldb grants is a GET/HEAD asking for
the revalidation headers `If-None-Match`, `Cache-Control` or `Pragma`, or `X-Request-ID` (LDB-CORS4);
anything else that needs one (`Authorization`, a write) is refused
(LDB-CORS2). For a conditional read,
let the browser cache revalidate for you: `fetch(url, { cache: 'no-cache' })`
sends the stored `ETag` back and turns a `304` into the stored body.
Signed-in reads and writes stay server-side (§2.2).

**Request ids** (LDB-API4): every response carries `X-Request-ID` and
`Server-Timing: akldb;dur=<ms>` (the app's own time). Send your own
`X-Request-ID` (8–64 of `A-Z a-z 0-9 . _ : -`) and akldb echoes it; an absent
or invalid one is replaced by a minted id, never refused. Quote the id when
you report a problem. A page can read both headers and, thanks to
`Timing-Allow-Origin: *`, the `serverTiming` entry of Resource Timing.

**A layout can hold several formats at once** (`spark/1` today; a future
`lw/1` for layouts.wiki, §7's own worked example). `formats` on every
layout response lists every format it actually has stored — id, rev,
timestamps, `has_magic`, `has_alts`, `has_combos`, `source` — but returns no `payload` there; to read
a payload you name exactly which format with `?format=<format id>`. **This
is required everywhere a payload is returned — there is no default**
(`400 format_required` without one; `/history` is the one deliberate
exception, an optional filter, absent meaning "every event"). Two formats
are registered today:

- **`spark/1`** — the one *stored* shape: cmini's ordered `keys` list and
  an authoring shape for magic rules that keeps intent
  (`magic_keys`/`chiral_keys`/`adaptive_swaps`), not flattened rows, plus
  two additive optional fields, `alts` (per-ngram alternate fingerings)
  and `combos` (two-key chords), both absent when empty
  (design/alts/07-format.md), and `shift` (one-shot shift keys and pair
  overrides, API 1.41; docs/decisions/22-spark-spec.md §5c). A key may type two
  characters (`output` instead of `char`, API 1.47). No board word (decision `26-no-board.md`):
  which board a layout is drawn or analysed on is the reader's own choice,
  never the record's.
- **`mana2/1`** — an **output-only, derived** shape: a mana2 `.jsonc`
  layout object (`layout.fingers`/`thumbs` row strings, a `board` that is
  always the ANSI row stagger, flat `magic.rules[]`). Never stored — derived from whichever ONE stored
  format is registered to reach it (`spark/1` today; §7's "For format
  authors" has the mechanics) on every read that asks for it explicitly.
  Never written (`400 format_not_writable`, §5). A stored layout it cannot
  write (a column past 1023, key rows spanning more than five, a key that is
  not one token) answers `409 held` when asked for as `mana2/1`.

Real detail response (`tests/conformance/layouts-detail/200.json`,
trimmed, `?format=spark/1`):

```json
{
  "id": "01ARZ3NDEKTSV4RRFFQ69G5FAV", "name": "io",
  "owner": "761732338744557568", "layout_rev": 1,
  "created_at": "2022-12-07T23:24:35Z", "modified_at": "2022-12-07T23:24:35Z",
  "author_modified_at": null,
  "deleted": false, "like_count": 15, "link": null,
  "upstream": { "source": "cmini", "id": "io", "state": "following" },
  "formats": {
    "spark/1": { "rev": 1, "created_at": "2022-12-07T23:24:35Z",
                 "modified_at": "2022-12-07T23:24:35Z", "has_magic": false,
                 "source": { "client": "system:cmini-import", "version": null } }
  },
  "format": "spark/1",
  "payload": { "keys": [ { "char": "a", "row": 1, "col": 6, "finger": "RI" }, "…" ] },
  "likes": ["184412255822020608", "…"]
}
```

`layout_rev` moves on a layout-level write (rename, transfer, delete,
restore); each entry under `formats` moves on a write to THAT format only
(§5's `If-Match` scopes on exactly this split). There is no single top-level
`rev` any more — a layout can have several independently-versioned formats.

`author_modified_at` (API 1.42) is the last time a **person** changed the layout
itself: created it, renamed it, or saved a format whose payload differs from the
stored one (any change to keys, fingers, fingermap, board, magic, alts or
combos; re-sending an identical payload is not a change). It never moves for a
`system:*` actor (magic seed, thumb relabel, bulk revert, import), nor for a
delete, restore, transfer, like, link, comment or WPM record. It is `null`
until a person's write sets it, and nothing is backfilled: show
`author_modified_at` when it is set, and otherwise fall back to
`max(record modified_at, format modified_at)`. `modified_at` keeps its meaning.

**Asking for `mana2/1`** derives it on the fly (never writes, never caches)
and names its source:

```json
{ "…layout fields…", "formats": { "spark/1": { "…": "…" } },
  "format": "mana2/1", "derived_from": "spark/1",
  "payload": { "layout": { "fingers": ["…"], "…": "…" } } }
```

`derived_from` is present only when the format you asked for isn't one the
layout actually stores. **A layout that doesn't have (and can't derive) the
format you asked for** is `404 format_absent` — not `held`; `held` is a
narrower, same-lineage case (a format that lineage COULD show but this
particular record's content is too new for, §8):

```json
404 { "error": "format_absent", "format": "lw/1",
      "message": "this layout has no 'lw/1' format" }
409 { "error": "held", "held": true, "message": "record cannot be translated to 'spark/1'",
      "format": "spark/1", "see": "spark/2" }
```

`?full=1&format=<format>` streams every live record; a held one there
carries `held: true` and its record fields, no `payload`, instead of
erroring the whole response. `GET /v1/formats` is the registry itself,
machine-readable (`tests/conformance/formats-list/200.json`, trimmed):

```json
[
  { "id": "spark/1", "owner": "DB (+ akl.gg)", "role": "stored",
    "lineage": "spark", "major": 1, "latest": true,
    "aliases": [], "can_translate_to": ["mana2/1"] },
  { "id": "mana2/1", "owner": "…", "role": "output",
    "lineage": "mana2", "major": 1, "latest": true,
    "aliases": [], "can_translate_to": [] }
]
```

`role` tells you whether a write may store this format (`"stored"`) or only
ever appears on read (`"output"`, §5). `lineage`/`major`/`latest` are what a
client checks to detect a new major without parsing the id string itself
(§8). `aliases` names every alias whose target is this format — always
`[]` today, no format currently has one. `can_translate_to` is the full reachable set — for an
output format this is always exactly the empty set (nothing translates OUT
of a derived format); **each output format is itself reachable from exactly
one stored lineage** (`spark/1` -> `mana2/1` today) — a second stored
lineage wanting to reach the same output format needs a way to name which
one you mean, not designed yet, so it can't happen silently. `GET
/v1/formats/{name}/{N}/schema.json` serves the literal JSON Schema (draft
2020-12) a payload must satisfy — validate client-side against it before
ever sending a write, the same schema the server itself runs
(`scripts/validate-akl1-payload.mjs` is a Node CLI shim over the exact
same `validate()`, against `spark/1`'s current schema).

**`format` in a response always equals exactly what you asked for**: the
layout's own stored data if it has that format, `derived_from` naming the
real source if it doesn't and the format is derivable, or `404
format_absent` if neither — there is no relabeling. **Every client reads
and writes `spark/1` by name, explicitly, every time.**

**`history` and `rev/{n}` carry `source` too** — per-event provenance, not
just per-record (`tests/conformance/layouts-history/200.json`, trimmed).
`format` on an event names which scope it touched: `null` for a
layout-level event (`rev` is then that write's `layout_rev`), or a format
id for a format-scope event (`rev` is then that format's own rev):

```json
[ { "seq": 307, "format": "spark/1", "rev": 1, "at": "2026-06-01T00:00:00.000Z",
    "actor": "system:cmini-import", "via": "import:cmini", "kind": "imported",
    "admin": false, "source": { "client": "system:cmini-import", "version": null } },
  { "seq": 308, "format": null, "rev": null, "kind": "liked", "…": "…" } ]
```

## 4. Stay current

**The change feed is ground truth** — a poll or a dump are shortcuts around
it, never a second source of truth.

```
GET /v1/changes?since=<seq>&limit=<≤1000>&kinds=created,updated,…&layout=&actor=
→ { next: <seq>, items: [event…] }
```

`since` is exclusive (`since=0` = everything); pass `next` back as your next
`since`. Real page (`tests/conformance/changes/200.json`, trimmed):

```json
{ "next": 3, "items": [
  { "seq": 1, "at": "2026-06-01T00:00:00.000Z", "kind": "imported",
    "layout_id": "01ARZ3NDEKTSV4RRFFQ69G5FAV", "name": "00------higgs",
    "owner": "621924065581465611", "format": null, "rev": 1,
    "actor": "system:cmini-import", "via": "import:cmini", "admin": false,
    "detail": { "source": "cmini", "upstream_id": "00------higgs" },
    "before": null,
    "after": { "scope": "layout", "id": "01ARZ3NDEKTSV4RRFFQ69G5FAV",
               "name": "00------higgs", "layout_rev": 1,
               "upstream": { "id": "00------higgs", "source": "cmini", "state": "following" },
               "source": { "client": "system:cmini-import", "version": null }, "…": "…" },
    "source": { "client": "system:cmini-import", "version": null } },
  { "seq": 2, "at": "2026-06-01T00:00:00.000Z", "kind": "imported",
    "layout_id": "01ARZ3NDEKTSV4RRFFQ69G5FAV", "name": "00------higgs",
    "owner": "621924065581465611", "format": "spark/1", "rev": 1,
    "actor": "system:cmini-import", "via": "import:cmini", "admin": false,
    "before": null,
    "after": { "scope": "format", "layout_id": "01ARZ3NDEKTSV4RRFFQ69G5FAV",
               "lineage": "spark", "format": "spark/1", "rev": 1, "has_magic": false,
               "source": { "client": "system:cmini-import", "version": null }, "…": "…" },
    "source": { "client": "system:cmini-import", "version": null } } ] }
```

**Folding events**: `format` on a rev-bumping event says which scope it
touched — `null` is layout-level (bumps `layout_rev`; `after` is
`{scope: "layout", …}` — name/owner/deletion/`upstream`, no payload), a
format id is that format's own scope (bumps that format's `rev`; `after` is
`{scope: "format", …}` — that ONE format's rev/timestamps/`has_magic`/
payload-implying fields, never another format's). A new layout always appends TWO events in the same batch, one per scope —
`created` (layout) + `format_added` (format) for a client's `POST
/v1/layouts`, or `imported` on both scopes for one the cmini import
created (the import is switched off today) — apply both to build the full
local copy of a brand-new layout. Read the payload for a given rev via
`/rev/{n}?format=<that format>` if you keep payloads, or just re-`GET` the
record with `?format=` — `after` alone is enough to know *that* something
changed and on which scope. `liked`/`unliked` move only `like_count` by ±1
(layout-scope, no rev bump) -- `like_count` is never part of any event's
own `after` either (a writer's own read of it can go stale; keep your own
running tally from `liked`/`unliked` events alone if you mirror it, the
same way `foldLayout` does server-side); `link_approved`/`link_cleared`
(no rev bump) set the record's `link` to their `after.link`; everything
else (`upstream_changed`, `import_conflict`, `import_error`,
`import_relabel`, `link_submitted`/`link_rejected`,
`wpm_submitted`/`wpm_approved`/`wpm_rejected`,
`comment_submitted`/`comment_approved`/`comment_rejected`/`comment_removed`/`comment_deleted`, `admin.*`) is
informational and changes nothing in your local copy.

**Long-poll**: `GET /v1/changes?since=<seq>&wait=<seconds>` — when `wait` is present, the
Worker holds the request open, checking the event head about once a
second, and answers with the normal `/v1/changes` page as soon as `since`
is exceeded or `wait` elapses (whichever first; `wait` is clamped to 25s).
`wait` is honoured for any request signed on the client lane (§2 above) —
every registered client, no extra cap; any
other caller naming `wait` gets the immediate, unheld answer, plus a
response header `X-Wait-Ignored: unauthorized` (never an error). A held
request still counts against your client's normal rate limit (§4). Poll
`since=` without `wait` (the default, unauthenticated behavior) for the
same immediate, `Cache-Control`-able page every other client gets.

**The nightly dump** (`GET /v1/dump/latest.json`, written 03:00 UTC) is the
full state — every table (including `layout_formats`, one row per format a
layout stores), the **whole** event log, not a tail:

```json
{ "date": "2026-06-01", "key": "dump-2026-06-01.json.gz",
  "url": "/v1/dump/dump-2026-06-01.json.gz", "sha256": "…",
  "bytes": 1240439, "layout_count": 4176, "seq": 6213 }
```

`seq` is a **floor, never a ceiling**: the dump reads `meta` (and its
`seq`) strictly before any table, so every table may carry a write or two
past that `seq` but never one *behind* it — booting from the dump then
draining `/v1/changes?since=<seq>` always reaches exactly the live state,
with no gap.

**`upstream` is historical — do not build on it.** Every record carries a
top-level `upstream: {source: "cmini", id, state: "following" | "forked"} |
null` field, folded from the (now-deleted) cmini importer's events. It used
to answer one question — "does the importer still own this record's
keys" — for records the importer created. The importer itself is gone for
good (2026-09-26; its upstream, `https://clemenpine.com/layoutapi/v3`, had
already been permanently dead since 2026-09-15, `GET /v1/meta`'s
`health.import.disabled: true`), so no write anywhere sets a fresh
`upstream.state: "following"` any more — the field simply stays frozen at
whatever value each record last held. There is no general
layout-from-layout fork concept here, no re-follow, and nothing but the
admin magic seed (`POST /v1/admin/magic-seed`, which answers `409
magic_edited` rather than un-fork a record a person forked) reads it for
any decision today. **Follow state is layout-level**: historically, a
write to the layout itself, or to lineage `spark` specifically, forked it
(user write) or kept it following (import write); a write to any OTHER
format (`lw/1`, say) never touched `upstream` at all; an admin magic seed
(`system:magic-seed`) still sets it back to `following` on a record with
no magic and no fork. The field is NOT removed from `/v1` — a removal
would be a `/v2` change (§1.4) — it simply stays on the wire forever as
historical data, meaning nothing new from here on, which is why a client
should not key behaviour on `upstream.state`. Fold it into your local copy
if you like (it costs nothing extra — it's already on every record and
event), but don't gate a feature on it.

**Fold-after-dump**: load the dump, then `GET /v1/changes?since=<dump's
seq>` to catch up — never re-fetch the whole corpus over the API once you
have a dump.

## 5. Write

```
POST   /v1/layouts                  { name, format, payload }                      → 201
PUT    /v1/layouts/{ref}            { format, payload }        If-Match (replace)   → 200
                                                                 If-None-Match: * (add) → 200
PATCH  /v1/layouts/{ref}            { name } If-Match: "layout:<n>"                 → 200
                                     { format, fingermap?/magic? } If-Match: "<lineage>:<n>" → 200
DELETE /v1/layouts/{ref}                                    If-Match: "layout:<n>" → 200 (tombstone)
POST   /v1/layouts/{ref}/transfer   { to }                  If-Match: "layout:<n>" or * → 200
POST   /v1/layouts/{ref}/restore    { name? }  (owner or admin, no time limit)      → 200
PUT / DELETE /v1/layouts/{ref}/like                                                 → 200 { like_count }
PUT    /v1/layouts/{ref}/link       { url }  (owner or admin)   → 202 (queued, admins too)
DELETE /v1/layouts/{ref}/link       (owner or admin)                                → 200
POST   /v1/wpm                      { layout, wpm, proof }                          → 202 (queued, admins too)
PUT    /v1/layouts/{ref}/comment    { body }                                        → 202 (queued, admins too)
DELETE /v1/layouts/{ref}/comment                                                    → 204
```

**Every write carries `X-Client-Version`** (§1.3) — not required by the
schema, but every example below sends one, and you should too.

**Two independent scopes per layout** (§3): a **layout-scope** write
(rename, transfer, delete, restore) touches name/owner/deletion and nothing
else; a **format-scope** write (`PUT`, or a `PATCH` naming `format`) touches
exactly ONE format's payload/rev/`has_magic` and nothing else — including no
OTHER format the layout has, and no layout-level field, except that a
`spark/1` write by anyone but the import marks an imported layout's
`upstream.state` as `forked` (`src/core/write.ts`, `src/core/upstream.ts`).
Each scope has its own `If-Match` token (§below) and its own rev; a create
is the one write that touches both scopes at once, in a single request.

**`spark/1` payloads.** `payload.keys` is a required, ordered array of
`{char?, output?, row, col, finger}` entries — `char` is optional (absent means a
free position that still needs a finger), and `output` (API 1.47) stands in its
place on a key that types two characters with one press
(`{"output":"th","row":1,"col":4,"finger":"LI"}`): exactly two code points, never
beside `char`, no two keys with the same one; the same character may appear on
more than one entry (a mirrored key). `finger` is one of `LP LR LM LI RI RM
RR RP LT RT`. There is no `board` field at all (a payload carrying one is
refused): a record never says what board it is drawn on. `magic` is optional
and carries **intent** (`magic_keys`/`chiral_keys`/`adaptive_swaps`, plus a
raw `rules[]` escape hatch) — never the flattened rows an analyzer reads
(that's what `?format=mana2/1` is for, §3/§7). A magic key's `default`
(and a chiral key's `same`/`opposite`) is a kind-tagged sentinel, never a
bare string: `{"kind":"repeat"}` repeats the preceding character, or
`{"kind":"char","char":"e"}` emits a literal one. The schema itself:
`GET /v1/formats/spark/1/schema.json`.

```json spark-payload
{ "keys": [ { "char": "a", "row": 0, "col": 0, "finger": "LP" },
            { "char": "@", "row": 0, "col": 1, "finger": "LR" },
            { "row": 0, "col": 2, "finger": "LM" } ],
  "magic": { "magic_keys": [ { "key": "@", "default": { "kind": "repeat" } } ] } }
```

`a` and `@` are ordinary keys; the third entry has no `char`, so it is a
free position; `@`'s magic default repeats whichever character preceded it.

**Creating** — one request, two events (layout + format, §4), one response
carrying both (real fixture,
`tests/conformance/layouts-write/post-201.json`, shape updated for
several-formats-per-layout):

```bash
curl -sX POST …/v1/layouts -H 'X-Client-Version: my-bot/1.0' <signed-or-bearer> -d '
{"name":"my-layout","format":"spark/1","payload":{"keys":[]}}'
# 201 {"id":"01ARZ3ND…","name":"my-layout","owner":"800000000000000001","layout_rev":1,
#      "created_at":"…","modified_at":"…","deleted":false,"like_count":0,"link":null,"upstream":null,
#      "formats":{"spark/1":{"rev":1,"created_at":"…","modified_at":"…","has_magic":false,
#                             "source":{"client":"discord-app:app-default","version":null}}},
#      "format":"spark/1","payload":{"keys":[]}}
```

**Scoped `If-Match` and `409 stale`.** Every write against an *existing*
record's SPECIFIC scope — `PUT`/format-`PATCH`/`DELETE`/`transfer`/name-`PATCH`
— **must** carry `If-Match` naming that scope's own token: `"layout:<n>"`
for a layout-scope write, `"<lineage>:<rev>"` (e.g. `"spark:7"`) for a
format-scope write — or `If-Match: *` (overwrite on purpose, stated
explicitly, any scope). A bare unscoped number, or the WRONG scope's token,
is `400 bad_request` — checked before any read. Absent entirely →
`400 if_match_required`. A same-scope mismatch is `409 stale` (except
`transfer`, whose `If-Match` is presence-only: it must be present and name
the `layout` scope, but its rev is not compared) with the
**winning** record already in the body, naming which scope raced — no
second request needed, just re-apply your change to it and resend with its
current rev:

```json
409 { "error": "stale", "scope": "spark", "message": "'spark' is at rev 2, not the version you edited",
      "rev": 2,
      "record": { "id": "01ARZ3ND…", "layout_rev": 1,
                   "formats": { "spark/1": { "rev": 2, "…": "…" } }, "…": "…" },
      "last_write": { "seq": 439, "at": "…", "actor": "800000000000000001",
                       "via": "discord", "kind": "updated", "admin": false } }
```

A write to one scope never races a write to the OTHER scope of the same
layout — both land (`LDB-P20`).

**`PUT` also ADDS a format the layout doesn't have yet**: send
`If-None-Match: *` instead of `If-Match` to add lineage `body.format` names,
refused `409 format_exists` if the layout already has that lineage. With
`If-Match` instead, `PUT` REPLACES that format's own payload wholesale
(same scoped-token rules as any other format-scope write); `404
format_absent` if the layout doesn't have that lineage yet (use
`If-None-Match: *` instead to add it).

```json
409 { "error": "format_exists", "format": "spark/1",
      "message": "this layout already has a 'spark/1' format" }
```

**`PATCH` is either `{name}` (layout scope) or `{format, …edits}` (that
format's scope) — never both at once**, one event, one or more edits
applied in the order `fingermap, magic, alts, combos, shift` (`alts`/`combos`
replace the whole array and `shift` the whole object, same as `magic`, design/alts/07-format.md):

```bash
curl -sX PATCH …/v1/layouts/01ARZ3ND… -H 'If-Match: "spark:1"' <signed> \
  -d '{"format":"spark/1","fingermap":{"a":"RP"}}'
# 200 {"…","format":"spark/1","payload":{"keys":[{"char":"a","row":0,"col":0,"finger":"RP"}]}}
```

A `{name}` body writes a `renamed` event (layout scope, `If-Match:
"layout:<n>"`), then, when a deleted layout last held that name, one `liked`
event (`via: "name_inherited"`) per like it carries over, as a create does; a `{format, fingermap}` body a `fingermap` event; anything
else naming `format` (including several edits at once) an `updated` event
with `detail.fields` naming which keys changed. **Any mix of a rename with
a format edit (`{name, fingermap}`, `{name, magic}`, `{name, alts}`,
`{name, combos}`, `{name, shift}`, with or without `format`) in one body is `400
mixed_patch`** — they're different scopes
with different `If-Match` tokens, so one request can never mean both (a
`{name, format}` body with no edit key is just a rename, `format` ignored):

```json
400 { "error": "mixed_patch", "message": "a PATCH may change the layout's name, or one format's payload, never both at once" }
```

An edit key (`fingermap`/`magic`/`alts`/`combos`/`shift`) with no `format` named is
`400 format_required`; a body with neither `name` nor any edit key at all
is `400 bad_request`.

**`format_behind`** (only matters once a format grows a second major, §8):
a `PUT` naming an older major of that lineage's own is refused with `409
format_behind` when the format, as currently stored, could never have been
read whole in that older major — the same fact a `GET
?format=<older-major>` would answer `held` for. The body shape is the same
as `held` (`format_behind` is `held` from the *writer's* side):

```json
409 { "error": "format_behind", "held": true, "format": "spark/1", "see": "spark/2", "rev": 7,
      "message": "this record uses spark/2 features that spark/1 cannot show; write it as spark/2, or PATCH the field you mean to change" }
```

With only `spark/1` registered today this cannot fire — it is documented
here for the day it can (§8).

**`format_not_writable`** — a write naming a registered format whose
`role` is `"output"` (`mana2/1` today: produced on read only, never
stored):

```json
400 { "error": "format_not_writable", "format": "mana2/1",
      "message": "format 'mana2/1' cannot be written (it is produced on read only)" }
```

**Restore** — `POST /v1/layouts/{ref}/restore`, owner or admin, no time
limit (tombstones are never pruned), layout-scope only (every format the
layout had is simply untouched — restore/delete never touch
`layout_formats` at all). The body is optional: absent, `{}`, or `{name}`;
anything else is `400 bad_request`. Without `name`, restoring under the
tombstone's own (possibly reclaimed) name is `409 name_taken` with `holder`
exactly as any other name clash; with a *different* `name`, the new name
goes through the same `check_name` rules as a fresh `POST`.

```bash
curl -sX POST …/v1/layouts/01ARZ3ND…/restore <signed>       # no body
curl -sX POST …/v1/layouts/01ARZ3ND…/restore <signed> -d '{"name":"my-layout-v2"}'
```

Real success (`tests/conformance/layouts-write/restore-200.json`,
trimmed): `200 {"…","deleted":false,"layout_rev":3}`.

**Likes** — need no `If-Match` (they never bump `layout_rev`/`modified_at`/a
format's own `rev`/`modified_at`, and never fail or are failed by an edit to
the same layout). A repeat like, or an unlike with nothing to undo, is no
longer a silent no-op: it fails loudly and changes nothing, so a client
always knows whether its own request was the one that changed the count:

```bash
curl -sX PUT …/v1/layouts/01ARZ3ND…/like <signed>      # 200 {"like_count":1}
curl -sX PUT …/v1/layouts/01ARZ3ND…/like <signed>      # 409 already_liked (unchanged)
curl -sX DELETE …/v1/layouts/01ARZ3ND…/like <signed>    # 200 {"like_count":0}
curl -sX DELETE …/v1/layouts/01ARZ3ND…/like <signed>    # 409 not_liked (unchanged)
```

## 6. Limits and errors

**Rate limits**: 1000 writes / 10 minutes per actor, counted per attempt
whether or not the write is accepted; on the client lane, an additional 5000
/ 10 minutes per client id (a bound on top of the per-actor one, not a
replacement for it — a busy multi-user bot legitimately needs it wider than
one person's own budget). `429 rate_limited` carries `Retry-After` (seconds)
and `scope` (`"actor"` or `"client"`, naming which counter tripped).

**Planned write freezes**: during a planned switch of the service's storage,
every write (and the Discord interaction POST) is answered `503 read_only` with
`Retry-After: 30` (seconds) and `{error: "read_only", message, retry_after}`; the
write was not applied, and reads keep working. Treat `503 read_only` as
retryable: wait `Retry-After` and send the same write again (an idempotent retry
is safe). It is dormant until an operator sets the flag, and lasts minutes at most.

**The full error table**, generated from `src/core/errors.ts`'s own
`ApiError` factories exactly as `INTEGRATION.md`'s own appendix is
(`scripts/gen-error-table.mjs`; `tests/tools/docs-site.test.ts`'s
`LDB-G10` fails the build if this table drifts from that source, so treat
it as generated, not hand-edited):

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

**Three more codes exist in the *format* layer**, not in the table above
because they come from a format module's own `validate()`, not one of
`errors.ts`'s factories — all always `400`:

- `invalid_payload` — the format's `validate()` refused the payload, with a
  JSON-pointer `path` naming exactly where
  (`tests/conformance/layouts-write/patch-400-invalid_payload.json`):
  `{"error":"invalid_payload","message":"fingermap names a char not in this layout's keys: \"z\"","path":"/keys"}`.
- `magic_collision` — two lowered magic rows fire on the same trigger; `from`
  names both sources, `hint` (when one side is a scaffold row) suggests the
  `except` fix.
- `magic_needs_unique_key` — a character magic names (a magic or chiral
  key, a rule's `after`, an `except` entry, an adaptive-swap member) sits
  on more than one position, or a both-hands duplicate isn't covered for a
  chiral key; `path` is `/keys`.

Every route × status pair above has a frozen conformance fixture under
`tests/conformance/` — read the one for your exact case for a byte-exact
body shape.

## 7. For format authors

`spark/1` is not the only shape this service can ever hold — a new format,
or a new major of `spark/1` itself, is a normal (reviewed) addition, not a
rewrite. The contract every registered `FormatModule` satisfies
(`formats/registry.ts`):

### Every stored format exports

- `id`: the format's own id, `"<name>/<major>"` (e.g. `"spark/1"`).
- `owner`: a plain string — who reviews changes here (shown at `GET
  /v1/formats`).
- `description`: a plain string, shown at `GET /v1/formats` too.
- `schema`: the JSON Schema (draft 2020-12) object served at `GET
  /v1/formats/{name}/{N}/schema.json`.
- `role`: `"stored"` (a write may store this format) or `"output"`
  (produced on read only; a write naming it is `400 format_not_writable`).
- `validate(p)`: pure, never throws — `{ok: true}` or `{ok: false, error}`.
- `to`: `Record<string, (p) => Payload | Held>` — cross-lineage
  translations reachable *from* this format (e.g. `spark/1`'s own
  `to["mana2/1"]`); the registry's `translate()`/`path()` dispatch through
  this map plus the chain (below).
- `from`: `Record<string, (p) => Payload>` — declared for symmetry with `to`
  and checked by `chainViolations` (neither map may name the module's own
  lineage), but not itself dispatched by the registry's read path today —
  translation only ever runs *into* a format via that format's own `to`,
  never out of one via `from`.
- `hasMagic(p)`: pure, `boolean`.

`edits` (PATCH helpers: `setFingermap?`, `setMagic?`) is the
one contract member that is optional at major 1 (unused there — spark/1's
own `edits` is exported anyway, but a stub major-1 module may omit it,
`tests/formats/stub-lineage.ts`'s `T1`) and required from major 2 onward,
alongside `up`/`down` — the three below.

### Additionally, for a major > 1 of an existing lineage

- `up(p)`: `<lineage>/<N-1> -> <lineage>/<N>`. Never held — a stored
  record's payload always fits its lineage's later majors, by construction.
- `down(p)`: `<lineage>/<N> -> <lineage>/<N-1> | Held`. **Down is held or
  lossless** — held whenever *anything* would be lost going down a major,
  never a silent, documented-lossy projection the way a *cross-lineage*
  translation (`to`/`from`) may be. The round-trip properties a chain must
  satisfy: `down(p)` is held or `up(down(p)) === p` (down is honest); for a
  fixture `q` at `N-1`, `up(q)` never holds, always validates at `N`, and
  `down(up(q)) === q` (up is injective).
- `edits`: required, not optional, once major > 1 (the PATCH pipeline needs
  somewhere to apply a `magic`/`fingermap` edit against the stored
  major).

`chainViolations(mod)` (`formats/registry.ts`) is the one runtime check
of all of this: for `major(mod.id) > 1`, the previous major of the same
lineage must already be registered and `up`/`down`/`edits` must all be
present; `to`/`from` may never name the module's own lineage, at any major.
`tests/formats/chain.test.ts` proves both directions — every real
registered module (`spark/1`, `mana2/1`, each major 1 today) has zero
violations, **and** a deliberately-broken stub lineage
(`tests/formats/stub-lineage.ts`'s `t/1 -> t/2 -> t/3`, missing `up`,
missing `down`, missing `edits`, a lineage gap, a self-lineage edge) is
caught by name for each broken piece — the same fixtures this guide's own
`LDB-G10` test reads to keep this checklist honest (§9's own note).

### Adding a new format

A registered format is one directory:

```
formats/<name>/<major>/
  schema.json      JSON Schema for the payload (draft 2020-12)
  index.ts         exports the FormatModule contract above
  fixtures/        frozen: NNN-<name>.json (+ .lowered.json goldens, + .<to-format>.json per declared translation)
  OWNERS           GitHub handles who review changes here
  README.md        what this format is for, what it cannot express
```

Wiring: add the module to the `REGISTRY` array in `formats/registry.ts`
— that one array is the whole registration; `GET /v1/formats`, the write
path's `resolveFormat`, and the package's `exports` map
(`tests/tools/package.test.ts`, `LDB-G7`) all derive from it, so nothing
else needs to learn the new id by name. Tests that must pass before it
merges: every fixture validates and round-trips through its own
`.lowered.json` golden (`LDB-F1`/`F2`); every declared translation
reproduces its frozen `.<to>.json` golden (`LDB-F7`); once a major is
listed in `FROZEN` (`tests/formats/frozen.test.ts`, `LDB-F6`) its schema
and fixtures can no longer change — that list is empty today, so `spark/1`
is still edited in place (announced in `CHANGELOG-API.md`) until the first
outside adopter. A stored format that carries magic needs its own compile
step (spark's own `compileMagic`) named and tested the same way spark's is
(`LDB-F2`); one that reaches major 2 needs the chain contract above
(`LDB-F18`/`F19`).

### Adding a new major of an existing format

Same directory shape, one major up (`formats/<name>/<N>/`), plus `up`/
`down`/`edits` as above. The previous major's directory is never touched —
its fixtures should be frozen (`LDB-F6`, once its major is listed in
`FROZEN`) and its `up`/`down` steps are what every older-stored record
chains *through*, not around. Once the new major is registered, a `PUT`
naming the older major is chained up to the new latest automatically
(`detail.written_as` records what was actually sent), or refused `409
format_behind` first if the record's current content could never have
been read whole in that older major (§5).

### Lowering to `mana2/1`

`spark/1`'s `to["mana2/1"]` (named export `fromSpark`,
`formats/mana2/1/translate.ts`) is what `?format=mana2/1` and the
analyzer pipeline both call. **It holds only a layout `mana2/1` cannot write**
(`LDB-F72`, API 1.39: a column past 1023, key rows spanning more than five,
a key or combo key that is not one token) and answers `409 held`; every
other valid `spark/1` payload translates (`LDB-F17`). The held cases documented on `mana2/1`'s own README are all in
the *other* direction (`mana2/1 -> spark/1`, a tap-hold token, a directional
token, more than five keys on one thumb, a non-empty `combos`): mana2's own
vocabulary is a strict subset of what `spark/1` can express on the way
down, never a lossy write target on the way up. What may genuinely be
*absent* on the mana2 side without holding: an empty layout emits a single
empty-string `fingers` row (mana2's own schema requires ≥ 1); `magic`
intent is flattened to `magic.rules[]` (the idiom is gone, the rows are
not — this is the whole point of "lowering", §3 above); a key that types two
characters (`output`, API 1.47) becomes a `skip` cell, its two characters lost;
`board` is always
dropped, never held (`spark/1` has no board field) — and on the way down
the emitted `board` is always the fixed ANSI row stagger `[0, 0.25, 0.75]`.
Test it against the real mana2 loader, not a re-implementation of its rules:
`scripts/check-convert-parity.mjs` runs the site's own compiled engine
(`swapengine.convertLayout`) over every fixture and freezes a snapshot
(`tests/fixtures/mana2-convert/`); `mana2-convert-parity.test.ts` then
compares this format's own `to["mana2/1"]` against that snapshot with no
wasm needed at test time. `mana2.test.ts` round-trips every vendored mana2
file and every hand-written fixture through `mana2/1 -> spark/1 -> mana2/1`
under `normalizeMana2()` (LDB-F5's mana2 half), and separately proves the
`spark/1 -> mana2/1 -> spark/1` direction (LDB-F12 checks the DB's own
converter against the site's real wasm-compiled engine, not a duplicate
implementation).

### Adding a SECOND stored format alongside spark

A layout can hold several stored formats at once (§3, e.g. a future
`lw/1` for layouts.wiki) — this is a normal addition too, following the
same directory/registry shape above with `role: "stored"`. Two rules keep
derivation unambiguous when more than one stored lineage exists (`LDB-F26`):

- **Each output format (`mana2/1`) is reachable from exactly one stored
  lineage.** If your new format also wants to reach `mana2/1`, that edge
  can't just be added alongside spark's — two stored lineages both
  claiming the same output edge is a hidden default (which one does a
  bare `?format=mana2/1` mean?) and is refused at the registry level
  (`reachingLineages()` reports both, `outputSourceLineage()` refuses to
  pick one). Reaching `mana2/1` from a second lineage needs an explicit way
  to name the source (a `from=` parameter, not designed yet) — until then,
  a second stored format simply doesn't register a `to["mana2/1"]` edge at
  all.
- **Stored formats are never derived from each other on read.** An edge
  FROM your new format TO `spark/1` (or vice versa), if you write one, is a
  package function your own clients call themselves (`@akl/layout-formats`)
  — akldb's `GET …?format=spark/1` always means "this layout's own
  `spark/1` row", never something translated over from another lineage.
  `?format=<your format>` on a layout that never wrote it is `404
  format_absent`, not a silent derivation.

## 8. For clients moving to a new major

**Detecting a new major**: `GET /v1/formats` carries `lineage`, `major`, and
`latest` per registered format (§3) — a client that keeps `spark/1` pinned
sees `latest: false` the day a `spark/2` registers and `spark/1` no longer
is. The other signal is reactive: a `PUT` you send in your pinned major
starts coming back `409 format_behind` the moment the record you're editing
has grown content the older major cannot show (§5).

**What keeps working while you migrate**: reads via `?format=<your old
major>` keep answering exactly what they always did, until the record's
content genuinely outgrows that major (then `held`, same as any
cross-format translation gap, §3); writes in the old major keep being
accepted — they are chained up to the new latest transparently, with
`detail.written_as` on the event naming what you actually sent, so your
existing write path needs no code change to keep functioning, only an
eventual read-side upgrade. `held`/`format_behind` are the same signal
from two sides of one fact: "the record's real content can no longer be
shown whole in your major" — treat either as "read (and, for a write, write)
the newer major for this one record" rather than a hard failure.

**The switch, once you're ready**: start reading `?format=<new major>` and
sending `format: "<new major>"` on writes, and drop your old
`?format=<old major>` calls once nothing you talk to still needs the old
shape (`?format=` is always required, §3 — there is no "default major" to
fall back to by omitting it). There is no server-side flag to flip — the
chain (§7) makes both majors simultaneously readable for as long as you
need.

**Testing it**: compare your new-major reader's `?format=<new major>`
answers against `?format=<old major>` for the same records — walking
`?format=` one id at a time is the only way to fetch every record's
payload as of a specific major (there is no longer a per-major dump file,
`LDB-D6` retired it). Before any real second major exists, the stub
lineage `tests/formats/stub-lineage.ts`'s
`t/1 -> t/2 -> t/3` (exercised by `tests/formats/chain.test.ts`) is the
concrete worked example of everything in this section — every property
above (`format_behind`, chained writes, `written_as`, held-vs-lossless
`down`) is proven there today, against fixtures, well before `spark/1`
itself ever needs a second major.

## 9. The endpoint table

One row per public route, method and path exactly as the router defines
them (`src/index.ts` + `src/routes/*.ts`; a `:param` segment is a
path parameter, not literal text). `auth`: `none` (no header needed),
`user` (Discord bearer or client lane, §1), `client` (client lane only),
`service (typegg:donate)` (a registered service client whose caps are exactly that cap, signing with
no `X-Akl-Actor` header and an empty actor line — API 1.45's TypeGG donation
writes, docs/decisions/34-typegg-donations.md), `admin` (either lane, but the
resolved actor must be an admin). This table is machine-checked against the
live router (`tests/tools/docs-site.test.ts`'s `LDB-G10`) — it cannot
silently drift from what `src/index.ts` actually registers.

| METHOD | PATH | auth | body | success | errors |
|---|---|---|---|---|---|
| GET | `/v1/meta` | none | — | 200 | — |
| GET | `/v1/me` | none (401 if unauthenticated) | — | 200 | `unauthorized`, `token_invalid`, lane errors |
| GET | `/v1/layouts` | none | — | 200 | `format_required`, `unknown_format`, `format_absent`, `bad_request` |
| GET | `/v1/layouts/:ref` | none | — | 200 | `format_required`, `unknown_format`, `format_absent`, `held`, `not_found` |
| GET | `/v1/layouts/:ref/likes` | none | — | 200 | `not_found` |
| GET | `/v1/layouts/:ref/history` | none | — | 200 | `not_found` |
| GET | `/v1/layouts/:ref/rev/:n` | none | — | 200 | `format_required`, `unknown_format`, `format_absent`, `bad_request`, `held`, `not_found` |
| POST | `/v1/layouts` | user | `{name, format, payload}` | 201 | `bad_request`, `invalid_name`, `format_required`, `unknown_format`, `format_not_writable`, `invalid_payload`, `magic_collision`, `magic_needs_unique_key`, `name_taken`, lane errors |
| PUT | `/v1/layouts/:ref` | user | `{format, payload}` + `If-Match` (replace) or `If-None-Match: *` (add) | 200 | `if_match_required`, `bad_request`, `format_required`, `unknown_format`, `format_not_writable`, `format_behind`, `format_absent`, `format_exists`, `invalid_payload`, `magic_collision`, `magic_needs_unique_key`, `not_owner`, `not_found`, `stale`, lane errors |
| PATCH | `/v1/layouts/:ref` | user | `{name}` (layout scope) or `{format, fingermap?, magic?, alts?, combos?, shift?}` (that format's scope) + `If-Match` | 200 | `if_match_required`, `bad_request`, `mixed_patch`, `format_required`, `unknown_format`, `format_not_writable`, `format_absent`, `format_behind`, `invalid_name`, `invalid_payload`, `magic_collision`, `magic_needs_unique_key`, `unsupported_for_format`, `not_owner`, `not_found`, `name_taken`, `stale`, lane errors |
| DELETE | `/v1/layouts/:ref` | user | — + `If-Match: "layout:<n>"` | 200 | `if_match_required`, `bad_request`, `not_owner`, `not_found`, `stale`, lane errors |
| POST | `/v1/layouts/:ref/restore` | user | `{name?}` (optional) | 200 | `bad_request`, `invalid_name`, `not_owner`, `not_found`, `name_taken`, lane errors |
| POST | `/v1/layouts/:ref/transfer` | user | `{to}` + `If-Match` | 200 | `if_match_required`, `bad_request`, `not_owner`, `not_found`, lane errors |
| PUT | `/v1/layouts/:ref/like` | user | — | 200 | `not_found`, `bad_request`, `already_liked`, lane errors |
| DELETE | `/v1/layouts/:ref/like` | user | — | 200 | `not_found`, `not_liked`, lane errors |
| GET | `/v1/layouts/:ref/link` | user (owner or admin) | — | 200 | `not_found`, `not_owner`, lane errors |
| PUT | `/v1/layouts/:ref/link` | user (owner or admin) | `{url}` | 202 (queued, admins too) | `bad_request`, `invalid_link`, `not_owner`, `not_found`, lane errors |
| DELETE | `/v1/layouts/:ref/link` | user (owner or admin) | — | 200 | `not_owner`, `not_found`, lane errors |
| GET | `/v1/wpm` | none | — (`?layout=<ref>&user=<id>`, both optional) | 200 (`{records}`) | `bad_request`, `not_found` |
| PUT | `/v1/wpm/submissions/:id/discord-message` | user (submitter or admin) | `{guild_id, channel_id, message_id}` | 200 (`{source_message_url}`) | `bad_request`, `not_found`, `source_message_conflict`, lane errors |
| GET | `/v1/wpm/submissions/:id` | user (typist, submitter or admin) | — | 200 (`{submission}`) | `not_found`, lane errors |
| POST | `/v1/wpm` | user | `{layout, wpm, proof}` | 202 (queued, admins too) | `bad_request`, `invalid_wpm`, `invalid_proof`, `not_found`, lane errors |
| POST | `/v1/typegg/uploads` | service (typegg:donate) | `{typeggUserId, files: [{kind: "raw" or "clean", bytes, sha256}]}` (`raw` required, each kind once, 1..536870912 bytes) | 200 (`{uploadId, expiresAt, puts: {raw: {url, headers}, clean?}}`; PUT each file to its URL with exactly those headers within 15 minutes) | `bad_request`, `missing_cap`, `rate_limited`, `typegg_unavailable`, lane errors |
| POST | `/v1/typegg/donations` | service (typegg:donate) | `{uploadId, typeggUserId, username, races, firstRaceAt, lastRaceAt, segments: [{layoutId, layoutRev, from, to, board, altsMode, alts?}], cleanEngine?}` | 200 (the donation record, as in the list) | `bad_request`, `missing_cap`, `upload_expired`, `upload_mismatch`, `unknown_layout_rev`, `invalid_alts`, `donation_conflict`, `rate_limited`, `typegg_unavailable`, lane errors |
| DELETE | `/v1/typegg/donations/:typeggUserId` | service (typegg:donate) | — | 204 (also when there is none; never limited per TypeGG user) | `bad_request`, `missing_cap`, `donation_conflict`, `rate_limited`, `typegg_unavailable`, lane errors |
| GET | `/v1/typegg/donations` | none | — | 200 (`{donations}`, newest first; ETag) | — |
| GET | `/v1/typegg/donations/:username/:kind` | none | — (`kind`: `raw` or `clean`) | 302 (to a 5-minute presigned download of the newest donation under that username, ASCII case-insensitive; ties to the smaller `typeggUserId`) | `bad_request`, `not_found`, `typegg_unavailable` |
| GET | `/v1/layouts/:ref/comments` | none | — (`?sort=`) | 200 (`{comments}`) | `bad_request`, `not_found` |
| GET | `/v1/comment-counts` | none | — | 200 (`{counts}`; sparse positive counts of approved comments on live layouts) | — |
| GET | `/v1/comments` | none | — (`?ids=<id>,...` 1..200 layout ids, `?sort=`) | 200 (`{layouts}`; each known layout's own listing, request order) | `bad_request` |
| PUT | `/v1/layouts/:ref/comments/:author_id/like` | user | — | 204 | `bad_request`, `own_comment`, `not_found`, lane errors |
| DELETE | `/v1/layouts/:ref/comments/:author_id/like` | user | — | 204 | `bad_request`, `not_found`, lane errors |
| GET | `/v1/me/comments` | user | — | 200 (`{comments}`) | lane errors |
| GET | `/v1/me/comment-likes` | user | — | 200 (`{likes}`; the comment slots you liked, `{layout_id, author_id}`, at most 1000) | lane errors |
| GET | `/v1/layouts/:ref/comment` | user | — | 200 (`{live, pending, decision}`) | `not_found`, lane errors |
| PUT | `/v1/layouts/:ref/comment` | user | `{body}` | 202 (queued, admins too) | `bad_request`, `invalid_comment`, `not_found`, lane errors |
| DELETE | `/v1/layouts/:ref/comment` | user | — | 204 | `not_found`, lane errors |
| GET | `/v1/authors` | none | — | 200 | `bad_request` |
| GET | `/v1/authors/:user_id` | none | — | 200 | `not_found` |
| GET | `/v1/formats` | none | — | 200 | — |
| GET | `/v1/formats/:name/:major/schema.json` | none | — | 200 | `not_found` |
| GET | `/v1/changes` | none (`wait=` needs a registered client) | — | 200 | `bad_request`, `not_found`, `rate_limited` |
| GET | `/admin/changelog` | none | — | 200 (HTML) | `bad_request`, `not_found` |
| GET | `/v1/dump` | none | — | 302 | `not_found` |
| GET | `/v1/dump/latest.json` | none | — | 200 | `not_found` |
| GET | `/v1/dump/monthly/:key` | none | — | 200 | `not_found` |
| GET | `/v1/dump/:key` | none | — | 200 | `not_found` |
| GET | `/v1/admin/admins` | admin | — | 200 | `not_admin`, lane errors |
| POST | `/discord/interactions` | none (Discord Ed25519 signature) | Discord interaction JSON; raw body signature required | 200 (Discord PING/interaction callback response) | 400, 401, 413 |
| POST | `/v1/admin/admins` | admin | `{user_id, note?}` | 200/201 | `bad_request`, `not_admin`, lane errors |
| DELETE | `/v1/admin/admins/:user_id` | admin | — | 200 | `not_admin`, `not_found`, `last_admins`, lane errors |
| POST | `/v1/admin/nightly/tick` | admin | — | 200 | `not_admin`, lane errors |
| POST | `/v1/admin/dump` | admin | — | 200 (`{seq, layout_count, written_at}`) | `not_admin`, lane errors |
| POST | `/v1/admin/magic-seed` | admin | `{ref, magic}` | 200 (`{id, name, rev, has_magic, upstream}`) — a SYSTEM write (`system:magic-seed` / `seed:aklgg`) that never forks the record | `bad_request`, `not_admin`, `not_found`, `format_absent`, `invalid_payload`, `magic_collision`, `magic_needs_unique_key`, `magic_edited`, lane errors |
| POST | `/v1/admin/relabel-magic-thumbs` | admin | `{dry_run?}` (or `?dry_run=1`) | 200 (`{dry_run, relabeled_layouts, relabeled_keys, layouts}`) — one-off pass (LDB-I28): a magic key (`@`/`*`) cmini stored at row >= 3 under a placeholder non-thumb finger is relabelled to the thumb it actually is, as an `imported` rev bump (`system:relabel-magic-thumbs` / `admin:relabel-magic-thumbs`); paginates the whole corpus to completion, idempotent, dry-run writes nothing | `not_admin`, lane errors |
| POST | `/v1/admin/layouts/dates` | admin | `{items: [{id, created_at?, modified_at?, author_modified_at?, expect?}], dry_run?}` (1–50 items; dates are UTC ISO-8601 whole seconds with a `Z`, not in the future, `created_at` ≤ `modified_at` and ≤ `author_modified_at`; `author_modified_at: null` clears it; `expect` is a per-item compare-and-set on the current values) | 200 (`{dry_run, counts, items: [{id, outcome, before?, after?, seq?, layout_rev?, reason?}]}`; `outcome` is `corrected`, `no_op`, `stale`, `invalid`, `not_found` or `conflict`, and one bad item never fails the others) — API 1.42: one informational `dates_corrected` event per changed record (`rev` null, `layout_rev` unchanged; an item whose values already hold is a `no_op` with no event, so a retried call is idempotent) | `bad_request`, `not_admin`, lane errors |
| POST | `/v1/admin/clients` | admin | `{name, pubkey, owner_user_id, caps, discord_app_id?}` | 201 | `bad_request`, `not_admin`, lane errors |
| DELETE | `/v1/admin/clients/:id` | admin | — | 200 | `not_admin`, `not_found`, lane errors |
| GET | `/v1/admin/clients` | admin | — | 200 | `not_admin`, lane errors |
| POST | `/v1/admin/clients/:id/suspend` | admin | `{reason?}` | 200 (`{id, status, suspended_at, reason}`) | `not_admin`, `not_found`, `client_already_revoked`, lane errors |
| POST | `/v1/admin/clients/:id/reactivate` | admin | — | 200 (`{id, status, suspended_at, reason}`) | `not_admin`, `not_found`, `client_already_revoked`, lane errors |
| POST | `/v1/admin/clients/:id/revert` | admin | `{since, dry_run?, cursor?, limit?}` | 200 (`{client_id, since, dry_run, scanned, items, next}`) | `bad_request`, `not_admin`, `not_found`, lane errors |
| GET | `/v1/admin/bans` | admin | — | 200 | `not_admin`, lane errors |
| PUT | `/v1/admin/bans/:user_id` | admin | `{reason?}` | 200/201 | `not_admin`, `cannot_ban_admin`, lane errors |
| DELETE | `/v1/admin/bans/:user_id` | admin | — | 200 | `not_admin`, `not_found`, lane errors |
| PUT | `/v1/admin/authors/:user_id` | admin | `{name}` | 200 | `bad_request`, `not_admin`, `not_found`, lane errors |
| GET | `/v1/admin/link-queue` | admin | — | 200 | `bad_request`, `not_admin`, lane errors |
| POST | `/v1/admin/link-queue/:id/approve` | admin | — | 200 | `not_admin`, `not_found`, lane errors |
| POST | `/v1/admin/link-queue/:id/reject` | admin | `{reason?}` | 200 | `bad_request`, `not_admin`, `not_found`, lane errors |
| POST | `/v1/admin/wpm` | admin | `{user_id, layout, wpm, proof}` | 201 | `bad_request`, `invalid_wpm`, `invalid_proof`, `not_admin`, `not_found`, lane errors |
| POST | `/v1/admin/discord-users/refresh` | admin | `{limit?}` | 200 | `bad_request`, `not_admin`, lane errors |
| GET | `/v1/admin/wpm-queue` | admin | — | 200 | `bad_request`, `not_admin`, lane errors |
| POST | `/v1/admin/wpm-queue/:id/approve` | admin | `{review_version?}` | 200 | `bad_request`, `review_conflict`, `not_admin`, `not_found`, lane errors |
| POST | `/v1/admin/wpm-queue/:id/reject` | admin | `{reason?,review_version?}` | 200 | `bad_request`, `review_conflict`, `not_admin`, `not_found`, lane errors |
| POST | `/v1/admin/wpm-queue/:id/reopen` | admin | `{status,review_version}` | 200 | `bad_request`, `review_conflict`, `not_admin`, `not_found`, lane errors |
| GET | `/v1/admin/wpm-queue/:id/history` | admin | — | 200 | `not_admin`, `not_found`, lane errors |
| GET | `/v1/admin/comment-queue` | admin | — | 200 | `bad_request`, `not_admin`, lane errors |
| POST | `/v1/admin/comment-queue/:id/approve` | admin | `{review_version?}` | 200 | `bad_request`, `review_conflict`, `not_admin`, `not_found`, lane errors |
| POST | `/v1/admin/comment-queue/:id/reject` | admin | `{reason?,review_version?}` | 200 | `bad_request`, `review_conflict`, `not_admin`, `not_found`, lane errors |
| POST | `/v1/admin/comment-queue/:id/reopen` | admin | `{status,review_version}` | 200 | `bad_request`, `review_conflict`, `not_admin`, `not_found`, lane errors |
| GET | `/v1/admin/comment-queue/:id/history` | admin | — | 200 | `not_admin`, `not_found`, lane errors |
| POST | `/v1/admin/comments/:id/remove` | admin | `{reason?}` | 200 | `bad_request`, `not_admin`, `not_found`, lane errors |

"lane errors" (every `user`/`admin`/`client` row) means whichever lane you
used: the user lane can answer `unauthorized`/`token_invalid`/
`identity_unavailable`; the client lane can answer `bad_signature`/
`unknown_client`/`client_revoked`/`client_suspended`/`stale_timestamp`/
`replay`/`actor_not_allowed`; any non-GET request on either lane can
answer `banned`, `invalid_client_version` and `rate_limited` (plus
`idempotency_mismatch`/`idempotency_in_progress` on `/v1/layouts*` when
`Idempotency-Key` is sent). §6's table has every one of them with its
exact body shape.

## 10. Moderation

An admin (`GET /v1/me`'s `admin: true`) can ban a user, override an
author's display name, and decide a submitted `link`. Every action here
appends an event (`admin: true`), so it shows up in
`/v1/changes`/`/admin/changelog` like any other write. There is
deliberately no way for an admin to move a layout's `like_count` — see
"No like-count override" below.

**Bans** (`GET/PUT/DELETE /v1/admin/bans[/:user_id]`): a banned user's
non-safe request (any method other than GET/HEAD/OPTIONS, likes included)
is refused with `403 banned`; reads are never refused. An admin can never
be banned — `PUT` on a current admin is `409 cannot_ban_admin`. `GET
/v1/me` always reports the caller's own `banned` (and `admin`) fresh,
never cached.

**No like-count override:** `like_count` is always exactly
`COUNT(DISTINCT user_id) FROM likes` for the layout — no admin route can
set or adjust it, so every like is always tied to the user who made it.
`PUT/DELETE /v1/layouts/:ref/like` are the only writers of `like_count`.

**Author name override** (`PUT /v1/admin/authors/:user_id`, body
`{name}`): sets the one name `/v1/authors` shows for that Discord id and
marks it sticky — no later sign-in will rename it again (the cmini import
that used to also respect this is gone). There is no "clear override"
route; an admin sets it again to change it.

**`link`** (`PUT/DELETE/GET /v1/layouts/:ref/link`, body `{url}` for
`PUT`): the layout's owner submits a URL (must be `https:`, no embedded
credentials, ≤ 2048 characters, or `400 invalid_link`); every `PUT`, an
admin's own included, is queued (`202`, one pending submission per layout —
a fresh submission supersedes an older pending one) and an admin approves it
in the Inbox like any other (no short circuit for mods, API 1.23). `GET /v1/admin/link-queue?status=` (default `pending`) lists
submissions; `POST .../approve` or `.../reject` (body `{reason?}`)
decides one. Only an *approved* link ever appears on a public wire
(`layoutToWire`'s `link` field) — a pending, rejected or superseded URL
is visible only to the owner/admin (`GET .../link`) and the admin queue.

**WPM records** (`POST /v1/wpm`, body `{layout, wpm, proof}`): a user's best
typing speed on a layout, with a proof link. `layout` is any layout ref
(name or id; a deleted layout is `404`); `wpm` is an integer 1..1000
(`400 invalid_wpm`); `proof` is any absolute `http`/`https` URL with a host,
at most 512 characters after trimming (`400 invalid_proof`) — not limited to
Discord. Discord-hosted proof must be a server-message link authored by the
typist and readable by the akldb bot (`400 invalid_proof` otherwise). Direct
Discord image, channel and invite links cannot verify authorship; use Copy
Message Link. If Discord cannot be reached within the verification budget, the
submission is refused with a retry explanation and no WPM records are changed.
Admin on-behalf submissions check the target `user_id` as the message author.
Other proof sites retain their existing validation. akldb is permissive about
plausibility: mods judge that. A user's
submission is queued (`202`; a fresh one supersedes that user's older pending
one for the same layout); an admin's own speed is queued too (`202`, approved in the Inbox like any other).
An admin can also enter a speed for someone else with
`POST /v1/admin/wpm` (`{user_id, layout, wpm, proof}`, `user_id` any Discord
id of 17-20 digits, `201`, approved at once). `GET /v1/admin/wpm-queue?status=`
(default `pending`) lists submissions (each names its layout and user);
`POST .../approve` or `.../reject` (body `{reason?}`) decides one. Rows are
never deleted, so a proof stays reviewable. `GET /v1/wpm?layout=&user=`
(public, no auth, both filters optional) answers
`{records: [{layout_id, layout_name, user_id, user_name, wpm, proof,
approved_at, submission_id}]}` — **one row per (layout, user): that user's
top approved speed** (a tie goes to the earliest approval), sorted `wpm`
descending then `approved_at` ascending, not paginated, ETag/304 like the
other public reads; records on a deleted layout are hidden. `user_name` is the
author's name when it is non-blank and not the id itself, else the typist's
Discord display name, else their Discord username, else `null`
(`discord_users`). `POST /v1/wpm` is unchanged and learns the typist's name
itself, after responding (bot lookup, skipped when a name looked up within 7
days is stored); the admin entry looks the target up with the akldb bot (best
effort, 3 s, the save never waits longer or fails), and `POST /v1/admin/discord-users/refresh`
(`{limit?}`, 1-50, default 50; admin) resolves the names still missing and
answers `{resolved, failed, remaining}`. Events:
`wpm_submitted` (only `submission_id` — no speed or proof while pending),
`wpm_approved` (`user_id`, `wpm`, `proof`) and `wpm_rejected` (only `submission_id`).

**Linking a Discord receipt** (API 1.28): after sending the public submission
receipt, its submitter (or an admin) can `PUT /v1/wpm/submissions/:id/discord-message`
with `{guild_id, channel_id, message_id}`. All IDs are strings containing 17–20
decimal digits; `guild_id` must be present and may be `null` for a DM. The API
builds the canonical `https://discord.com/channels/<guild or @me>/<channel>/<message>`
URL and returns `200 {source_message_url}`. This is caller-supplied receipt
metadata, not proof verification. The first successful binding is permanent;
an identical retry returns 200 and a different URL returns
`409 source_message_conflict`. An unrelated actor gets the same 404 as an
unknown submission. Standard write auth, ban checks and rate limits apply.
Responses are private/no-store. The URL is private moderation metadata and is
omitted from all existing reads, feeds and public dumps. Binding schedules an
**Original message** link on its moderation notification without waiting for
Discord; failed edits and bindings arriving during message delivery converge
on a later retry/cron. Existing submissions without a binding have no button.

**Following a WPM submission**: `GET /v1/wpm/submissions/:id` requires
authentication as its `user_id`, `submitted_by`, or an admin (either auth lane).
It returns only `{submission: {id, status, reason, review_version}}`, including
pending, approved, rejected and superseded submissions. `reason` is a string
or null; reopening returns pending with a null reason and an increased
`review_version`. Anonymous reads are `401`; unrelated users get the same
`404 not_found` as missing submissions. All responses, including errors, use
`Cache-Control: private, no-store`. Rejection reasons remain absent from the
public change feed.

**Layout comments** (`PUT /v1/layouts/{ref}/comment`, body `{body}`): one
plain-text comment per user per layout. `body` is a string; `\r\n` and a lone
`\r` become `\n`, it is trimmed, and its length in Unicode code points
(an emoji is one) must be 1..2000 (`400 invalid_comment`); nothing else is
refused. A user's comment is queued (`202`, the response is
`{submission}`); a newer one from the same user supersedes their older pending
one silently, and the **old approved text stays live until the new one is
approved**. An admin's own comment is queued too (`202`); an admin approves it in the Inbox like any other. `DELETE`
is immediate, no review (`204`; `404` if none of the caller's comments there
has a text left): it erases the text of every comment the caller has on that
layout, rejected and removed ones included, for good. `GET /v1/layouts/{ref}/comments` (public, no auth, ETag/304
like the other public reads) answers `{comments: [{id, user_id, name, body,
approved_at, edited, likes, is_author}]}`, the one approved comment per user, the
layout owner's own comment first (`is_author`, following a transfer), then most liked
first, then newest approval (`?sort=newest` for newest approval first; any other
`sort` value is `400`) (`name` from the authors table, `null` if none; `edited` is true when
the user has replaced an earlier approved text since they last deleted); a
deleted layout lists none. `GET /v1/layouts/{ref}/comment` (the caller's own,
never cached) answers `{live, pending, decision}`: their approved text, their
pending text, and the newest rejection or removal (`{status, reason,
decided_at, body}`, `body` being the refused or removed text itself, to edit and resend) when it is newer than both. Admins read
`GET /v1/admin/comment-queue?status=` (default `pending`; each row names its
layout and user and carries `live_body`, the user's current approved text, to
diff an edit against), decide with `POST .../approve` and `.../reject
{reason?}`, and take an approved comment down with `POST
/v1/admin/comments/{id}/remove {reason?}` (the text is kept, private to its author and mods like a rejected one; the author reads the reason and the text through
`GET .../comment`'s `decision`, and only their own `DELETE` erases it). Approving replaces that user's previous approved comment.
**Your comments across layouts**: `GET /v1/me/comments` (auth; `401` without)
answers `{comments: [{layout_id, layout_name, is_author, live: {id, body, approved_at,
likes} | null, pending: {id, body, submitted_at} | null, decision: {status,
reason, decided_at, body} | null}]}`: one row per layout where you have a live,
pending, or kept rejected/removed text (a slot with nothing to show, or on a
deleted layout, is absent), with each slot's `live`, `pending` and `decision`
by the same rules as `GET .../comment`, most recent activity first (then
`layout_id`). `is_author` is true when you own that layout (the same rule as the list's, so a
client can hide likes on an author's own comment). It is not paginated: the 500 most recently active slots.
`Cache-Control: private, no-store`.

**Likes on comments**: `PUT /v1/layouts/{ref}/comments/{author_id}/like` and
`DELETE` on the same path (both `204`, idempotent) like and unlike a *user's
comment slot* on that layout, not a row: a like survives an approved edit.
One like per (slot, liker); `400 own_comment` for the author themselves,
`404` when the slot has no approved comment. The author's delete and a mod's
removal clear the slot's likes; a pending or rejected edit does not.
`GET .../comments` rows also carry `likes` (the count) and are ordered
`likes` descending, then `approved_at` descending, then id; with credentials
(either lane) each row also carries `liked` (did the caller like it), and that
per-viewer answer is `Cache-Control: private, no-store` with no ETag, while the
anonymous answer stays public with ETag/304. Events `comment_liked` and
`comment_unliked` (`layout_id`, `author_id`, `user_id` the liker) are written
only when a like was actually added or removed.

Events: `comment_submitted` and `comment_rejected` (only `submission_id`),
`comment_approved` and `comment_removed` (`submission_id`, `layout_id`,
`user_id`) and `comment_deleted` (`layout_id`, `user_id`) — no event ever
carries comment text or a reason.

### Reopening a comment or WPM decision (API 1.25)

A decided queue row can be returned to pending with `POST
/v1/admin/comment-queue/:id/reopen` (or `wpm-queue`) and
`{"status":"approved","review_version":0}`; use the status/version read from
the queue. The response is `{submission}` with `status:"pending"`, cleared
`decided_by`/`decided_at`/`reason`, and `review_version` increased by one.
Approve and reject must send that new version. Omitting it means the original
cycle zero, so old tabs and old clients cannot decide a reopened review.

WPM submissions can be reopened at any time (API 1.35, saltorbit 2026-11-03:
"you should be able to reopen anything for review."): `status` is the row's
current status, `approved`, `rejected` or `superseded`, and a newer or other
pending submission by the same user, or a deleted layout, no longer blocks it.
The only WPM refusals are a pending row (already under review) and a stale
`status`/`review_version`. Approving a reopened WPM row on a deleted layout is
refused as before (restore the layout first); rejecting it is fine. Two approved
rows for one user and layout are fine: the record is the best of them.

Comments keep their rules (saltorbit 2026-11-03: "comments are different. you
can't reopen an edited comment from a couple edits ago, you would break the
causality chain"). Only an approved or rejected comment that is the current row
of its slot on a live layout is eligible: erased, removed, replaced, deleted or
superseded comments cannot be revived, and another pending comment or a newer
comment for the same layout/user blocks reopening, even if the newer one was
rejected. A `superseded` reopen request for a comment is `409 review_conflict`.
Ineligible or stale reopening returns `409 review_conflict`; refresh the queue. Existing
cycle-zero approve/reject calls against already-decided rows retain `404 not_found`;
a losing concurrent claim or wrong review version returns `409 review_conflict`.

Reopening an approval immediately withdraws it from public queries. A WPM
record falls back to the next-best approved submission. Comment likes remain
attached to the slot during review; an erased older comment is never restored.
Reopening a rejected edit leaves the existing approved comment in place.
The public event log remains append-only: `comment_reopened`/`wpm_reopened`
identify only the submission. Existing approval events remain historical facts.

`GET /v1/admin/comment-queue/:id/history` (or `wpm-queue`) returns
`{history:[{action,actor,at,reason,review_version}]}` in recorded order.
Actions are `approved`, `rejected`, and `reopened`; a reopen records the new
version, and a decision records the cycle it decided. This is an admin-only,
`private, no-store` read. Legacy current decisions are included; history cannot
reconstruct past decisions that were never retained. Private history and denial
outbox data are excluded from public dumps and cleared by snapshot restore.

Outstanding denial DMs are expired on reopen. Every later rejection has its own
cycle-specific delivery key/nonce. Delivery checks both the review cycle and
lease before sending; reopening during DM-channel lookup suppresses the POST.
A message POST already in flight, or a previously delivered DM, cannot be
recalled. No correction DM is sent.

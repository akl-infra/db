import { Hono } from "hono";
import { TrieRouter } from "hono/router/trie-router";
import { appendServerTiming, effectiveRequestId, REQUEST_ID_HEADER, serverTiming } from "./core/request-id";
import { type AppEnv, platformMiddleware, platformOf } from "./app";
import { workersPlatform } from "./platform/workers";
import type { Bindings } from "./env";
import { requireActorOnWrites } from "./auth/actor";
import { type AuthDeps, resolveActor } from "./auth/discord";
import { idempotencyKeys } from "./auth/idempotency";
import { rateLimitWrites } from "./auth/ratelimit";
import { clientsHealth } from "./core/clients";
import { cutoverReadOnly, frozen } from "./core/cutover";
import { describeError } from "./core/describe-error";
import { corsHeadersFor, preflightHeadersFor } from "./core/cors";
import { ApiError, internal } from "./core/errors";
import { cachePut, conditional, etagFor, readHead } from "./core/etag";
import { dumpDue, DUMP_STATE_KEY, readDumpState, writeDump, type DumpState } from "./dump/write";
import type { CronWork, Store } from "./store/port";
import { runJob } from "./core/jobs";
import { metaFormats, readMetaCore } from "./core/meta";
import { notifyPending } from "./core/modqueue";
import { drainDiscordActions, handleDiscordInteraction } from "./core/discord-interactions";
import { dispatchRejectionDms } from "./core/rejection-dm";
import { runNightly } from "./core/nightly";
import { systemClock } from "./core/time";
import { API_MAJOR, API_MINOR, API_VERSION_HEADER, apiVersionString, deprecationHeadersFor, withApiVersionHeader } from "./core/version";
import type { FetchImpl } from "./core/fetch";
import { adminRoute } from "./routes/admin";
import { authorsRoute } from "./routes/authors";
import { changelogRoute } from "./routes/changelog";
import { changesRoute } from "./routes/changes";
import { commentsRoute } from "./routes/comments";
import { dumpRoute } from "./routes/dump";
import { formatsRoute } from "./routes/formats";
import { layoutsRoute } from "./routes/layouts";
import { likesRoute } from "./routes/likes";
import { linksRoute } from "./routes/links";
import { moderationRoute } from "./routes/moderation";
import { wpmRoute } from "./routes/wpm";
import { typeggRoute } from "./routes/typegg";
import { writeRoute } from "./routes/write";

const CACHE_CONTROL = "public, max-age=10";

// [LDB-J2] TrieRouter directly: Hono's default SmartRouter first tries
// RegExpRouter, which refuses this route table (`/v1/dump/:key`'s pattern),
// then falls back to TrieRouter -- that failed attempt cost ~1.6 ms of CPU on
// the first request of every isolate (site-cpu's profile, 2026-11-02).
/** [LDB-API4] The request id and Server-Timing on a rebuilt response (never mutated in place: a cached response may be immutable). */
function withRequestHeaders(res: Response, requestId: string, appMs: number): Response {
  const headers = new Headers(res.headers);
  headers.set(REQUEST_ID_HEADER, requestId);
  headers.set("Server-Timing", appendServerTiming(headers.get("Server-Timing"), serverTiming(appMs)));
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

const app = new Hono<AppEnv>({ router: new TrieRouter() });

// design/aws-port.md §4.1: every request gets its `Platform` (store, blobs,
// cache, clock, background work) on `c.var.platform` before anything else
// runs. Routes move onto it during P1 (src/app.ts).
app.use("*", platformMiddleware);

// Production deps for the user lane: real fetch, real clock. Tests never
// exercise this path directly -- they inject their own fake `fetchImpl`
// against `resolveBearer`/`resolveActor`, or stub the global `fetch` for a
// black-box `SELF.fetch` request.
const authDeps: AuthDeps = { fetchImpl: ((url, init) => fetch(url, init)) as FetchImpl, now: systemClock };

// [LDB-V2] design/layout-db/25-api-versioning.md "Policy" (b): every
// response, success or error, carries `X-AKLDB-API: <major>.<minor>`
// (`core/version.ts`) -- registered FIRST (wraps every other middleware
// and every route) and applied here, in ONE place, so no individual route
// file has to remember to set it (the write-path files this slice must not
// touch -- write.ts/events.ts/idempotency.ts/likes.ts -- carry none of
// this). Rebuilds the Response (never mutates `c.res.headers` in place --
// a response `core/etag.ts`'s `conditional()` served from `caches.default`
// can have read-only headers in some runtimes) so a cached 304, a fresh
// 200, and everything in between all leave this middleware with the same
// header, regardless of which internal branch produced them. A deprecated
// route (none today, `core/version.ts`'s `DEPRECATIONS`) also gets
// `Deprecation`/`Sunset` here, never scattered per-route.
app.use("*", async (c, next) => {
  // [LDB-API4] the request id is decided once, here, before anything else runs; the app's wall time is measured around `next()`.
  const requestId = effectiveRequestId(c.req.header(REQUEST_ID_HEADER));
  c.set("requestId", requestId);
  const t0 = performance.now();
  await next();
  // [LDB-MD29] the matched route pattern (never the path) for the request line.
  c.env?.AKLDB_OBSERVE?.({ route: c.req.routePath });
  if (c.res) {
    let res = withApiVersionHeader(c.res);
    res = withRequestHeaders(res, requestId, performance.now() - t0);
    // [LDB-CORS1] the GET/HEAD answers' CORS headers ride the same rebuild (src/core/cors.ts).
    const extra = { ...deprecationHeadersFor(c.req.method, c.req.routePath), ...corsHeadersFor(c.req.method) };
    if (Object.keys(extra).length > 0) {
      const headers = new Headers(res.headers);
      for (const [name, value] of Object.entries(extra)) headers.set(name, value);
      res = new Response(res.body, { status: res.status, statusText: res.statusText, headers });
    }
    c.res = res;
  }
});

// [LDB-CORS3] Every OPTIONS is answered here, before any route or the actor
// gate: 204, granting only a GET/HEAD preflight that asks for the revalidation
// headers (src/core/cors.ts); anything else gets no Access-Control-* at all.
app.use("*", async (c, next) => {
  if (c.req.method !== "OPTIONS") return next();
  return new Response(null, { status: 204, headers: preflightHeadersFor(c.req.header("Access-Control-Request-Method"), c.req.header("Access-Control-Request-Headers")) });
});

// Private receipt/status paths include auth, ban and rate-limit failures.
app.use("/v1/wpm/submissions/*", async (c, next) => {
  c.header("Cache-Control", "private, no-store");
  await next();
});

// Gates every non-GET/HEAD/OPTIONS request under /v1/* on a resolved actor
// (09 §2.1) -- registered before any route, so no write route, present or
// future, can be reached without it.
app.use("/v1/*", requireActorOnWrites(authDeps));

// Cutover mode `read_only` (src/core/cutover.ts): right after the actor, before idempotency and the rate limit. A no-op unless the
// flag says `read_only`. The Discord interaction POST writes too, so it is gated the same way.
app.use("/v1/*", cutoverReadOnly());
app.use("/discord/*", cutoverReadOnly());

// The Idempotency-Key gate (L3, src/auth/idempotency.ts) -- mounted right
// after the actor is resolved (it needs `c.get("actor")` for scoping) and
// BEFORE the rate limit, so a genuine replay short-circuits before either
// write-rate counter is ever touched ("charged once per key, not per
// replay"). Scoped to `/v1/layouts*` internally; every other route is a
// no-op pass-through regardless of whether the header is present.
app.use("/v1/*", idempotencyKeys(systemClock));

// The write rate limit (09 §2.5; 10 C1 D8 layers the per-client counter on
// top) -- mounted right after the actor is resolved and before every route,
// so T3's admin routes and T4's PATCH are covered by placement, not by
// listing them here.
app.use("/v1/*", rateLimitWrites(authDeps.now));

// GET /v1/meta -- the service's head: counts, the event cursor, the
// authors version, and the registered formats. Every field comes from a
// real D1 query; a fresh database (no rows anywhere) answers the
// all-zero/null body.
//
// The ETag (LDB-R9..R11) is computed from `readHead` (core/etag.ts) --
// ONE D1 query: the event head, `authors_head`'s row, and (X4) two
// `import_state` records (`last_diff`, and LDB-D8's own `dump.last_at`,
// read here only to answer `health.dump.seq`/`.last_at` below, NOT hashed
// into the tag -- see the `health` comment) -- plus the in-memory format
// registry. That is every input the BODY's `last_diff`/counts are a
// function of, so the ETag changes iff those change:
//   - `last_diff` never bumps `seq` (the diff cron appends no event, 12
//     §6.4); without it in the tag a poller could see 304 forever after a
//     fresh diff run (LDB-M1);
//   - an author-only change (a new id or a rename, from the import or
//     either auth lane) appends no event either; `authors_head` moves on
//     exactly those (migrations/0007's triggers) and never on
//     `last_seen_at` bookkeeping, so a sign-in that keeps its name still
//     gets the bot's per-command check a 304.
// A 304 costs that one query.
//
// `LAST_DIFF_KEY`/`STALLED_STATE_KEY`/`LAST_TICK_STATE_KEY` are plain
// `import_state` key strings the (now-deleted) cmini importer used to
// write -- kept here as bare literals (not imported from importer code
// that no longer exists) purely so `/v1/meta`'s `last_diff`/`health.diff`/
// `health.import` keep reading back whatever those keys were frozen at on
// 2026-09-15 (LDB-I27: pine's own upstream went down permanently, the
// importer that talked to it was removed by `db/CHANGELOG-API.md`'s entry
// for this change) -- see `[LDB-X2]`.
const LAST_DIFF_KEY = "cmini.last_diff";
const STALLED_STATE_KEY = "cmini.stalled";
const LAST_TICK_STATE_KEY = "cmini.last_tick";
const META_STATE_KEYS = [LAST_DIFF_KEY, DUMP_STATE_KEY, STALLED_STATE_KEY, LAST_TICK_STATE_KEY] as const;

// The two narrow shapes `/v1/meta` still reads out of those frozen
// `import_state` rows -- not the (deleted) importer's own full
// `LastDiffRecord`/`TickStats` types, just the fields this route ever
// surfaced.
interface FrozenDiffRecord {
  at: string;
  ok: boolean;
}
interface FrozenTickStats {
  deletes_planned?: number;
  deletes_applied?: number;
}

// LDB-M2: `health.dump`/`health.diff` -- `{last_at, [seq,] age_s, stale}`,
// `stale` past 48h (twice the 24h catch-up threshold, LDB-D8, so a genuinely
// stuck job is unambiguous from one merely between ticks). Deliberately
// NOT folded into the ETag above: `age_s` moves every second, so hashing it
// in would defeat every 304/edge-cache hit this route exists for -- a
// client that only ever sees a cached body gets a slightly stale `age_s`
// (bounded by `CACHE_CONTROL`'s max-age), acceptable for an hours-scale
// signal. A `null last_at` (never run) reports `stale: true`.
const HEALTH_STALE_MS = 48 * 60 * 60 * 1000;
const ROLLING_WINDOW_MS = 24 * 60 * 60 * 1000;

interface HealthField {
  last_at: string | null;
  age_s: number | null;
  stale: boolean;
}

function healthOf(lastAt: string | null, nowIso: string): HealthField {
  if (lastAt === null) return { last_at: null, age_s: null, stale: true };
  const age_s = Math.floor((Date.parse(nowIso) - Date.parse(lastAt)) / 1000);
  return { last_at: lastAt, age_s, stale: age_s * 1000 > HEALTH_STALE_MS };
}

// LDB-M3 (2026-09-13, hostile/vanished-upstream visibility -- saltorbit:
// "concerned about the cmini owner crashing out and deleting their db"):
// `health.import`'s shape. `stalled` is folded into the ETag below (same
// reasoning as `last_diff`, LDB-M1: it's a DISCRETE value that only
// changes on a real tick, never per-second, so a poller must see it move
// or it could 304 forever right after a collapse/stall that itself
// appends zero events). `deletes_24h`/`deletes_budget_24h` are the
// opposite -- continuously time-dependent (a delete rolls OFF the
// trailing 24h window as wall-clock time passes, with no discrete event
// marking it), same class as `health.dump/diff`'s own `age_s` -- so, like
// those, they stay OUT of the ETag on purpose.
interface StalledWire {
  since: string;
  reason: string;
}

app.get("/v1/meta", async (c) => {
  const db = platformOf(c).store;
  const nowIso = authDeps.now();
  const sinceIso = new Date(Date.parse(nowIso) - ROLLING_WINDOW_MS).toISOString();
  const head = await readHead(db, META_STATE_KEYS, sinceIso);
  const [diffRaw, dumpRaw, stalledRaw, lastTickRaw] = head.state;
  const diffRecord = diffRaw === null || diffRaw === undefined ? null : (JSON.parse(diffRaw) as FrozenDiffRecord);
  const dumpState = dumpRaw === null || dumpRaw === undefined ? null : (JSON.parse(dumpRaw) as DumpState);
  const stalled: StalledWire | null =
    stalledRaw === null || stalledRaw === undefined ? null : (({ at, reason }: { at: string; reason: string }) => ({ since: at, reason }))(JSON.parse(stalledRaw));
  const lastTick: FrozenTickStats | null = lastTickRaw === null || lastTickRaw === undefined ? null : (JSON.parse(lastTickRaw) as FrozenTickStats);
  const lastDiffWire = diffRecord === null ? null : { at: diffRecord.at, ok: diffRecord.ok };
  const etag = await etagFor(head.seq, {
    authors: head.authors,
    last_diff: lastDiffWire,
    formats: metaFormats(),
    import_stalled: stalled,
    import_last_tick: lastTick,
  });
  const short = await conditional(c, etag, CACHE_CONTROL);
  if (short) return short;

  const dumpHealth = healthOf(dumpState?.at ?? null, nowIso);
  // [LDB-X2] The cmini importer is gone for good (LDB-I27: pine's own
  // upstream has been permanently dead since 2026-09-15) -- `health.diff`/
  // `health.import` stay on the
  // wire (nothing reads `import_state`'s frozen rows for anything but
  // display any more) but are now PERMANENTLY disabled rather than
  // switchable: no `IMPORT_ENABLED` var exists to read any more, so this is
  // a literal `true`/`false`, not a live env check. Byte-identical to what
  // `IMPORT_ENABLED=off` already produced right before this change:
  // `health.diff`'s own `stale` alarm (LDB-M2) stays forced false (a
  // permanently-off job must never read as "stuck"), `disabled: true` says
  // why.
  const diffHealthRaw = healthOf(diffRecord?.at ?? null, nowIso);
  const diffHealth = { ...diffHealthRaw, stale: false, disabled: true };
  const metaCore = await readMetaCore(db, head);
  // [LDB-A12] saltorbit 2026-09-13 ("rogue trusted client" hardening):
  // `health.clients` -- same posture as `health.dump`/`health.diff` above
  // (computed only on a cache MISS; deliberately outside the ETag, since
  // `readMetaCore`'s own `layout_count` is reused rather than a second
  // query, and the suspended list only moves on an admin/system event that
  // ALSO bumps `seq`, so a poller never gets a stale 304 for it either).
  const clientsHealthWire = await clientsHealth(db, metaCore.layout_count);
  const health = {
    dump: { last_at: dumpHealth.last_at, seq: dumpState?.seq ?? null, age_s: dumpHealth.age_s, stale: dumpHealth.stale },
    diff: diffHealth,
    import: {
      stalled,
      deletes_24h: head.deletes24h,
      deletes_planned: lastTick?.deletes_planned ?? null,
      deletes_applied: lastTick?.deletes_applied ?? null,
      // [LDB-X2] Frozen at its last live value (`IMPORT_DELETES="on"` in
      // wrangler.toml the whole time `IMPORT_ENABLED` was "off") -- no
      // `IMPORT_DELETES` var exists any more either, so this is a literal
      // `false`, byte-identical to what reading it produced before.
      deletes_disabled: false,
      disabled: true,
    },
    clients: clientsHealthWire,
  };

  const res = c.json({
    ...metaCore,
    last_diff: lastDiffWire,
    health,
    // [LDB-V3] design/layout-db/25-api-versioning.md "Policy" (b): the
    // API's own version, distinct from a FORMAT's major (`formats` above
    // is the registry's ids, unrelated). `minor` is `WIRE_VERSION`
    // (core/etag.ts) -- already folded into this route's own ETag, so a
    // client polling `/v1/meta` sees this move exactly when the ETag does.
    // No `formats: {...}` sub-map here on purpose: `GET /v1/formats`
    // already carries each format's lineage/major/latest (LDB-F18/F19),
    // code-checked; duplicating it here would be a second copy that could
    // disagree with the first.
    api: { major: API_MAJOR, minor: API_MINOR },
    // Always `[]` today (`core/version.ts`'s `DEPRECATIONS`) -- present
    // unconditionally so a client can start reading it before the first
    // real deprecation ever lands, rather than needing a schema change the
    // day one does.
    deprecations: [],
  });
  res.headers.set("ETag", etag);
  res.headers.set("Cache-Control", CACHE_CONTROL);
  await cachePut(c, res.clone());
  return res;
});

// GET /v1/me -- proves the whole auth chain with no write risk (09 §2.1).
// The one GET that needs an actor, so it calls resolveActor itself instead
// of going through requireActorOnWrites (which skips GET/HEAD/OPTIONS).
app.get("/v1/me", async (c) => {
  const actor = await resolveActor(c.env, c.req, authDeps);
  // [LDB-MD10] `banned` (like `admin`) is proven fresh every call, never
  // cached, and `/v1/me` is never refused by it (reads unaffected, §4.1).
  return c.json({ user_id: actor.user_id, name: actor.name, via: actor.via, admin: actor.admin, banned: actor.banned });
});

app.route("/", layoutsRoute);
app.route("/", authorsRoute);
app.route("/", formatsRoute);
app.route("/", changesRoute(authDeps));
app.route("/", changelogRoute);
app.route("/", dumpRoute);
app.route("/", writeRoute);
app.route("/", likesRoute);
app.route("/", linksRoute(authDeps));
app.route("/", wpmRoute(authDeps));
app.route("/", typeggRoute);
app.route("/", commentsRoute(authDeps));
app.route("/", adminRoute(authDeps));
app.route("/", moderationRoute(authDeps));

// Discord interaction delivery is a separate signed HTTP lane, never the
// normal `/v1/*` user/client actor lane. The adapter verifies the exact raw
// bytes before parsing JSON and persists action continuations before ACK.
app.post("/discord/interactions", async (c) => {
  const response = await handleDiscordInteraction(c.req.raw, c.env, systemClock);
  if (response.status === 200) {
    const callback = await response.clone().json() as { type?: unknown };
    // Both legacy deferred replies (5) and silent component updates (6)
    // persist work that must run now; cron is only a recovery path.
    // [LDB-CV28] Discord drops an ACK later than 3 s. Lambda sends its response only after its background work ends, so
    // there the work runs in an invocation of its own (`handOff`); the Worker sends the ACK first and runs it in waitUntil.
    if (callback.type === 5 || callback.type === 6) {
      const platform = platformOf(c);
      platform.background(platform.handOff !== undefined ? platform.handOff("discord") : discordFollowUp(platform.store, c.env));
    }
  }
  return response;
});

// [LDB-V2] `onError` builds its own Response directly (`c.json(...)`),
// which happens AFTER a thrown error has already unwound past the global
// version-header middleware above (its `await next()` rejects, so the
// code that would set the header there never runs for an error) -- so
// every error body sets `X-AKLDB-API` itself, right here, the one other
// place a response is ever constructed.
app.onError((err, c) => {
  // [LDB-CORS1] an error to a GET/HEAD is readable cross-origin too, so a browser client sees the real status.
  // [LDB-API4] and it carries the same request id and a Server-Timing as every other answer (the middleware above never saw it).
  const requestId = c.get("requestId") ?? effectiveRequestId(c.req.header(REQUEST_ID_HEADER));
  c.env?.AKLDB_OBSERVE?.({ route: c.req.routePath, err: err instanceof ApiError ? err.body.error : "internal" });
  const headers = { ...(err instanceof ApiError ? err.headers : undefined), [API_VERSION_HEADER]: apiVersionString(), ...corsHeadersFor(c.req.method), [REQUEST_ID_HEADER]: requestId, "Server-Timing": serverTiming(0) };
  if (err instanceof ApiError) {
    return c.json(err.body, err.status as 400 | 401 | 403 | 404 | 409 | 422 | 429 | 500 | 503, headers);
  }
  const e = internal();
  // One string: the name/message line first, then the stack (never in the
  // response body -- see core/errors.ts).
  console.error(`onError: ${describeError(err)}${err instanceof Error && err.stack ? `\n${err.stack}` : ""}`);
  return c.json(e.body, 500, headers);
});

// ONE cron trigger (`*/5 * * * *`, wrangler.toml's `[triggers]`) -- what
// used to be four separate cron strings (`*/1`, `*/5`, `0 3`, `0 4`) driving
// as many as three jobs (the `*/1` webhook drain went with the webhook
// subsystem, LEDGER.md L4; the cmini import tick and the upstream diff
// tick went with the importer itself, `[LDB-X2]`, pine's own upstream
// having been permanently dead since 2026-09-15) are now just the nightly
// prune/dump job set, dispatched off ONE five-minute tick's own
// `event.scheduledTime` (UTC), not off `event.cron` (there is only one cron
// string left to switch on). Why one trigger, even now that there's only
// one job left: four registered triggers on one Worker is four independent
// things Cloudflare's own scheduler has to keep dispatching correctly, and
// it has -- at least once, observed on the deployed service -- simply
// stopped firing all of them with no error surfaced anywhere but a stale
// `/v1/meta` (the same production incident `POST /v1/admin/nightly/tick`
// exists for); one trigger is one fewer thing that dispatch can silently
// wedge on.
//
// `ScheduledController` (not the legacy service-worker-format
// `ScheduledEvent`) is what a modules-format Worker's `scheduled` export
// actually receives -- S1's original annotation typechecked only because
// `@cloudflare/workers-types`'s stable index.d.ts doesn't carry
// `ScheduledController` at all, so nothing here caught the mismatch until
// S5 needed it (07 §6 S5's own tests drive this handler directly via
// pool-workers' `createScheduledController`, which accepts a `scheduledTime`
// override for exactly this file's own tests).
async function scheduled(event: ScheduledController, env: Bindings, ctx: ExecutionContext): Promise<void> {
  if (event.cron !== "*/5 * * * *") {
    throw new Error(`scheduled(): unrecognized cron '${event.cron}'`);
  }

  const { store } = workersPlatform(env, ctx);
  const at = new Date(event.scheduledTime);
  const hour = at.getUTCHours();
  const minute = at.getUTCMinutes();

  // [LDB-MD11] Mod-queue Discord notify: every 5-minute tick, not just
  // hour=3 -- a pending submission waits at most one tick for the cron
  // half of its at-most-once-ever guarantee (the submit route's own
  // `waitUntil` call, `src/routes/links.ts`, is the other half, for the
  // common case where it isn't needed at all). `runJob` isolates it the
  // same way every other job here is isolated: it never skips the hour=3
  // job set below, and `notifyPending` itself never throws regardless.
  // Not gated by an import-style feature flag -- `MODQUEUE_DISCORD_WEBHOOK`
  // (LDB-MD12) is that gate, checked inside `notifyPending` itself.
  // [LDB-J1] One statement says which jobs have anything to do (each flag
  // the EXISTS of a superset of that job's own rows, store/d1/cron.ts); only
  // those run. An idle tick -- almost every tick -- is that one statement plus
  // the dump check, not sixteen (9-28 ms of CPU per tick on prod, 2026-11-02,
  // over Free's 10 ms for a Cron Trigger). A failed probe runs every job, as
  // before: the probe can only skip work, never invent or delay it.
  let work: CronWork | null = null;
  try {
    work = await store.cron.work(systemClock());
  } catch {
    console.error("scheduled(): work probe failed; running every job");
  }
  // A cutover owns the data (`read_only`: nothing may write after the final seq, the nightly dump
  // included). The probe carries the flag, so an idle tick is still one statement; a failed probe asks the flag's own (cached) read.
  if (work !== null ? work.cutoverMode !== null : await frozen(store)) {
    console.log("scheduled(): skipped, a cutover mode is on");
    return;
  }
  const run = work ?? { announce: true, reconcile: true, discord: true, dms: true };
  if (run.announce || run.reconcile) {
    await runJob("modqueue-notify", () => notifyPending(store, env, systemClock, fetch, { announce: run.announce, reconcile: run.reconcile }));
  }
  if (run.discord) await runJob("discord-interaction-actions", () => drainDiscordActions(store, env, systemClock));
  if (run.dms) await runJob("discord-moderation-dms", () => dispatchRejectionDms(store, env, systemClock));

  // [LDB-X2] The cmini import tick and the upstream diff tick both used to
  // run here (LDB-I27's kill switch had already turned both off since
  // 2026-09-15 -- pine's own upstream is gone for good). This dispatch now
  // only ever runs the nightly dump/prune job set below; there is nothing
  // left here to gate on an import switch.
  //
  // The old `0 3 * * *`: prune + the nightly dump, delegated to
  // `core/nightly.ts`'s `runNightly` so this exact job list is also what
  // `POST /v1/admin/nightly/tick` (routes/admin.ts) runs -- one job list,
  // two callers, never a second copy to drift out of sync (each of the
  // four still runs even if an earlier one this same minute throws --
  // `runNightly`'s own `runJob` guard). hour=3 stays the preferred slot,
  // unconditional (also where the three prunes run, on their own
  // unrelated-to-catch-up daily cadence); any other tick runs the dump
  // anyway once `dump.last_at` (`dump/write.ts`) is missing or >24h old
  // (LDB-D8) -- same dropped-dispatch protection as the diff, above.
  if (hour === 3 && minute === 0) {
    await runNightly(env, systemClock);
  } else if (dumpDue(work === null ? await readDumpState(store) : work.dumpState === null ? null : (JSON.parse(work.dumpState) as DumpState), at.toISOString())) {
    await runJob("dump-catchup", () => writeDump(env, systemClock));
  }
}

// Exported (not just the default) so tests/api/conformance.test.ts can
// enumerate `app.routes` -- the case set it requires is derived from the
// live route table, not copy-pasted alongside it.
export { app };

/** The work a deferred Discord ACK (type 5 or 6) leaves behind: the persisted actions, then the moderation DMs. */
export async function discordFollowUp(store: Store, env: Bindings): Promise<void> {
  await drainDiscordActions(store, env, systemClock);
  await runJob("discord-moderation-dms", () => dispatchRejectionDms(store, env, systemClock));
}

export default {
  fetch: app.fetch,
  scheduled,
};

// Test-only: LDB-A1's black-box enumeration walks `app.routes` to prove
// requireActorOnWrites gates every non-GET route (tests/auth/routes.test.ts).

// docs/decisions/32-author-modified-at.md (LDB-AD6..AD14): the admin correction of a record's
// dates, `POST /v1/admin/layouts/dates`. ~4,200 records imported from cmini carry wrong
// created_at / modified_at, and `author_modified_at` starts out null for all of them; this
// is the one route that sets any of the three after the fact.
//
// One record, one event: a changed record commits ONE `dates_corrected` event, INFORMATIONAL like
// `link_approved` (no rev, no `layout_rev` bump, no `layout_revs` row; the fold, the shadow
// follower and the dump apply it from its `after`). Its before/after snapshots carry the three
// dates, and its `detail` repeats them so a reader of the feed sees the correction at a glance. A record whose requested values already hold is a
// no-op: no event, no rev bump -- which is also what makes a retried batch idempotent.
//
// `layout_rev` is deliberately unchanged: no client shows these dates, and a rev bump would make
// every cache evict and every client holding the record answer `409 stale` once per correction.
// The head seq still moves, so the list, `full` and `/v1/meta` ETags change.
import type { Actor } from "../auth/actor";
import { badRequest } from "./errors";
import { appendDatesCorrection, type DatesSnapshot } from "./events";
import { readByIdWithFormats, type LayoutRow } from "./records";
import type { Clock } from "./time";
import type { StoreArg } from "../store/arg";

export const DATES_BATCH_MAX = 50;
const MAX_ATTEMPTS = 3;

export interface Dates {
  created_at: string;
  modified_at: string;
  author_modified_at: string | null;
}

type DateKey = keyof Dates;
const DATE_KEYS: readonly DateKey[] = ["created_at", "modified_at", "author_modified_at"];

export interface DatesItem {
  id: string;
  /** The new values; a key left out is kept. `author_modified_at: null` clears it. */
  set: Partial<Dates>;
  /** Compare-and-set: every key named must equal the record's current value, else the item is `stale`. */
  expect?: Partial<Dates>;
}

export type DatesOutcome = "corrected" | "no_op" | "stale" | "invalid" | "not_found" | "conflict";

export interface DatesResult {
  id: string;
  outcome: DatesOutcome;
  /** The record's dates before (absent for not_found). */
  before?: Dates;
  /** The dates after (corrected / no_op) or the dates that were refused (invalid). */
  after?: Dates;
  seq?: number;
  layout_rev?: number;
  reason?: string;
}

export interface DatesResponse {
  dry_run: boolean;
  counts: Record<DatesOutcome, number>;
  items: DatesResult[];
}

// UTC, whole seconds, trailing Z: the one shape a NEW value may have (a stored value may still carry
// milliseconds, a native write's own `now()`); a real calendar date, checked by a round trip.
const ISO_SECONDS_Z = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

export function parseDateValue(raw: unknown, param: string, nowMs: number): string {
  if (typeof raw !== "string" || !ISO_SECONDS_Z.test(raw)) throw badRequest(`'${param}' must be a UTC ISO-8601 time in whole seconds with a trailing Z (e.g. 2024-11-24T23:55:55Z)`, param);
  const ms = Date.parse(raw);
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 19) + "Z" !== raw) throw badRequest(`'${param}' is not a real calendar time`, param);
  if (ms > nowMs) throw badRequest(`'${param}' is in the future`, param);
  return raw;
}

function parsePartial(raw: unknown, param: string, nowMs: number, validate: boolean): Partial<Dates> {
  if (raw === undefined) return {};
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) throw badRequest(`'${param}' must be an object`, param);
  const out: Partial<Dates> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!(DATE_KEYS as readonly string[]).includes(k)) throw badRequest(`'${param}/${k}' is not a date field (created_at, modified_at, author_modified_at)`, `${param}/${k}`);
    if (k === "author_modified_at" && v === null) {
      out.author_modified_at = null;
    } else if (validate) {
      out[k as DateKey] = parseDateValue(v, `${param}/${k}`, nowMs) as never;
    } else {
      // an `expect` value is compared to what is stored, which may be any stored string
      if (typeof v !== "string") throw badRequest(`'${param}/${k}' must be a string${k === "author_modified_at" ? " or null" : ""}`, `${param}/${k}`);
      out[k as DateKey] = v as never;
    }
  }
  return out;
}

/** Parses and validates the request body; throws `400 bad_request` for anything malformed. Per-record rules (ordering) are checked later, against the stored values. */
export function parseDatesBody(body: unknown, nowMs: number): { items: DatesItem[]; dryRun: boolean } {
  if (body === null || typeof body !== "object" || Array.isArray(body)) throw badRequest("request body must be a JSON object", "/");
  const b = body as { items?: unknown; dry_run?: unknown };
  for (const k of Object.keys(b)) if (k !== "items" && k !== "dry_run") throw badRequest(`unknown field '${k}'`, `/${k}`);
  if (b.dry_run !== undefined && typeof b.dry_run !== "boolean") throw badRequest("`dry_run` must be a boolean", "/dry_run");
  if (!Array.isArray(b.items) || b.items.length === 0) throw badRequest("`items` must be a non-empty array", "/items");
  if (b.items.length > DATES_BATCH_MAX) throw badRequest(`at most ${DATES_BATCH_MAX} items per call (got ${b.items.length})`, "/items");
  const seen = new Set<string>();
  const items = b.items.map((raw, i): DatesItem => {
    const at = `/items/${i}`;
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) throw badRequest("an item must be an object", at);
    const o = raw as Record<string, unknown>;
    for (const k of Object.keys(o)) if (k !== "id" && k !== "expect" && !(DATE_KEYS as readonly string[]).includes(k)) throw badRequest(`unknown field '${k}'`, `${at}/${k}`);
    if (typeof o.id !== "string" || o.id.length === 0) throw badRequest("`id` must be a non-empty string", `${at}/id`);
    if (seen.has(o.id)) throw badRequest(`id '${o.id}' appears twice in one call`, `${at}/id`);
    seen.add(o.id);
    const set = parsePartial(Object.fromEntries(DATE_KEYS.filter((k) => o[k] !== undefined).map((k) => [k, o[k]])), at, nowMs, true);
    if (Object.keys(set).length === 0) throw badRequest("an item must set at least one of created_at, modified_at, author_modified_at", at);
    const expect = parsePartial(o.expect, `${at}/expect`, nowMs, false);
    return { id: o.id, set, ...(o.expect !== undefined ? { expect } : {}) };
  });
  return { items, dryRun: b.dry_run === true };
}

function datesOf(l: LayoutRow): Dates {
  return { created_at: l.created_at, modified_at: l.modified_at, author_modified_at: l.author_modified_at };
}

const ms = (iso: string): number => Date.parse(iso);

/** The reason these dates are not allowed together, or null. */
export function orderingProblem(d: Dates): string | null {
  if (ms(d.created_at) > ms(d.modified_at)) return "created_at is after modified_at";
  if (d.author_modified_at !== null && ms(d.created_at) > ms(d.author_modified_at)) return "created_at is after author_modified_at";
  return null;
}

function sameDates(a: Dates, b: Dates): boolean {
  return a.created_at === b.created_at && a.modified_at === b.modified_at && a.author_modified_at === b.author_modified_at;
}

async function correctOne(store: StoreArg, now: Clock, actor: Actor, item: DatesItem, dryRun: boolean): Promise<DatesResult> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const lwf = await readByIdWithFormats(store, item.id);
    if (lwf === null) return { id: item.id, outcome: "not_found", reason: `no layout with id '${item.id}'` };
    const layout = lwf.layout;
    const before = datesOf(layout);
    const after: Dates = { ...before, ...item.set };

    // Equal values first: a retried batch (whose `expect` is now stale) must read as done, not as refused.
    if (sameDates(before, after)) return { id: item.id, outcome: "no_op", before, after };

    if (item.expect !== undefined) {
      const wrong = DATE_KEYS.filter((k) => k in item.expect! && item.expect![k] !== before[k]);
      if (wrong.length > 0) return { id: item.id, outcome: "stale", before, after, reason: `${wrong.join(", ")} no longer ${wrong.length === 1 ? "has" : "have"} the expected value` };
    }
    const problem = orderingProblem(after);
    if (problem !== null) return { id: item.id, outcome: "invalid", before, after, reason: problem };
    if (dryRun) return { id: item.id, outcome: "corrected", before, after };

    const snap = (d: Dates): DatesSnapshot => ({ scope: "dates", ...d });
    const done = await appendDatesCorrection(store, now, {
      layoutId: layout.id,
      before: snap(before),
      after: snap(after),
      actor: actor.user_id,
      via: actor.via,
      source: { client: actor.source_client, version: null },
      detail: { before, after, admin: actor.user_id },
    });
    if (done === null) continue; // the dates changed between the read and the update: read again
    return { id: item.id, outcome: "corrected", before, after, seq: done.seq, layout_rev: layout.layout_rev };
  }
  return { id: item.id, outcome: "conflict", reason: "the record kept changing under the correction; retry the call" };
}

export async function correctDates(store: StoreArg, now: Clock, actor: Actor, items: DatesItem[], dryRun: boolean): Promise<DatesResponse> {
  const out: DatesResult[] = [];
  for (const item of items) out.push(await correctOne(store, now, actor, item, dryRun));
  const counts: Record<DatesOutcome, number> = { corrected: 0, no_op: 0, stale: 0, invalid: 0, not_found: 0, conflict: 0 };
  for (const r of out) counts[r.outcome] += 1;
  return { dry_run: dryRun, counts, items: out };
}

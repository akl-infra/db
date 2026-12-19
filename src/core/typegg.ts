// TypeGG race-history donations (docs/decisions/34-typegg-donations.md): the
// portal (a registered client holding the `typegg:donate` service cap) stages a
// donor's files with presigned PUTs, then commits them as that TypeGG user's
// ONE current donation, or withdraws it. `routes/typegg.ts` is glue only
// (LDB-W1): every check and every storage call for these verbs lives here, the
// SQL in store/d1/typegg.ts, the object calls behind platform/typegg.ts.
//
// Atomicity (LDB-TG3/TG4): a commit checks everything first (the upload, the
// segments' layout revisions, every staged object's size and checksum), copies
// the staged files to the new donation's folder, and only then swaps the row in
// one batch; the previous donation's files are deleted only after the swap
// landed. A failure anywhere before the swap leaves the previous donation --
// row and files -- exactly as it was.
//
// Deletes are never lost (LDB-TG14): the swap and the withdraw record the
// removed donation's file keys in `typegg_trash` in the SAME batch, then
// delete them inline and clear the rows; a failed or interrupted delete is
// retried by `reconcileTypegg` (the nightly `typegg-reconcile` job, which
// also sweeps typegg/donations/ for folders a newer donation of the same
// user superseded, past a safety window and behind several tripwires).
// Nothing is ever deleted while its donation id is current, and while a restore has paused the reconcile (LDB-TG16)
// only a retired (replaced or withdrawn) donation's files are (by the drain, or inline by the withdraw itself).
import type { Actor } from "../auth/actor";
import { canonical } from "./canonical";
import { badRequest, donationConflict, invalidAlts, missingCap, notFound, rateLimited, typeggUnavailable, unknownLayoutRev, uploadExpired, uploadMismatch } from "./errors";
import { take } from "./ratelimit";
import type { Clock } from "./time";
import { get as getFormat } from "../formats/registry";
import { donationKey, parseDonationKey, stagingKey, TYPEGG_FILE_KINDS, TYPEGG_USER_ID_RE, type TypeggFileKind, type TypeggObjects } from "../platform/typegg";
import type { TypeggDonationBody, TypeggSegmentBody, TypeggUploadBody } from "../routes/schemas";
import type { Store, TypeggDonationRow } from "../store/port";

/** [LDB-TG7] A staged upload (its row and its PUT URLs) lives this long. */
export const UPLOAD_TTL_SECONDS = 15 * 60;
/** A file redirect's presigned GET lives this long. */
export const DOWNLOAD_TTL_SECONDS = 5 * 60;
/** [LDB-TG9] Writes per TypeGG user (uploads and commits together; a withdraw is never limited) per window. */
export const TYPEGG_USER_LIMIT = 20;
export const TYPEGG_USER_WINDOW_SECONDS = 3600;
export const MAX_FILE_BYTES = 512 * 1024 * 1024;

export interface TypeggDeps {
  store: Store;
  objects: TypeggObjects | undefined;
  now: Clock;
  ulid: () => string;
  /** Test-only override of the per-user limit (env.TEST_TYPEGG_LIMIT). */
  limit?: number;
}

export interface FileFact {
  bytes: number;
  sha256: string;
}
export type DonationFiles = { raw: FileFact; clean?: FileFact };

export interface DonationSegment {
  layoutId: string;
  layoutRev: number;
  from: string;
  to: string | null;
  board: "rowstag" | "ortho";
  altsMode: "none" | "layout" | "custom" | "many";
  alts?: unknown[];
}

/** The public record: `GET /v1/typegg/donations` items and the commit's 200. */
export interface DonationWire {
  donationId: string;
  username: string;
  typeggUserId: string;
  races: number;
  firstRaceAt: string | null;
  lastRaceAt: string | null;
  segments: DonationSegment[];
  files: DonationFiles;
  cleanEngine: string | null;
  createdAt: string;
}

export function donationToWire(row: TypeggDonationRow): DonationWire {
  return {
    donationId: row.donation_id,
    username: row.username,
    typeggUserId: row.typegg_user_id,
    races: row.races,
    firstRaceAt: row.first_race_at,
    lastRaceAt: row.last_race_at,
    segments: JSON.parse(row.segments_json) as DonationSegment[],
    files: JSON.parse(row.files_json) as DonationFiles,
    cleanEngine: row.clean_engine,
    createdAt: row.created_at,
  };
}

// --- the gate and the limit --------------------------------------------------

/** [LDB-TG1] Only the service lane with the cap reaches a typegg write (a Discord bearer or an acting client is refused). */
export function requireDonor(actor: Actor): void {
  if (actor.service !== "typegg:donate") throw missingCap("typegg:donate");
}

/** [LDB-TG9] One hit on the TypeGG user's own counter; counted whether or not the write then succeeds. */
async function limitUser(deps: TypeggDeps, typeggUserId: string): Promise<void> {
  const limit = deps.limit ?? TYPEGG_USER_LIMIT;
  const r = await take(deps.store, deps.now, `typegg:${typeggUserId}`, limit, TYPEGG_USER_WINDOW_SECONDS);
  if (!r.allowed) throw rateLimited(limit, TYPEGG_USER_WINDOW_SECONDS, r.retryAfter, "typegg_user");
}

function objectsOf(deps: TypeggDeps): TypeggObjects {
  if (deps.objects === undefined) throw typeggUnavailable();
  return deps.objects;
}

export function validateTypeggUserId(raw: string, param: string): string {
  if (!TYPEGG_USER_ID_RE.test(raw)) throw badRequest(`'${param}' must be a TypeGG user id (1-64 of A-Z, a-z, 0-9, _ and -)`, param);
  return raw;
}

// --- pure validators (LDB-TG3) ---------------------------------------------------

/** The upload's files: kinds unique, `raw` present; answered in kind order (raw, then clean). */
export function validateUploadFiles(files: TypeggUploadBody["files"]): { kind: TypeggFileKind; bytes: number; sha256: string }[] {
  const kinds = files.map((f) => f.kind);
  if (new Set(kinds).size !== kinds.length) throw badRequest("each file kind may appear once", "/files");
  if (!kinds.includes("raw")) throw badRequest("a donation always has a 'raw' file", "/files");
  return TYPEGG_FILE_KINDS.flatMap((k) => files.filter((f) => f.kind === k).map((f) => ({ kind: k, bytes: f.bytes, sha256: f.sha256 })));
}

const USERNAME_RE = /^[^\s/\\\u0000-\u001f\u007f]{1,64}$/u;

function validDate(d: string): boolean {
  const t = Date.parse(`${d}T00:00:00.000Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === d;
}

function validInstant(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}T/.test(s) && !Number.isNaN(Date.parse(s));
}

/** Everything a commit body needs beyond its schema that does not touch storage. Answers the normalized segments. */
export function validateDonationFields(body: TypeggDonationBody): DonationSegment[] {
  if (!USERNAME_RE.test(body.username)) throw badRequest("'username' must be 1-64 characters with no space, slash or control character", "/username");
  for (const [field, v] of [["firstRaceAt", body.firstRaceAt], ["lastRaceAt", body.lastRaceAt]] as const) {
    if (v !== null && !validInstant(v)) throw badRequest(`'${field}' must be an ISO-8601 timestamp or null`, `/${field}`);
  }
  if (body.firstRaceAt !== null && body.lastRaceAt !== null && Date.parse(body.firstRaceAt) > Date.parse(body.lastRaceAt)) {
    throw badRequest("'firstRaceAt' is after 'lastRaceAt'", "/firstRaceAt");
  }
  return body.segments.map((s: TypeggSegmentBody, i: number): DonationSegment => {
    if (!validDate(s.from)) throw badRequest(`segment ${i}: 'from' is not a calendar date`, `/segments/${i}/from`);
    if (s.to !== null && !validDate(s.to)) throw badRequest(`segment ${i}: 'to' is not a calendar date`, `/segments/${i}/to`);
    if (s.to !== null && s.to < s.from) throw badRequest(`segment ${i}: 'to' is before 'from'`, `/segments/${i}/to`);
    if (s.altsMode === "custom" && s.alts === undefined) throw badRequest(`segment ${i}: altsMode 'custom' needs 'alts'`, `/segments/${i}/alts`);
    if (s.altsMode !== "custom" && s.alts !== undefined) throw badRequest(`segment ${i}: 'alts' is only for altsMode 'custom'`, `/segments/${i}/alts`);
    return { layoutId: s.layoutId, layoutRev: s.layoutRev, from: s.from, to: s.to, board: s.board, altsMode: s.altsMode, ...(s.alts !== undefined ? { alts: s.alts } : {}) };
  });
}

/** [LDB-TG3] Every segment's layout revision exists (a tombstoned layout's too); a custom segment's alts validate on it. */
async function checkSegments(store: Store, segments: DonationSegment[]): Promise<void> {
  const missing: number[] = [];
  const payloads = new Map<string, Promise<{ format: string; payloadJson: string } | null>>();
  for (const [i, s] of segments.entries()) {
    const k = `${s.layoutId}/${s.layoutRev}`;
    if (!payloads.has(k)) payloads.set(k, store.layouts.revisionPayload(s.layoutId, "spark", s.layoutRev));
    const rev = await payloads.get(k)!;
    if (rev === null) {
      missing.push(i);
      continue;
    }
    if (s.alts === undefined) continue;
    const mod = getFormat(rev.format);
    const edited = mod?.edits?.setAlts?.(JSON.parse(rev.payloadJson), s.alts);
    if (edited === undefined) throw invalidAlts(i, `segment ${i}: format '${rev.format}' has no alts`);
    if (typeof edited === "object" && edited !== null && "error" in edited) throw invalidAlts(i, `segment ${i}: ${(edited as { error: { message: string } }).error.message}`);
    const v = mod!.validate(edited);
    if (!v.ok) throw invalidAlts(i, `segment ${i}: ${v.error.message}`);
  }
  if (missing.length > 0) throw unknownLayoutRev(missing);
}

// --- the verbs ----------------------------------------------------------------------

export interface UploadWire {
  uploadId: string;
  expiresAt: string;
  puts: Partial<Record<TypeggFileKind, { url: string; headers: Record<string, string> }>>;
}

/** `POST /v1/typegg/uploads`: record what will be staged, and presign one PUT per file (LDB-TG7: 15 minutes). */
export async function createUpload(deps: TypeggDeps, actor: Actor, body: TypeggUploadBody): Promise<UploadWire> {
  requireDonor(actor);
  const typeggUserId = validateTypeggUserId(body.typeggUserId, "/typeggUserId");
  const files = validateUploadFiles(body.files);
  const objects = objectsOf(deps);
  await limitUser(deps, typeggUserId);
  const at = deps.now();
  const expiresAt = new Date(Date.parse(at) + UPLOAD_TTL_SECONDS * 1000).toISOString();
  const uploadId = deps.ulid();
  // Housekeeping on the way: upload rows already past their expiry are worthless (their objects expire by lifecycle).
  await deps.store.typegg.pruneUploads(at);
  await deps.store.typegg.insertUpload({ id: uploadId, typegg_user_id: typeggUserId, files_json: canonical(files), via: actor.via, created_at: at, expires_at: expiresAt });
  const puts: UploadWire["puts"] = {};
  for (const f of files) puts[f.kind] = await objects.presignPut(stagingKey(uploadId, f.kind), { bytes: f.bytes, sha256: f.sha256 }, UPLOAD_TTL_SECONDS);
  return { uploadId, expiresAt, puts };
}

/** Best-effort deletes after the fact: answers the keys that went; a failure is one alarm line each (the trash row, if any, stays for the reconcile). */
async function deleteQuietly(objects: TypeggObjects, keys: string[]): Promise<string[]> {
  const gone: string[] = [];
  for (const key of keys) {
    try {
      await objects.delete(key);
      gone.push(key);
    } catch (e) {
      // handled: the key stays pending in typegg_trash (or is unreferenced); the nightly reconcile retries it
      console.error(`akldb-alarm: typegg-orphan: typegg/${key}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return gone;
}

/** Record keys as pending deletes without failing the caller (the reconcile's sweep still finds them if this fails too). */
async function trashQuietly(deps: TypeggDeps, keys: string[]): Promise<void> {
  try {
    await deps.store.typegg.trash(keys, deps.now());
  } catch (e) {
    // handled: an unreferenced object under donations/ is still swept by the reconcile once past its safety window
    console.error(`akldb-alarm: typegg-trash: ${keys.map((k) => `typegg/${k}`).join(", ")}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** Delete keys already recorded in typegg_trash, and clear the rows of those that went (inline after a swap or withdraw). */
async function drainKeys(deps: TypeggDeps, objects: TypeggObjects, keys: string[]): Promise<void> {
  const gone = await deleteQuietly(objects, keys);
  try {
    await deps.store.typegg.untrash(gone);
  } catch (e) {
    // handled: a pending row whose object is already gone costs the reconcile one idempotent delete
    console.error(`typegg: untrash failed (the reconcile clears it): ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** `POST /v1/typegg/donations`: verify, copy, swap, then clean up (see the file comment). */
export async function commitDonation(deps: TypeggDeps, actor: Actor, body: TypeggDonationBody): Promise<DonationWire> {
  requireDonor(actor);
  const typeggUserId = validateTypeggUserId(body.typeggUserId, "/typeggUserId");
  const segments = validateDonationFields(body);
  const objects = objectsOf(deps);
  await limitUser(deps, typeggUserId);
  const { store } = deps;

  const at = deps.now();
  const upload = await store.typegg.upload(body.uploadId);
  if (upload === null || upload.typegg_user_id !== typeggUserId || upload.expires_at <= at) throw uploadExpired(body.uploadId);
  if (body.cleanEngine !== undefined && !(JSON.parse(upload.files_json) as { kind: string }[]).some((f) => f.kind === "clean")) {
    throw badRequest("'cleanEngine' names the builder of a clean file, and this upload has none", "/cleanEngine");
  }

  await checkSegments(store, segments);

  // [LDB-TG3] every staged object exactly as declared
  const declared = JSON.parse(upload.files_json) as { kind: TypeggFileKind; bytes: number; sha256: string }[];
  const heads = await Promise.all(declared.map((f) => objects.head(stagingKey(upload.id, f.kind))));
  const problems: { kind: string; problem: "missing" | "size" | "checksum" }[] = [];
  declared.forEach((f, i) => {
    const h = heads[i]!;
    if (h === null) problems.push({ kind: f.kind, problem: "missing" });
    else if (h.bytes !== f.bytes) problems.push({ kind: f.kind, problem: "size" });
    else if (h.sha256 !== f.sha256) problems.push({ kind: f.kind, problem: "checksum" });
  });
  if (problems.length > 0) throw uploadMismatch(problems);

  const previous = await store.typegg.current(typeggUserId);
  const donationId = deps.ulid();
  // The files copy side by side (a server-side copy of a large file takes seconds, and the request has ~35 s in all).
  const targets = declared.map((f) => donationKey(typeggUserId, donationId, f.kind));
  const copies = await Promise.allSettled(declared.map((f, i) => objects.copy(stagingKey(upload.id, f.kind), targets[i]!)));
  const failed = copies.find((r): r is PromiseRejectedResult => r.status === "rejected");
  if (failed !== undefined) {
    console.error(`typegg commit: copy failed for upload ${upload.id}: ${failed.reason instanceof Error ? failed.reason.message : String(failed.reason)}`);
    // [LDB-TG14] EVERY target, not just the copies that answered: a copy that timed out on our side can still land on S3
    // afterwards. The trash rows stay (no untrash) so the reconcile deletes a late arrival; this id never becomes current.
    await trashQuietly(deps, targets);
    await deleteQuietly(objects, targets);
    throw typeggUnavailable();
  }

  const files: DonationFiles = { raw: { bytes: 0, sha256: "" } };
  for (const f of declared) files[f.kind] = { bytes: f.bytes, sha256: f.sha256 };
  const row: TypeggDonationRow = {
    typegg_user_id: typeggUserId,
    donation_id: donationId,
    username: body.username,
    races: body.races,
    first_race_at: body.firstRaceAt,
    last_race_at: body.lastRaceAt,
    segments_json: canonical(segments),
    files_json: canonical(files),
    clean_engine: body.cleanEngine ?? null,
    via: actor.via,
    created_at: at,
  };
  const replaced = previous === null ? [] : filesOf(previous).map((k) => donationKey(previous.typegg_user_id, previous.donation_id, k));
  // [LDB-TG4] the swap: one batch, conditional on the upload and on the previous donation still being current;
  // [LDB-TG14] the replaced donation's files become pending deletes in that same batch
  let swapped: boolean;
  try {
    swapped = await store.typegg.commit({ row, uploadId: upload.id, nowIso: at, previousDonationId: previous?.donation_id ?? null, trash: replaced });
  } catch (e) {
    // [LDB-TG15] An error here is ambiguous: the batch may have landed. Read back; if this donation is current, it did.
    let landed: boolean | null;
    try {
      landed = (await store.typegg.current(typeggUserId))?.donation_id === donationId;
    } catch {
      landed = null; // handled: unknown either way, so nothing is deleted; the reconcile settles it
    }
    if (landed !== true) {
      // Not current now, but it could still land (an in-flight write): never delete inline; the reconcile deletes these
      // only while the id is not current. When even the read failed, record nothing (the sweep still covers them).
      if (landed === false) await trashQuietly(deps, targets);
      throw e;
    }
    swapped = true;
  }
  if (!swapped) {
    // A definite "no": nothing was written and this id can never become current.
    await deleteQuietly(objects, targets);
    const still = await store.typegg.upload(upload.id);
    if (still === null || still.expires_at <= deps.now()) throw uploadExpired(upload.id);
    throw donationConflict(typeggUserId);
  }

  // After the swap: the staged copies (they also expire by lifecycle), then the replaced donation's files (LDB-TG5) --
  // [LDB-TG16] unless a restore has paused the reconcile: then they stay pending in typegg_trash, and the reconcile's
  // drain deletes them (the swap retired the replaced id, so no restore brings it back). Deliberately conservative: the
  // commit deletes nothing on its own while a restore may be rewriting the table under it.
  await deleteQuietly(objects, declared.map((f) => stagingKey(upload.id, f.kind)));
  if (replaced.length > 0 && !(await restorePaused(deps.store))) await drainKeys(deps, objects, replaced);
  return donationToWire(row);
}

/** Whether a restore's pause marker (LDB-TG16) is set; a failed read counts as paused (nothing is deleted on a guess). */
async function restorePaused(store: Store): Promise<boolean> {
  try {
    return (await store.typegg.sweepPause()) !== null;
  } catch (e) {
    // handled: the replaced files stay pending in typegg_trash and the nightly reconcile deletes them
    console.error(`typegg: reading the restore pause failed (the reconcile deletes the replaced files): ${e instanceof Error ? e.message : String(e)}`);
    return true;
  }
}

function filesOf(row: TypeggDonationRow): TypeggFileKind[] {
  const files = JSON.parse(row.files_json) as DonationFiles;
  return TYPEGG_FILE_KINDS.filter((k) => files[k] !== undefined);
}

/**
 * `DELETE /v1/typegg/donations/:typeggUserId` (LDB-TG6): the row (and the user's staged upload rows) with the files as
 * pending deletes in one batch, then the files. Idempotent, and never rate-limited: a donor can always take their data back.
 */
export async function withdrawDonation(deps: TypeggDeps, actor: Actor, rawUserId: string): Promise<void> {
  requireDonor(actor);
  const typeggUserId = validateTypeggUserId(rawUserId, "typeggUserId");
  const objects = objectsOf(deps);
  const previous = await deps.store.typegg.current(typeggUserId);
  const keys = previous === null ? [] : filesOf(previous).map((k) => donationKey(previous.typegg_user_id, previous.donation_id, k));
  const gone = await deps.store.typegg.withdraw(typeggUserId, previous?.donation_id ?? null, keys, deps.now());
  if (previous === null) return;
  if (!gone) throw donationConflict(typeggUserId);
  await drainKeys(deps, objects, keys);
}

// --- the reconcile (LDB-TG14) ------------------------------------------------------

/** An unreferenced folder under donations/ is considered only once its newest object is this old (a commit in flight copies minutes before its swap). */
export const SWEEP_MIN_AGE_SECONDS = 24 * 3600;
/** At most this many pending deletes are drained per run (never-tried first, then least recently tried); the rest wait. */
export const DRAIN_BATCH = 500;
/** At most this many objects are listed per run. */
export const LIST_MAX = 20_000;
/** More unreferenced old folders than this in one run deletes NOTHING (an alarm instead), whatever the ratio below allows. */
export const SWEEP_MAX_DELETES = 100;
/**
 * More than this share of the listed folders unreferenced (past the safety window) deletes NOTHING: a healthy bucket has
 * almost none, so many means the database or the listing is wrong (an empty, partial or older table). At least
 * `SWEEP_MIN_ALLOWED` folder is always allowed, so one orphan in a tiny bucket does not stop the sweep for good.
 */
export const SWEEP_MAX_UNREFERENCED_SHARE = 0.1;
export const SWEEP_MIN_ALLOWED = 1;
/** [LDB-TG16] A restore pauses the sweep this long, counted from the first reconcile that sees its marker. */
export const SWEEP_PAUSE_AFTER_RESTORE_SECONDS = 3 * 24 * 3600;

export interface ReconcileReport {
  drained: number;
  kept: number;
  /** Pending deletes left for after a restore's pause (LDB-TG16): their donation is not current, but a restore may bring it back. */
  deferred: number;
  failed: number;
  swept: number;
  /** Unreferenced old folders the sweep may never delete (no row for the user, or newer than the user's donation): alarmed. */
  held: number;
  /** null: the sweep ran; else why it deleted nothing. */
  sweepSkipped: null | "list_truncated" | "paused" | "no_rows" | "too_many";
}

/**
 * The sweep's pause (LDB-TG16): a restore writes `"restore"` first thing; the first run that sees it turns it into an
 * instant `SWEEP_PAUSE_AFTER_RESTORE_SECONDS` later; a run past that instant clears it. Answers the instant while paused.
 */
async function sweepPausedUntil(store: Store, nowIso: string): Promise<string | null> {
  const marker = await store.typegg.sweepPause();
  if (marker === null) return null;
  const until = Date.parse(marker);
  if (marker === "restore" || Number.isNaN(until)) {
    const next = new Date(Date.parse(nowIso) + SWEEP_PAUSE_AFTER_RESTORE_SECONDS * 1000).toISOString();
    await store.typegg.setSweepPause(next);
    return next;
  }
  if (Date.parse(nowIso) < until) return marker;
  await store.typegg.setSweepPause(null);
  return null;
}

/**
 * The nightly `typegg-reconcile` job (core/nightly.ts).
 *
 * (0) Read the restore pause (LDB-TG16) before anything else.
 *
 * (1) Drain `typegg_trash`, up to `DRAIN_BATCH` rows, never-tried first: delete each pending key unless its donation id
 * is current (then just forget the row), clearing the rows of the deletes that went and noting the failures
 * (`retryLater`), so failing rows rotate to the back. While a restore's pause marker is set (from before the run or
 * seen during it), only keys of a RETIRED donation (`retired`: replaced or withdrawn) are deleted; the rest stay
 * pending (`deferred`), because a restore in progress may bring their donation back (a landed ambiguous commit whose
 * row the restore emptied).
 *
 * (2) Sweep `typegg/donations/` for files no row references, grouped by folder (`<user>/<donationId>/`). Only an OLD
 * folder (its newest object past `SWEEP_MIN_AGE_SECONDS`) whose donation id is OLDER than the same user's current
 * donation id (ULIDs sort by time) is deleted: it was superseded. A folder whose user has no row, or whose id is newer
 * than the user's row (a commit that never landed; a restored older table), is never deleted here, only alarmed
 * (`held`). The whole sweep deletes nothing, and raises one `akldb-alarm: typegg-sweep:` line, when the listing was cut
 * short, a restore paused it (LDB-TG16), no donation row exists while folders do, or the old unreferenced folders are
 * more than `SWEEP_MAX_UNREFERENCED_SHARE` of the listed ones (at least `SWEEP_MIN_ALLOWED`) or `SWEEP_MAX_DELETES`.
 * No bucket (Workers): nothing to do.
 */
export async function reconcileTypegg(deps: { store: Store; objects: TypeggObjects | undefined; now: Clock }): Promise<ReconcileReport | null> {
  const { store, objects } = deps;
  if (objects === undefined) return null;
  const report: ReconcileReport = { drained: 0, kept: 0, deferred: 0, failed: 0, swept: 0, held: 0, sweepSkipped: null };
  const log = (): void => {
    if (report.drained + report.swept + report.kept + report.deferred + report.failed + report.held > 0 || report.sweepSkipped !== null) console.log(`typegg-reconcile: ${JSON.stringify(report)}`);
  };

  // [LDB-TG16] The pause FIRST: while a restore is running (or paused us), typegg_donations is empty, partial or older,
  // so "not current" proves nothing and the drain may delete only files of RETIRED donations (which no restore brings
  // back); everything else stays pending until the pause is over.
  const pausedUntil = await sweepPausedUntil(store, deps.now());
  let paused = pausedUntil !== null;

  const pending = await store.typegg.trashed(DRAIN_BATCH);
  const forget: string[] = [];
  const retry: string[] = [];
  for (const row of pending) {
    const parsed = parseDonationKey(row.key);
    if (parsed !== null && (await store.typegg.current(parsed.typeggUserId))?.donation_id === parsed.donationId) {
      forget.push(row.key); // its donation landed after all (an ambiguous commit) or was restored: the file is live, never delete it
      report.kept++;
      continue;
    }
    // Read AFTER the current-row check: a restore writes its marker before it deletes a row, so a row that read as not
    // current because a restore just emptied the table is always followed by a marker read that sees the restore.
    if (!paused && (await store.typegg.sweepPause()) !== null) paused = true;
    if (paused && (parsed === null || !(await store.typegg.retired(parsed.donationId)))) {
      report.deferred++; // the row stays as it is (not noted as a failure): the first run after the pause drains it
      continue;
    }
    try {
      await objects.delete(row.key);
      forget.push(row.key);
      report.drained++;
    } catch (e) {
      report.failed++;
      retry.push(row.key);
      // handled: the row stays pending (rotated behind untried rows) and a later run retries it; the alarm line names it
      console.error(`akldb-alarm: typegg-orphan: typegg/${row.key}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  await store.typegg.untrash(forget);
  await store.typegg.retryLater(retry, deps.now());

  const skip = (why: NonNullable<ReconcileReport["sweepSkipped"]>, message: string): ReconcileReport => {
    report.sweepSkipped = why;
    // a pause after a restore is expected (a plain line); every other skip is an alarm
    if (why === "paused") console.log(`typegg-sweep: ${message}`);
    else console.error(`akldb-alarm: typegg-sweep: ${message}`);
    log();
    return report;
  };

  if (pausedUntil !== null) return skip("paused", `paused until ${pausedUntil} after a restore; deleted no folder and only retired donations' pending files`);
  if (paused) return skip("paused", "a restore started during the drain; deleted no folder");

  // The sweep: re-read the current rows AFTER listing, so a donation committed while we listed is never taken as unreferenced.
  const listed = await objects.listDonations(LIST_MAX);
  if (listed.truncated) return skip("list_truncated", `more than ${LIST_MAX} objects under typegg/donations/ (or the listing was cut short); deleted none`);
  const rows = await store.typegg.list();
  const currentOf = new Map(rows.map((r) => [r.typegg_user_id, r.donation_id]));

  interface Folder { typeggUserId: string; donationId: string; keys: string[]; newest: number }
  const folders = new Map<string, Folder>();
  for (const o of listed.objects) {
    const parsed = parseDonationKey(o.key);
    if (parsed === null) continue;
    const id = `${parsed.typeggUserId}/${parsed.donationId}`;
    const f = folders.get(id) ?? { typeggUserId: parsed.typeggUserId, donationId: parsed.donationId, keys: [], newest: -Infinity };
    f.keys.push(o.key);
    const modified = Date.parse(o.lastModified);
    // an unreadable LastModified counts as brand new: never old enough to sweep
    f.newest = Math.max(f.newest, Number.isNaN(modified) ? Infinity : modified);
    folders.set(id, f);
  }
  if (folders.size === 0) {
    log();
    return report;
  }
  if (rows.length === 0) return skip("no_rows", `${folders.size} folders under typegg/donations/ and no donation row at all; deleted none, check the database`);

  const cutoff = Date.parse(deps.now()) - SWEEP_MIN_AGE_SECONDS * 1000;
  const unreferenced = [...folders.values()].filter((f) => currentOf.get(f.typeggUserId) !== f.donationId && f.newest < cutoff);
  const allowed = Math.min(SWEEP_MAX_DELETES, Math.max(SWEEP_MIN_ALLOWED, Math.floor(folders.size * SWEEP_MAX_UNREFERENCED_SHARE)));
  if (unreferenced.length > allowed) {
    return skip("too_many", `${unreferenced.length} of ${folders.size} folders under typegg/donations/ are unreferenced (more than ${allowed}); deleted none, check the database before deleting by hand`);
  }

  const held: string[] = [];
  for (const f of unreferenced) {
    const current = currentOf.get(f.typeggUserId);
    if (current === undefined || f.donationId > current) {
      held.push(`typegg/donations/${f.typeggUserId}/${f.donationId}/ (${current === undefined ? "no donation row" : `newer than ${current}`})`);
      continue;
    }
    // Re-check the pause right before deleting: a restore that started since the check above has written its marker.
    if ((await store.typegg.sweepPause()) !== null) return skip("paused", "a restore started during the sweep; deleted no more");
    for (const key of f.keys) {
      try {
        await objects.delete(key);
        report.swept++;
      } catch (e) {
        report.failed++;
        // handled: still superseded next run, so the next sweep retries it; the alarm line names it
        console.error(`akldb-alarm: typegg-orphan: typegg/${key}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }
  if (held.length > 0) {
    report.held = held.length;
    console.error(`akldb-alarm: typegg-sweep: ${held.length} unreferenced folders the sweep never deletes (check by hand): ${held.slice(0, 20).join(", ")}${held.length > 20 ? ", ..." : ""}`);
  }
  log();
  return report;
}

/** `GET /v1/typegg/donations`: every current donation, newest first. */
export async function listDonations(store: Store): Promise<DonationWire[]> {
  return (await store.typegg.list()).map(donationToWire);
}

/** `GET /v1/typegg/donations/:username/:kind`: a presigned GET of that donor's file (the newest donation under that name). */
export async function donationFileUrl(deps: TypeggDeps, username: string, kind: string): Promise<string> {
  if (!(TYPEGG_FILE_KINDS as readonly string[]).includes(kind)) throw badRequest(`unknown file kind '${kind}' (expected raw or clean)`, "kind");
  const row = await deps.store.typegg.byUsername(username);
  if (row === null) throw notFound(`no donation by '${username}'`, username);
  const files = JSON.parse(row.files_json) as DonationFiles;
  if (files[kind as TypeggFileKind] === undefined) throw notFound(`the donation by '${username}' has no ${kind} file`, username);
  const objects = objectsOf(deps);
  return objects.presignGet(donationKey(row.typegg_user_id, row.donation_id, kind as TypeggFileKind), DOWNLOAD_TTL_SECONDS, `${row.username}-${kind}.ndjson.gz`);
}

export const _forTests = { MAX_FILE_BYTES };

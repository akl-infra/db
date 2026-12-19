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
import type { Actor } from "../auth/actor";
import { canonical } from "./canonical";
import { badRequest, donationConflict, invalidAlts, missingCap, notFound, rateLimited, typeggUnavailable, unknownLayoutRev, uploadExpired, uploadMismatch } from "./errors";
import { take } from "./ratelimit";
import type { Clock } from "./time";
import { get as getFormat } from "../formats/registry";
import { donationKey, stagingKey, TYPEGG_FILE_KINDS, TYPEGG_USER_ID_RE, type TypeggFileKind, type TypeggObjects } from "../platform/typegg";
import type { TypeggDonationBody, TypeggSegmentBody, TypeggUploadBody } from "../routes/schemas";
import type { Store, TypeggDonationRow } from "../store/port";

/** [LDB-TG7] A staged upload (its row and its PUT URLs) lives this long. */
export const UPLOAD_TTL_SECONDS = 15 * 60;
/** A file redirect's presigned GET lives this long. */
export const DOWNLOAD_TTL_SECONDS = 5 * 60;
/** [LDB-TG9] Writes per TypeGG user (uploads, commits and withdraws together) per window. */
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

/** Best-effort deletes after the fact: a failure leaves an orphan no route can reach, raised as one alarm line each. */
async function deleteQuietly(objects: TypeggObjects, keys: string[]): Promise<void> {
  for (const key of keys) {
    try {
      await objects.delete(key);
    } catch (e) {
      // handled: an unreachable orphan, not a correctness problem; the alarm line names it for a manual delete
      console.error(`akldb-alarm: typegg-orphan: typegg/${key}: ${e instanceof Error ? e.message : String(e)}`);
    }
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
  const copied = targets.filter((_, i) => copies[i]!.status === "fulfilled");
  const failed = copies.find((r): r is PromiseRejectedResult => r.status === "rejected");
  if (failed !== undefined) {
    console.error(`typegg commit: copy failed for upload ${upload.id}: ${failed.reason instanceof Error ? failed.reason.message : String(failed.reason)}`);
    await deleteQuietly(objects, copied);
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
  // [LDB-TG4] the swap: one batch, conditional on the upload and on the previous donation still being current
  let swapped: boolean;
  try {
    swapped = await store.typegg.commit({ row, uploadId: upload.id, nowIso: at, previousDonationId: previous?.donation_id ?? null });
  } catch (e) {
    await deleteQuietly(objects, copied);
    throw e;
  }
  if (!swapped) {
    await deleteQuietly(objects, copied);
    const still = await store.typegg.upload(upload.id);
    if (still === null || still.expires_at <= deps.now()) throw uploadExpired(upload.id);
    throw donationConflict(typeggUserId);
  }

  // After the swap: the staged copies, then the replaced donation's files (LDB-TG5).
  await deleteQuietly(objects, declared.map((f) => stagingKey(upload.id, f.kind)));
  if (previous !== null) await deleteQuietly(objects, filesOf(previous).map((k) => donationKey(previous.typegg_user_id, previous.donation_id, k)));
  return donationToWire(row);
}

function filesOf(row: TypeggDonationRow): TypeggFileKind[] {
  const files = JSON.parse(row.files_json) as DonationFiles;
  return TYPEGG_FILE_KINDS.filter((k) => files[k] !== undefined);
}

/** `DELETE /v1/typegg/donations/:typeggUserId` (LDB-TG6): the row (and the user's staged upload rows), then the files. Idempotent. */
export async function withdrawDonation(deps: TypeggDeps, actor: Actor, rawUserId: string): Promise<void> {
  requireDonor(actor);
  const typeggUserId = validateTypeggUserId(rawUserId, "typeggUserId");
  const objects = objectsOf(deps);
  await limitUser(deps, typeggUserId);
  const previous = await deps.store.typegg.current(typeggUserId);
  const gone = await deps.store.typegg.withdraw(typeggUserId, previous?.donation_id ?? null);
  if (previous === null) return;
  if (!gone) throw donationConflict(typeggUserId);
  await deleteQuietly(objects, filesOf(previous).map((k) => donationKey(previous.typegg_user_id, previous.donation_id, k)));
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

// The TypeGG object port (docs/decisions/34-typegg-donations.md, LDB-TG13): the race files of TypeGG donations, in the
// data bucket's `typegg/` area and nowhere else. Deliberately separate from `BlobStore` (platform/port.ts), which is
// hard-prefixed to `dumps/` and can neither list nor delete: this port can delete, so it only ever names keys of the two
// shapes below, checked by `assertTypeggKey` before any implementation sends anything.
//
//   typegg/staging/<uploadId>/<kind>.ndjson.gz                  -- the presigned PUT target; expires (lifecycle, 1 day)
//   typegg/donations/<typeggUserId>/<donationId>/<kind>.ndjson.gz -- a committed donation's file
//
// Keys passed to the port are RELATIVE to `typegg/` (`staging/...`, `donations/...`); implementations add the prefix.
// Implementations: platform/typegg-s3.ts (aws4fetch, the Lambda host) and `MemoryTypeggObjects` below (tests).
import { createHash } from "node:crypto";

export type TypeggFileKind = "raw" | "clean";
export const TYPEGG_FILE_KINDS: readonly TypeggFileKind[] = ["raw", "clean"];

/** The bucket prefix every key lives under. */
export const TYPEGG_PREFIX = "typegg/";

const ULID = "[0-9A-HJKMNP-TV-Z]{26}";
/** A TypeGG user id as it may appear in a key (and on the wire): letters, digits, `_` and `-`, 1..64. */
export const TYPEGG_USER_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const STAGING_RE = new RegExp(`^staging/${ULID}/(raw|clean)\\.ndjson\\.gz$`);
const DONATION_RE = new RegExp(`^donations/([A-Za-z0-9_-]{1,64})/(${ULID})/(raw|clean)\\.ndjson\\.gz$`);

/** Which key shapes an operation may name: `staging` (presigned PUT, HEAD), `donations` (presigned GET, list), or both (delete). */
export type TypeggArea = "staging" | "donations" | "any";

/**
 * [LDB-TG13] Throws unless `key` is one of the two key shapes above (relative to `typegg/`) AND of the area `op` may touch:
 * a PUT is only ever presigned into staging/, a GET only out of donations/, a HEAD only reads staging/, a copy goes from
 * staging/ to donations/. Every implementation calls it first.
 */
export function assertTypeggKey(op: string, key: string, area: TypeggArea = "any"): void {
  const ok = area === "staging" ? STAGING_RE.test(key) : area === "donations" ? DONATION_RE.test(key) : STAGING_RE.test(key) || DONATION_RE.test(key);
  if (!ok) throw new Error(`typegg object ${op} refused ${JSON.stringify(key)}: not a ${area === "any" ? "typegg/staging/ or typegg/donations/" : `typegg/${area}/`} file key`);
}

/** A donation file key's parts, or null when `key` is not one (`donations/<user>/<donationId>/<kind>.ndjson.gz`). */
export function parseDonationKey(key: string): { typeggUserId: string; donationId: string; kind: TypeggFileKind } | null {
  const m = DONATION_RE.exec(key);
  return m === null ? null : { typeggUserId: m[1]!, donationId: m[2]!, kind: m[3] as TypeggFileKind };
}

/** The prefix `list` walks (relative to `typegg/`): the committed donations, the only area whose objects never expire by lifecycle. */
export const DONATIONS_PREFIX = "donations/";

/** One listed object: its key relative to `typegg/` and S3's LastModified (ISO). */
export interface TypeggListed {
  key: string;
  lastModified: string;
}

export const stagingKey = (uploadId: string, kind: TypeggFileKind): string => `staging/${uploadId}/${kind}.ndjson.gz`;
export const donationKey = (typeggUserId: string, donationId: string, kind: TypeggFileKind): string => `donations/${typeggUserId}/${donationId}/${kind}.ndjson.gz`;

/** What an object is, as S3's HeadObject (with checksum mode) reports it. `sha256` is lowercase hex, null when S3 has none. */
export interface TypeggHead {
  bytes: number;
  sha256: string | null;
}

/** A presigned PUT: the URL and the headers the uploader must send exactly (they are part of the signature). */
export interface PresignedPut {
  url: string;
  headers: Record<string, string>;
}

export interface TypeggObjects {
  /** A PUT URL valid `expiresSeconds`, pinning Content-Length, Content-Type and x-amz-checksum-sha256 (S3 refuses other bytes). */
  presignPut(key: string, file: { bytes: number; sha256: string }, expiresSeconds: number): Promise<PresignedPut>;
  /** A GET URL valid `expiresSeconds`; `filename` becomes the response's Content-Disposition attachment name. */
  presignGet(key: string, expiresSeconds: number, filename: string): Promise<string>;
  /** null when the object does not exist. */
  head(key: string): Promise<TypeggHead | null>;
  /** Server-side copy (S3 CopyObject); the source must exist. */
  copy(from: string, to: string): Promise<void>;
  /** Delete one object; a missing one is not an error. */
  delete(key: string): Promise<void>;
  /**
   * [LDB-TG14] Every object under `typegg/donations/` (S3 ListObjectsV2, paged), keys relative to `typegg/`, at most
   * `max` of them; `truncated` when there were more. Keys of any shape are listed (the caller skips what it cannot name).
   */
  listDonations(max: number): Promise<{ objects: TypeggListed[]; truncated: boolean }>;
}

export const TYPEGG_CONTENT_TYPE = "application/gzip";

/** hex sha256 -> the base64 form S3's x-amz-checksum-sha256 carries, and back. */
export function hexToBase64(hex: string): string {
  return Buffer.from(hex, "hex").toString("base64");
}
export function base64ToHex(b64: string): string {
  return Buffer.from(b64, "base64").toString("hex");
}

interface MemoryObject {
  bytes: Uint8Array;
  sha256: string;
}

interface MemoryGrant {
  key: string;
  bytes: number;
  sha256: string;
  expiresAtMs: number;
}

/**
 * An in-memory TypeggObjects (tests). Presigned URLs are `memory://typegg/<key>?grant=<n>`; `upload(url, headers, bytes)`
 * plays S3 receiving the PUT (refusing a late, wrong-length or wrong-checksum body exactly as S3 would), `plant()` writes
 * an object directly (to stage bytes S3 would never have accepted), `failNext` makes the next call of an operation throw.
 */
export class MemoryTypeggObjects implements TypeggObjects {
  readonly objects = new Map<string, MemoryObject>();
  /** Each object's LastModified (ms), set on every write. */
  readonly modified = new Map<string, number>();
  readonly grants: MemoryGrant[] = [];
  readonly calls = { presignPut: 0, presignGet: 0, head: 0, copy: 0, delete: 0, list: 0 };
  /** Operations whose next call throws (an S3 outage); each entry is consumed by one failure. */
  readonly failNext: Array<"head" | "copy" | "delete" | "list"> = [];
  constructor(private readonly nowMs: () => number = () => Date.now()) {}

  private fail(op: "head" | "copy" | "delete" | "list", key: string): void {
    const i = this.failNext.indexOf(op);
    if (i >= 0) {
      this.failNext.splice(i, 1);
      throw new Error(`MemoryTypeggObjects: injected ${op} failure for ${key}`);
    }
  }

  async presignPut(key: string, file: { bytes: number; sha256: string }, expiresSeconds: number): Promise<PresignedPut> {
    assertTypeggKey("presignPut", key, "staging");
    this.calls.presignPut++;
    this.grants.push({ key, bytes: file.bytes, sha256: file.sha256, expiresAtMs: this.nowMs() + expiresSeconds * 1000 });
    return {
      url: `memory://${TYPEGG_PREFIX}${key}?grant=${this.grants.length - 1}&expires=${expiresSeconds}`,
      headers: { "content-length": String(file.bytes), "content-type": TYPEGG_CONTENT_TYPE, "x-amz-checksum-sha256": hexToBase64(file.sha256) },
    };
  }

  /** S3 receiving a PUT to a presigned URL: refused (returns the reason) if late, or if the bytes or headers differ from the grant. */
  upload(url: string, headers: Record<string, string>, bytes: Uint8Array): { ok: true } | { ok: false; reason: string } {
    const m = /^memory:\/\/typegg\/(.+)\?grant=(\d+)&expires=\d+$/.exec(url);
    const grant = m === null ? undefined : this.grants[Number(m[2])];
    if (m === null || grant === undefined || grant.key !== m[1]) return { ok: false, reason: "SignatureDoesNotMatch" };
    if (this.nowMs() > grant.expiresAtMs) return { ok: false, reason: "AccessDenied: Request has expired" };
    if (headers["content-length"] !== String(grant.bytes) || headers["x-amz-checksum-sha256"] !== hexToBase64(grant.sha256)) return { ok: false, reason: "SignatureDoesNotMatch" };
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    if (bytes.byteLength !== grant.bytes) return { ok: false, reason: "IncompleteBody" };
    if (sha256 !== grant.sha256) return { ok: false, reason: "BadDigest" };
    this.objects.set(grant.key, { bytes: Uint8Array.from(bytes), sha256 });
    this.modified.set(grant.key, this.nowMs());
    return { ok: true };
  }

  /** Write an object directly, bypassing every check (a test staging what S3 would never have accepted). */
  plant(key: string, bytes: Uint8Array): void {
    this.objects.set(key, { bytes: Uint8Array.from(bytes), sha256: createHash("sha256").update(bytes).digest("hex") });
    this.modified.set(key, this.nowMs());
  }

  async presignGet(key: string, expiresSeconds: number, filename: string): Promise<string> {
    assertTypeggKey("presignGet", key, "donations");
    this.calls.presignGet++;
    return `memory://${TYPEGG_PREFIX}${key}?get=1&expires=${expiresSeconds}&filename=${encodeURIComponent(filename)}`;
  }

  async head(key: string): Promise<TypeggHead | null> {
    assertTypeggKey("head", key, "staging");
    this.calls.head++;
    this.fail("head", key);
    const o = this.objects.get(key);
    return o === undefined ? null : { bytes: o.bytes.byteLength, sha256: o.sha256 };
  }

  async copy(from: string, to: string): Promise<void> {
    assertTypeggKey("copy", from, "staging");
    assertTypeggKey("copy", to, "donations");
    this.calls.copy++;
    this.fail("copy", from);
    const o = this.objects.get(from);
    if (o === undefined) throw new Error(`MemoryTypeggObjects: copy from missing ${from}`);
    this.objects.set(to, { bytes: Uint8Array.from(o.bytes), sha256: o.sha256 });
    this.modified.set(to, this.nowMs());
  }

  async delete(key: string): Promise<void> {
    assertTypeggKey("delete", key);
    this.calls.delete++;
    this.fail("delete", key);
    this.objects.delete(key);
    this.modified.delete(key);
  }

  async listDonations(max: number): Promise<{ objects: TypeggListed[]; truncated: boolean }> {
    this.calls.list++;
    this.fail("list", DONATIONS_PREFIX);
    const all = this.keys(DONATIONS_PREFIX).map((key) => ({ key, lastModified: new Date(this.modified.get(key) ?? 0).toISOString() }));
    return { objects: all.slice(0, max), truncated: all.length > max };
  }

  keys(prefix = ""): string[] {
    return [...this.objects.keys()].filter((k) => k.startsWith(prefix)).sort();
  }
}

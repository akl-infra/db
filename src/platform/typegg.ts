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
const KEY_RE = new RegExp(`^(staging/${ULID}|donations/[A-Za-z0-9_-]{1,64}/${ULID})/(raw|clean)\\.ndjson\\.gz$`);

/** Throws unless `key` is one of the two key shapes above (relative to `typegg/`). Every implementation calls it first. */
export function assertTypeggKey(op: string, key: string): void {
  if (!KEY_RE.test(key)) throw new Error(`typegg object ${op} refused ${JSON.stringify(key)}: not a typegg/staging/ or typegg/donations/ file key`);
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
  readonly grants: MemoryGrant[] = [];
  readonly calls = { presignPut: 0, presignGet: 0, head: 0, copy: 0, delete: 0 };
  /** Operations whose next call throws (an S3 outage); each entry is consumed by one failure. */
  readonly failNext: Array<"head" | "copy" | "delete"> = [];
  constructor(private readonly nowMs: () => number = () => Date.now()) {}

  private fail(op: "head" | "copy" | "delete", key: string): void {
    const i = this.failNext.indexOf(op);
    if (i >= 0) {
      this.failNext.splice(i, 1);
      throw new Error(`MemoryTypeggObjects: injected ${op} failure for ${key}`);
    }
  }

  async presignPut(key: string, file: { bytes: number; sha256: string }, expiresSeconds: number): Promise<PresignedPut> {
    assertTypeggKey("presignPut", key);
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
    return { ok: true };
  }

  /** Write an object directly, bypassing every check (a test staging what S3 would never have accepted). */
  plant(key: string, bytes: Uint8Array): void {
    this.objects.set(key, { bytes: Uint8Array.from(bytes), sha256: createHash("sha256").update(bytes).digest("hex") });
  }

  async presignGet(key: string, expiresSeconds: number, filename: string): Promise<string> {
    assertTypeggKey("presignGet", key);
    this.calls.presignGet++;
    return `memory://${TYPEGG_PREFIX}${key}?get=1&expires=${expiresSeconds}&filename=${encodeURIComponent(filename)}`;
  }

  async head(key: string): Promise<TypeggHead | null> {
    assertTypeggKey("head", key);
    this.calls.head++;
    this.fail("head", key);
    const o = this.objects.get(key);
    return o === undefined ? null : { bytes: o.bytes.byteLength, sha256: o.sha256 };
  }

  async copy(from: string, to: string): Promise<void> {
    assertTypeggKey("copy", from);
    assertTypeggKey("copy", to);
    this.calls.copy++;
    this.fail("copy", from);
    const o = this.objects.get(from);
    if (o === undefined) throw new Error(`MemoryTypeggObjects: copy from missing ${from}`);
    this.objects.set(to, { bytes: Uint8Array.from(o.bytes), sha256: o.sha256 });
  }

  async delete(key: string): Promise<void> {
    assertTypeggKey("delete", key);
    this.calls.delete++;
    this.fail("delete", key);
    this.objects.delete(key);
  }

  keys(prefix = ""): string[] {
    return [...this.objects.keys()].filter((k) => k.startsWith(prefix)).sort();
  }
}

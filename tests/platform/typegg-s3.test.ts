// [LDB-TG13] The TypeGG object port's S3 adapter (src/platform/typegg-s3.ts) and its key guard, over a fake fetch:
// what a presigned PUT pins, what a presigned GET carries, how HeadObject/CopyObject/DeleteObject are asked and read,
// that no call ever leaves typegg/staging/ or typegg/donations/ (each in its own area), and the donations listing (TG14).
import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { createTypeggS3, safeFilename } from "../../src/platform/typegg-s3";
import { assertTypeggKey, base64ToHex, hexToBase64, MemoryTypeggObjects, parseDonationKey } from "../../src/platform/typegg";

const UPLOAD = "01J0000000000000000000000A";
const DONATION = "01J0000000000000000000000B";
const MISSING = "01J0000000000000000000000C";
const BROKEN = "01J0000000000000000000000D";
const creds = () => ({ accessKeyId: "AKIDEXAMPLE", secretAccessKey: "secret", sessionToken: "tok" });

function fake(answer: (r: Request) => Response) {
  const seen: Request[] = [];
  const s3 = createTypeggS3({ bucket: "akldb-prod-data-1", region: "us-west-2", credentials: creds, now: () => "2026-12-19T12:00:00.000Z", fetch: async (r) => (seen.push(r), answer(r)) });
  return { s3, seen };
}

describe("typegg S3 adapter (TG13)", () => {
  it("[LDB-TG13] a presigned PUT pins Content-Length, Content-Type and the SHA-256 checksum in its signature, and expires as asked", async () => {
    const { s3 } = fake(() => new Response(null));
    const sha = createHash("sha256").update("abc").digest("hex");
    const put = await s3.presignPut(`staging/${UPLOAD}/raw.ndjson.gz`, { bytes: 3, sha256: sha }, 900);
    const u = new URL(put.url);
    expect(u.host).toBe("akldb-prod-data-1.s3.us-west-2.amazonaws.com");
    expect(u.pathname).toBe(`/typegg/staging/${UPLOAD}/raw.ndjson.gz`);
    expect(u.searchParams.get("X-Amz-Expires")).toBe("900");
    expect(u.searchParams.get("X-Amz-SignedHeaders")!.split(";").sort()).toEqual(["content-length", "content-type", "host", "x-amz-checksum-sha256"]);
    expect(u.searchParams.get("X-Amz-Security-Token")).toBe("tok");
    expect(put.headers).toEqual({ "content-length": "3", "content-type": "application/gzip", "x-amz-checksum-sha256": hexToBase64(sha) });
    expect(base64ToHex(put.headers["x-amz-checksum-sha256"]!)).toBe(sha);
  });

  it("[LDB-TG13] a presigned GET names the download and expires as asked", async () => {
    const { s3 } = fake(() => new Response(null));
    const u = new URL(await s3.presignGet(`donations/u_1/${DONATION}/raw.ndjson.gz`, 300, 'Ann "x"/../raw.ndjson.gz'));
    expect(u.pathname).toBe(`/typegg/donations/u_1/${DONATION}/raw.ndjson.gz`);
    expect(u.searchParams.get("X-Amz-Expires")).toBe("300");
    expect(u.searchParams.get("response-content-disposition")).toBe(`attachment; filename="${safeFilename('Ann "x"/../raw.ndjson.gz')}"`);
    expect(safeFilename('Ann "x"/../raw.ndjson.gz')).toMatch(/^[A-Za-z0-9._-]+$/);
  });

  it("[LDB-TG13] head asks for the checksum and reads size and SHA-256; a missing object is null; other errors throw", async () => {
    const sha = createHash("sha256").update("hello").digest("hex");
    const { s3, seen } = fake((r) =>
      r.url.includes(MISSING) ? new Response(null, { status: 404 }) : r.url.includes(BROKEN) ? new Response("<Error><Code>AccessDenied</Code></Error>", { status: 403 }) : new Response(null, { headers: { "content-length": "5", "x-amz-checksum-sha256": hexToBase64(sha) } }),
    );
    expect(await s3.head(`staging/${UPLOAD}/raw.ndjson.gz`)).toEqual({ bytes: 5, sha256: sha });
    expect(seen[0]!.method).toBe("HEAD");
    expect(seen[0]!.headers.get("x-amz-checksum-mode")).toBe("ENABLED");
    expect(await s3.head(`staging/${MISSING}/raw.ndjson.gz`)).toBeNull();
    await expect(s3.head(`staging/${BROKEN}/raw.ndjson.gz`)).rejects.toThrow(/403 AccessDenied/);
  });

  it("[LDB-TG13] copy is a CopyObject from the staged key that recomputes SHA-256; a 200 with an <Error> body or a 404 throws", async () => {
    const { s3, seen } = fake((r) => (r.url.includes("/u_err/") ? new Response("<Error><Code>InternalError</Code></Error>") : r.url.includes("/u_404/") ? new Response("", { status: 404 }) : new Response("<CopyObjectResult/>")));
    await s3.copy(`staging/${UPLOAD}/raw.ndjson.gz`, `donations/u_1/${DONATION}/raw.ndjson.gz`);
    expect(seen[0]!.method).toBe("PUT");
    expect(new URL(seen[0]!.url).pathname).toBe(`/typegg/donations/u_1/${DONATION}/raw.ndjson.gz`);
    expect(seen[0]!.headers.get("x-amz-copy-source")).toBe(`/akldb-prod-data-1/typegg/staging/${UPLOAD}/raw.ndjson.gz`);
    expect(seen[0]!.headers.get("x-amz-checksum-algorithm")).toBe("SHA256");
    await expect(s3.copy(`staging/${UPLOAD}/raw.ndjson.gz`, `donations/u_err/${DONATION}/raw.ndjson.gz`)).rejects.toThrow(/InternalError/);
    await expect(s3.copy(`staging/${UPLOAD}/raw.ndjson.gz`, `donations/u_404/${DONATION}/raw.ndjson.gz`)).rejects.toThrow(/404/);
  });

  it("[LDB-TG13] delete is a DeleteObject of exactly that key", async () => {
    const { s3, seen } = fake(() => new Response(null, { status: 204 }));
    await s3.delete(`donations/u_1/${DONATION}/clean.ndjson.gz`);
    expect(seen[0]!.method).toBe("DELETE");
    expect(new URL(seen[0]!.url).pathname).toBe(`/typegg/donations/u_1/${DONATION}/clean.ndjson.gz`);
  });

  it("[LDB-TG13] no operation, S3 or in-memory, accepts a key outside typegg/staging/<upload>/ or typegg/donations/<user>/<donation>/", async () => {
    const { s3, seen } = fake(() => new Response(null));
    const mem = new MemoryTypeggObjects();
    const bad = ["snap/x", "dumps/latest.json", "log/1", `staging/${UPLOAD}/raw.ndjson`, `staging/${UPLOAD}/other.ndjson.gz`, `staging/../snap/raw.ndjson.gz`, `donations/u_1/raw.ndjson.gz`, `donations/a b/${DONATION}/raw.ndjson.gz`, `donations/u_1/${DONATION}/../../snap/raw.ndjson.gz`, `typegg/staging/${UPLOAD}/raw.ndjson.gz`];
    for (const key of bad) {
      expect(() => assertTypeggKey("t", key), key).toThrow(/refused/);
      await expect(s3.presignPut(key, { bytes: 1, sha256: "a".repeat(64) }, 900), key).rejects.toThrow(/refused/);
      await expect(s3.presignGet(key, 300, "f"), key).rejects.toThrow(/refused/);
      await expect(s3.head(key), key).rejects.toThrow(/refused/);
      await expect(s3.copy(key, `donations/u_1/${DONATION}/raw.ndjson.gz`), key).rejects.toThrow(/refused/);
      await expect(s3.copy(`staging/${UPLOAD}/raw.ndjson.gz`, key), key).rejects.toThrow(/refused/);
      await expect(s3.delete(key), key).rejects.toThrow(/refused/);
      await expect(mem.delete(key), key).rejects.toThrow(/refused/);
    }
    expect(seen).toEqual([]);
  });

  it("[LDB-TG13] each operation is narrowed to its own area: PUTs and HEADs only in staging/, GETs only out of donations/, copies only staging/ -> donations/", async () => {
    const { s3, seen } = fake(() => new Response(null));
    const mem = new MemoryTypeggObjects();
    const staged = `staging/${UPLOAD}/raw.ndjson.gz`;
    const donated = `donations/u_1/${DONATION}/raw.ndjson.gz`;
    for (const o of [s3, mem]) {
      await expect(o.presignPut(donated, { bytes: 1, sha256: "a".repeat(64) }, 900)).rejects.toThrow(/refused/);
      await expect(o.presignGet(staged, 300, "f")).rejects.toThrow(/refused/);
      await expect(o.head(donated)).rejects.toThrow(/refused/);
      await expect(o.copy(donated, `donations/u_2/${DONATION}/raw.ndjson.gz`)).rejects.toThrow(/refused/);
      await expect(o.copy(staged, `staging/${MISSING}/raw.ndjson.gz`)).rejects.toThrow(/refused/);
    }
    expect(seen).toEqual([]);
    expect(() => assertTypeggKey("delete", staged)).not.toThrow();
    expect(() => assertTypeggKey("delete", donated)).not.toThrow();
    expect(parseDonationKey(donated)).toEqual({ typeggUserId: "u_1", donationId: DONATION, kind: "raw" });
    expect(parseDonationKey(staged)).toBeNull();
  });

  it("[LDB-TG14] listDonations pages ListObjectsV2 under typegg/donations/ only, answers keys relative to typegg/, and stops at its bound", async () => {
    const page = (keys: string[], next: string | null) =>
      `<?xml version="1.0"?><ListBucketResult><IsTruncated>${next !== null}</IsTruncated>${keys.map((k) => `<Contents><Key>typegg/${k}</Key><LastModified>2026-12-01T00:00:00.000Z</LastModified><Size>1</Size></Contents>`).join("")}${next !== null ? `<NextContinuationToken>${next}</NextContinuationToken>` : ""}</ListBucketResult>`;
    const a = `donations/u_1/${DONATION}/raw.ndjson.gz`;
    const b = `donations/u_&amp;/x`;
    const c = `donations/u_2/${DONATION}/clean.ndjson.gz`;
    const { s3, seen } = fake((r) => new Response(new URL(r.url).searchParams.get("continuation-token") === "t&amp;1".replace("&amp;", "&") ? page([c], null) : page([a, b], "t&amp;1")));
    const all = await s3.listDonations(10);
    expect(all).toEqual({ objects: [{ key: a, lastModified: "2026-12-01T00:00:00.000Z" }, { key: "donations/u_&/x", lastModified: "2026-12-01T00:00:00.000Z" }, { key: c, lastModified: "2026-12-01T00:00:00.000Z" }], truncated: false });
    expect(seen.map((r) => r.method)).toEqual(["GET", "GET"]);
    const u = new URL(seen[0]!.url);
    expect(u.pathname).toBe("/");
    expect(u.searchParams.get("list-type")).toBe("2");
    expect(u.searchParams.get("prefix")).toBe("typegg/donations/");
    expect(new URL(seen[1]!.url).searchParams.get("continuation-token")).toBe("t&1");
    expect(await s3.listDonations(2)).toMatchObject({ truncated: true });
    const { s3: bad } = fake(() => new Response("<Error><Code>AccessDenied</Code></Error>", { status: 403 }));
    await expect(bad.listDonations(10)).rejects.toThrow(/403 AccessDenied/);
  });

  it("[LDB-TG14] a ListObjectsV2 page that says IsTruncated but carries no continuation token (or an empty one) is a truncated listing, never a complete one", async () => {
    const a = `donations/u_1/${DONATION}/raw.ndjson.gz`;
    const contents = `<Contents><Key>typegg/${a}</Key><LastModified>2026-12-01T00:00:00.000Z</LastModified></Contents>`;
    for (const tail of ["", "<NextContinuationToken></NextContinuationToken>"]) {
      const { s3, seen } = fake(() => new Response(`<?xml version="1.0"?><ListBucketResult><IsTruncated>true</IsTruncated>${contents}${tail}</ListBucketResult>`));
      expect(await s3.listDonations(10)).toEqual({ objects: [{ key: a, lastModified: "2026-12-01T00:00:00.000Z" }], truncated: true });
      expect(seen.length).toBe(1);
    }
  });
});

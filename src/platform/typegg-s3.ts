// The S3 implementation of the TypeGG object port (platform/typegg.ts, LDB-TG13): presigned PUT and GET (SigV4 query
// signing by aws4fetch's AwsV4Signer), HeadObject with checksum mode, CopyObject and DeleteObject, every one on a key
// under `typegg/` that `assertTypeggKey` accepted first. The Lambda role may touch `typegg/staging/*` and
// `typegg/donations/*` and nothing else with these calls (infra/akldb.yaml, Sid TypeggObjects). No AWS SDK.
import { AwsClient, AwsV4Signer } from "aws4fetch";
import { assertTypeggKey, base64ToHex, hexToBase64, TYPEGG_CONTENT_TYPE, TYPEGG_PREFIX, type PresignedPut, type TypeggHead, type TypeggObjects } from "./typegg";

export interface TypeggS3Options {
  bucket: string;
  region: string;
  /** Called per request, so rotated (session) credentials are picked up. */
  credentials: () => { accessKeyId: string; secretAccessKey: string; sessionToken?: string };
  /** Per-request timeout for head and delete. Default 10000 ms. */
  timeoutMs?: number;
  /** Per-request timeout for CopyObject (a server-side copy of up to 512 MiB). Default 25000 ms, inside the api's 35 s. */
  copyTimeoutMs?: number;
  /** Test hook: sends a signed request. Default: the global fetch. */
  fetch?: (request: Request) => Promise<Response>;
  /** Test hook: the signing instant (ISO). Default: now. */
  now?: () => string;
}

/** Percent-encode an object key per path segment, as S3 expects (slashes stay). */
const encodeKey = (key: string): string => key.split("/").map(encodeURIComponent).join("/");

/** A filename safe inside a quoted Content-Disposition value. */
export function safeFilename(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 128);
  return cleaned === "" ? "typegg.ndjson.gz" : cleaned;
}

export function createTypeggS3(o: TypeggS3Options): TypeggObjects {
  const timeoutMs = o.timeoutMs ?? 10_000;
  const copyTimeoutMs = o.copyTimeoutMs ?? 25_000;
  const send = o.fetch ?? ((r: Request) => fetch(r));
  const url = (key: string): string => `https://${o.bucket}.s3.${o.region}.amazonaws.com/${encodeKey(`${TYPEGG_PREFIX}${key}`)}`;
  const datetime = (): string | undefined => (o.now === undefined ? undefined : o.now().replace(/[:-]|\.\d{3}/g, ""));

  async function presign(method: "GET" | "PUT", key: string, expiresSeconds: number, headers: Record<string, string>, query: Record<string, string> = {}): Promise<string> {
    const u = new URL(url(key));
    u.searchParams.set("X-Amz-Expires", String(expiresSeconds));
    for (const [k, v] of Object.entries(query)) u.searchParams.set(k, v);
    const dt = datetime();
    const signer = new AwsV4Signer({
      ...o.credentials(),
      method,
      url: u.toString(),
      headers,
      service: "s3",
      region: o.region,
      signQuery: true,
      // Sign Content-Length and Content-Type too (aws4fetch leaves them out by default): the uploader must send exactly
      // the declared length, and S3 itself checks the bytes against x-amz-checksum-sha256.
      allHeaders: true,
      ...(dt !== undefined ? { datetime: dt } : {}),
    });
    return (await signer.sign()).url.toString();
  }

  async function call(op: string, key: string, init: RequestInit, ms: number = timeoutMs): Promise<Response> {
    const client = new AwsClient({ ...o.credentials(), service: "s3", region: o.region, retries: 0 });
    // bounded: one attempt per call, the caller decides (a failed commit leaves the old donation intact)
    const res = await send(await client.sign(url(key), { ...init, signal: AbortSignal.timeout(ms) }));
    if (res.ok || res.status === 404) return res;
    const text = await res.text();
    throw new Error(`S3 ${op} ${TYPEGG_PREFIX}${key}: ${res.status} ${text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200)}`);
  }

  return {
    async presignPut(key, file, expiresSeconds): Promise<PresignedPut> {
      assertTypeggKey("presignPut", key);
      const headers = { "content-length": String(file.bytes), "content-type": TYPEGG_CONTENT_TYPE, "x-amz-checksum-sha256": hexToBase64(file.sha256) };
      return { url: await presign("PUT", key, expiresSeconds, headers), headers };
    },

    async presignGet(key, expiresSeconds, filename) {
      assertTypeggKey("presignGet", key);
      return presign("GET", key, expiresSeconds, {}, { "response-content-disposition": `attachment; filename="${safeFilename(filename)}"` });
    },

    async head(key): Promise<TypeggHead | null> {
      assertTypeggKey("head", key);
      const res = await call("HeadObject", key, { method: "HEAD", headers: { "x-amz-checksum-mode": "ENABLED" } });
      await res.body?.cancel();
      if (res.status === 404) return null;
      const checksum = res.headers.get("x-amz-checksum-sha256");
      return { bytes: Number(res.headers.get("content-length") ?? "-1"), sha256: checksum === null ? null : base64ToHex(checksum) };
    },

    async copy(from, to) {
      assertTypeggKey("copy", from);
      assertTypeggKey("copy", to);
      const res = await call("CopyObject", to, {
        method: "PUT",
        headers: { "x-amz-copy-source": `/${o.bucket}/${encodeKey(`${TYPEGG_PREFIX}${from}`)}`, "x-amz-checksum-algorithm": "SHA256" },
      }, copyTimeoutMs);
      const text = await res.text();
      // CopyObject can answer 200 with an <Error> body (a failure after the headers were sent), and 404 when the source is gone.
      if (res.status === 404 || /<Error>/.test(text)) throw new Error(`S3 CopyObject ${TYPEGG_PREFIX}${from} -> ${TYPEGG_PREFIX}${to}: ${res.status} ${text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200)}`);
    },

    async delete(key) {
      assertTypeggKey("delete", key);
      const res = await call("DeleteObject", key, { method: "DELETE" });
      await res.body?.cancel(); // 204; a missing key is a 204 too
    },
  };
}

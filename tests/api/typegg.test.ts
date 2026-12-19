// [LDB-TG1..LDB-TG10, LDB-TG12] TypeGG donations (docs/decisions/34-typegg-donations.md), black-box via SELF.fetch with
// the bucket played by MemoryTypeggObjects (env.TEST_TYPEGG_OBJECTS): the service lane and its cap, the upload ->
// PUT -> commit flow, atomicity of a failed commit, replace and withdraw, the list's ETag, the per-user limit, the
// dump, and the file redirect.
import { SELF, env, store, testStore } from "../harness";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { ulid } from "ulidx";
import { app } from "../../src/index";
import { commitWrite, type CommitInput } from "../../src/core/events";
import { buildDumpChecked } from "../../src/dump/write";
import { restoreSql } from "../../src/store/d1/dump";
import { STATE_TABLES } from "../../src/replica/shadow/apply";
import { DUMP_TABLES } from "../../src/replica/shadow/checksum";
import { MemoryTypeggObjects } from "../../src/platform/typegg";
import { serviceCapFor, SERVICE_ROUTES } from "../../src/auth/service";
import type { Bindings } from "../../src/env";
import { generateKeyPair, seedClient, signHeaders } from "../auth/client-support";
import { AKL_PAYLOAD, actorFixture, register, uniqueName } from "./write-support";

const bindings = env as unknown as Bindings & { TEST_CLOCK?: () => string; TEST_TYPEGG_OBJECTS?: MemoryTypeggObjects; TEST_TYPEGG_LIMIT?: number };

// The clock the routes see (TEST_CLOCK) and the bucket's own clock, moved together; signatures use real time
// (the auth middleware's clock is the system's).
let nowMs = Date.parse("2026-12-19T12:00:00.000Z");
const clock = (): string => new Date(nowMs).toISOString();
let objects: MemoryTypeggObjects;

const CAP_CLIENT = "typegg-portal-1";
const NOCAP_CLIENT = "typegg-nocap-1";
/** A hand-written row registration refuses (a scope cap beside the service cap): neither lane takes it. */
const MIXED_CLIENT = "typegg-mixed-1";
const OWNER = "184412255822020608";
let capKey: CryptoKey;
let nocapKey: CryptoKey;
let mixedKey: CryptoKey;

const enc = new TextEncoder();
const hex = (b: Uint8Array): string => createHash("sha256").update(b).digest("hex");

async function createLayout(): Promise<{ id: string }> {
  const input: CommitInput = {
    layoutId: ulid(),
    creating: true,
    currentN: 0,
    currentLayout: null,
    currentFormats: new Map(),
    layout: { kind: "created", name: uniqueName("typegg-layout"), owner: OWNER, created_at: clock(), deleted: false },
    format: { kind: "format_added", lineage: "spark", format: "spark/1", payload: AKL_PAYLOAD, hasMagic: false },
    modified_at: clock(),
    actor: OWNER,
    via: "discord",
    source: { client: "discord-app:test", version: null },
    upstream: null,
  };
  const { layout } = await commitWrite(store, clock, input);
  return { id: layout.id };
}

interface SendOpts {
  client?: string;
  key?: CryptoKey;
  /** Sign on the acting lane (with X-Akl-Actor) instead of the service lane. */
  actor?: string;
  headers?: Record<string, string>;
}

/** A signed request; the service lane (no X-Akl-Actor) unless `actor` is given. */
async function send(method: string, path: string, body?: unknown, opts: SendOpts = {}): Promise<Response> {
  const bytes = body === undefined ? new Uint8Array(0) : enc.encode(JSON.stringify(body));
  const h = await signHeaders({ privateKey: opts.key ?? capKey, clientId: opts.client ?? CAP_CLIENT, actor: opts.actor ?? "", method, pathWithQuery: path, body: bytes });
  if (opts.actor === undefined) delete (h as Record<string, string | undefined>)["X-Akl-Actor"];
  return SELF.fetch(`https://example.com${path}`, {
    method,
    headers: { ...h, ...(body === undefined ? {} : { "content-type": "application/json" }), ...(opts.headers ?? {}) },
    ...(body === undefined ? {} : { body: bytes }),
  });
}

interface Staged {
  uploadId: string;
  raw: Uint8Array;
  clean?: Uint8Array;
  puts: Record<string, { url: string; headers: Record<string, string> }>;
}

let userCounter = 0;
const newUser = (): string => `tg_user_${++userCounter}`;

/** POST /v1/typegg/uploads and (unless told not to) PUT every file as S3 would receive it. */
async function stage(uid: string, opts: { clean?: boolean; put?: boolean; raw?: Uint8Array } = {}): Promise<Staged> {
  const raw = opts.raw ?? enc.encode(`{"race":"${uid}-${Math.random()}"}\n`);
  const clean = opts.clean === true ? enc.encode(`{"clean":"${uid}"}\n`) : undefined;
  const files = [{ kind: "raw", bytes: raw.byteLength, sha256: hex(raw) }, ...(clean !== undefined ? [{ kind: "clean", bytes: clean.byteLength, sha256: hex(clean) }] : [])];
  const res = await send("POST", "/v1/typegg/uploads", { typeggUserId: uid, files });
  expect(res.status, await res.clone().text()).toBe(200);
  const body = (await res.json()) as { uploadId: string; expiresAt: string; puts: Staged["puts"] };
  if (opts.put !== false) {
    expect(objects.upload(body.puts.raw!.url, body.puts.raw!.headers, raw)).toEqual({ ok: true });
    if (clean !== undefined) expect(objects.upload(body.puts.clean!.url, body.puts.clean!.headers, clean)).toEqual({ ok: true });
  }
  return { uploadId: body.uploadId, raw, ...(clean !== undefined ? { clean } : {}), puts: body.puts };
}

let layout: { id: string };

function donationBody(uid: string, uploadId: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    uploadId,
    typeggUserId: uid,
    username: `Name_${uid}`,
    races: 42,
    firstRaceAt: "2026-01-02T03:04:05.000Z",
    lastRaceAt: "2026-06-07T08:09:10.000Z",
    segments: [{ layoutId: layout.id, layoutRev: 1, from: "2026-01-01", to: null, board: "ortho", altsMode: "none" }],
    ...extra,
  };
}

async function commit(uid: string, s: Staged, extra: Record<string, unknown> = {}): Promise<Response> {
  return send("POST", "/v1/typegg/donations", donationBody(uid, s.uploadId, extra));
}

interface DonationWire {
  donationId: string;
  username: string;
  typeggUserId: string;
  races: number;
  files: { raw: { bytes: number; sha256: string }; clean?: { bytes: number; sha256: string } };
  segments: unknown[];
  cleanEngine: string | null;
  createdAt: string;
}

async function list(): Promise<{ res: Response; donations: DonationWire[] }> {
  const res = await SELF.fetch("https://example.com/v1/typegg/donations");
  const body = (await res.clone().json()) as { donations: DonationWire[] };
  return { res, donations: body.donations };
}

beforeAll(async () => {
  bindings.TEST_CLOCK = clock;
  const cap = await generateKeyPair();
  const nocap = await generateKeyPair();
  capKey = cap.privateKey;
  nocapKey = nocap.privateKey;
  const mixed = await generateKeyPair();
  mixedKey = mixed.privateKey;
  // The portal as it is registered: a service-only client (LDB-TG1), no scope cap.
  await seedClient(clock, { id: CAP_CLIENT, pubkeyB64url: cap.pubkeyB64url, ownerUserId: OWNER, caps: "typegg:donate" });
  await seedClient(clock, { id: NOCAP_CLIENT, pubkeyB64url: nocap.pubkeyB64url, ownerUserId: OWNER, caps: "act-as-owner-only" });
  await seedClient(clock, { id: MIXED_CLIENT, pubkeyB64url: mixed.pubkeyB64url, ownerUserId: OWNER, caps: "act-as-owner-only,typegg:donate" });
  layout = await createLayout();
});

beforeEach(() => {
  objects = new MemoryTypeggObjects(() => nowMs);
  bindings.TEST_TYPEGG_OBJECTS = objects;
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete bindings.TEST_TYPEGG_LIMIT;
});

afterAll(() => {
  delete bindings.TEST_TYPEGG_OBJECTS;
  delete bindings.TEST_CLOCK;
});

describe("the service lane and its cap (TG1, TG2)", () => {
  it("[LDB-TG1] the portal (typegg:donate, no actor) uploads, commits and withdraws", async () => {
    const uid = newUser();
    const s = await stage(uid);
    const res = await commit(uid, s);
    expect(res.status, await res.clone().text()).toBe(200);
    const d = (await res.json()) as DonationWire;
    expect(d).toMatchObject({ typeggUserId: uid, username: `Name_${uid}`, races: 42, cleanEngine: null, files: { raw: { bytes: s.raw.byteLength, sha256: hex(s.raw) } } });
    expect((await send("DELETE", `/v1/typegg/donations/${uid}`)).status).toBe(204);
  });

  it("[LDB-TG1] an unsigned request, a Discord user, a scope-cap client (either lane), the portal acting as a user and a scope+service row are refused on all three write routes", async () => {
    const fake = actorFixture();
    const bearer = register(fake, "tok-typegg-1", OWNER); // the bootstrap admin, even
    const uid = newUser();
    const s = await stage(uid);
    const body = { upload: { typeggUserId: uid, files: [{ kind: "raw", bytes: 1, sha256: "a".repeat(64) }] }, commit: donationBody(uid, s.uploadId) };
    const routes: [string, string, unknown][] = [
      ["POST", "/v1/typegg/uploads", body.upload],
      ["POST", "/v1/typegg/donations", body.commit],
      ["DELETE", `/v1/typegg/donations/${uid}`, undefined],
    ];
    for (const [method, path, b] of routes) {
      const unsigned = await SELF.fetch(`https://example.com${path}`, { method, headers: { "content-type": "application/json" }, ...(b === undefined ? {} : { body: JSON.stringify(b) }) });
      expect(unsigned.status, `${method} ${path} unsigned`).toBe(401);
      const discord = await SELF.fetch(`https://example.com${path}`, { method, headers: { ...bearer, "content-type": "application/json" }, ...(b === undefined ? {} : { body: JSON.stringify(b) }) });
      expect(discord.status, `${method} ${path} discord`).toBe(403);
      expect(((await discord.json()) as { error: string }).error).toBe("missing_cap");
      const nocap = await send(method, path, b, { client: NOCAP_CLIENT, key: nocapKey });
      expect(nocap.status, `${method} ${path} no cap`).toBe(403);
      expect(((await nocap.json()) as { error: string }).error).toBe("missing_cap");
      // a scope-cap client acting as its owner reaches the route and is refused there
      const nocapActing = await send(method, path, b, { client: NOCAP_CLIENT, key: nocapKey, actor: OWNER });
      expect(nocapActing.status, `${method} ${path} no cap, acting`).toBe(403);
      expect(((await nocapActing.json()) as { error: string }).error).toBe("missing_cap");
      // the portal acting as a user is refused by the acting lane itself (it acts for no one)
      const acting = await send(method, path, b, { actor: OWNER });
      expect(acting.status, `${method} ${path} acting`).toBe(403);
      expect(((await acting.json()) as { error: string }).error).toBe("actor_not_allowed");
      // a row with a scope cap beside the service cap is refused on both lanes
      const mixed = await send(method, path, b, { client: MIXED_CLIENT, key: mixedKey });
      expect(mixed.status, `${method} ${path} mixed`).toBe(403);
      expect(((await mixed.json()) as { error: string }).error).toBe("missing_cap");
      const mixedActing = await send(method, path, b, { client: MIXED_CLIENT, key: mixedKey, actor: OWNER });
      expect(mixedActing.status, `${method} ${path} mixed, acting`).toBe(403);
      expect(((await mixedActing.json()) as { error: string }).error).toBe("actor_not_allowed");
    }
    // None of it touched anything: the staged upload is still committable and nobody has a donation.
    expect((await list()).donations.some((d) => d.typeggUserId === uid)).toBe(false);
    expect((await commit(uid, s)).status).toBe(200);
  });

  it("[LDB-TG1] a tampered body or a replayed nonce on the service lane is refused", async () => {
    const uid = newUser();
    const bytes = enc.encode(JSON.stringify({ typeggUserId: uid, files: [{ kind: "raw", bytes: 3, sha256: "a".repeat(64) }] }));
    const h = await signHeaders({ privateKey: capKey, clientId: CAP_CLIENT, actor: "", method: "POST", pathWithQuery: "/v1/typegg/uploads", body: bytes });
    delete (h as Record<string, string | undefined>)["X-Akl-Actor"];
    const tampered = enc.encode(JSON.stringify({ typeggUserId: "someone_else", files: [{ kind: "raw", bytes: 3, sha256: "a".repeat(64) }] }));
    expect((await SELF.fetch("https://example.com/v1/typegg/uploads", { method: "POST", headers: { ...h, "content-type": "application/json" }, body: tampered })).status).toBe(401);
    const ok = await SELF.fetch("https://example.com/v1/typegg/uploads", { method: "POST", headers: { ...h, "content-type": "application/json" }, body: bytes });
    expect(ok.status).toBe(200); // a refused signature spends no nonce
    const replay = await SELF.fetch("https://example.com/v1/typegg/uploads", { method: "POST", headers: { ...h, "content-type": "application/json" }, body: bytes });
    expect(replay.status).toBe(401);
  });

  it("[LDB-TG2] no other route gains the exemption: the portal's key is refused on every other write route on the service lane, and on every route on the acting lane", async () => {
    const writes = app.routes.filter((r: { method: string }) => !["GET", "HEAD", "OPTIONS", "ALL"].includes(r.method));
    const typegg = new Set(SERVICE_ROUTES.map((r) => `${r.method} ${r.template}`));
    let checked = 0;
    for (const r of writes as { method: string; path: string }[]) {
      if (typegg.has(`${r.method} ${r.path}`)) continue;
      const path = r.path.replace(/:[A-Za-z_]+(\{[^}]*\})?/g, "x1").replace(/\*$/, "");
      if (!path.startsWith("/v1/")) continue;
      const res = await send(r.method, path, {});
      expect(res.status, `${r.method} ${r.path}`).toBe(401);
      checked++;
    }
    expect(checked).toBeGreaterThan(20);
    // and the same key on the acting lane (X-Akl-Actor = its owner) acts for no one, on any route, GETs included
    let acted = 0;
    for (const r of [...(writes as { method: string; path: string }[]), { method: "GET", path: "/v1/me" }]) {
      if (typegg.has(`${r.method} ${r.path}`)) continue;
      const path = r.path.replace(/:[A-Za-z_]+(\{[^}]*\})?/g, "x1").replace(/\*$/, "");
      if (!path.startsWith("/v1/")) continue;
      const res = await send(r.method, path, r.method === "GET" ? undefined : {}, { actor: OWNER });
      expect(res.status, `${r.method} ${r.path} acting`).toBe(403);
      expect(((await res.json()) as { error: string }).error, `${r.method} ${r.path} acting`).toBe("actor_not_allowed");
      acted++;
    }
    expect(acted).toBeGreaterThan(20);
    // and the exemption table is exactly the three routes
    expect(SERVICE_ROUTES.map((r) => `${r.method} ${r.template}`).sort()).toEqual(["DELETE /v1/typegg/donations/:typeggUserId", "POST /v1/typegg/donations", "POST /v1/typegg/uploads"]);
    expect(serviceCapFor("POST", "/v1/typegg/uploads")).toBe("typegg:donate");
    expect(serviceCapFor("DELETE", "/v1/typegg/donations/abc")).toBe("typegg:donate");
    for (const [m, p] of [["PUT", "/v1/typegg/uploads"], ["GET", "/v1/typegg/donations"], ["DELETE", "/v1/typegg/donations/a/b"], ["DELETE", "/v1/typegg/donations/bad id"], ["POST", "/v1/typegg/uploads/x"], ["POST", "/v1/layouts"]] as const) {
      expect(serviceCapFor(m, p), `${m} ${p}`).toBeNull();
    }
  });
});

describe("commit (TG3, TG4)", () => {
  async function current(uid: string): Promise<DonationWire | undefined> {
    return (await list()).donations.find((d) => d.typeggUserId === uid);
  }

  /** A user with one committed donation, the state every failure below must leave untouched. */
  async function donor(): Promise<{ uid: string; first: DonationWire; keys: string[] }> {
    const uid = newUser();
    const s = await stage(uid, { clean: true });
    const res = await commit(uid, s, { cleanEngine: "engine-1" });
    expect(res.status, await res.clone().text()).toBe(200);
    const first = (await res.json()) as DonationWire;
    return { uid, first, keys: objects.keys(`donations/${uid}/`) };
  }

  async function expectUntouched(d: { uid: string; first: DonationWire; keys: string[] }): Promise<void> {
    expect(await current(d.uid)).toEqual(d.first);
    expect(objects.keys(`donations/${d.uid}/`)).toEqual(d.keys);
    expect(d.keys).toEqual([`donations/${d.uid}/${d.first.donationId}/clean.ndjson.gz`, `donations/${d.uid}/${d.first.donationId}/raw.ndjson.gz`]);
  }

  it("[LDB-TG3] a missing staged object leaves the previous donation intact (409 upload_mismatch)", async () => {
    const d = await donor();
    const s = await stage(d.uid, { put: false });
    const res = await commit(d.uid, s);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "upload_mismatch", files: [{ kind: "raw", problem: "missing" }] });
    await expectUntouched(d);
  });

  it("[LDB-TG3] a staged object of the wrong size or checksum leaves the previous donation intact", async () => {
    const d = await donor();
    const s = await stage(d.uid, { put: false, clean: true });
    objects.plant(`staging/${s.uploadId}/raw.ndjson.gz`, new Uint8Array([...s.raw, 10])); // one byte more
    const bad = new Uint8Array(s.clean!);
    bad[0] = bad[0]! ^ 1; // same size, different bytes
    objects.plant(`staging/${s.uploadId}/clean.ndjson.gz`, bad);
    const res = await commit(d.uid, s);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "upload_mismatch", files: [{ kind: "raw", problem: "size" }, { kind: "clean", problem: "checksum" }] });
    await expectUntouched(d);
  });

  it("[LDB-TG3] an unknown layout or revision leaves the previous donation intact (422 unknown_layout_rev)", async () => {
    const d = await donor();
    const s = await stage(d.uid);
    const segs = [
      { layoutId: layout.id, layoutRev: 1, from: "2026-01-01", to: "2026-02-01", board: "rowstag", altsMode: "layout" },
      { layoutId: layout.id, layoutRev: 99, from: "2026-02-01", to: null, board: "ortho", altsMode: "none" },
      { layoutId: ulid(), layoutRev: 1, from: "2026-03-01", to: null, board: "ortho", altsMode: "many" },
    ];
    const res = await commit(d.uid, s, { segments: segs });
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ error: "unknown_layout_rev", segments: [1, 2] });
    await expectUntouched(d);
    expect(objects.calls.copy).toBe(2); // only the first donation's two copies: nothing was copied for the refused one
  });

  it("[LDB-TG3] custom alts are validated against the segment's layout revision", async () => {
    const d = await donor();
    const s = await stage(d.uid);
    const bad = await commit(d.uid, s, { segments: [{ layoutId: layout.id, layoutRev: 1, from: "2026-01-01", to: null, board: "ortho", altsMode: "custom", alts: [{ bogus: true }] }] });
    expect(bad.status).toBe(422);
    expect(await bad.json()).toMatchObject({ error: "invalid_alts", segment: 0 });
    await expectUntouched(d);
    const ok = await commit(d.uid, s, { segments: [{ layoutId: layout.id, layoutRev: 1, from: "2026-01-01", to: null, board: "ortho", altsMode: "custom", alts: [] }] });
    expect(ok.status, await ok.clone().text()).toBe(200);
  });

  it("[LDB-TG3] malformed fields are refused before anything is read or copied", async () => {
    const d = await donor();
    const s = await stage(d.uid);
    const seg = { layoutId: layout.id, layoutRev: 1, from: "2026-01-01", to: null, board: "ortho", altsMode: "none" };
    for (const extra of [
      { segments: [{ ...seg, to: "2025-12-31" }] },
      { segments: [{ ...seg, from: "2026-02-30" }] },
      { segments: [{ ...seg, altsMode: "custom" }] },
      { segments: [{ ...seg, alts: [] }] },
      { firstRaceAt: "2026-06-01T00:00:00Z", lastRaceAt: "2026-01-01T00:00:00Z" },
      { firstRaceAt: "yesterday" },
      { username: "has space" },
      { cleanEngine: "x" }, // this upload has no clean file
      { races: -1 },
      { typeggUserId: "bad id" },
    ]) {
      const res = await commit(d.uid, s, extra);
      expect(res.status, JSON.stringify(extra)).toBe(400);
    }
    await expectUntouched(d);
    expect(objects.calls.copy).toBe(2);
  });

  it("[LDB-TG3] an S3 failure while copying leaves the previous donation intact and removes the partial copy (503)", async () => {
    const d = await donor();
    const s = await stage(d.uid, { clean: true });
    objects.failNext.push("copy");
    // the first copy (raw) fails: nothing new exists
    let res = await commit(d.uid, s);
    expect(res.status).toBe(503);
    await expectUntouched(d);
    // the copy succeeds, the next one fails: the partial copy is deleted again
    const realCopy = objects.copy.bind(objects);
    let n = 0;
    objects.copy = async (from, to) => {
      if (++n === 2) throw new Error("injected");
      return realCopy(from, to);
    };
    res = await commit(d.uid, s);
    expect(res.status).toBe(503);
    await expectUntouched(d);
    objects.copy = realCopy;
    // and the same upload still commits afterwards
    expect((await commit(d.uid, s)).status).toBe(200);
  });

  it("[LDB-TG4] an upload commits once, only for its own user; a second commit of it is refused and changes nothing", async () => {
    const uid = newUser();
    const other = newUser();
    const s = await stage(uid);
    const wrongUser = await send("POST", "/v1/typegg/donations", donationBody(other, s.uploadId));
    expect(wrongUser.status).toBe(409);
    expect(await wrongUser.json()).toMatchObject({ error: "upload_expired" });
    expect((await commit(uid, s)).status).toBe(200);
    const first = await current(uid);
    const again = await commit(uid, s);
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ error: "upload_expired" });
    expect(await current(uid)).toEqual(first);
    expect(await testStore.rows("typegg_uploads", { id: s.uploadId })).toEqual([]);
  });

  it("[LDB-TG4] [LDB-TG5] donating again replaces the one current donation and deletes the previous files", async () => {
    const uid = newUser();
    const s1 = await stage(uid, { clean: true });
    const d1 = (await (await commit(uid, s1, { cleanEngine: "e1" })).json()) as DonationWire;
    const s2 = await stage(uid);
    const r2 = await commit(uid, s2, { races: 50, username: "Renamed" });
    expect(r2.status).toBe(200);
    const d2 = (await r2.json()) as DonationWire;
    expect(d2.donationId).not.toBe(d1.donationId);
    expect((await testStore.rows("typegg_donations", { typegg_user_id: uid })).length).toBe(1);
    expect((await list()).donations.filter((d) => d.typeggUserId === uid)).toEqual([d2]);
    // the old donation's files are gone, the new one's are in place, no staging copy is left
    expect(objects.keys(`donations/${uid}/`)).toEqual([`donations/${uid}/${d2.donationId}/raw.ndjson.gz`]);
    expect(objects.keys(`staging/${s1.uploadId}/`)).toEqual([]);
    expect(objects.keys(`staging/${s2.uploadId}/`)).toEqual([]);
    expect(objects.objects.get(`donations/${uid}/${d2.donationId}/raw.ndjson.gz`)!.sha256).toBe(hex(s2.raw));
  });

  it("[LDB-TG5] a failed delete of the replaced files still commits, and leaves one alarm line per orphan", async () => {
    const uid = newUser();
    await commit(uid, await stage(uid));
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    objects.failNext.push("delete");
    const res = await commit(uid, await stage(uid));
    expect(res.status).toBe(200);
    expect(errors.mock.calls.filter((c) => String(c[0]).startsWith("akldb-alarm: typegg-orphan: typegg/")).length).toBe(1);
    errors.mockRestore();
  });
});

describe("the store's swap is conditional (TG4)", () => {
  it("[LDB-TG4] a commit or withdraw that raced another one changes nothing and says so", async () => {
    const uid = newUser();
    await commit(uid, await stage(uid));
    const [row] = await testStore.rows<{ donation_id: string }>("typegg_donations", { typegg_user_id: uid });
    const s = await stage(uid);
    const base = { typegg_user_id: uid, username: "x", races: 1, first_race_at: null, last_race_at: null, segments_json: "[]", files_json: "{}", clean_engine: null, via: "client:t", created_at: clock() };
    // the commit saw no donation (or a different one) while there is one: no swap
    expect(await store.typegg.commit({ row: { ...base, donation_id: ulid() }, uploadId: s.uploadId, nowIso: clock(), previousDonationId: null })).toBe(false);
    expect(await store.typegg.commit({ row: { ...base, donation_id: ulid() }, uploadId: s.uploadId, nowIso: clock(), previousDonationId: ulid() })).toBe(false);
    // a withdraw that saw another donation, or none, deletes no donation
    expect(await store.typegg.withdraw(uid, ulid())).toBe(false);
    expect(await store.typegg.withdraw(uid, null)).toBe(false);
    expect((await testStore.rows<{ donation_id: string }>("typegg_donations", { typegg_user_id: uid })).map((r) => r.donation_id)).toEqual([row!.donation_id]);
    expect(await store.typegg.withdraw(uid, row!.donation_id)).toBe(true);
  });
});

describe("withdraw (TG6)", () => {
  it("[LDB-TG6] withdraw removes the row, the files and the user's staged upload rows; again is a 204 no-op", async () => {
    const uid = newUser();
    const s = await stage(uid, { clean: true });
    await commit(uid, s);
    const pending = await stage(uid);
    expect(objects.keys(`donations/${uid}/`).length).toBe(2);
    expect((await send("DELETE", `/v1/typegg/donations/${uid}`)).status).toBe(204);
    expect(await testStore.rows("typegg_donations", { typegg_user_id: uid })).toEqual([]);
    expect(await testStore.rows("typegg_uploads", { typegg_user_id: uid })).toEqual([]);
    expect(objects.keys(`donations/${uid}/`)).toEqual([]);
    expect((await list()).donations.some((d) => d.typeggUserId === uid)).toBe(false);
    // the pending upload can no longer be committed
    expect((await commit(uid, pending)).status).toBe(409);
    expect((await send("DELETE", `/v1/typegg/donations/${uid}`)).status).toBe(204);
    expect((await SELF.fetch(`https://example.com/v1/typegg/donations/Name_${uid}/raw`)).status).toBe(404);
  });

  it("[LDB-TG6] withdraw touches no other donor", async () => {
    const a = newUser();
    const b = newUser();
    await commit(a, await stage(a));
    await commit(b, await stage(b));
    const before = objects.keys(`donations/${b}/`);
    expect((await send("DELETE", `/v1/typegg/donations/${a}`)).status).toBe(204);
    expect(objects.keys(`donations/${b}/`)).toEqual(before);
    expect((await list()).donations.some((d) => d.typeggUserId === b)).toBe(true);
  });
});

describe("staged uploads expire (TG7)", () => {
  it("[LDB-TG7] the PUT URLs and the upload live 15 minutes: a late PUT is refused by S3, a late commit by akldb", async () => {
    const uid = newUser();
    const s = await stage(uid, { put: false });
    const start = nowMs;
    try {
      nowMs = start + 15 * 60 * 1000 + 1;
      expect(objects.upload(s.puts.raw!.url, s.puts.raw!.headers, s.raw)).toMatchObject({ ok: false, reason: expect.stringMatching(/expired/) });
      objects.plant(`staging/${s.uploadId}/raw.ndjson.gz`, s.raw); // even if the bytes got there
      const res = await commit(uid, s);
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ error: "upload_expired", uploadId: s.uploadId });
      expect((await list()).donations.some((d) => d.typeggUserId === uid)).toBe(false);
    } finally {
      nowMs = start;
    }
  });

  it("[LDB-TG7] the presigned PUT pins the declared length and checksum: other bytes or headers are refused", async () => {
    const uid = newUser();
    const s = await stage(uid, { put: false });
    const { url, headers } = s.puts.raw!;
    expect(headers["content-length"]).toBe(String(s.raw.byteLength));
    expect(headers["x-amz-checksum-sha256"]).toBe(Buffer.from(hex(s.raw), "hex").toString("base64"));
    expect(objects.upload(url, headers, enc.encode("x".repeat(s.raw.byteLength)))).toMatchObject({ ok: false, reason: "BadDigest" });
    expect(objects.upload(url, { ...headers, "content-length": "1" }, s.raw)).toMatchObject({ ok: false });
    expect(objects.upload(url, headers, s.raw)).toEqual({ ok: true });
  });

  it("[LDB-TG7] expired upload rows are pruned on the next upload", async () => {
    const uid = newUser();
    const old = await stage(uid, { put: false });
    const start = nowMs;
    try {
      nowMs = start + 16 * 60 * 1000;
      await stage(newUser(), { put: false });
      expect(await testStore.rows("typegg_uploads", { id: old.uploadId })).toEqual([]);
    } finally {
      nowMs = start;
    }
  });
});

describe("the public list (TG8)", () => {
  it("[LDB-TG8] the list's ETag changes on every commit and withdraw, and answers 304 while nothing changed", async () => {
    const etag = async (): Promise<string> => (await list()).res.headers.get("ETag")!;
    const e0 = await etag();
    const unchanged = await SELF.fetch("https://example.com/v1/typegg/donations", { headers: { "If-None-Match": e0 } });
    expect(unchanged.status).toBe(304);
    const uid = newUser();
    await commit(uid, await stage(uid));
    const e1 = await etag();
    await commit(uid, await stage(uid));
    const e2 = await etag();
    expect((await send("DELETE", `/v1/typegg/donations/${uid}`)).status).toBe(204);
    const e3 = await etag();
    expect(new Set([e0, e1, e2, e3]).size).toBe(4);
    // a refused commit, an upload and a no-op withdraw move nothing
    await commit(uid, await stage(uid, { put: false }));
    expect((await send("DELETE", `/v1/typegg/donations/${uid}`)).status).toBe(204);
    expect(await etag()).toBe(e3);
  });

  it("[LDB-TG8] the list is the CONTRACT.md shape, newest first", async () => {
    const a = newUser();
    await commit(a, await stage(a, { clean: true }), { cleanEngine: "eng" });
    nowMs += 1000;
    const b = newUser();
    await commit(b, await stage(b));
    const { res, donations } = await list();
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=10");
    const ia = donations.findIndex((d) => d.typeggUserId === a);
    const ib = donations.findIndex((d) => d.typeggUserId === b);
    expect(ib).toBeLessThan(ia);
    expect(Object.keys(donations[ia]!).sort()).toEqual(["cleanEngine", "createdAt", "donationId", "files", "firstRaceAt", "lastRaceAt", "races", "segments", "typeggUserId", "username"]);
    expect(Object.keys(donations[ia]!.files).sort()).toEqual(["clean", "raw"]);
  });
});

describe("the per-user limit (TG9)", () => {
  it("[LDB-TG9] writes for one TypeGG user past the limit are refused 429 (scope typegg_user); other users are not", async () => {
    bindings.TEST_TYPEGG_LIMIT = 3;
    const uid = newUser();
    for (let i = 0; i < 3; i++) expect((await send("POST", "/v1/typegg/uploads", { typeggUserId: uid, files: [{ kind: "raw", bytes: 1, sha256: "a".repeat(64) }] })).status).toBe(200);
    const fourth = await send("POST", "/v1/typegg/uploads", { typeggUserId: uid, files: [{ kind: "raw", bytes: 1, sha256: "a".repeat(64) }] });
    expect(fourth.status).toBe(429);
    expect(await fourth.json()).toMatchObject({ error: "rate_limited", scope: "typegg_user" });
    expect((await send("DELETE", `/v1/typegg/donations/${uid}`)).status).toBe(429);
    const other = newUser();
    expect((await send("POST", "/v1/typegg/uploads", { typeggUserId: other, files: [{ kind: "raw", bytes: 1, sha256: "a".repeat(64) }] })).status).toBe(200);
  });
});

describe("the dump (TG10)", () => {
  it("[LDB-TG10] the dump carries each donation's metadata, never a file body and never an upload row, and restores it", async () => {
    const uid = newUser();
    const s = await stage(uid, { clean: true, raw: enc.encode("RAW-BODY-MARKER-" + "z".repeat(64)) });
    await commit(uid, s);
    await stage(uid); // a pending upload
    const dump = (await buildDumpChecked(bindings, clock, store)).dump;
    const text = JSON.stringify(dump);
    expect(text).not.toContain("RAW-BODY-MARKER");
    expect(text).not.toContain("typegg_uploads");
    const row = dump.typegg_donations.find((r) => r.typegg_user_id === uid)!;
    expect(Object.keys(row).sort()).toEqual(["clean_engine", "created_at", "donation_id", "files_json", "first_race_at", "last_race_at", "races", "segments_json", "typegg_user_id", "username", "via"]);
    expect(JSON.parse(row.files_json)).toEqual({ raw: { bytes: s.raw.byteLength, sha256: hex(s.raw) }, clean: { bytes: s.clean!.byteLength, sha256: hex(s.clean!) } });
    const sql = restoreSql(dump);
    expect(sql).toContain("DELETE FROM typegg_uploads");
    expect(sql).toContain("DELETE FROM typegg_donations");
    expect(sql.filter((x) => x.startsWith("INSERT INTO typegg_donations")).join("\n")).toContain(row.donation_id);
    expect(sql.some((x) => x.startsWith("INSERT INTO typegg_uploads"))).toBe(false);
    // the shadow follower resyncs it from the dump like every other state table
    expect(STATE_TABLES).toContain("typegg_donations");
    expect(DUMP_TABLES.typegg_donations).toEqual({ table: "typegg_donations", class: "state" });
  });
});

describe("the file redirect (TG12)", () => {
  it("[LDB-TG12] a donor's file is a 302 to a 5-minute presigned GET; an unknown donor, file or kind is not", async () => {
    const uid = newUser();
    const d = (await (await commit(uid, await stage(uid))).json()) as DonationWire;
    const res = await SELF.fetch(`https://example.com/v1/typegg/donations/name_${uid}/raw`, { redirect: "manual" }); // the username, case-insensitively
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe(`memory://typegg/donations/${uid}/${d.donationId}/raw.ndjson.gz?get=1&expires=300&filename=${encodeURIComponent(`Name_${uid}-raw.ndjson.gz`)}`);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect((await SELF.fetch(`https://example.com/v1/typegg/donations/Name_${uid}/clean`, { redirect: "manual" })).status).toBe(404);
    expect((await SELF.fetch(`https://example.com/v1/typegg/donations/nobody_here/raw`, { redirect: "manual" })).status).toBe(404);
    expect((await SELF.fetch(`https://example.com/v1/typegg/donations/Name_${uid}/zip`, { redirect: "manual" })).status).toBe(400);
  });

  it("[LDB-TG12] without a typegg bucket (Workers) the writes and the redirect answer 503 typegg_unavailable; the list still reads", async () => {
    const uid = newUser();
    await commit(uid, await stage(uid));
    delete bindings.TEST_TYPEGG_OBJECTS;
    const up = await send("POST", "/v1/typegg/uploads", { typeggUserId: newUser(), files: [{ kind: "raw", bytes: 1, sha256: "a".repeat(64) }] });
    expect(up.status).toBe(503);
    expect(await up.json()).toMatchObject({ error: "typegg_unavailable" });
    expect((await SELF.fetch(`https://example.com/v1/typegg/donations/Name_${uid}/raw`, { redirect: "manual" })).status).toBe(503);
    expect((await list()).res.status).toBe(200);
  });
});

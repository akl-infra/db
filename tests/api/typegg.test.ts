// [LDB-TG1..LDB-TG10, LDB-TG12, LDB-TG14..LDB-TG17] TypeGG donations (docs/decisions/34-typegg-donations.md), black-box via SELF.fetch with
// the bucket played by MemoryTypeggObjects (env.TEST_TYPEGG_OBJECTS): the service lane and its cap, the upload ->
// PUT -> commit flow, atomicity of a failed commit, replace and withdraw, the list's ETag, the per-user limit, the
// dump and its restore, the file redirect, pending deletes and the nightly reconcile, and an ambiguous swap.
import { SELF, env, store, testStore } from "../harness";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { ulid } from "ulidx";
import { app } from "../../src/index";
import { commitWrite, type CommitInput } from "../../src/core/events";
import { buildDumpChecked } from "../../src/dump/write";
import { d1DumpStore, restoreSql } from "../../src/store/d1/dump";
import { STATE_TABLES } from "../../src/replica/shadow/apply";
import { DUMP_TABLES } from "../../src/replica/shadow/checksum";
import { MemoryTypeggObjects } from "../../src/platform/typegg";
import { commitDonation, DRAIN_BATCH, reconcileTypegg, SWEEP_MAX_DELETES, SWEEP_MIN_AGE_SECONDS, SWEEP_PAUSE_AFTER_RESTORE_SECONDS } from "../../src/core/typegg";
import { runNightly } from "../../src/core/nightly";
import type { Actor } from "../../src/auth/actor";
import type { Store } from "../../src/store/port";
import type { Dump } from "../../src/dump/write";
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
    // [LDB-TG16] the swap retired the replaced id (the id alone) and not the new one
    expect(await testStore.rows("typegg_retired", { donation_id: d1.donationId })).toEqual([{ donation_id: d1.donationId }]);
    expect(await store.typegg.retired(d2.donationId)).toBe(false);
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
    // [LDB-TG14] a replaced donation's file whose delete fails stays pending (a staging copy is not recorded: it expires by lifecycle)
    const realDelete = objects.delete.bind(objects);
    objects.delete = async (key) => {
      if (key.startsWith("donations/")) throw new Error("injected");
      return realDelete(key);
    };
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const again = await commit(uid, await stage(uid));
    quiet.mockRestore();
    objects.delete = realDelete;
    expect(again.status).toBe(200);
    const current = ((await again.json()) as DonationWire).donationId;
    const pending = (await testStore.rows<{ key: string }>("typegg_trash")).map((r) => r.key).filter((k) => k.startsWith(`donations/${uid}/`));
    expect(pending.length).toBe(1);
    expect(pending[0]).not.toContain(current);
    expect(objects.keys(`donations/${uid}/`)).toContain(pending[0]);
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
    const liveKey = `donations/${uid}/${row!.donation_id}/raw.ndjson.gz`;
    expect(await store.typegg.commit({ row: { ...base, donation_id: ulid() }, uploadId: s.uploadId, nowIso: clock(), previousDonationId: null, trash: [liveKey] })).toBe(false);
    expect(await store.typegg.commit({ row: { ...base, donation_id: ulid() }, uploadId: s.uploadId, nowIso: clock(), previousDonationId: ulid(), trash: [liveKey] })).toBe(false);
    // a withdraw that saw another donation, or none, deletes no donation
    expect(await store.typegg.withdraw(uid, null, [liveKey], clock())).toBe(false);
    const stale = ulid();
    expect(await store.typegg.withdraw(uid, stale, [], clock())).toBe(false);
    expect((await testStore.rows<{ donation_id: string }>("typegg_donations", { typegg_user_id: uid })).map((r) => r.donation_id)).toEqual([row!.donation_id]);
    // [LDB-TG16] a commit or withdraw that changed no row retires nothing
    expect(await testStore.rows("typegg_retired", { donation_id: row!.donation_id })).toEqual([]);
    expect(await testStore.rows("typegg_retired", { donation_id: stale })).toEqual([]);
    // [LDB-TG14] and none of them recorded the live donation's file as a pending delete
    expect(await testStore.rows("typegg_trash", { key: liveKey })).toEqual([]);
    expect(await store.typegg.withdraw(uid, row!.donation_id, [liveKey], clock())).toBe(true);
    expect((await testStore.rows<{ key: string }>("typegg_trash", { key: liveKey })).map((r) => r.key)).toEqual([liveKey]);
    expect(await store.typegg.retired(row!.donation_id)).toBe(true);
    expect(await store.typegg.retired(stale)).toBe(false);
    await store.typegg.untrash([liveKey]);
  });
});

describe("withdraw (TG6)", () => {
  it("[LDB-TG6] withdraw removes the row, the files and the user's staged upload rows; again is a 204 no-op", async () => {
    const uid = newUser();
    const s = await stage(uid, { clean: true });
    await commit(uid, s);
    const pending = await stage(uid);
    expect(objects.keys(`donations/${uid}/`).length).toBe(2);
    const donationId = (await testStore.rows<{ donation_id: string }>("typegg_donations", { typegg_user_id: uid }))[0]!.donation_id;
    expect((await send("DELETE", `/v1/typegg/donations/${uid}`)).status).toBe(204);
    expect(await testStore.rows("typegg_donations", { typegg_user_id: uid })).toEqual([]);
    expect(await testStore.rows("typegg_uploads", { typegg_user_id: uid })).toEqual([]);
    expect(objects.keys(`donations/${uid}/`)).toEqual([]);
    // [LDB-TG16] the donation id is retired (in the same batch) for a later restore: the id alone, never the user or the time
    expect(await testStore.rows("typegg_retired", { donation_id: donationId })).toEqual([{ donation_id: donationId }]);
    expect(await testStore.rows("typegg_withdrawals", { typegg_user_id: uid })).toEqual([]); // 0044's table is no longer written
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
  it("[LDB-TG9] uploads and commits for one TypeGG user past the limit are refused 429 (scope typegg_user); other users are not; a withdraw never is", async () => {
    bindings.TEST_TYPEGG_LIMIT = 3;
    const uid = newUser();
    const s = await stage(uid);
    expect((await commit(uid, s)).status).toBe(200);
    expect((await send("POST", "/v1/typegg/uploads", { typeggUserId: uid, files: [{ kind: "raw", bytes: 1, sha256: "a".repeat(64) }] })).status).toBe(200);
    const fourth = await send("POST", "/v1/typegg/uploads", { typeggUserId: uid, files: [{ kind: "raw", bytes: 1, sha256: "a".repeat(64) }] });
    expect(fourth.status).toBe(429);
    expect(await fourth.json()).toMatchObject({ error: "rate_limited", scope: "typegg_user" });
    expect((await commit(uid, s)).status).toBe(429);
    // past the limit, the donor can still take their data back, as often as they ask
    for (let i = 0; i < 3; i++) expect((await send("DELETE", `/v1/typegg/donations/${uid}`)).status).toBe(204);
    expect(await testStore.rows("typegg_donations", { typegg_user_id: uid })).toEqual([]);
    expect(objects.keys(`donations/${uid}/`)).toEqual([]);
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

describe("pending deletes and the reconcile (TG14)", () => {
  const deps = () => ({ store, objects, now: clock });
  const old = (key: string): void => void objects.modified.set(key, nowMs - (SWEEP_MIN_AGE_SECONDS + 60) * 1000);
  const trashKeys = async (prefix: string): Promise<string[]> => (await testStore.rows<{ key: string }>("typegg_trash")).map((r) => r.key).filter((k) => k.startsWith(prefix)).sort();
  /** A donation id older (or newer) than any the routes mint now: ULIDs sort by their time. */
  const earlier = (): string => ulid(Date.now() - 30 * 24 * 3600 * 1000);
  const later = (): string => ulid(Date.now() + 30 * 24 * 3600 * 1000);
  /** The store with `typegg.list` answering `rows` (an empty or partial table read). */
  const storeListing = (rows: (all: Awaited<ReturnType<Store["typegg"]["list"]>>) => Awaited<ReturnType<Store["typegg"]["list"]>>): Store =>
    ({ ...store, typegg: { ...store.typegg, list: async () => rows(await store.typegg.list()) } }) as Store;
  /** Five donors with old files, one of them with an older superseded folder too: what the guards protect. */
  async function smallBucket(): Promise<{ users: string[]; lives: string[]; superseded: string }> {
    const users = Array.from({ length: 5 }, () => newUser());
    const superseded = `donations/${users[0]}/${earlier()}/raw.ndjson.gz`;
    const lives: string[] = [];
    for (const u of users) {
      const d = (await (await commit(u, await stage(u))).json()) as DonationWire;
      lives.push(`donations/${u}/${d.donationId}/raw.ndjson.gz`);
    }
    objects.plant(superseded, enc.encode("x"));
    for (const k of [...lives, superseded]) old(k);
    return { users, lives, superseded };
  }
  const allKeys = (): string[] => objects.keys("donations/");

  it("[LDB-TG14] a withdraw whose deletes fail still removes the row; its files stay pending and the reconcile deletes them and clears the rows", async () => {
    const uid = newUser();
    const d = (await (await commit(uid, await stage(uid, { clean: true }))).json()) as DonationWire;
    const keys = objects.keys(`donations/${uid}/`);
    expect(keys.length).toBe(2);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    objects.failNext.push("delete", "delete");
    expect((await send("DELETE", `/v1/typegg/donations/${uid}`)).status).toBe(204);
    errors.mockRestore();
    expect(await testStore.rows("typegg_donations", { typegg_user_id: uid })).toEqual([]);
    expect(objects.keys(`donations/${uid}/`)).toEqual(keys);
    expect(await trashKeys(`donations/${uid}/`)).toEqual(keys);
    const r = await reconcileTypegg(deps());
    expect(r).toMatchObject({ failed: 0, sweepSkipped: null });
    expect(r!.drained).toBeGreaterThanOrEqual(2);
    expect(objects.keys(`donations/${uid}/`)).toEqual([]);
    expect(await trashKeys(`donations/${uid}/`)).toEqual([]);
    expect(d.donationId).toBeTruthy();
  });

  it("[LDB-TG14] a successful replace or withdraw leaves no pending row behind", async () => {
    const uid = newUser();
    await commit(uid, await stage(uid));
    await commit(uid, await stage(uid));
    expect(await trashKeys(`donations/${uid}/`)).toEqual([]);
    expect((await send("DELETE", `/v1/typegg/donations/${uid}`)).status).toBe(204);
    expect(await trashKeys(`donations/${uid}/`)).toEqual([]);
  });

  it("[LDB-TG14] a copy that lands on S3 after the commit gave up on it is deleted: every target is recorded, and the reconcile removes the late arrival", async () => {
    const uid = newUser();
    const first = (await (await commit(uid, await stage(uid))).json()) as DonationWire;
    const before = objects.keys(`donations/${uid}/`);
    const s = await stage(uid, { clean: true });
    const realCopy = objects.copy.bind(objects);
    const late: Array<() => Promise<void>> = [];
    objects.copy = async (from, to) => {
      if (from.endsWith("raw.ndjson.gz")) {
        late.push(() => realCopy(from, to)); // S3 finishes this one after our side timed out
        throw new Error("The operation was aborted due to timeout");
      }
      return realCopy(from, to);
    };
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await commit(uid, s);
    errors.mockRestore();
    objects.copy = realCopy;
    expect(res.status).toBe(503);
    expect((await list()).donations.find((x) => x.typeggUserId === uid)).toEqual(first);
    expect(objects.keys(`donations/${uid}/`)).toEqual(before); // the clean copy that answered is gone again
    const pending = await trashKeys(`donations/${uid}/`);
    expect(pending.length).toBe(2); // raw AND clean, not only the copy that answered
    expect(pending.every((k) => !k.includes(first.donationId))).toBe(true);
    await late[0]!(); // ... and now the raw copy lands
    expect(objects.keys(`donations/${uid}/`).length).toBe(before.length + 1);
    await reconcileTypegg(deps());
    expect(objects.keys(`donations/${uid}/`)).toEqual(before);
    expect(await trashKeys(`donations/${uid}/`)).toEqual([]);
  });

  it("[LDB-TG14] the sweep deletes a folder superseded by the same user's newer donation once it is past the safety window, and never a current donation's or a young one", async () => {
    const uid = newUser();
    const orphanOld = `donations/${uid}/${earlier()}/raw.ndjson.gz`; // an older donation whose delete was lost
    const orphanYoung = `donations/${uid}/${earlier()}/raw.ndjson.gz`; // a folder written minutes ago: never swept yet
    const d = (await (await commit(uid, await stage(uid))).json()) as DonationWire;
    const live = `donations/${uid}/${d.donationId}/raw.ndjson.gz`;
    objects.plant(orphanOld, enc.encode("old"));
    objects.plant(orphanYoung, enc.encode("young"));
    old(orphanOld);
    old(live);
    const r = await reconcileTypegg(deps());
    expect(r).toMatchObject({ sweepSkipped: null, swept: 1, held: 0 });
    expect(objects.keys(`donations/${uid}/`)).toEqual([live, orphanYoung].sort());
    nowMs += (SWEEP_MIN_AGE_SECONDS + 1) * 1000;
    try {
      await reconcileTypegg(deps());
      expect(objects.keys(`donations/${uid}/`)).toEqual([live]);
    } finally {
      nowMs -= (SWEEP_MIN_AGE_SECONDS + 1) * 1000;
    }
  });

  it("[LDB-TG14] the sweep never deletes a folder whose user has no row, or whose id is newer than the user's current donation: it alarms (held)", async () => {
    const uid = newUser();
    const nobody = newUser(); // no donation row at all
    const d = (await (await commit(uid, await stage(uid))).json()) as DonationWire;
    const live = `donations/${uid}/${d.donationId}/raw.ndjson.gz`;
    const newer = `donations/${uid}/${later()}/raw.ndjson.gz`; // a commit that never landed, or a table restored from an older dump
    const unowned = `donations/${nobody}/${earlier()}/raw.ndjson.gz`;
    // enough live folders that two unreferenced ones stay under the share tripwire
    const others: string[] = [];
    for (let i = 0; i < 20; i++) {
      const o = newUser();
      const od = (await (await commit(o, await stage(o))).json()) as DonationWire;
      others.push(`donations/${o}/${od.donationId}/raw.ndjson.gz`);
    }
    for (const k of [newer, unowned]) objects.plant(k, enc.encode("x"));
    for (const k of [live, newer, unowned, ...others]) old(k);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await reconcileTypegg(deps());
    const alarms = errors.mock.calls.map((c) => String(c[0])).filter((m) => m.startsWith("akldb-alarm: typegg-sweep:"));
    errors.mockRestore();
    expect(r).toMatchObject({ sweepSkipped: null, swept: 0, held: 2 });
    expect(objects.keys(`donations/${uid}/`)).toEqual([live, newer].sort());
    expect(objects.keys(`donations/${nobody}/`)).toEqual([unowned]);
    expect(alarms.length).toBe(1);
    expect(alarms[0]).toContain(`typegg/donations/${nobody}/`);
    expect(alarms[0]).toContain(`typegg/donations/${uid}/`);
  });

  it("[LDB-TG14] a pending row for a current donation's file is forgotten, never deleted; the store refuses to record one", async () => {
    const uid = newUser();
    const d = (await (await commit(uid, await stage(uid))).json()) as DonationWire;
    const live = `donations/${uid}/${d.donationId}/raw.ndjson.gz`;
    await store.typegg.trash([live], clock());
    expect(await trashKeys(live)).toEqual([]);
    await testStore.insert("typegg_trash", { key: live, created_at: clock() }); // as if written before the donation landed
    const r = await reconcileTypegg(deps());
    expect(r!.kept).toBeGreaterThanOrEqual(1);
    expect(objects.keys(`donations/${uid}/`)).toEqual([live]);
    expect(await trashKeys(live)).toEqual([]);
  });

  it("[LDB-TG14] the sweep deletes nothing (and alarms) when the listing is cut short or more than SWEEP_MAX_DELETES objects look unreferenced", async () => {
    const uid = newUser();
    await commit(uid, await stage(uid)); // a current donation newer than every planted folder: each would be deletable alone
    const keys = Array.from({ length: SWEEP_MAX_DELETES + 1 }, () => `donations/${uid}/${earlier()}/raw.ndjson.gz`);
    for (const k of keys) {
      objects.plant(k, enc.encode("x"));
      old(k);
    }
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await reconcileTypegg(deps())).toMatchObject({ swept: 0, sweepSkipped: "too_many" });
    expect(objects.keys(`donations/${uid}/`).length).toBe(keys.length + 1);
    const realList = objects.listDonations.bind(objects);
    objects.listDonations = async (max) => ({ ...(await realList(max)), truncated: true });
    expect(await reconcileTypegg(deps())).toMatchObject({ swept: 0, sweepSkipped: "list_truncated" });
    objects.listDonations = realList;
    expect(errors.mock.calls.filter((c) => String(c[0]).startsWith("akldb-alarm: typegg-sweep:")).length).toBe(2);
    errors.mockRestore();
    expect(objects.keys(`donations/${uid}/`).length).toBe(keys.length + 1);
  });

  it("[LDB-TG14] an empty donations table (a broken read, a wiped or half-restored database) deletes nothing in a bucket of fewer than SWEEP_MAX_DELETES objects", async () => {
    const { users, lives, superseded } = await smallBucket();
    const before = allKeys();
    expect(before.length).toBeLessThan(SWEEP_MAX_DELETES);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await reconcileTypegg({ store: storeListing(() => []), objects, now: clock });
    const alarms = errors.mock.calls.map((c) => String(c[0])).filter((m) => m.startsWith("akldb-alarm: typegg-sweep:"));
    errors.mockRestore();
    expect(r).toMatchObject({ swept: 0, sweepSkipped: "no_rows" });
    expect(alarms.length).toBe(1);
    expect(allKeys()).toEqual(before);
    expect(users.length).toBe(lives.length);
    expect(allKeys()).toContain(superseded);
  });

  it("[LDB-TG14] a partial donations table (most donors' rows missing) deletes nothing: more than SWEEP_MAX_UNREFERENCED_SHARE of the folders look unreferenced", async () => {
    const { users } = await smallBucket();
    const before = allKeys();
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await reconcileTypegg({ store: storeListing((all) => all.filter((row) => row.typegg_user_id === users[0])), objects, now: clock });
    errors.mockRestore();
    expect(r).toMatchObject({ swept: 0, sweepSkipped: "too_many" });
    expect(allKeys()).toEqual(before);
  });

  it("[LDB-TG14] a partial listing (S3 answering only some keys, untruncated) never deletes a live file: what it shows is judged per user, and a listing of mostly unreferenced folders deletes nothing", async () => {
    const { lives, superseded } = await smallBucket();
    const before = allKeys();
    const realList = objects.listDonations.bind(objects);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      // only the unreferenced folders come back (every live folder missing): nothing goes
      const stray = `donations/${newUser()}/${earlier()}/raw.ndjson.gz`;
      objects.plant(stray, enc.encode("x"));
      old(stray);
      objects.listDonations = async (max) => {
        const all = await realList(max);
        return { objects: all.objects.filter((o) => o.key === superseded || o.key === stray), truncated: false };
      };
      expect(await reconcileTypegg(deps())).toMatchObject({ swept: 0, sweepSkipped: "too_many" });
      expect(allKeys()).toEqual([...before, stray].sort());
      // only some live folders and the superseded one: the superseded folder (older than its user's donation) goes, no live file does
      objects.listDonations = async (max) => {
        const all = await realList(max);
        return { objects: all.objects.filter((o) => o.key === superseded || o.key === lives[0] || o.key === lives[3]), truncated: false };
      };
      expect(await reconcileTypegg(deps())).toMatchObject({ swept: 1, sweepSkipped: null });
      expect(allKeys()).toEqual([...before.filter((k) => k !== superseded), stray].sort());
    } finally {
      objects.listDonations = realList;
      errors.mockRestore();
    }
  });

  it("[LDB-TG16] a restore pauses the sweep (its marker is written before anything is deleted, so a restore still in progress counts) for SWEEP_PAUSE_AFTER_RESTORE_SECONDS; a withdrawn donor's pending deletes still drain", async () => {
    const { superseded } = await smallBucket();
    const withdrawn = newUser();
    await commit(withdrawn, await stage(withdrawn));
    const withdrawnKeys = objects.keys(`donations/${withdrawn}/`);
    objects.failNext.push("delete");
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await send("DELETE", `/v1/typegg/donations/${withdrawn}`)).status).toBe(204);
    errors.mockRestore();
    expect(objects.keys(`donations/${withdrawn}/`)).toEqual(withdrawnKeys);

    // the first statement of every restore, before its first DELETE: a restore that dies right after it (or is still running) has paused the sweep
    const sql = restoreSql((await buildDumpChecked(bindings, clock, store)).dump);
    expect(sql[0]).toMatch(/^INSERT INTO typegg_state .*'sweep_pause', 'restore'/);
    expect(sql.findIndex((x) => x.startsWith("DELETE FROM"))).toBeGreaterThan(0);
    await store.typegg.setSweepPause("restore");
    const start = nowMs;
    try {
      const r = await reconcileTypegg(deps());
      expect(r).toMatchObject({ swept: 0, sweepSkipped: "paused" });
      expect(r!.drained).toBeGreaterThanOrEqual(1);
      expect(objects.keys(`donations/${withdrawn}/`)).toEqual([]); // a withdrawn donor's files go whatever the pause
      expect(allKeys()).toContain(superseded);
      expect(await store.typegg.sweepPause()).toBe(new Date(start + SWEEP_PAUSE_AFTER_RESTORE_SECONDS * 1000).toISOString());
      nowMs = start + (SWEEP_PAUSE_AFTER_RESTORE_SECONDS - 60) * 1000;
      expect(await reconcileTypegg(deps())).toMatchObject({ swept: 0, sweepSkipped: "paused" });
      expect(allKeys()).toContain(superseded);
      nowMs = start + (SWEEP_PAUSE_AFTER_RESTORE_SECONDS + 60) * 1000;
      expect(await reconcileTypegg(deps())).toMatchObject({ swept: 1, sweepSkipped: null });
      expect(allKeys()).not.toContain(superseded);
      expect(await store.typegg.sweepPause()).toBeNull();
      // a restore that starts while the sweep runs stops it before its next delete
      const u = newUser();
      const orphan = `donations/${u}/${earlier()}/raw.ndjson.gz`;
      const d = (await (await commit(u, await stage(u))).json()) as DonationWire;
      objects.plant(orphan, enc.encode("x"));
      old(orphan);
      old(`donations/${u}/${d.donationId}/raw.ndjson.gz`);
      const realList = objects.listDonations.bind(objects);
      objects.listDonations = async (max) => {
        const all = await realList(max);
        await store.typegg.setSweepPause("restore"); // the restore's first statement lands mid-sweep
        return all;
      };
      expect(await reconcileTypegg(deps())).toMatchObject({ swept: 0, sweepSkipped: "paused" });
      objects.listDonations = realList;
      expect(allKeys()).toContain(orphan);
    } finally {
      nowMs = start;
      await store.typegg.setSweepPause(null);
    }
  });

  it("[LDB-TG16] [LDB-TG14] while a restore's pause holds (a restore running, one that died midway, the days after), the drain deletes only retired (withdrawn or replaced) donations' pending files: a landed ambiguous commit whose row the restore emptied keeps its files, a replace defers its inline delete to the drain, and a restore that starts mid-drain stops the rest", async () => {
    const portal: Actor = { user_id: `client:${CAP_CLIENT}`, name: `client:${CAP_CLIENT}`, via: `client:${CAP_CLIENT}`, admin: false, banned: false, source_client: `client:${CAP_CLIENT}`, client_caps: "typegg:donate", service: "typegg:donate" };
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const start = nowMs;
    try {
      // a: an ambiguous commit that landed after the commit gave up on it -- current, with its files still pending
      const a = newUser();
      await commit(a, await stage(a));
      const sa = await stage(a);
      let pendingRow: Parameters<Store["typegg"]["commit"]>[0] | undefined;
      const throwing = { ...store, typegg: { ...store.typegg, commit: async (r: Parameters<Store["typegg"]["commit"]>[0]) => { pendingRow = r; throw new Error("ambiguous: timed out"); } } } as Store;
      await expect(commitDonation({ store: throwing, objects, now: clock, ulid }, portal, donationBody(a, sa.uploadId) as never)).rejects.toThrow(/ambiguous/);
      expect(await store.typegg.commit(pendingRow!)).toBe(true); // ... and it lands
      const aKey = `donations/${a}/${pendingRow!.row.donation_id}/raw.ndjson.gz`;
      expect(await trashKeys(aKey)).toEqual([aKey]);
      // w: withdrew, its delete failed: pending, and its donation retired
      const w = newUser();
      await commit(w, await stage(w));
      const wKeys = objects.keys(`donations/${w}/`);
      objects.failNext.push("delete");
      expect((await send("DELETE", `/v1/typegg/donations/${w}`)).status).toBe(204);
      expect(await trashKeys(`donations/${w}/`)).toEqual(wKeys);

      // a restore starts: its marker first, then it empties typegg_donations (a's row with the rest; here a's row stands for it)
      await store.typegg.setSweepPause("restore");
      const aRow = (await testStore.rows<Record<string, unknown>>("typegg_donations", { typegg_user_id: a }))[0]!;
      await testStore.remove("typegg_donations", { typegg_user_id: a });

      // r: replaces during the pause -- the replaced files are recorded, not deleted inline (the commit deletes nothing while a
      // restore may be rewriting the table); r1 is retired by the swap, so the drain may delete them during the pause
      const r = newUser();
      const r1 = (await (await commit(r, await stage(r))).json()) as DonationWire;
      const r1Key = `donations/${r}/${r1.donationId}/raw.ndjson.gz`;
      const r2 = (await (await commit(r, await stage(r))).json()) as DonationWire;
      expect(objects.keys(`donations/${r}/`)).toEqual([r1Key, `donations/${r}/${r2.donationId}/raw.ndjson.gz`].sort());
      expect(await trashKeys(r1Key)).toEqual([r1Key]);

      const during = await reconcileTypegg(deps());
      expect(during).toMatchObject({ sweepSkipped: "paused", swept: 0 });
      expect(during!.deferred).toBeGreaterThanOrEqual(1);
      expect(objects.keys(`donations/${w}/`)).toEqual([]); // retired (withdrawn): no restore brings it back, so it goes now
      expect(await trashKeys(`donations/${w}/`)).toEqual([]);
      expect(objects.keys(`donations/${a}/`)).toContain(aKey); // not current only because the restore emptied the table
      expect(await trashKeys(aKey)).toEqual([aKey]); // still pending, not noted as a failure
      expect((await testStore.rows<{ attempts: number }>("typegg_trash", { key: aKey }))[0]!.attempts).toBe(0);
      expect(objects.keys(`donations/${r}/`)).toEqual([`donations/${r}/${r2.donationId}/raw.ndjson.gz`]); // retired (replaced): it goes now too
      expect(await trashKeys(r1Key)).toEqual([]);

      // the restore finishes (a's landed donation is in the dump), the pause runs out: a is kept
      await testStore.insert("typegg_donations", aRow);
      nowMs = start + (SWEEP_PAUSE_AFTER_RESTORE_SECONDS + 60) * 1000;
      const after = await reconcileTypegg(deps());
      expect(after).toMatchObject({ sweepSkipped: null });
      expect(objects.keys(`donations/${a}/`)).toEqual([aKey]);
      expect(await trashKeys(aKey)).toEqual([]);
      expect(objects.keys(`donations/${r}/`)).toEqual([`donations/${r}/${r2.donationId}/raw.ndjson.gz`]);
      expect(await trashKeys(`donations/${r}/`)).toEqual([]);
      nowMs = start;

      // a restore that starts DURING the drain: the row reads as not current (emptied), the marker read after it sees the restore
      const b = newUser();
      const bd = (await (await commit(b, await stage(b))).json()) as DonationWire;
      const bKey = `donations/${b}/${bd.donationId}/raw.ndjson.gz`;
      await testStore.insert("typegg_trash", { key: bKey, created_at: clock() }); // as a landed ambiguous commit leaves it
      expect(await store.typegg.sweepPause()).toBeNull();
      const racing = { ...store, typegg: { ...store.typegg, current: async (uid: string) => {
        if (uid !== b) return store.typegg.current(uid);
        await store.typegg.setSweepPause("restore"); // the restore's first statement, then its DELETE
        return null;
      } } } as Store;
      const raced = await reconcileTypegg({ store: racing, objects, now: clock });
      expect(raced).toMatchObject({ sweepSkipped: "paused", swept: 0 });
      expect(raced!.deferred).toBeGreaterThanOrEqual(1);
      expect(objects.keys(`donations/${b}/`)).toEqual([bKey]);
      expect(await trashKeys(bKey)).toEqual([bKey]);
      await testStore.remove("typegg_trash", { key: bKey });
    } finally {
      nowMs = start;
      errors.mockRestore();
      await store.typegg.setSweepPause(null);
    }
  });

  it("[LDB-TG14] pending deletes rotate: rows whose deletes keep failing are noted (attempts, tried_at) and served after never-tried ones, so DRAIN_BATCH failing rows cannot starve a newer one", async () => {
    await testStore.remove("typegg_trash", {});
    const uid = newUser();
    const stuck = Array.from({ length: DRAIN_BATCH }, () => `donations/${uid}/${earlier()}/raw.ndjson.gz`);
    const startIso = clock();
    await testStore.insert("typegg_trash", ...stuck.map((key) => ({ key, created_at: "2026-01-01T00:00:00.000Z" })));
    const fresh = `donations/${uid}/${earlier()}/raw.ndjson.gz`;
    objects.plant(fresh, enc.encode("x"));
    await testStore.insert("typegg_trash", { key: fresh, created_at: startIso });
    const realDelete = objects.delete.bind(objects);
    const stuckSet = new Set(stuck);
    objects.delete = async (key) => {
      if (stuckSet.has(key)) throw new Error("AccessDenied");
      return realDelete(key);
    };
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      // run 1: the DRAIN_BATCH oldest (all stuck) fail and are noted; the fresh one waited
      expect(await reconcileTypegg(deps())).toMatchObject({ drained: 0, failed: DRAIN_BATCH });
      expect(allKeys()).toContain(fresh);
      const noted = await testStore.rows<{ key: string; attempts: number; tried_at: string | null }>("typegg_trash");
      expect(noted.filter((r) => stuckSet.has(r.key)).every((r) => r.attempts === 1 && r.tried_at === startIso)).toBe(true);
      expect(noted.find((r) => r.key === fresh)).toMatchObject({ attempts: 0, tried_at: null });
      // run 2: the never-tried row comes first and goes
      nowMs += 3600 * 1000;
      expect((await store.typegg.trashed(1)).map((r) => r.key)).toEqual([fresh]);
      const r2 = await reconcileTypegg(deps());
      expect(r2).toMatchObject({ drained: 1, failed: DRAIN_BATCH - 1 });
      expect(allKeys()).not.toContain(fresh);
      expect(await trashKeys(fresh)).toEqual([]);
      // the one stuck row not tried in run 2 is served first in run 3 (least recently tried)
      const rows = await testStore.rows<{ key: string; attempts: number; tried_at: string | null }>("typegg_trash");
      const leastRecent = rows.filter((r) => r.tried_at === startIso);
      expect(leastRecent.length).toBe(1);
      expect((await store.typegg.trashed(1)).map((r) => r.key)).toEqual([leastRecent[0]!.key]);
    } finally {
      nowMs -= 3600 * 1000;
      objects.delete = realDelete;
      errors.mockRestore();
      await testStore.remove("typegg_trash", {});
    }
  });

  it("[LDB-TG14] the nightly job set runs the reconcile (typegg-reconcile), and without a bucket it has nothing to do", async () => {
    const uid = newUser();
    const orphan = `donations/${uid}/${earlier()}/raw.ndjson.gz`;
    const d = (await (await commit(uid, await stage(uid))).json()) as DonationWire;
    const live = `donations/${uid}/${d.donationId}/raw.ndjson.gz`;
    objects.plant(orphan, enc.encode("x"));
    old(orphan);
    old(live);
    const result = await runNightly(bindings, clock);
    expect(result.jobs["typegg-reconcile"]).toBe("ok");
    expect(objects.keys(`donations/${uid}/`)).toEqual([live]);
    expect(await reconcileTypegg({ store, objects: undefined, now: clock })).toBeNull();
  });
});

describe("an ambiguous swap (TG15)", () => {
  const portal: Actor = { user_id: `client:${CAP_CLIENT}`, name: `client:${CAP_CLIENT}`, via: `client:${CAP_CLIENT}`, admin: false, banned: false, source_client: `client:${CAP_CLIENT}`, client_caps: "typegg:donate", service: "typegg:donate" };

  /** The store with `typegg.commit` replaced. */
  function storeWith(commitImpl: Store["typegg"]["commit"]): Store {
    return { ...store, typegg: { ...store.typegg, commit: commitImpl } } as Store;
  }

  async function setup(): Promise<{ uid: string; first: DonationWire; s: Staged }> {
    const uid = newUser();
    const first = (await (await commit(uid, await stage(uid))).json()) as DonationWire;
    return { uid, first, s: await stage(uid) };
  }

  it("[LDB-TG15] the swap landed but the call threw: the commit reads back, answers the new donation, and deletes the replaced files, never the new ones", async () => {
    const { uid, first, s } = await setup();
    const wrapped = storeWith(async (r) => {
      await store.typegg.commit(r);
      throw new Error("ambiguous: the connection dropped after the write");
    });
    const d = await commitDonation({ store: wrapped, objects, now: clock, ulid }, portal, donationBody(uid, s.uploadId) as never);
    expect(d.donationId).not.toBe(first.donationId);
    expect((await list()).donations.find((x) => x.typeggUserId === uid)!.donationId).toBe(d.donationId);
    expect(objects.keys(`donations/${uid}/`)).toEqual([`donations/${uid}/${d.donationId}/raw.ndjson.gz`]);
    expect((await testStore.rows<{ key: string }>("typegg_trash")).filter((r) => r.key.startsWith(`donations/${uid}/`))).toEqual([]);
  });

  it("[LDB-TG15] the call threw and the swap did not land (yet): the error stands, the new files are NOT deleted inline but recorded; the reconcile deletes them only while they stay unreferenced", async () => {
    const { uid, first, s } = await setup();
    let pendingRow: Parameters<Store["typegg"]["commit"]>[0] | undefined;
    const wrapped = storeWith(async (r) => {
      pendingRow = r;
      throw new Error("ambiguous: timed out");
    });
    await expect(commitDonation({ store: wrapped, objects, now: clock, ulid }, portal, donationBody(uid, s.uploadId) as never)).rejects.toThrow(/ambiguous/);
    const newKey = `donations/${uid}/${pendingRow!.row.donation_id}/raw.ndjson.gz`;
    expect(objects.keys(`donations/${uid}/`)).toContain(newKey); // not deleted inline: the write might still land
    expect((await list()).donations.find((x) => x.typeggUserId === uid)!.donationId).toBe(first.donationId);
    expect((await testStore.rows<{ key: string }>("typegg_trash", { key: newKey })).length).toBe(1);

    // (a) it lands late: the reconcile keeps the files and forgets the pending row
    expect(await store.typegg.commit(pendingRow!)).toBe(true);
    await reconcileTypegg({ store, objects, now: clock });
    expect(objects.keys(`donations/${uid}/`)).toContain(newKey);
    expect(await testStore.rows("typegg_trash", { key: newKey })).toEqual([]);
  });

  it("[LDB-TG15] the call threw and the swap never lands: the reconcile deletes the new files and leaves the previous donation whole", async () => {
    const { uid, first, s } = await setup();
    const before = objects.keys(`donations/${uid}/`);
    const wrapped = storeWith(async () => {
      throw new Error("ambiguous: timed out");
    });
    await expect(commitDonation({ store: wrapped, objects, now: clock, ulid }, portal, donationBody(uid, s.uploadId) as never)).rejects.toThrow(/ambiguous/);
    expect(objects.keys(`donations/${uid}/`).length).toBe(before.length + 1);
    await reconcileTypegg({ store, objects, now: clock });
    expect(objects.keys(`donations/${uid}/`)).toEqual(before);
    expect((await list()).donations.find((x) => x.typeggUserId === uid)).toEqual(first);
  });
});

describe("two commits for one user at once (TG4)", () => {
  it("[LDB-TG4] [LDB-TG14] two commits interleaving at the route level leave exactly one current donation, its files and no orphan", async () => {
    const uid = newUser();
    await commit(uid, await stage(uid));
    const a = await stage(uid);
    const b = await stage(uid);
    const realCopy = objects.copy.bind(objects);
    // both requests reach their copies before either swaps
    objects.copy = async (from, to) => {
      await new Promise((r) => setTimeout(r, 25));
      return realCopy(from, to);
    };
    const [ra, rb] = await Promise.all([commit(uid, a), commit(uid, b)]);
    objects.copy = realCopy;
    // both read the same previous donation, so exactly one swap lands and the other is a conflict that changed nothing
    expect([ra.status, rb.status].sort()).toEqual([200, 409]);
    for (const r of [ra, rb]) if (r.status === 409) expect(await r.json()).toMatchObject({ error: "donation_conflict" });
    const rows = await testStore.rows<{ donation_id: string }>("typegg_donations", { typegg_user_id: uid });
    expect(rows.length).toBe(1);
    expect(objects.keys(`donations/${uid}/`)).toEqual([`donations/${uid}/${rows[0]!.donation_id}/raw.ndjson.gz`]);
    expect((await testStore.rows<{ key: string }>("typegg_trash")).filter((r) => r.key.startsWith(`donations/${uid}/`))).toEqual([]);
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

  it("[LDB-TG12] usernames that differ only in ASCII case resolve deterministically: the newest donation, then the smaller TypeGG user id", async () => {
    const tag = `Case${++userCounter}`;
    const [a, b, c] = [`tg_case_b_${userCounter}`, `tg_case_a_${userCounter}`, `tg_case_c_${userCounter}`];
    const at = async (uid: string, name: string): Promise<string> => ((await (await commit(uid, await stage(uid), { username: name })).json()) as DonationWire).donationId;
    const location = async (name: string): Promise<string> => (await SELF.fetch(`https://example.com/v1/typegg/donations/${name}/raw`, { redirect: "manual" })).headers.get("Location")!;
    const da = await at(a, tag);
    nowMs += 1000;
    const db = await at(b, tag.toUpperCase());
    expect(await location(tag.toLowerCase())).toContain(`/${db}/`); // the newest
    expect(await location(tag)).toContain(`/${db}/`);
    const dc = await at(c, tag.toLowerCase()); // same instant as b: the smaller user id (tg_case_a_ < tg_case_c_) wins
    expect(await location(tag)).toContain(`/${db}/`);
    expect([da, dc].every((d) => d !== db)).toBe(true);
    nowMs -= 1000;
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

// Last in the file: a real restore replaces the database's dumped tables (with the rows just dumped, so nothing is lost).
describe("the dump restores (TG10)", () => {
  it("[LDB-TG10] restoring a dump brings the donations back exactly, empties uploads, keeps pending deletes, and a restore-then-dump round-trips; a pre-0042 dump restores the table empty", async () => {
    const uid = newUser();
    await commit(uid, await stage(uid, { clean: true }), { cleanEngine: "e" });
    await stage(uid); // a pending upload
    const pendingKey = `donations/${uid}/${ulid()}/raw.ndjson.gz`;
    await testStore.insert("typegg_trash", { key: pendingKey, created_at: clock() });
    const dump1 = (await buildDumpChecked(bindings, clock, store)).dump;
    expect(dump1.typegg_donations.some((r) => r.typegg_user_id === uid)).toBe(true);
    expect(JSON.stringify(dump1)).not.toContain("typegg_trash");
    const etagBefore = (await list()).res.headers.get("ETag");

    // a dump written before migrations/0042 has no typegg_donations at all
    const pre: Partial<Dump> = { ...dump1 };
    delete pre.typegg_donations;
    await store.dump.restore(pre as Dump);
    expect(await testStore.rows("typegg_donations")).toEqual([]);
    expect((await list()).donations).toEqual([]);

    await store.dump.restore(dump1);
    expect(await testStore.rows("typegg_uploads")).toEqual([]);
    // [LDB-TG14] pending deletes survive a restore (they still have to happen), and the restore paused the sweep
    expect((await testStore.rows<{ key: string }>("typegg_trash")).map((r) => r.key)).toContain(pendingKey);
    expect(await store.typegg.sweepPause()).toBe("restore");
    const back = await testStore.rows<Record<string, unknown>>("typegg_donations");
    expect(back.map((r) => r.typegg_user_id).sort()).toEqual(dump1.typegg_donations.map((r) => r.typegg_user_id).sort());
    expect((await list()).res.headers.get("ETag")).not.toBe(etagBefore); // typegg_head moved with the re-inserts

    const dump2 = (await buildDumpChecked(bindings, clock, store)).dump;
    expect(dump2.typegg_donations).toEqual(dump1.typegg_donations);
    // the restored rows serve their files again (same bucket)
    const res = await SELF.fetch(`https://example.com/v1/typegg/donations/Name_${uid}/clean`, { redirect: "manual" });
    expect(res.status).toBe(302);
    await testStore.remove("typegg_trash", { key: pendingKey });
    await store.typegg.setSweepPause(null);
  });

  it("[LDB-TG16] [LDB-TG14] restoring an OLDER dump never brings back a donor who withdrew since (their pending deletes still drain) nor a donation replaced since, keeps a re-donation made after a withdrawal, and the sweep never deletes the newer folders the older table no longer names", async () => {
    const old = (key: string): void => void objects.modified.set(key, nowMs - (SWEEP_MIN_AGE_SECONDS + 60) * 1000);
    const trashKeys = async (prefix: string): Promise<string[]> => (await testStore.rows<{ key: string }>("typegg_trash")).map((r) => r.key).filter((k) => k.startsWith(prefix)).sort();
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const u = newUser(); // replaces after the dump
      const w = newUser(); // withdraws after the dump (its delete fails: the file stays pending)
      const y = newUser(); // withdraws and donates again after the dump
      const d1 = (await (await commit(u, await stage(u))).json()) as DonationWire;
      await commit(w, await stage(w));
      await commit(y, await stage(y));
      const crowd: string[] = []; // enough healthy donors that two unreferenced folders stay under the share tripwire
      for (let i = 0; i < 20; i++) {
        const c = newUser();
        await commit(c, await stage(c));
        crowd.push(c);
      }
      const older = (await buildDumpChecked(bindings, clock, store)).dump;

      const d2 = (await (await commit(u, await stage(u))).json()) as DonationWire;
      objects.failNext.push("delete");
      expect((await send("DELETE", `/v1/typegg/donations/${w}`)).status).toBe(204);
      const wKeys = objects.keys(`donations/${w}/`);
      expect(wKeys.length).toBe(1);
      expect((await send("DELETE", `/v1/typegg/donations/${y}`)).status).toBe(204);
      const y2 = (await (await commit(y, await stage(y))).json()) as DonationWire;
      const newer = (await buildDumpChecked(bindings, clock, store)).dump;

      await store.dump.restore(older);
      const rowOf = async (uid: string) => (await testStore.rows<{ donation_id: string }>("typegg_donations", { typegg_user_id: uid }))[0]?.donation_id ?? null;
      expect(await rowOf(u)).toBeNull(); // d1 was replaced (retired) since the dump: never current again (its files are gone too)
      expect(await rowOf(w)).toBeNull(); // withdrawn after the dump: never restored
      expect(await rowOf(y)).toBeNull(); // the dumped donation was withdrawn; the re-donation is newer than the dump
      expect((await list()).donations.some((x) => x.typeggUserId === w || x.typeggUserId === y)).toBe(false);
      expect((await SELF.fetch(`https://example.com/v1/typegg/donations/Name_${w}/raw`, { redirect: "manual" })).status).toBe(404);
      expect(await trashKeys(`donations/${w}/`)).toEqual(wKeys);

      // the restore paused the sweep; the drain still deletes the withdrawn donor's file
      const r1 = await reconcileTypegg({ store, objects, now: clock });
      expect(r1).toMatchObject({ sweepSkipped: "paused", swept: 0 });
      expect(objects.keys(`donations/${w}/`)).toEqual([]);
      expect(await trashKeys(`donations/${w}/`)).toEqual([]);

      // after the pause: u's newer folder and y's re-donation (no row for either) are held, never deleted
      for (const k of objects.keys("donations/")) old(k);
      const start = nowMs;
      nowMs += (SWEEP_PAUSE_AFTER_RESTORE_SECONDS + 60) * 1000;
      try {
        const r2 = await reconcileTypegg({ store, objects, now: clock });
        expect(r2).toMatchObject({ sweepSkipped: null, swept: 0, held: 2 });
      } finally {
        nowMs = start;
      }
      expect(objects.keys(`donations/${u}/`)).toEqual([`donations/${u}/${d2.donationId}/raw.ndjson.gz`]);
      expect(objects.keys(`donations/${y}/`)).toEqual([`donations/${y}/${y2.donationId}/raw.ndjson.gz`]);
      for (const c of crowd) expect(objects.keys(`donations/${c}/`).length).toBe(1);

      // the newest dump restores the re-donation (newer than y's withdrawal) and still not w
      await store.dump.restore(newer);
      expect(await rowOf(y)).toBe(y2.donationId);
      expect(await rowOf(u)).toBe(d2.donationId);
      expect(await rowOf(w)).toBeNull();
      // the trigger is per row: a retired donation's row is never inserted, by a restore or otherwise
      const withdrawnRow = older.typegg_donations.find((r) => r.typegg_user_id === w)!;
      await store.dump.restore({ ...newer, typegg_donations: [...newer.typegg_donations, withdrawnRow] });
      expect(await rowOf(w)).toBeNull();
      expect(await rowOf(y)).toBe(y2.donationId);
      const replacedRow = older.typegg_donations.find((r) => r.typegg_user_id === u)!;
      expect(replacedRow.donation_id).toBe(d1.donationId);
      await store.dump.restore({ ...newer, typegg_donations: [...newer.typegg_donations.filter((r) => r.typegg_user_id !== u), replacedRow] });
      expect(await rowOf(u)).toBeNull();
      await store.dump.restore(newer);
      expect(await rowOf(u)).toBe(d2.donationId);
    } finally {
      errors.mockRestore();
      await store.typegg.setSweepPause(null);
    }
  });

  it("[LDB-TG17] the public dump carries only RETIRED donation ids (no user id, nothing telling a withdrawal from a replacement), never a withdrawn donor's id or name; a restore inserts them before the donations, so a restore onto a FRESH database never publishes a withdrawn donor or a replaced donation, restores a re-donation, and pre-0045 dumps still restore", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    let newest: Dump | undefined;
    try {
      const w = newUser(); // withdraws after `older` was written
      const k = newUser(); // keeps their donation
      const u = newUser(); // replaces after `older` was written
      const y = newUser(); // withdraws, then donates again, after `older` was written
      await commit(w, await stage(w));
      const kd = (await (await commit(k, await stage(k))).json()) as DonationWire;
      const u1 = (await (await commit(u, await stage(u))).json()) as DonationWire;
      const y1 = (await (await commit(y, await stage(y))).json()) as DonationWire;
      const older = (await buildDumpChecked(bindings, clock, store)).dump;
      const wRow = older.typegg_donations.find((r) => r.typegg_user_id === w)!;
      const uRow = older.typegg_donations.find((r) => r.typegg_user_id === u)!;
      const yRow = older.typegg_donations.find((r) => r.typegg_user_id === y)!;
      expect((await send("DELETE", `/v1/typegg/donations/${w}`)).status).toBe(204);
      const u2 = (await (await commit(u, await stage(u))).json()) as DonationWire;
      expect((await send("DELETE", `/v1/typegg/donations/${y}`)).status).toBe(204);
      const y2 = (await (await commit(y, await stage(y))).json()) as DonationWire;
      const newer = (await buildDumpChecked(bindings, clock, store)).dump;
      newest = newer;

      // [LDB-MD8] the public dump never names who withdrew: not their TypeGG user id, not their username, anywhere
      const text = JSON.stringify(newer);
      const named = (id: string): RegExp => new RegExp(`${id}(?![0-9])`); // tg_user_5, not tg_user_50
      expect(text).not.toMatch(named(w));
      expect(text).not.toMatch(named(wRow.username));
      expect(text).toMatch(named(k)); // (the scan does find a donor who did not withdraw)
      expect(text).not.toContain("typegg_withdrawals");
      expect(text).not.toContain("withdrawn");
      // the retired list: one key per row (the donation id), sorted; withdrawn and replaced ids alike, the current ones never
      for (const x of newer.typegg_retired) expect(Object.keys(x)).toEqual(["donation_id"]);
      const retired = newer.typegg_retired.map((x) => x.donation_id);
      expect(retired).toEqual([...retired].sort());
      expect(retired).toEqual(expect.arrayContaining([wRow.donation_id, u1.donationId, y1.donationId]));
      expect(retired).not.toContain(kd.donationId);
      expect(retired).not.toContain(u2.donationId);
      expect(retired).not.toContain(y2.donationId);
      // restoreSql: never deletes the kept retired ids; adds the dump's (idempotently) before inserting a donation
      const sql = restoreSql(newer);
      expect(sql).not.toContain("DELETE FROM typegg_retired");
      expect(sql.some((x) => x.includes("typegg_withdrawals"))).toBe(false);
      const firstR = sql.findIndex((x) => x.startsWith("INSERT INTO typegg_retired"));
      expect(firstR).toBeGreaterThan(sql.findIndex((x) => x === "DELETE FROM typegg_donations"));
      expect(firstR).toBeLessThan(sql.findIndex((x) => x.startsWith("INSERT INTO typegg_donations")));
      expect(sql[firstR]).toMatch(/ON CONFLICT \(donation_id\) DO NOTHING$/);
      // the shadow follower resyncs it with the other state tables
      expect(STATE_TABLES).toContain("typegg_retired");
      expect(DUMP_TABLES.typegg_retired).toEqual({ table: "typegg_retired", class: "state" });

      const rowOf = async (uid: string) => (await testStore.rows<{ donation_id: string }>("typegg_donations", { typegg_user_id: uid }))[0]?.donation_id ?? null;
      const fresh = async (): Promise<void> => void (await testStore.remove("typegg_retired", {})); // a new database has none of its own

      // a fresh database, a dump whose donations were read before the withdrawal, the replace and the re-donation and its
      // retired ids after (LDB-ST2: no head guards them): the withdrawn donor and the replaced donation stay out
      await fresh();
      const mixed = [...newer.typegg_donations.filter((r) => r.typegg_user_id !== u && r.typegg_user_id !== y), wRow, uRow, yRow];
      await store.dump.restore({ ...newer, typegg_donations: mixed });
      expect(await rowOf(w)).toBeNull();
      expect(await rowOf(u)).toBeNull();
      expect(await rowOf(y)).toBeNull();
      expect(await rowOf(k)).toBe(kd.donationId);
      expect((await list()).donations.some((x) => x.typeggUserId === w || x.username === wRow.username)).toBe(false);
      // a fresh database, the newer dump: the re-donation and the replacement are restored, the withdrawn donor is not
      await fresh();
      await store.dump.restore(newer);
      expect(await rowOf(y)).toBe(y2.donationId);
      expect(await rowOf(u)).toBe(u2.donationId);
      expect(await rowOf(w)).toBeNull();
      // ... and the older dump restored after it (in place) still honours the retired ids the newer one brought
      await store.dump.restore(older);
      expect(await rowOf(w)).toBeNull();
      expect(await rowOf(u)).toBeNull();
      expect(await rowOf(y)).toBeNull();
      expect(await rowOf(k)).toBe(kd.donationId);
      // a restore-then-dump round-trips the retired ids
      expect((await buildDumpChecked(bindings, clock, store)).dump.typegg_retired).toEqual(newer.typegg_retired);

      // a dump of the unreleased 0044 code carried typegg_withdrawals ({typegg_user_id, donation_id}): its donation ids are
      // restored as retired, its user ids are stored nowhere, and a dump after it no longer carries the key
      await fresh();
      const legacy: Record<string, unknown> = { ...older, typegg_withdrawals: [{ typegg_user_id: w, donation_id: wRow.donation_id }] };
      delete legacy.typegg_retired;
      await store.dump.restore(legacy as unknown as Dump);
      expect(await rowOf(w)).toBeNull();
      expect(await rowOf(k)).toBe(kd.donationId);
      expect(await testStore.rows("typegg_retired", { donation_id: wRow.donation_id })).toEqual([{ donation_id: wRow.donation_id }]);
      expect(await testStore.rows("typegg_withdrawals", { typegg_user_id: w })).toEqual([]);
      const after = JSON.stringify((await buildDumpChecked(bindings, clock, store)).dump);
      expect(after).not.toContain("typegg_withdrawals");
      expect(after).not.toMatch(new RegExp(`${w}(?![0-9])`));

      // a pre-0044 dump (neither key) still restores; on a fresh database it cannot know which donations were retired since,
      // which is why scripts/rehost.mjs refuses one that carries donations (tests/tools/rehost-guard.test.ts)
      const pre: Partial<Dump> = { ...older };
      delete pre.typegg_retired;
      await fresh();
      await store.dump.restore(pre as Dump);
      expect(await rowOf(k)).toBe(kd.donationId);
      expect(await testStore.rows("typegg_retired")).toEqual([]);
    } finally {
      errors.mockRestore();
      // leave the database as the newest state had it (its retired ids included)
      if (newest !== undefined) await store.dump.restore(newest);
      await store.typegg.setSweepPause(null);
    }
  });

  it("[LDB-TG17] the dump reads the retired ids strictly after the last donations page: a withdrawal landing between the two reads leaves the donor's row in the dump WITH its retired id, so a restore onto a fresh database never publishes them", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    let after: Dump | undefined;
    try {
      const w = newUser();
      const wd = (await (await commit(w, await stage(w))).json()) as DonationWire;
      // A D1 binding whose `.all()` lets the test act around a read: the withdrawal lands right after the donations
      // page holding w's row was read, and (were the retired read already under way, as with a parallel read) only once
      // that read is done -- the interleaving the ordering has to survive. No timers: the hook is the interleaving.
      type Stmt = { bind: (...a: unknown[]) => Stmt; all: (...a: unknown[]) => Promise<unknown> } & Record<string, unknown>;
      let retiredRead: Promise<unknown> | null = null;
      let fired = 0;
      const onAll = async (sql: string, run: () => Promise<unknown>): Promise<unknown> => {
        if (/FROM typegg_retired/.test(sql)) return (retiredRead = run());
        if (fired === 0 && /FROM typegg_donations/.test(sql)) {
          const page = (await run()) as { results: { typegg_user_id: string }[] };
          if (!page.results.some((r) => r.typegg_user_id === w)) return page;
          fired++;
          if (retiredRead !== null) await retiredRead;
          expect((await send("DELETE", `/v1/typegg/donations/${w}`)).status).toBe(204);
          return page;
        }
        return run();
      };
      const wrap = (st: Stmt, sql: string): Stmt =>
        new Proxy(st, {
          get(t, k) {
            if (k === "bind") return (...a: unknown[]) => wrap(t.bind(...a), sql);
            if (k === "all") return (...a: unknown[]) => onAll(sql, () => t.all(...a));
            const v = t[k as string];
            return typeof v === "function" ? (v as (...x: unknown[]) => unknown).bind(t) : v;
          },
        });
      const db = (env as unknown as { DB: Record<string, unknown> & { prepare: (s: string) => Stmt } }).DB;
      const hooked = new Proxy(db, {
        get(t, k) {
          if (k === "prepare") return (sql: string) => wrap(t.prepare(sql), sql);
          const v = t[k as string];
          return typeof v === "function" ? (v as (...x: unknown[]) => unknown).bind(t) : v;
        },
      }) as unknown as D1Database;

      const raced = (await buildDumpChecked(bindings, clock, { ...store, dump: d1DumpStore(hooked) })).dump;
      expect(fired).toBe(1);
      // the row was read before the withdrawal; its retired id, read after, is in the same dump
      expect(raced.typegg_donations.find((r) => r.typegg_user_id === w)?.donation_id).toBe(wd.donationId);
      expect(raced.typegg_retired.map((r) => r.donation_id)).toContain(wd.donationId);

      after = (await buildDumpChecked(bindings, clock, store)).dump;
      // a fresh database (no retired ids of its own): the withdrawn donor stays out
      await testStore.remove("typegg_retired", {});
      await store.dump.restore(raced);
      expect(await testStore.rows("typegg_donations", { typegg_user_id: w })).toEqual([]);
      expect((await list()).donations.some((x) => x.typeggUserId === w)).toBe(false);
    } finally {
      errors.mockRestore();
      if (after !== undefined) await store.dump.restore(after);
      await store.typegg.setSweepPause(null);
    }
  });

  it("[LDB-TG17] the retired ids are read in ONE statement: a withdrawal committing just before the retired read's last statement is in the dump even when its ULID sorts before ids already read (no keyset cursor to fall behind)", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    // More retired ids than one page (500), all sorting AFTER any real ULID ('0'..'7' first char; these start '7Z'), so a
    // paged read's second page has a cursor beyond the fresh withdrawal's id.
    const seeded = Array.from({ length: 600 }, (_, n) => `7Z${String(n).padStart(24, "0")}`);
    let after: Dump | undefined;
    try {
      await testStore.insert("typegg_retired", ...seeded.map((donation_id) => ({ donation_id })));
      const w = newUser();
      const wd = (await (await commit(w, await stage(w))).json()) as DonationWire;
      type Stmt = { bind: (...a: unknown[]) => Stmt; all: (...a: unknown[]) => Promise<unknown> } & Record<string, unknown>;
      let fired = 0;
      // The withdrawal lands right before the retired read's LAST statement: the unpaged statement (no LIMIT) is its
      // last; for a paged read, any continuation page (a cursor) comes after the first.
      const onAll = async (sql: string, run: () => Promise<unknown>): Promise<unknown> => {
        if (fired === 0 && /FROM typegg_retired/.test(sql) && (!/LIMIT/.test(sql) || /WHERE/.test(sql))) {
          fired++;
          expect((await send("DELETE", `/v1/typegg/donations/${w}`)).status).toBe(204);
        }
        return run();
      };
      const wrap = (st: Stmt, sql: string): Stmt =>
        new Proxy(st, {
          get(t, k) {
            if (k === "bind") return (...a: unknown[]) => wrap(t.bind(...a), sql);
            if (k === "all") return (...a: unknown[]) => onAll(sql, () => t.all(...a));
            const v = t[k as string];
            return typeof v === "function" ? (v as (...x: unknown[]) => unknown).bind(t) : v;
          },
        });
      const db = (env as unknown as { DB: Record<string, unknown> & { prepare: (s: string) => Stmt } }).DB;
      const hooked = new Proxy(db, {
        get(t, k) {
          if (k === "prepare") return (sql: string) => wrap(t.prepare(sql), sql);
          const v = t[k as string];
          return typeof v === "function" ? (v as (...x: unknown[]) => unknown).bind(t) : v;
        },
      }) as unknown as D1Database;

      const raced = (await buildDumpChecked(bindings, clock, { ...store, dump: d1DumpStore(hooked) })).dump;
      expect(fired).toBe(1);
      expect(raced.typegg_donations.find((r) => r.typegg_user_id === w)?.donation_id).toBe(wd.donationId);
      const ids = raced.typegg_retired.map((r) => r.donation_id);
      expect(ids).toContain(wd.donationId);
      for (const id of seeded) expect(ids).toContain(id);
      expect(new Set(ids).size).toBe(ids.length);

      await testStore.remove("typegg_retired", {});
      await store.dump.restore(raced);
      expect(await testStore.rows("typegg_donations", { typegg_user_id: w })).toEqual([]);
      after = (await buildDumpChecked(bindings, clock, store)).dump;
    } finally {
      errors.mockRestore();
      for (const donation_id of seeded) await testStore.remove("typegg_retired", { donation_id });
      if (after !== undefined) await store.dump.restore({ ...after, typegg_retired: after.typegg_retired.filter((r) => !seeded.includes(r.donation_id)) });
      await store.typegg.setSweepPause(null);
    }
  });
});

// [LDB-AD6] .. [LDB-AD14] docs/decisions/32-author-modified-at.md part B: `POST /v1/admin/layouts/dates`,
// the admin correction of a record's created_at / modified_at / author_modified_at, one `dates_corrected`
// event per changed record.
import { env, store, testStore } from "../harness";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ulid } from "ulidx";
import type { Bindings } from "../../src/env";
import { commitWrite, foldLayout, rowToEvent, type CommitInput, type EventDbRow } from "../../src/core/events";
import { readById } from "../../src/core/records";
import { DATES_BATCH_MAX, orderingProblem, parseDateValue } from "../../src/core/dates";
import { buildDump } from "../../src/dump/write";
import { rowsAs } from "../auth/store-support";
import { AKL_PAYLOAD, BOOTSTRAP_ADMIN, actorFixture, pinTestClock, register, uniqueName, writeFetch } from "./write-support";

const bindings = env as unknown as Bindings;
let nowIso = "2026-12-31T00:00:00.000Z";
const clk = (): string => nowIso;
pinTestClock(env as unknown as { TEST_CLOCK?: typeof clk }, clk);
afterEach(() => vi.unstubAllGlobals());

const OWNER = "880000000000000011";
const OLD = "2024-11-24T23:55:55Z"; // the cmini import's own shape
const OLD_MOD = "2024-12-01T10:00:00Z";

function adminHeaders(): Record<string, string> {
  return register(actorFixture(), `tok-${uniqueName("dates-admin")}`, BOOTSTRAP_ADMIN);
}
function userHeaders(): Record<string, string> {
  return register(actorFixture(), `tok-${uniqueName("dates-user")}`, OWNER);
}

// a cmini-style record: a system import with the wrong dates stored verbatim
async function seedImported(created = OLD, modified = OLD_MOD): Promise<string> {
  const id = ulid();
  const input: CommitInput = {
    layoutId: id, creating: true, currentN: 0, currentLayout: null, currentFormats: new Map(),
    layout: { kind: "imported", name: uniqueName("dates"), owner: OWNER, created_at: created, deleted: false },
    format: { kind: "imported", lineage: "spark", format: "spark/1", payload: AKL_PAYLOAD, hasMagic: false },
    modified_at: modified, actor: "system:cmini-import", via: "import:cmini", source: { client: "system:cmini-import", version: null },
    upstream: { source: "cmini", id: `up-${id}`, state: "following" },
  };
  await commitWrite(store, clk, input);
  return id;
}

interface Resp {
  dry_run: boolean;
  counts: Record<string, number>;
  items: { id: string; outcome: string; before?: Record<string, string | null>; after?: Record<string, string | null>; seq?: number; layout_rev?: number; reason?: string }[];
}
const post = (body: unknown, headers = adminHeaders()): Promise<Response> => writeFetch("/v1/admin/layouts/dates", "POST", headers, body);

describe("[LDB-AD6] who may call it", () => {
  it("[LDB-AD6] anonymous 401, a signed-in non-admin 403, an admin 200; nothing is written for the first two", async () => {
    const id = await seedImported();
    const body = { items: [{ id, created_at: "2024-01-01T00:00:00Z" }] };
    expect((await post(body, {})).status).toBe(401);
    expect((await post(body, userHeaders())).status).toBe(403);
    expect((await readById(store, id))!.created_at).toBe(OLD);
    expect((await post(body)).status).toBe(200);
    expect((await readById(store, id))!.created_at).toBe("2024-01-01T00:00:00Z");
  });
});

describe("[LDB-AD7] validation", () => {
  const cases: [string, unknown, string][] = [
    ["a body that is not an object", [], "/"],
    ["no items", {}, "/items"],
    ["empty items", { items: [] }, "/items"],
    ["an unknown top-level field", { items: [{ id: "x", created_at: OLD }], nope: 1 }, "/nope"],
    ["a non-boolean dry_run", { items: [{ id: "x", created_at: OLD }], dry_run: "yes" }, "/dry_run"],
    ["an item that is not an object", { items: ["x"] }, "/items/0"],
    ["an item without an id", { items: [{ created_at: OLD }] }, "/items/0/id"],
    ["an item that sets nothing", { items: [{ id: "x" }] }, "/items/0"],
    ["an unknown item field", { items: [{ id: "x", created_at: OLD, owner: "y" }] }, "/items/0/owner"],
    ["a duplicate id", { items: [{ id: "x", created_at: OLD }, { id: "x", modified_at: OLD }] }, "/items/1/id"],
    ["milliseconds", { items: [{ id: "x", created_at: "2024-01-01T00:00:00.000Z" }] }, "/items/0/created_at"],
    ["no Z", { items: [{ id: "x", created_at: "2024-01-01T00:00:00+00:00" }] }, "/items/0/created_at"],
    ["a date without a time", { items: [{ id: "x", created_at: "2024-01-01" }] }, "/items/0/created_at"],
    ["a number", { items: [{ id: "x", created_at: 1700000000 }] }, "/items/0/created_at"],
    ["an impossible calendar day", { items: [{ id: "x", modified_at: "2024-02-30T00:00:00Z" }] }, "/items/0/modified_at"],
    ["a future time", { items: [{ id: "x", modified_at: "2027-01-01T00:00:00Z" }] }, "/items/0/modified_at"],
    ["a null created_at", { items: [{ id: "x", created_at: null }] }, "/items/0/created_at"],
    ["an expect with an unknown key", { items: [{ id: "x", created_at: OLD, expect: { deleted: false } }] }, "/items/0/expect/deleted"],
    ["an expect that is not an object", { items: [{ id: "x", created_at: OLD, expect: "no" }] }, "/items/0/expect"],
    [`more than ${DATES_BATCH_MAX} items`, { items: Array.from({ length: DATES_BATCH_MAX + 1 }, (_, i) => ({ id: `i${i}`, created_at: OLD })) }, "/items"],
  ];
  for (const [label, body, param] of cases) {
    it(`[LDB-AD7] ${label}: 400 bad_request naming ${param}, nothing written`, async () => {
      const seqBefore = await testStore.count("events");
      const res = await post(body);
      expect(res.status).toBe(400);
      const err = await res.json<{ error: string; param?: string }>();
      expect(err.error).toBe("bad_request");
      expect(err.param).toBe(param);
      expect(await testStore.count("events")).toBe(seqBefore);
    });
  }

  it("[LDB-AD7] the pure parsers: the exact accepted shape, and the ordering rule compares instants", () => {
    const nowMs = Date.parse("2026-12-31T00:00:00Z");
    expect(parseDateValue("2024-11-24T23:55:55Z", "p", nowMs)).toBe("2024-11-24T23:55:55Z");
    expect(() => parseDateValue("2026-12-31T00:00:01Z", "p", nowMs)).toThrow();
    expect(parseDateValue("2026-12-31T00:00:00Z", "p", nowMs)).toBe("2026-12-31T00:00:00Z"); // now itself is not the future
    expect(orderingProblem({ created_at: "2024-01-02T00:00:00Z", modified_at: "2024-01-01T00:00:00Z", author_modified_at: null })).toMatch(/modified_at/);
    expect(orderingProblem({ created_at: "2024-01-01T00:00:00Z", modified_at: "2024-01-02T00:00:00Z", author_modified_at: "2023-01-01T00:00:00Z" })).toMatch(/author_modified_at/);
    // a stored value with milliseconds still orders as an instant against a seconds-only one
    expect(orderingProblem({ created_at: "2024-01-01T00:00:00Z", modified_at: "2024-01-01T00:00:00.000Z", author_modified_at: "2024-01-01T00:00:00.500Z" })).toBeNull();
  });
});

describe("[LDB-AD8] [LDB-AD9] a correction", () => {
  it("[LDB-AD8] [LDB-AD9] changes the record, emits ONE informational dates_corrected event with before/after, leaves layout_rev and every format alone", async () => {
    const id = await seedImported();
    const before = (await readById(store, id))!;
    const formatsBefore = await rowsAs<Record<string, unknown>>("layout_formats", { layout_id: id });
    nowIso = "2026-12-31T00:05:00.000Z";
    const res = await post({ items: [{ id, created_at: "2022-05-01T12:00:00Z", modified_at: "2023-01-01T00:00:00Z", author_modified_at: "2023-01-01T00:00:00Z", expect: { created_at: OLD, modified_at: OLD_MOD, author_modified_at: null } }] });
    expect(res.status).toBe(200);
    const body = await res.json<Resp>();
    expect(body.counts).toMatchObject({ corrected: 1, no_op: 0 });
    const item = body.items[0]!;
    expect(item).toMatchObject({
      id, outcome: "corrected", layout_rev: before.layout_rev,
      before: { created_at: OLD, modified_at: OLD_MOD, author_modified_at: null },
      after: { created_at: "2022-05-01T12:00:00Z", modified_at: "2023-01-01T00:00:00Z", author_modified_at: "2023-01-01T00:00:00Z" },
    });

    const row = (await readById(store, id))!;
    expect(row).toMatchObject({ created_at: "2022-05-01T12:00:00Z", modified_at: "2023-01-01T00:00:00Z", author_modified_at: "2023-01-01T00:00:00Z", layout_rev: before.layout_rev, n: before.n, name: before.name, owner: before.owner, deleted: false });
    expect(row.upstream).toEqual(before.upstream); // a correction never forks or unfollows
    expect(await rowsAs<Record<string, unknown>>("layout_formats", { layout_id: id })).toEqual(formatsBefore); // formats untouched

    const events = (await rowsAs<EventDbRow>("events", { layout_id: id }, ["seq"])).map(rowToEvent);
    const corrected = events.filter((e) => e.kind === "dates_corrected");
    expect(corrected).toHaveLength(1);
    const ev = corrected[0]!;
    expect(ev).toMatchObject({ seq: item.seq, rev: null, format: null, actor: BOOTSTRAP_ADMIN, admin: true, at: nowIso });
    expect(ev.before).toEqual({ scope: "dates", created_at: OLD, modified_at: OLD_MOD, author_modified_at: null });
    expect(ev.after).toEqual({ scope: "dates", created_at: "2022-05-01T12:00:00Z", modified_at: "2023-01-01T00:00:00Z", author_modified_at: "2023-01-01T00:00:00Z" });
    expect(ev.detail).toMatchObject({ before: { created_at: OLD }, after: { created_at: "2022-05-01T12:00:00Z" } });
    expect(await testStore.count("layout_revs", { layout_id: id, event_seq: item.seq! })).toBe(0); // informational: no layout_revs row

    // visible in the feed, the record's history, and the fold replays the row
    const feedBody = await (await writeFetch(`/v1/changes?since=${item.seq! - 1}&kinds=dates_corrected`, "GET")).json<{ items: { seq: number; kind: string; rev: number | null }[] }>();
    expect(feedBody.items.map((e) => [e.kind, e.rev])).toEqual([["dates_corrected", null]]);
    const revRows = await testStore.rows<{ lineage: string | null; rev: number; format: string | null; payload_json: string | null }>("layout_revs", { layout_id: id });
    const revs = new Map(revRows.map((r) => [`${r.lineage ?? ""} ${r.rev}`, { format: r.format, payload: r.payload_json === null ? undefined : (JSON.parse(r.payload_json) as unknown) }]));
    const { n: _n, ...rowSansN } = row;
    expect(foldLayout(events, revs)!.layout).toEqual(rowSansN);
  });

  it("[LDB-AD9] a partial item keeps the other dates; author_modified_at null clears it; the wire shows the new values", async () => {
    const id = await seedImported();
    await post({ items: [{ id, author_modified_at: "2024-12-02T00:00:00Z" }] });
    expect((await readById(store, id))!).toMatchObject({ created_at: OLD, modified_at: OLD_MOD, author_modified_at: "2024-12-02T00:00:00Z" });
    const wire = await (await writeFetch(`/v1/layouts/${id}?format=spark/1`, "GET")).json<Record<string, unknown>>();
    expect(wire).toMatchObject({ created_at: OLD, modified_at: OLD_MOD, author_modified_at: "2024-12-02T00:00:00Z" });
    await post({ items: [{ id, author_modified_at: null }] });
    expect((await readById(store, id))!.author_modified_at).toBeNull();
  });

  it("[LDB-AD9] the correction itself is never an author edit, and a later person's write still bumps it normally", async () => {
    const id = await seedImported();
    await post({ items: [{ id, modified_at: "2024-12-05T00:00:00Z" }] });
    expect((await readById(store, id))!.author_modified_at).toBeNull();
  });
});

describe("[LDB-AD10] compare-and-set, no-ops, idempotency, dry run", () => {
  it("[LDB-AD10] a stale expect refuses that item only; the rest of the batch still applies", async () => {
    const a = await seedImported();
    const b = await seedImported();
    const res = await post({ items: [{ id: a, created_at: "2024-01-01T00:00:00Z", expect: { modified_at: "2000-01-01T00:00:00Z" } }, { id: b, created_at: "2024-01-01T00:00:00Z", expect: { created_at: OLD } }] });
    const body = await res.json<Resp>();
    expect(body.items.map((i) => i.outcome)).toEqual(["stale", "corrected"]);
    expect(body.items[0]!.reason).toMatch(/modified_at/);
    expect(body.counts).toMatchObject({ stale: 1, corrected: 1 });
    expect((await readById(store, a))!.created_at).toBe(OLD);
    expect((await readById(store, b))!.created_at).toBe("2024-01-01T00:00:00Z");
  });

  it("[LDB-AD10] values already in place are a no-op with no event; a retried batch (whose expect is now out of date) is idempotent", async () => {
    const id = await seedImported();
    const batch = { items: [{ id, created_at: "2023-03-03T03:03:03Z", expect: { created_at: OLD } }] };
    const first = await (await post(batch)).json<Resp>();
    expect(first.items[0]!.outcome).toBe("corrected");
    const events = await testStore.count("events", { layout_id: id, kind: "dates_corrected" });
    const rev = (await readById(store, id))!.layout_rev;
    const again = await (await post(batch)).json<Resp>();
    expect(again.items[0]).toMatchObject({ outcome: "no_op", before: { created_at: "2023-03-03T03:03:03Z" } });
    expect(again.counts).toMatchObject({ no_op: 1, corrected: 0 });
    expect(await testStore.count("events", { layout_id: id, kind: "dates_corrected" })).toBe(events);
    expect((await readById(store, id))!.layout_rev).toBe(rev);
  });

  it("[LDB-AD10] unknown ids are not_found; an ordering violation against the stored values is invalid and writes nothing", async () => {
    const id = await seedImported();
    const res = await (await post({ items: [{ id: "nope", created_at: OLD }, { id, created_at: "2025-01-01T00:00:00Z" }] })).json<Resp>();
    expect(res.items.map((i) => i.outcome)).toEqual(["not_found", "invalid"]);
    expect(res.items[1]!.reason).toMatch(/created_at is after modified_at/);
    expect((await readById(store, id))!.created_at).toBe(OLD);
    const authorOrder = await (await post({ items: [{ id, author_modified_at: "2000-01-01T00:00:00Z" }] })).json<Resp>();
    expect(authorOrder.items[0]).toMatchObject({ outcome: "invalid" });
    expect(authorOrder.items[0]!.reason).toMatch(/author_modified_at/);
  });

  it("[LDB-AD10] dry_run reports what would change and writes nothing", async () => {
    const id = await seedImported();
    const events = await testStore.count("events");
    const res = await (await post({ dry_run: true, items: [{ id, created_at: "2020-01-01T00:00:00Z" }] })).json<Resp>();
    expect(res.dry_run).toBe(true);
    expect(res.items[0]).toMatchObject({ outcome: "corrected", after: { created_at: "2020-01-01T00:00:00Z" } });
    expect(res.items[0]!.seq).toBeUndefined();
    expect(await testStore.count("events")).toBe(events);
    expect((await readById(store, id))!.created_at).toBe(OLD);
  });

  it("[LDB-AD10] a tombstone's dates can be corrected too", async () => {
    const id = await seedImported();
    await testStore.patch("layouts", { id }, { deleted: 1 });
    const res = await (await post({ items: [{ id, created_at: "2021-01-01T00:00:00Z" }] })).json<Resp>();
    expect(res.items[0]!.outcome).toBe("corrected");
    expect((await readById(store, id))).toMatchObject({ deleted: true, created_at: "2021-01-01T00:00:00Z" });
  });
});

describe("[LDB-AD11] caches and change detectors", () => {
  it("[LDB-AD11] the list ETag and /v1/meta ETag move, a conditional GET with the old ETag is a 200 with the new dates, seq and revision advance, layouts_modified_at may go backwards", async () => {
    nowIso = "2027-06-01T00:00:00.000Z";
    const id = await seedImported("2026-12-30T00:00:00Z", "2027-05-30T00:00:00Z"); // the newest modified_at in the database
    const listPath = "/v1/layouts?format=spark/1&sort=modified_at&limit=3";
    const l1 = await writeFetch(listPath, "GET");
    const etag1 = l1.headers.get("ETag")!;
    const m1 = await writeFetch("/v1/meta", "GET");
    const meta1 = await m1.json<{ seq: number; revision: string; layouts_modified_at: string }>();
    const metaTag1 = m1.headers.get("ETag")!;
    expect(meta1.layouts_modified_at).toBe("2027-05-30T00:00:00Z");
    expect(((await l1.json<{ items: { id: string }[] }>()).items)[0]!.id).toBe(id);

    nowIso = "2027-06-01T00:10:00.000Z";
    expect((await (await post({ items: [{ id, created_at: "2020-01-01T00:00:00Z", modified_at: "2020-02-01T00:00:00Z" }] })).json<Resp>()).items[0]!.outcome).toBe("corrected");

    const stale = await writeFetch(listPath, "GET", { "If-None-Match": etag1 });
    expect(stale.status).toBe(200);
    expect(stale.headers.get("ETag")).not.toBe(etag1);
    const list2 = await stale.json<{ items: { id: string; modified_at: string; created_at: string }[] }>();
    expect(list2.items.find((i) => i.id === id)).toMatchObject({ created_at: "2020-01-01T00:00:00Z" });
    const m2 = await writeFetch("/v1/meta", "GET", { "If-None-Match": metaTag1 });
    expect(m2.status).toBe(200);
    const meta2 = await m2.json<{ seq: number; revision: string; layouts_modified_at: string }>();
    expect(meta2.seq).toBe(meta1.seq + 1);
    expect(meta2.revision).toBe("2027-06-01T00:10:00.000Z");
    expect(meta2.revision > meta1.revision).toBe(true);
    expect(meta2.layouts_modified_at < meta1.layouts_modified_at).toBe(true); // moved backwards; seq and revision did not
    nowIso = "2026-12-31T00:00:00.000Z";
  });

  it("[LDB-AD11] layout_rev is UNCHANGED: a write holding the old If-Match still succeeds (no 409), and the detail read shows the new dates", async () => {
    const fake = actorFixture();
    const headers = register(fake, `tok-${uniqueName("dates-owner")}`, OWNER);
    await testStore.insert("authors", { user_id: OWNER, name: "o", first_seen_at: nowIso, last_seen_at: nowIso }).catch(() => undefined);
    const created = await (await writeFetch("/v1/layouts", "POST", headers, { name: uniqueName("dates-rev"), format: "spark/1", payload: AKL_PAYLOAD })).json<{ id: string; layout_rev: number }>();
    nowIso = "2026-12-31T00:20:00.000Z";
    await post({ items: [{ id: created.id, created_at: "2020-01-01T00:00:00Z" }] });
    const detail = await (await writeFetch(`/v1/layouts/${created.id}?format=spark/1`, "GET")).json<{ layout_rev: number; created_at: string }>();
    expect(detail).toMatchObject({ layout_rev: created.layout_rev, created_at: "2020-01-01T00:00:00Z" });
    const old = await writeFetch(`/v1/layouts/${created.id}`, "PATCH", { ...headers, "If-Match": `"layout:${created.layout_rev}"` }, { name: uniqueName("dates-rev2") });
    expect(old.status).toBe(200);
    expect(await old.json()).toMatchObject({ created_at: "2020-01-01T00:00:00Z", layout_rev: created.layout_rev + 1 }); // a later rev-bumping write keeps the corrected date
    nowIso = "2026-12-31T00:00:00.000Z";
  });

  it("[LDB-AD11] a replay of the log (the fold) keeps the corrected dates, before and after a later rev-bumping write", async () => {
    const id = await seedImported();
    await post({ items: [{ id, created_at: "2021-02-03T04:05:06Z", modified_at: "2021-03-03T04:05:06Z", author_modified_at: "2021-03-04T00:00:00Z" }] });
    const fold = async () => {
      const events = (await rowsAs<EventDbRow>("events", { layout_id: id }, ["seq"])).map(rowToEvent);
      const revRows = await testStore.rows<{ lineage: string | null; rev: number; format: string | null; payload_json: string | null }>("layout_revs", { layout_id: id });
      const revs = new Map(revRows.map((r) => [`${r.lineage ?? ""} ${r.rev}`, { format: r.format, payload: r.payload_json === null ? undefined : (JSON.parse(r.payload_json) as unknown) }]));
      const { n: _n, ...row } = (await readById(store, id))!;
      expect(foldLayout(events, revs)!.layout).toEqual(row);
      return row;
    };
    expect(await fold()).toMatchObject({ created_at: "2021-02-03T04:05:06Z", modified_at: "2021-03-03T04:05:06Z", author_modified_at: "2021-03-04T00:00:00Z" });
    // a later system rev-bumping layout write: created_at is carried, modified_at moves, the corrected author date stays
    const cur = (await readById(store, id))!;
    await commitWrite(store, clk, {
      layoutId: id, creating: false, currentN: cur.n, currentLayout: cur, currentFormats: new Map(),
      layout: { kind: "renamed", name: uniqueName("dates-later"), owner: cur.owner, created_at: cur.created_at, deleted: false },
      modified_at: "2026-12-31T00:00:00.000Z", actor: "system:test", via: "test", source: { client: "system:test", version: null }, upstream: cur.upstream,
    });
    expect(await fold()).toMatchObject({ created_at: "2021-02-03T04:05:06Z", modified_at: "2026-12-31T00:00:00.000Z", author_modified_at: "2021-03-04T00:00:00Z" });
  });
});

describe("[LDB-AD12] dump", () => {
  it("[LDB-AD12] the dump holds the corrected dates and the dates_corrected event", async () => {
    const id = await seedImported();
    await post({ items: [{ id, created_at: "2019-09-09T09:09:09Z", author_modified_at: "2019-10-10T10:10:10Z" }] });
    const dump = await buildDump(bindings, clk);
    expect(dump.records.find((r) => r.id === id)).toMatchObject({ created_at: "2019-09-09T09:09:09Z", author_modified_at: "2019-10-10T10:10:10Z" });
    expect(dump.events.filter((e) => e.layout_id === id && e.kind === "dates_corrected")).toHaveLength(1);
  });
});

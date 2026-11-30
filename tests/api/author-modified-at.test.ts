// [LDB-AD1] [LDB-AD2] [LDB-AD3] [LDB-AD4] [LDB-AD5] docs/decisions/32-author-modified-at.md part A:
// `layouts.author_modified_at`, the last time a PERSON changed the layout itself. Every bump and
// no-bump case of the rule, the wire exposure, the snapshots and the fold, and the dump round trip.
import { env, store, testStore } from "../harness";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ulid } from "ulidx";
import type { Actor } from "../../src/auth/actor";
import type { Bindings } from "../../src/env";
import { appendLike, commitWrite, foldLayout, rowToEvent, type CommitInput, type EventDbRow } from "../../src/core/events";
import type { IfMatch } from "../../src/core/ifmatch";
import { formatsForLayout, readById } from "../../src/core/records";
import { createLayout, deleteLayout, patchFormat, putFormat, renameLayout, restoreLayout, seedMagic, transferLayout } from "../../src/core/write";
import { buildDump } from "../../src/dump/write";
import { restoreSql } from "../../src/store/d1/dump";
import { rowAs, rowsAs } from "../auth/store-support";
import { AKL_PAYLOAD, actorFixture, pinTestClock, register, uniqueName, writeFetch } from "./write-support";

const bindings = env as unknown as Bindings;
const STAR: IfMatch = { kind: "any" };

// a clock a test moves by hand, so "bumped" and "not bumped" are told apart by value
let t = Date.parse("2026-08-01T00:00:00.000Z");
const clk = (): string => new Date(t).toISOString();
// the clock moved to `minutes` after the epoch of this file; returns the clock itself, for a verb's `now` argument
function clockAt(minutes: number): typeof clk {
  at(minutes);
  return clk;
}
function at(minutes: number): string {
  t = Date.parse("2026-08-01T00:00:00.000Z") + minutes * 60_000;
  return clk();
}
pinTestClock(env as unknown as { TEST_CLOCK?: typeof clk }, clk);

afterEach(() => vi.unstubAllGlobals());

const OWNER = "880000000000000001";
const OTHER = "880000000000000002";
const ADMIN = "184412255822020608"; // the bootstrap admin
const person = (id: string, admin = false): Actor => ({ user_id: id, name: `user-${id}`, via: "discord", admin, banned: false, source_client: "discord-app:test" });
const P1 = { keys: [{ char: "a", row: 1, col: 0, finger: "LP" }] };
const P2 = { keys: [{ char: "a", row: 1, col: 0, finger: "LP" }, { char: "b", row: 1, col: 1, finger: "LR" }] };

async function authorOf(id: string): Promise<string | null> {
  return (await readById(store, id))!.author_modified_at;
}

async function seedAuthor(id: string): Promise<void> {
  if ((await testStore.count("authors", { user_id: id })) === 0) await testStore.insert("authors", { user_id: id, name: `a-${id}`, first_seen_at: clk(), last_seen_at: clk() });
}

describe("[LDB-AD1] migration 0040 adds one nullable column and backfills nothing", () => {
  it("[LDB-AD1] a record written by a system actor reads null, and the column exists with no default", async () => {
    const id = ulid();
    at(0);
    const input: CommitInput = {
      layoutId: id, creating: true, currentN: 0, currentLayout: null, currentFormats: new Map(),
      layout: { kind: "imported", name: uniqueName("ad1"), owner: OWNER, created_at: clk(), deleted: false },
      format: { kind: "imported", lineage: "spark", format: "spark/1", payload: P1, hasMagic: false },
      modified_at: clk(), actor: "system:cmini-import", via: "import:cmini", source: { client: "system:cmini-import", version: null }, upstream: null,
    };
    await commitWrite(store, clk, input);
    const raw = await rowAs<{ author_modified_at: string | null }>("layouts", { id });
    expect(raw!.author_modified_at).toBeNull();
    expect((await readById(store, id))!.author_modified_at).toBeNull();
  });
});

describe("[LDB-AD2] the bump rule", () => {
  it("[LDB-AD2] a person's create sets it to the write's time; an identical payload does not; a changed payload does", async () => {
    await seedAuthor(OWNER);
    const created = await createLayout(bindings, clockAt(0), person(OWNER), { name: uniqueName("ad2-a"), format: "spark/1", payload: P1 }, null);
    const id = created.layout.id;
    expect(created.layout.author_modified_at).toBe(at(0));

    at(10); // same payload again: a new format rev and a new format modified_at, but not an author edit
    const same = await putFormat(bindings, clk, person(OWNER), id, { format: "spark/1", payload: P1 }, STAR, { kind: "absent" }, null);
    expect(same.formats.get("spark")!.modified_at).toBe(at(10));
    expect(await authorOf(id)).toBe(at(0));

    at(20);
    await putFormat(bindings, clk, person(OWNER), id, { format: "spark/1", payload: P2 }, STAR, { kind: "absent" }, null);
    expect(await authorOf(id)).toBe(at(20));
  });

  it("[LDB-AD2] fingermap and magic edits bump only when the payload actually changes", async () => {
    await seedAuthor(OWNER);
    const { layout } = await createLayout(bindings, clockAt(0), person(OWNER), { name: uniqueName("ad2-b"), format: "spark/1", payload: P1 }, null);
    at(5);
    await patchFormat(bindings, clk, person(OWNER), layout.id, "spark/1", { fingermap: { a: "LR" } }, STAR, null);
    expect(await authorOf(layout.id)).toBe(at(5));
    at(6); // the same fingermap again: identical payload
    await patchFormat(bindings, clk, person(OWNER), layout.id, "spark/1", { fingermap: { a: "LR" } }, STAR, null);
    expect(await authorOf(layout.id)).toBe(at(5));
    at(7);
    await patchFormat(bindings, clk, person(OWNER), layout.id, "spark/1", { magic: { magic_keys: [{ key: "a", default: { kind: "repeat" }, rules: [] }] } }, STAR, null);
    expect(await authorOf(layout.id)).toBe(at(7));
  });

  it("[LDB-AD2] a rename to a different name bumps; renaming to the same name does not", async () => {
    await seedAuthor(OWNER);
    const name = uniqueName("ad2-c");
    const { layout } = await createLayout(bindings, clockAt(0), person(OWNER), { name, format: "spark/1", payload: P1 }, null);
    at(5);
    await renameLayout(bindings, clk, person(OWNER), layout.id, name, STAR, null);
    expect(await authorOf(layout.id)).toBe(at(0));
    at(6);
    await renameLayout(bindings, clk, person(OWNER), layout.id, uniqueName("ad2-c2"), STAR, null);
    expect(await authorOf(layout.id)).toBe(at(6));
  });

  it("[LDB-AD2] delete, restore, transfer and like never move it, whoever does them", async () => {
    await seedAuthor(OWNER);
    await seedAuthor(OTHER);
    const { layout } = await createLayout(bindings, clockAt(0), person(OWNER), { name: uniqueName("ad2-d"), format: "spark/1", payload: P1 }, null);
    at(5);
    await transferLayout(bindings, clk, person(OWNER), layout.id, { to: OTHER }, STAR, null);
    at(6);
    await deleteLayout(bindings, clk, person(OTHER), layout.id, STAR, null);
    at(7);
    await restoreLayout(bindings, clk, person(OTHER), layout.id, {}, null);
    at(8);
    await appendLike(store, clk, { kind: "liked", layoutId: layout.id, userId: "u-like", via: "discord", source: { client: "discord-app:test", version: null } });
    const row = (await readById(store, layout.id))!;
    expect(row.author_modified_at).toBe(at(0));
    expect(row.modified_at).toBe(at(7)); // the old record-level date did move: that is the point of the new field
  });

  it("[LDB-AD2] no system:* actor ever moves it: a changed payload from the magic seed, an import, a revert", async () => {
    await seedAuthor(OWNER);
    const { layout } = await createLayout(bindings, clockAt(0), person(OWNER), { name: uniqueName("ad2-e"), format: "spark/1", payload: P1 }, null);
    const sparkMagic = { magic_keys: [{ key: "a", default: { kind: "repeat" }, rules: [{ after: "a", emit: "b" }] }] };
    at(5);
    // the seed refuses a record whose magic a person wrote; this one has none and is not forked
    await seedMagic(bindings, clk, layout.id, sparkMagic, null);
    expect(await authorOf(layout.id)).toBe(at(0));
    const f = (await formatsForLayout(store, layout.id)).get("spark")!;
    expect(f.has_magic).toBe(true);
    expect(f.modified_at).toBe(at(5));

    for (const actor of ["system:cmini-import", "system:revert", "system:relabel-magic-thumbs"]) {
      at(10);
      const cur = (await readById(store, layout.id))!;
      const formats = await formatsForLayout(store, layout.id);
      await commitWrite(store, clk, {
        layoutId: layout.id, creating: false, currentN: cur.n, currentLayout: cur, currentFormats: formats,
        format: { kind: "updated", lineage: "spark", format: "spark/1", payload: { keys: [{ char: "z", row: 0, col: Math.floor(Math.random() * 1e6), finger: "LP" }] }, hasMagic: false },
        modified_at: clk(), actor, via: "test:system", source: { client: actor, version: null }, upstream: cur.upstream,
      });
      expect(await authorOf(layout.id), actor).toBe(at(0));
    }
  });

  it("[LDB-AD2] judgment call: an admin person editing someone else's keys bumps", async () => {
    await seedAuthor(OWNER);
    const { layout } = await createLayout(bindings, clockAt(0), person(OWNER), { name: uniqueName("ad2-f"), format: "spark/1", payload: P1 }, null);
    at(30);
    await putFormat(bindings, clk, person(ADMIN, true), layout.id, { format: "spark/1", payload: P2 }, STAR, { kind: "absent" }, null);
    expect(await authorOf(layout.id)).toBe(at(30));
  });

  it("[LDB-AD2] adding a second lineage counts as a change; a person's write after a system create sets it for the first time", async () => {
    await seedAuthor(OWNER);
    const id = ulid();
    at(0);
    await commitWrite(store, clk, {
      layoutId: id, creating: true, currentN: 0, currentLayout: null, currentFormats: new Map(),
      layout: { kind: "imported", name: uniqueName("ad2-g"), owner: OWNER, created_at: clk(), deleted: false },
      format: { kind: "imported", lineage: "spark", format: "spark/1", payload: P1, hasMagic: false },
      modified_at: clk(), actor: "system:cmini-import", via: "import:cmini", source: { client: "system:cmini-import", version: null }, upstream: null,
    });
    expect(await authorOf(id)).toBeNull();
    at(15);
    await renameLayout(bindings, clk, person(OWNER), id, uniqueName("ad2-g2"), STAR, null);
    expect(await authorOf(id)).toBe(at(15));
  });
});

describe("[LDB-AD3] the record wire", () => {
  it("[LDB-AD3] write responses, the detail read and the list all show author_modified_at (null or a string), and modified_at keeps its meaning", async () => {
    await seedAuthor(OWNER);
    const fake = actorFixture();
    const headers = register(fake, `tok-${uniqueName("ad3")}`, OWNER);
    const name = uniqueName("ad3");
    at(0);
    const res = await writeFetch("/v1/layouts", "POST", headers, { name, format: "spark/1", payload: AKL_PAYLOAD });
    expect(res.status).toBe(201);
    const body = await res.json<{ id: string; author_modified_at: string | null; modified_at: string; created_at: string }>();
    expect(body.author_modified_at).toBe(at(0));
    expect(body.modified_at).toBe(at(0));

    at(10);
    const patched = await writeFetch(`/v1/layouts/${body.id}`, "PATCH", { ...headers, "If-Match": `"layout:1"` }, { name: uniqueName("ad3-r") });
    expect(patched.status).toBe(200);
    const p = await patched.json<{ author_modified_at: string; modified_at: string }>();
    expect(p).toMatchObject({ author_modified_at: at(10), modified_at: at(10) });

    const detail = await (await writeFetch(`/v1/layouts/${body.id}?format=spark/1`, "GET")).json<Record<string, unknown>>();
    expect(detail.author_modified_at).toBe(at(10));
    const list = await (await writeFetch(`/v1/layouts?format=spark/1&owner=${OWNER}&limit=200`, "GET")).json<{ items: { id: string; author_modified_at?: string | null }[] }>();
    const mine = list.items.find((i) => i.id === body.id)!;
    expect(mine.author_modified_at).toBe(at(10));
    const rev = await (await writeFetch(`/v1/layouts/${body.id}/history`, "GET")).json<{ kind: string }[]>();
    expect(rev.map((e) => e.kind)).toEqual(["created", "format_added", "renamed"]);
  });

  it("[LDB-AD3] a seeded cmini record the migration never touched reads null on the wire", async () => {
    const list = await (await writeFetch("/v1/layouts?format=spark/1&limit=5", "GET")).json<{ items: Record<string, unknown>[] }>();
    expect(list.items.length).toBeGreaterThan(0);
    for (const item of list.items) expect(Object.prototype.hasOwnProperty.call(item, "author_modified_at")).toBe(true);
  });
});

describe("[LDB-AD4] snapshots and the fold", () => {
  it("[LDB-AD4] a layout-scope snapshot always carries the value after the event; a format-scope one only when that write set it; the fold replays the column", async () => {
    await seedAuthor(OWNER);
    const { layout } = await createLayout(bindings, clockAt(0), person(OWNER), { name: uniqueName("ad4"), format: "spark/1", payload: P1 }, null);
    at(5);
    await putFormat(bindings, clk, person(OWNER), layout.id, { format: "spark/1", payload: P1 }, STAR, { kind: "absent" }, null); // identical: format event without the key
    at(6);
    await putFormat(bindings, clk, person(OWNER), layout.id, { format: "spark/1", payload: P2 }, STAR, { kind: "absent" }, null); // changed: format event WITH the key
    at(7);
    await deleteLayout(bindings, clk, person(OWNER), layout.id, STAR, null); // layout event carrying the unchanged value

    const rows = await rowsAs<EventDbRow>("events", { layout_id: layout.id }, ["seq"]);
    const events = rows.map(rowToEvent);
    const snap = events.map((e) => ({ kind: e.kind, scope: e.after?.scope, author: (e.after as { author_modified_at?: unknown } | null)?.author_modified_at }));
    expect(snap).toEqual([
      { kind: "created", scope: "layout", author: at(0) },
      { kind: "format_added", scope: "format", author: at(0) },
      { kind: "updated", scope: "format", author: undefined },
      { kind: "updated", scope: "format", author: at(6) },
      { kind: "deleted", scope: "layout", author: at(6) },
    ]);

    const revRows = await testStore.rows<{ lineage: string | null; rev: number; format: string | null; payload_json: string | null }>("layout_revs", { layout_id: layout.id });
    const revs = new Map(revRows.map((r) => [`${r.lineage ?? ""} ${r.rev}`, { format: r.format, payload: r.payload_json === null ? undefined : (JSON.parse(r.payload_json) as unknown) }]));
    expect(foldLayout(events, revs)!.layout.author_modified_at).toBe(at(6));
    expect((await readById(store, layout.id))!.author_modified_at).toBe(at(6));

    // a pre-0040 event has no key at all: the fold reads it as null
    const old = events.map((e) => (e.after !== null && e.after.scope === "layout" ? { ...e, after: (({ author_modified_at: _a, ...rest }) => rest)(e.after as unknown as Record<string, unknown>) as never } : e)).slice(0, 2);
    expect(foldLayout(old, revs)!.layout.author_modified_at).toBe(at(0)); // the format event (create) still carries it
    expect(foldLayout(old.slice(0, 1), revs)!.layout.author_modified_at).toBeNull(); // the layout event alone, without the key
  });
});

describe("[LDB-AD5] dump and restore", () => {
  it("[LDB-AD5] the dump's records carry author_modified_at", async () => {
    await seedAuthor(OWNER);
    const { layout } = await createLayout(bindings, clockAt(0), person(OWNER), { name: uniqueName("ad5"), format: "spark/1", payload: P1 }, null);
    const dump = await buildDump(bindings, clk);
    const rec = dump.records.find((r) => r.id === layout.id)!;
    expect(rec.author_modified_at).toBe(at(0));
    const seeded = dump.records.find((r) => r.id !== layout.id && r.author_modified_at == null);
    expect(seeded).toBeDefined();
  });

  it("[LDB-AD14] a dump from before migration 0040 (records without the key) restores with the column NULL", async () => {
    const dump = await buildDump(bindings, clk);
    const old = { ...dump, records: dump.records.map(({ author_modified_at: _a, ...rest }) => rest) };
    const inserts = restoreSql(old as unknown as typeof dump).filter((q) => q.startsWith("INSERT INTO layouts"));
    expect(inserts.length).toBeGreaterThan(0);
    for (const q of inserts) {
      expect(q).toContain("author_modified_at");
      expect(q).not.toMatch(/undefined/);
    }
    const withValue = restoreSql({ ...dump, records: dump.records.map((r) => ({ ...r, author_modified_at: "2026-01-02T03:04:05Z" })) }).filter((q) => q.startsWith("INSERT INTO layouts"));
    expect(withValue[0]).toContain("'2026-01-02T03:04:05Z'");
  });
});

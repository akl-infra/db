// [LDB-A20] [LDB-A21] [LDB-A22] `X-Akl-Actor-Name` on the user-acting client lane: an optional, unsigned header that
// lets `authors.name` catch up with the actor's current Discord username at no extra cost.
import { env, testStore } from "../harness";
import { describe, expect, it } from "vitest";
import { verifyClientRequest } from "../../src/auth/client";
import { fixedClock } from "../../src/core/time";
import { createD1Store } from "../../src/store/d1";
import { generateKeyPair, seedClient, signHeaders } from "./client-support";

const BASE = new Date("2026-08-29T10:40:00.000Z");
const at = (minutes: number) => new Date(BASE.getTime() + minutes * 60_000);
const rawDb = (env as unknown as { DB: D1Database }).DB;

let seq = 0;
const uid = () => `${900000000000000000n + BigInt(Date.now() % 1_000_000) * 1000n + BigInt(++seq)}`;

// A D1 that records every statement (SQL text) it is asked to run, and may run `before(sql)` just before a statement.
function recordingDb(before?: (sql: string) => Promise<void>) {
  const sqls: string[] = [];
  const wrap = (stmt: D1PreparedStatement, sql: string) => {
    const run = (name: "first" | "run" | "all" | "raw") =>
      async (...a: unknown[]) => {
        sqls.push(sql);
        if (before) await before(sql);
        return (stmt as unknown as Record<string, (...x: unknown[]) => Promise<unknown>>)[name]!(...a);
      };
    return new Proxy(stmt, {
      get(t, k) {
        if (k === "bind") return (...b: unknown[]) => wrap(t.bind(...b), sql);
        if (k === "first" || k === "run" || k === "all" || k === "raw") return run(k);
        return (t as never)[k];
      },
    });
  };
  const db = new Proxy(rawDb, {
    get(t, k) {
      if (k === "prepare") return (sql: string) => wrap(t.prepare(sql), sql);
      if (k === "batch")
        return async (stmts: D1PreparedStatement[]) => {
          for (const s of stmts) sqls.push("(batch)");
          return t.batch(stmts);
        };
      const v = (t as never)[k];
      return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(t) : v;
    },
  }) as D1Database;
  return { db, sqls };
}

async function setup(caps: string) {
  const { privateKey, pubkeyB64url } = await generateKeyPair();
  const clientId = `an-${++seq}-${Math.random().toString(36).slice(2, 8)}`;
  const actor = uid();
  await seedClient(fixedClock(BASE.toISOString()), { id: clientId, pubkeyB64url, ownerUserId: actor, caps });
  const call = async (minutes: number, nameHeader: string | null, rec = recordingDb(), method = "GET", whichActor = actor) => {
    const when = at(minutes);
    const headers = await signHeaders({
      privateKey,
      clientId,
      actor: whichActor,
      method,
      pathWithQuery: "/v1/me",
      timestamp: Math.floor(when.getTime() / 1000),
    });
    const h = new Headers(headers);
    if (nameHeader !== null) h.set("X-Akl-Actor-Name", nameHeader);
    const req = new Request("https://example.com/v1/me", { method, headers: h });
    const out = await verifyClientRequest(createD1Store(rec.db), fixedClock(when.toISOString()), req, new Uint8Array(0), {});
    return { out, sqls: rec.sqls };
  };
  return { actor, call };
}

const authorRow = (id: string) => testStore.row<{ name: string; name_source: string; last_seen_at: string }>("authors", { user_id: id });
const head = async () => (await rawDb.prepare("SELECT version, modified_at FROM authors_head WHERE id = 1").first<{ version: number; modified_at: string }>())!;
const authorStmts = (sqls: string[]) => sqls.filter((s) => /authors/.test(s));

describe("[LDB-A20] a valid X-Akl-Actor-Name on an act-as-user client sets the author name", () => {
  it("[LDB-A20] new author: inserted with the header name and name_source 'user'; without a header the id placeholder stays", async () => {
    const a = await setup("act-as-user");
    const r = await a.call(0, "alice_99");
    expect(r.out.name).toBe("alice_99");
    expect(await authorRow(a.actor)).toMatchObject({ name: "alice_99", name_source: "user" });

    const b = await setup("act-as-user");
    const r2 = await b.call(0, null);
    expect(r2.out.name).toBe(b.actor);
    expect(await authorRow(b.actor)).toMatchObject({ name: b.actor, name_source: "client" });
  });

  it("[LDB-A20] an existing placeholder or old name catches up at once (inside the hour), name_source 'user', actor returns the new name, authors_version +1", async () => {
    const a = await setup("act-as-user");
    await a.call(0, null);
    const v0 = (await head()).version;
    const r = await a.call(5, "newname");
    expect(r.out.name).toBe("newname");
    expect(await authorRow(a.actor)).toMatchObject({ name: "newname", name_source: "user", last_seen_at: at(5).toISOString() });
    expect((await head()).version).toBe(v0 + 1);
    // the rename is ONE write: select + one update, nothing else on `authors`
    expect(authorStmts(r.sqls)).toHaveLength(2);
  });

  it("[LDB-A20] when last_seen_at is also due, the rename carries the refresh: still one write", async () => {
    const a = await setup("act-as-user");
    await a.call(0, "first_name");
    const r = await a.call(90, "second_name");
    expect(await authorRow(a.actor)).toMatchObject({ name: "second_name", last_seen_at: at(90).toISOString() });
    expect(authorStmts(r.sqls).filter((s) => /^\s*(INSERT|UPDATE)/i.test(s))).toHaveLength(1);
    expect(authorStmts(r.sqls)).toHaveLength(2);
  });

  it("[LDB-A20] every rename moves last_seen_at to the request time, so authors_modified_at never goes backwards", async () => {
    const a = await setup("act-as-user");
    const b = await setup("act-as-user");
    await a.call(0, "first_a");
    await b.call(20, "first_b"); // another author inserted at t0+20
    expect((await head()).modified_at).toBe(at(20).toISOString());
    await a.call(30, "second_a"); // renamed inside A's hour: last_seen_at was not due
    expect((await authorRow(a.actor))!.last_seen_at).toBe(at(30).toISOString());
    expect((await head()).modified_at).toBe(at(30).toISOString());
    // never backwards: a later stored value stays
    await rawDb.prepare("UPDATE authors SET last_seen_at = ? WHERE user_id = ?").bind(at(500).toISOString(), a.actor).run();
    await a.call(40, "third_a");
    expect((await authorRow(a.actor))!.last_seen_at).toBe(at(500).toISOString());
  });

  it("[LDB-A20] invalid or absent values are ignored, never an error", async () => {
    const a = await setup("act-as-user");
    await a.call(0, "keepme");
    for (const bad of ["", "a", "x".repeat(33), "Has Caps", "UPPER", "sp ace", "dash-es", "a/b", "n\u00e9"]) {
      const r = await a.call(1, bad);
      expect(r.out.name, `value ${JSON.stringify(bad)}`).toBe("keepme");
    }
    expect(await authorRow(a.actor)).toMatchObject({ name: "keepme", name_source: "user" });
    // a bad value on a NEW author keeps the placeholder
    const b = await setup("act-as-user");
    expect((await b.call(0, "BAD NAME")).out.name).toBe(b.actor);
    // boundary lengths are valid
    const c = await setup("act-as-user");
    expect((await c.call(0, "ab")).out.name).toBe("ab");
    const d = await setup("act-as-user");
    expect((await d.call(0, "a".repeat(32))).out.name).toBe("a".repeat(32));
  });

  it("[LDB-A20] ignored for act-as-owner-only and read-only clients", async () => {
    const o = await setup("act-as-owner-only");
    expect((await o.call(0, "ignored_o")).out.name).toBe(o.actor);
    expect(await authorRow(o.actor)).toMatchObject({ name: o.actor, name_source: "client" });
    await o.call(5, "ignored_o");
    expect((await authorRow(o.actor))!.name).toBe(o.actor);

    const r = await setup("act-as-user,read-only");
    const first = await r.call(0, "ignored_r");
    expect(first.out.name).toBe(r.actor); // unknown actor falls back to its id
    expect(await authorRow(r.actor)).toBeNull();
  });

  it("[LDB-A20] a refused request (bad signature, wrong actor for owner-only) never renames", async () => {
    const o = await setup("act-as-owner-only");
    await o.call(0, null);
    const victim = uid();
    await testStore.insert("authors", { user_id: victim, name: "victim", first_seen_at: at(0).toISOString(), last_seen_at: at(0).toISOString(), name_source: "user" });
    await expect(o.call(1, "hijacked", recordingDb(), "GET", victim)).rejects.toBeTruthy();
    expect((await authorRow(victim))!.name).toBe("victim");
  });

  it("[LDB-MD4] [LDB-A20] an admin-named author is never renamed by the header", async () => {
    const a = await setup("act-as-user");
    await a.call(0, "before");
    await rawDb.prepare("UPDATE authors SET name = 'Admin Pick', name_source = 'admin' WHERE user_id = ?").bind(a.actor).run();
    const v = (await head()).version;
    const r = await a.call(5, "attempt");
    expect(r.out.name).toBe("Admin Pick");
    expect(await authorRow(a.actor)).toMatchObject({ name: "Admin Pick", name_source: "admin" });
    expect((await head()).version).toBe(v);
  });
});

describe("[LDB-A21] a name equal ignoring case costs nothing", () => {
  it("[LDB-A21] unchanged name (same or different ASCII case): no name write, authors_version unmoved, same statements as with no header", async () => {
    const a = await setup("act-as-user");
    await a.call(0, "casey");
    await rawDb.prepare("UPDATE authors SET name = 'Casey' WHERE user_id = ?").bind(a.actor).run(); // stored case differs from the lowercase header
    const v = (await head()).version;
    const withHeader = await a.call(5, "casey");
    const noHeader = await a.call(6, null);
    expect(withHeader.out.name).toBe("Casey");
    expect(await authorRow(a.actor)).toMatchObject({ name: "Casey", name_source: "user" });
    expect((await head()).version).toBe(v);
    // before == after: one SELECT on authors, no write at all inside the hour
    expect(authorStmts(withHeader.sqls)).toEqual(authorStmts(noHeader.sqls));
    expect(authorStmts(withHeader.sqls)).toHaveLength(1);
    expect(authorStmts(withHeader.sqls)[0]).toMatch(/^SELECT/);
  });

  it("[LDB-A21] an equal name with a due last_seen_at is exactly today's refresh, and the name is not rewritten", async () => {
    const a = await setup("act-as-user");
    await a.call(0, "dana");
    const v = (await head()).version;
    const r = await a.call(90, "dana");
    expect(authorStmts(r.sqls)).toHaveLength(2); // SELECT + the existing conditional upsert, as without a header
    expect(authorStmts(r.sqls)[1]).not.toMatch(/SET name/);
    expect((await authorRow(a.actor))!.last_seen_at).toBe(at(90).toISOString());
    expect((await head()).version).toBe(v);
  });
});

describe("[LDB-A22] the conditional rename loses to a write that lands between its read and its update", () => {
  it("[LDB-A22] an admin rename in between wins", async () => {
    const a = await setup("act-as-user");
    await a.call(0, "oldname");
    const rec = recordingDb(async (sql) => {
      if (/^\s*UPDATE authors SET name/i.test(sql) && !done) {
        done = true;
        await rawDb.prepare("UPDATE authors SET name = 'Admin Set', name_source = 'admin' WHERE user_id = ?").bind(a.actor).run();
      }
    });
    let done = false;
    const r = await a.call(5, "fromheader", rec);
    expect(done).toBe(true);
    expect(await authorRow(a.actor)).toMatchObject({ name: "Admin Set", name_source: "admin" });
    expect(r.out.name).toBe("Admin Set");
  });

  it("[LDB-A22] a sign-in rename in between wins too (the stored name is no longer the one that was read)", async () => {
    const a = await setup("act-as-user");
    await a.call(0, "oldname");
    let done = false;
    const rec = recordingDb(async (sql) => {
      if (/^\s*UPDATE authors SET name/i.test(sql) && !done) {
        done = true;
        await rawDb.prepare("UPDATE authors SET name = 'Signed In', name_source = 'user' WHERE user_id = ?").bind(a.actor).run();
      }
    });
    const r = await a.call(5, "fromheader", rec);
    expect(await authorRow(a.actor)).toMatchObject({ name: "Signed In", name_source: "user" });
    expect(r.out.name).toBe("Signed In");
  });
});

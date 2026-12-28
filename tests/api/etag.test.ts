// [LDB-R1] ETag/304 (03 §5, 07 §6 S6): the four cached routes carry
// Cache-Control + a strong ETag and answer 304 to a matching
// If-None-Match; the ETag changes iff the event log head or the query
// changes.
import { SELF, store, testStore } from "../harness";
import { beforeAll, describe, expect, it } from "vitest";
import { canonical } from "../../src/core/canonical";
import { appendLike } from "../../src/core/events";
import { etagFor } from "../../src/core/etag";
import { fixedClock } from "../../src/core/time";
import { seedUpstream100 } from "./support";

async function sha256Hex(s: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// the hashed query -- a white-box check that the CURRENT constant is 48 (bumped to 48 by mirrored `before` and `dodge`, LDB-F90, `CHANGELOG-API.md` 1.48; to 47 by a key's two-character `output`, LDB-F87, `CHANGELOG-API.md` 1.47; to 46 by shared shift combo outputs, LDB-B5043, `CHANGELOG-API.md` 1.46; to 45 by TypeGG donations, LDB-TG1..TG13, `CHANGELOG-API.md` 1.45; to 44 by shift, LDB-F82, `CHANGELOG-API.md` 1.44; to 43 by a mirrored letter as a context, LDB-F79, `CHANGELOG-API.md` 1.43; to 42 by `author_modified_at` + the dates correction, LDB-AD1..AD14, `CHANGELOG-API.md` 1.42; to 41 by mirrored keys, LDB-F76, `CHANGELOG-API.md` 1.41; to 40 by request ids + Server-Timing, LDB-API4, `CHANGELOG-API.md` 1.40; to 39 by mana2/1 representability, LDB-F72, `CHANGELOG-API.md` 1.39; to 38 by off-layout alt literals + space triggers, LDB-F71, `CHANGELOG-API.md` 1.38; to 37 by thumb-any-row, LDB-F70, 1.37; to 36 by spark/1 unary alts, 1.36)
// (bumped to 15 by the cmini-importer-removal slice, 2026-09-26:
// `CHANGELOG-API.md` 1.15 -- LDB-V1/V5's own re-export of this constant as
// the public API_MINOR is what makes this bump also a versioning-policy
// event, not just a cache-buster; bumped to 16 by LDB-I28, the magic-thumb
// relabel admin route, `CHANGELOG-API.md` 1.16; bumped to 17 by the
// row-minus-one decision, LDB-F42, `CHANGELOG-API.md` 1.17; bumped to 18
// by #333 closing, LDB-F43, `CHANGELOG-API.md` 1.18; bumped again to 19 by
// spark/1's alts/combos slice, LDB-F44..F47, `CHANGELOG-API.md` 1.19; bumped
// to 20 by the pending-submissions-are-private fix, LDB-MD13, `CHANGELOG-API.md` 1.20; bumped
// to 21 by the WPM records slice, LDB-WPM1..LDB-WPM10, `CHANGELOG-API.md` 1.21; bumped to 22 by
// the layout comments slice, LDB-CMT1..LDB-CMT10, `CHANGELOG-API.md` 1.22; bumped to 23 by the comments-admin-queue change, LDB-CMT2, `CHANGELOG-API.md` 1.23) and
// is actually part of what gets hashed, not merely present in a comment.
// Replicates `etagFor`'s own formula with a literal `wireVersion: 48` -- if
// a future slice bumps the real constant without bumping this test, the
// two hashes diverge and this fails, which is the point: a version bump is
// a deliberate, visible edit here too.
describe("[LDB-R1] WIRE_VERSION is folded into the ETag hash", () => {
  it("[LDB-R1] etagFor(seq, query) reproduces exactly the wireVersion:48-folded hash", async () => {
    const seq = 42;
    const query = { a: 1, b: "x" };
    const expectedHash = await sha256Hex(canonical({ wireVersion: 48, query }));
    const expected = `"${seq}:${expectedHash.slice(0, 16)}"`;
    expect(await etagFor(seq, query)).toBe(expected);
  });

  it("[LDB-R1] a hash computed with a DIFFERENT wireVersion does not match (proves the fold isn't a no-op)", async () => {
    const seq = 42;
    const query = { a: 1, b: "x" };
    const wrongHash = await sha256Hex(canonical({ wireVersion: 2, query }));
    const wrong = `"${seq}:${wrongHash.slice(0, 16)}"`;
    expect(await etagFor(seq, query)).not.toBe(wrong);
  });
});

const CACHE_CONTROL = "public, max-age=10";
// 21-formats.md §2.4 (D4): `/v1/layouts` now requires `?format=`.
const CACHED_ROUTES = ["/v1/meta", "/v1/layouts?format=spark/1", "/v1/changes", "/v1/authors"];
// Every cached route whose body can change with an event. `/v1/authors`
// is the one that can't (LDB-R9: it keys on `authors_head` instead).
const SEQ_KEYED_ROUTES = ["/v1/meta", "/v1/layouts?format=spark/1", "/v1/changes"];

beforeAll(async () => {
  await seedUpstream100();
});

describe.each(CACHED_ROUTES)("[LDB-R1] %s", (path) => {
  it("[LDB-R1] no header -> 200; matching If-None-Match -> 304; stale -> 200", async () => {
    const first = await SELF.fetch(`https://example.com${path}`);
    expect(first.status).toBe(200);
    expect(first.headers.get("Cache-Control")).toBe(CACHE_CONTROL);
    const etag = first.headers.get("ETag");
    expect(etag).toBeTruthy();

    const matching = await SELF.fetch(`https://example.com${path}`, {
      headers: { "If-None-Match": etag! },
    });
    expect(matching.status).toBe(304);
    expect(matching.headers.get("ETag")).toBe(etag);
    expect(matching.headers.get("Cache-Control")).toBe(CACHE_CONTROL);
    expect(await matching.text()).toBe("");

    const stale = await SELF.fetch(`https://example.com${path}`, {
      headers: { "If-None-Match": '"0:0000000000000000"' },
    });
    expect(stale.status).toBe(200);
    expect(stale.headers.get("ETag")).toBe(etag);
    expect(stale.headers.get("Cache-Control")).toBe(CACHE_CONTROL);
  });

  // [LDB-R1] Weak comparison (RFC 7232 §3.2): Cloudflare rewrites our
  // strong ETag to `W/"…"` on every compressed response, so a client that
  // echoes what it received sends the weak form -- it must still get a
  // 304 (2026-09-10: the bot's per-minute heartbeat never did, paying the
  // full meta query each time). A weak tag with a DIFFERENT opaque value
  // is still a miss, and a list mixing forms matches on any member.
  it("[LDB-R1] the weak form W/<etag> of the current tag -> 304; a weak stale tag -> 200; a list matches on any member", async () => {
    const first = await SELF.fetch(`https://example.com${path}`);
    const etag = first.headers.get("ETag")!;
    expect(etag.startsWith('"')).toBe(true); // strong on the way out, unchanged

    const weak = await SELF.fetch(`https://example.com${path}`, { headers: { "If-None-Match": `W/${etag}` } });
    expect(weak.status).toBe(304);
    expect(weak.headers.get("ETag")).toBe(etag);

    const weakStale = await SELF.fetch(`https://example.com${path}`, { headers: { "If-None-Match": 'W/"0:0000000000000000"' } });
    expect(weakStale.status).toBe(200);

    const list = await SELF.fetch(`https://example.com${path}`, {
      headers: { "If-None-Match": `"0:0000000000000000", W/${etag}` },
    });
    expect(list.status).toBe(304);
  });
});

describe("[LDB-R1] ETag changes iff the event head changes, or the query changes", () => {
  it("[LDB-R1] is stable across repeated reads with no event in between", async () => {
    const a = await SELF.fetch("https://example.com/v1/meta");
    const b = await SELF.fetch("https://example.com/v1/meta");
    expect(b.headers.get("ETag")).toBe(a.headers.get("ETag"));
  });

  // LDB-R1 amended by LDB-R9: `/v1/authors`' body is a function of the
  // `authors` rows alone, so its ETag keys on `authors_head.version`, not
  // the seq -- an event (here, a like) moves every seq-keyed route's tag
  // and must NOT move `/v1/authors`' (a poller would pay a 200 for an
  // unchanged body).
  it("[LDB-R1] [LDB-R9] changes after any event on every seq-keyed route (the head is global); /v1/authors' does not move", async () => {
    const before = new Map<string, string>();
    for (const path of CACHED_ROUTES) {
      const res = await SELF.fetch(`https://example.com${path}`);
      before.set(path, res.headers.get("ETag")!);
    }

    const rec = (await testStore.rows<{ id: string }>("layouts", { deleted: 0 }))[0] ?? null;
    if (rec === null) throw new Error("no live record to like");
    const result = await appendLike(store, fixedClock("2026-06-07T00:00:00.000Z"), {
      kind: "liked",
      layoutId: rec.id,
      userId: "1", // not a real liker in the fixture -- guaranteed to append, not a no-op
      via: "discord",
      source: { client: "discord-app:test", version: null },
    });
    expect(result.seq).not.toBeNull(); // confirms an event really was appended, not a no-op

    for (const path of SEQ_KEYED_ROUTES) {
      const res = await SELF.fetch(`https://example.com${path}`);
      expect(res.headers.get("ETag"), `${path} did not change after an event`).not.toBe(before.get(path));
    }
    const authors = await SELF.fetch("https://example.com/v1/authors", { headers: { "If-None-Match": before.get("/v1/authors")! } });
    expect(authors.status, "/v1/authors moved on an event that changed no author").toBe(304);
    expect(authors.headers.get("ETag")).toBe(before.get("/v1/authors"));
  });

  it("[LDB-R1] differs for a different query at the same head", async () => {
    const a = await SELF.fetch("https://example.com/v1/layouts?format=spark/1&limit=1");
    const b = await SELF.fetch("https://example.com/v1/layouts?format=spark/1&limit=2");
    expect(a.headers.get("ETag")).not.toBe(b.headers.get("ETag"));
  });
});

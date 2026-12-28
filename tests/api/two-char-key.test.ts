// [LDB-F87] a key's two-character `output` over HTTP: stored and served as written, an edit like any other, no flag, `skip` on mana2/1.
import { env } from "../harness";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fixedClock } from "../../src/core/time";
import { actorFixture, pinTestClock, register, uniqueName, writeFetch } from "./write-support";

const clock = fixedClock("2026-12-28T00:00:00.000Z");
pinTestClock(env as unknown as { TEST_CLOCK?: typeof clock }, clock);
const headers = () => register(actorFixture(), `tok-${uniqueName("two")}`, "owner-two-char-1");
afterEach(() => {
  vi.unstubAllGlobals();
});

const at = { row: 0, col: 2, finger: "LM" };
const base = [
  { char: "t", row: 0, col: 0, finger: "LP" },
  { char: "h", row: 0, col: 1, finger: "LR" },
];
const free = { keys: [...base, at] };
const th = { keys: [...base, { output: "th", ...at }] };
interface Body { id: string; author_modified_at: string | null; payload: unknown; formats: Record<string, { rev: number; has_magic: boolean; has_alts: boolean; has_combos: boolean }> }

describe("[LDB-F87] a two-character key over the API", () => {
  it("[LDB-F87] POST, GET and the full list return it as written, with every flag false", async () => {
    const h = headers();
    const res = await writeFetch("/v1/layouts", "POST", h, { name: uniqueName("two"), format: "spark/1", payload: th });
    expect(res.status).toBe(201);
    const { id } = await res.json<Body>();
    const got = await (await writeFetch(`/v1/layouts/${id}?format=spark/1`, "GET")).json<Body>();
    expect(got.payload).toEqual(th);
    expect(got.formats["spark/1"]).toMatchObject({ rev: 1, has_magic: false, has_alts: false, has_combos: false });
    const list = await (await writeFetch("/v1/layouts?format=spark/1&full=1", "GET")).json<{ items: Body[] }>();
    expect(list.items.find((r) => r.id === id)?.payload).toEqual(th);
    const m = await writeFetch(`/v1/layouts/${id}?format=mana2/1`, "GET");
    expect(m.status).toBe(200);
    expect((await m.json<{ payload: { layout: { fingers: string[] } } }>()).payload.layout.fingers[0]).toBe("t h"); // a trailing skip is trimmed, as for any free key
  });

  it("[LDB-F87] a layout with the key is not the same as one without: adding or changing it is an author's edit, re-sending it is not", async () => {
    const h = headers();
    const e = env as unknown as { TEST_CLOCK?: typeof clock };
    const { id } = await (await writeFetch("/v1/layouts", "POST", h, { name: uniqueName("two"), format: "spark/1", payload: free })).json<Body>();
    const put = async (payload: unknown, rev: number, now: string) => {
      pinTestClock(e, fixedClock(now));
      const res = await writeFetch(`/v1/layouts/${id}`, "PUT", { ...h, "If-Match": `"spark:${rev}"` }, { format: "spark/1", payload });
      pinTestClock(e, clock);
      expect(res.status).toBe(200);
      return Date.parse((await res.json<Body>()).author_modified_at!);
    };
    const [t1, t2, t3] = ["2026-12-28T00:01:00.000Z", "2026-12-28T00:02:00.000Z", "2026-12-28T00:03:00.000Z"] as const;
    expect(await put(th, 1, t1)).toBe(Date.parse(t1));
    expect(await put(th, 2, t2)).toBe(Date.parse(t1)); // the same payload: no edit
    expect(await put({ keys: [...base, { output: "ht", ...at }] }, 3, t3)).toBe(Date.parse(t3));
    const old = await (await writeFetch(`/v1/layouts/${id}/rev/2?format=spark/1`, "GET")).json<Body>();
    expect(old.payload).toEqual(th);
  });

  it("[LDB-F87] a repeated output is 400 at the second key", async () => {
    const res = await writeFetch("/v1/layouts", "POST", headers(), { name: uniqueName("two"), format: "spark/1", payload: { keys: [...th.keys, { output: "th", row: 1, col: 0, finger: "LP" }] } });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "invalid_payload", path: "/keys/3/output" });
  });
});

// [LDB-F76] [LDB-F77] API 1.41: `magic.mirrored_keys` stores and reads back exactly as written; a malformed one is refused (400
// invalid_payload); the mana2/1 projection carries the compiled rows (none when the pair is on one hand).
import { env } from "../harness";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fixedClock } from "../../src/core/time";
import { actorFixture, pinTestClock, register, uniqueName, writeFetch } from "./write-support";

const clock = fixedClock("2026-11-29T00:00:00.000Z");
pinTestClock(env as unknown as { TEST_CLOCK?: typeof clock }, clock);

const OWNER = "owner-mirrored-1";
const headers = () => register(actorFixture(), `tok-${uniqueName("mk")}`, OWNER);
afterEach(() => {
  vi.unstubAllGlobals();
});

const S = "";
const keys = (rightFinger: string, count = 2) => [
  { char: "y", row: 1, col: 0, finger: "LP" },
  { char: "a", row: 1, col: 1, finger: "LR" },
  { char: "j", row: 1, col: 6, finger: "RI" },
  { char: "y", row: 0, col: 9, finger: rightFinger },
  ...(count === 3 ? [{ char: "y", row: 2, col: 9, finger: "RP" }] : []),
];
const payload = (mirrored: unknown, rightFinger = "RP", count = 2) => ({ keys: keys(rightFinger, count), magic: { mirrored_keys: mirrored } });
const OPP = [{ key: "y", prefer: "opposite", except: ["a", "ja"] }];

describe("[LDB-F76] mirrored keys over the API", () => {
  it("[LDB-F76] [LDB-F77] POST stores mirrored_keys verbatim; spark/1 reads back identical; mana2/1 has the rows", async () => {
    const body = payload(OPP);
    const res = await writeFetch("/v1/layouts", "POST", headers(), { name: uniqueName("mirrored"), format: "spark/1", payload: body });
    expect(res.status).toBe(201);
    const { id } = await res.json<{ id: string }>();
    const read = await writeFetch(`/v1/layouts/${id}?format=spark/1`, "GET");
    expect((await read.json<{ payload: unknown }>()).payload).toEqual(body);
    const m = await writeFetch(`/v1/layouts/${id}?format=mana2/1`, "GET");
    expect(m.status).toBe(200);
    const rules = (await m.json<{ payload: { magic: { rules: { inputs: string; output: string }[] } } }>()).payload.magic.rules;
    // opposite preference: j (right) types the right copy after the left stand-in; the except `a` turns it round for a; `ja` is a three-character row
    expect(rules).toEqual(expect.arrayContaining([{ inputs: `a${S}`, output: "ay" }, { inputs: `ja${S}`, output: "jay" }]));
    expect(rules).toContainEqual({ inputs: `j${S}`, output: "jy" });
  });

  it("[LDB-F76] a pair on one hand is stored and compiles no rows", async () => {
    const res = await writeFetch("/v1/layouts", "POST", headers(), { name: uniqueName("mirrored-off"), format: "spark/1", payload: payload(OPP, "LI") });
    expect(res.status).toBe(201);
    const { id } = await res.json<{ id: string }>();
    const m = await writeFetch(`/v1/layouts/${id}?format=mana2/1`, "GET");
    const magic = (await m.json<{ payload: { magic?: { rules?: unknown[] } } }>()).payload.magic;
    expect(magic?.rules ?? []).toEqual([]);
  });

  it.each([
    ["prefer outside the enum", [{ key: "y", prefer: "both" }], 2],
    ["a 3-code-point except", [{ key: "y", prefer: "same", except: ["abc"] }], 2],
    ["a letter on three positions", OPP, 3],
    ["a letter on no position", [{ key: "q", prefer: "same" }], 2],
  ])("[LDB-F76] POST refuses %s with 400 invalid_payload", async (_n, mirrored, count) => {
    const res = await writeFetch("/v1/layouts", "POST", headers(), { name: uniqueName("mirrored-bad"), format: "spark/1", payload: payload(mirrored, "RP", count as number) });
    expect(res.status).toBe(400);
    expect((await res.json<{ error: string }>()).error).toBe("invalid_payload");
  });
});

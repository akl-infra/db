// [LDB-F90] mirrored_keys[].before and .dodge (API 1.48): two optional additive fields. Stored as written, both together with `except`/`start` too (akldb is
// permissive; no refusal for clients that would drop them). The compile here reads a dodge key as `prefer: "opposite"` with no `except` and the default `start`.
import { describe, expect, it } from "vitest";
import * as spark1 from "../../formats/spark/1/index.ts";
import type { Payload, Key } from "../../formats/spark/1/index.ts";

const KEYS: Key[] = [
  { char: "y", row: 0, col: 0, finger: "LP" }, { char: "a", row: 1, col: 0, finger: "LP" }, { char: "t", row: 0, col: 3, finger: "LI" },
  { char: "j", row: 1, col: 6, finger: "RI" }, { char: "l", row: 1, col: 7, finger: "RM" }, { char: "o", row: 0, col: 8, finger: "RR" }, { char: "y", row: 0, col: 9, finger: "RP" },
];
const withM = (m: unknown): Payload => ({ keys: KEYS, magic: { mirrored_keys: [m] } as never });
const err = (p: Payload) => { const r = spark1.validate(p); return r.ok ? null : r.error; };
const rows = (p: Payload) => JSON.stringify(spark1.compileMagic(p).map((r) => [r.inputs, r.output]).sort());

describe("[LDB-F90] mirrored_keys: before and dodge", () => {
  it("[LDB-F90] accepts before (1 and 2 code points, empty), dodge left/right, and dodge together with except, before and start", () => {
    for (const m of [
      { key: "y", prefer: "opposite", before: ["a", "th", " e", "\u{1F600}"] },
      { key: "y", prefer: "opposite", before: [] },
      { key: "y", prefer: "opposite", dodge: "left" },
      { key: "y", prefer: "same", dodge: "right" },
      { key: "y", prefer: "opposite", except: ["q", "th"], before: ["a"], start: "right", dodge: "left" },
    ]) expect(spark1.validate(withM(m)), JSON.stringify(m)).toEqual({ ok: true });
  });
  it.each([
    ["dodge outside the enum", { key: "y", prefer: "opposite", dodge: "both" }],
    ["dodge true", { key: "y", prefer: "opposite", dodge: true }],
    ["before not an array", { key: "y", prefer: "opposite", before: "a" }],
    ["a before entry of 3 code points", { key: "y", prefer: "opposite", before: ["abc"] }],
    ["an empty before entry", { key: "y", prefer: "opposite", before: [""] }],
  ])("[LDB-F90] refuses %s", (_n, m) => { expect(err(withM(m))?.error).toBe("invalid_payload"); });
  it("[LDB-F90] the compile reads a dodge key as prefer opposite without except and start; before changes nothing", () => {
    const plain = rows(withM({ key: "y", prefer: "opposite" }));
    expect(rows(withM({ key: "y", prefer: "opposite", dodge: "left" }))).toBe(plain);
    expect(rows(withM({ key: "y", prefer: "same", except: ["a", "th"], before: ["a"], start: "right", dodge: "right" }))).toBe(plain);
    expect(rows(withM({ key: "y", prefer: "opposite", before: ["a"] }))).toBe(plain);
    expect(rows(withM({ key: "y", prefer: "opposite", except: ["a"] }))).not.toBe(plain);
  });
  it("[LDB-F90] a payload without the new fields keeps its exact stored bytes (no field is added or dropped)", () => {
    const p = withM({ key: "y", prefer: "opposite", except: ["q", "th"], start: "right" });
    expect(JSON.stringify(spark1.validate(p))).toBe('{"ok":true}');
    expect(JSON.stringify(p.magic)).toBe('{"mirrored_keys":[{"key":"y","prefer":"opposite","except":["q","th"],"start":"right"}]}');
  });
});

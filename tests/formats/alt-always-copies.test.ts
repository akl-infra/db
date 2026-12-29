// [LDB-F92] [LDB-F93] alts[].always and alts[].copies (API 1.48): two optional additive fields, stored as written.
import { describe, expect, it } from "vitest";
import * as spark1 from "../../formats/spark/1/index.ts";
import type { Alt, Payload, Key } from "../../formats/spark/1/index.ts";

const KEYS: Key[] = [
  { char: "y", row: 0, col: 0, finger: "LP" }, { char: "l", row: 0, col: 1, finger: "LR" }, { char: "k", row: 2, col: 2, finger: "LM" },
  { char: "i", row: 1, col: 9, finger: "RP" }, { char: "y", row: 0, col: 9, finger: "RP" },
];
const withA = (...alts: unknown[]): Payload => ({ keys: KEYS, magic: { mirrored_keys: [{ key: "y", prefer: "opposite" }] } as never, alts: alts as Alt[] });
const err = (p: Payload) => { const r = spark1.validate(p); return r.ok ? null : r.error; };
const yi = (over: object = {}) => ({ ngram: ["y", "i"], fingers: ["RR", "RP"], ...over });

describe("[LDB-F92] an alt may be always", () => {
  it("[LDB-F92] accepts true and false, on alts of one, two and three items, and keeps the order and the bytes", () => {
    const p = withA({ ngram: ["l", "k"], fingers: ["LR", "LI"], always: true }, { ngram: ["i"], fingers: ["RR"], always: true }, { ngram: ["l", null, "k"], fingers: ["LR", null, "LI"], always: false }, yi());
    const bytes = JSON.stringify(p);
    expect(spark1.validate(p)).toEqual({ ok: true });
    expect(JSON.stringify(p)).toBe(bytes);
  });
  it.each([["a string", "true"], ["a number", 1], ["null", null]])("[LDB-F92] refuses %s", (_n, always) => { expect(err(withA(yi({ always })))?.error).toBe("invalid_payload"); });
  it("[LDB-F92] always does not make a repeated ngram another alt", () => {
    expect(err(withA(yi(), yi({ always: true })))?.path).toBe("/alts/1/ngram");
  });
});

describe("[LDB-F93] an alt may be about one copy of a mirrored letter", () => {
  it("[LDB-F93] accepts one alt per copy, one without copies beside them, both copies in one alt, a letter alone, and a side on a letter that is not mirrored", () => {
    expect(spark1.validate(withA(
      yi(), yi({ copies: ["left", null] }), yi({ copies: ["right", null], always: true }),
      { ngram: ["y", null, "y"], fingers: ["LR", null, "RP"], copies: ["left", null, "right"] },
      { ngram: ["y"], fingers: ["RR"], copies: ["right"] }, { ngram: ["y"], fingers: ["RR"], copies: ["left"] },
      { ngram: ["l", "k"], fingers: ["LR", "LI"], copies: ["left", null] },
    ))).toEqual({ ok: true });
  });
  it.each([
    ["another length", yi({ copies: ["right"] }), "/alts/0/copies"],
    ["a side at the wildcard", { ngram: ["y", null, "i"], fingers: ["RR", null, "RP"], copies: ["right", "left", null] }, "/alts/0/copies"],
    ["a value that is no side", yi({ copies: ["R", null] }), undefined],
    ["an empty list", yi({ copies: [] }), undefined],
    ["a string", yi({ copies: "right" }), undefined],
  ])("[LDB-F93] refuses %s", (_n, a, path) => {
    const e = err(withA(a));
    expect(e?.error).toBe("invalid_payload");
    if (path) expect(e?.path).toBe(path);
  });
  it("[LDB-F93] the same ngram on the same copies is a duplicate, and all null counts as absent", () => {
    expect(err(withA(yi({ copies: ["left", null] }), yi({ copies: ["left", null] })))?.path).toBe("/alts/1/ngram");
    expect(err(withA(yi(), yi({ copies: [null, null] })))?.path).toBe("/alts/1/ngram");
  });
});

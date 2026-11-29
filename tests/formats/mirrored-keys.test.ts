// [LDB-F76] [LDB-F77] mirrored keys (API 1.41): `magic.mirrored_keys: [{key, prefer, except?}]`. The letter sits on TWO positions of
// `keys`; the compile gives the LEFT-hand copy a private-use stand-in and compiles it as a chiral key over it. Regular chiral keys
// carry no new field.
import { describe, expect, it } from "vitest";
import * as spark1 from "../../formats/spark/1/index.ts";
import type { Payload, Key } from "../../formats/spark/1/index.ts";
import { computeRows } from "../../formats/spark/1/magic.ts";
import { setMagic } from "../../formats/spark/1/edits.ts";

const S = "";
// Berry's lead board: y on LP (left copy) and on RP (right copy); a, t, k left; j, l, o right
const KEYS: Key[] = [
  { char: "y", row: 0, col: 0, finger: "LP" },
  { char: "a", row: 1, col: 0, finger: "LP" },
  { char: "t", row: 0, col: 3, finger: "LI" },
  { char: "k", row: 1, col: 3, finger: "LM" },
  { char: "j", row: 1, col: 6, finger: "RI" },
  { char: "l", row: 1, col: 7, finger: "RM" },
  { char: "o", row: 0, col: 8, finger: "RR" },
  { char: "y", row: 0, col: 9, finger: "RP" },
];
type MK = { key: string; prefer: string; except?: string[] };
const OPP: MK = { key: "y", prefer: "opposite" };
const SAME: MK = { key: "y", prefer: "same" };
const withM = (mirrored_keys: unknown[], keys: Key[] = KEYS, extra: Record<string, unknown> = {}): Payload => ({ keys, magic: { mirrored_keys, ...extra } as never });
const rowsOf = (p: Payload) => Object.fromEntries(computeRows(p.magic, Object.fromEntries(p.keys.map((k) => [k.char!, k]).reverse()), p.keys).map((r) => [r.inputs as string, r.output as string]));
const err = (p: Payload) => { const r = spark1.validate(p); return r.ok ? null : r.error; };

describe("[LDB-F76] mirrored_keys: schema and validation", () => {
  it("[LDB-F76] accepts prefer opposite/same, except of 1 and 2 code points (a space too), an empty except, a same-hand pair", () => {
    for (const m of [OPP, SAME, { ...OPP, except: ["a", " ", "th", " e", "\u{1F600}"] }, { ...OPP, except: [] }]) expect(spark1.validate(withM([m])), JSON.stringify(m)).toEqual({ ok: true });
    const sameHand = KEYS.map((k) => (k.col === 9 ? { ...k, finger: "LI" } : k));
    expect(spark1.validate(withM([OPP], sameHand))).toEqual({ ok: true });
  });
  it.each([
    ["an unknown field", { ...OPP, flip: ["a"] }],
    ["a prefer outside the enum", { key: "y", prefer: "both" }],
    ["no prefer", { key: "y" }],
    ["no key", { prefer: "same" }],
    ["an empty except item", { ...OPP, except: [""] }],
    ["a 3 code point except item", { ...OPP, except: ["abc"] }],
    ["a non-string except item", { ...OPP, except: [1] }],
    ["a non-array except", { ...OPP, except: "a" }],
    ["a 2 code point key", { key: "ab", prefer: "same" }],
  ])("[LDB-F76] refuses %s as invalid_payload", (_n, m) => {
    const e = err(withM([m]));
    expect(e?.error).toBe("invalid_payload");
    expect(e?.path).toMatch(/^\/magic\/mirrored_keys\/0/);
  });
  it("[LDB-F76] refuses a non-array mirrored_keys and a chiral key with a `flip` (not a field)", () => {
    expect(err({ keys: KEYS, magic: { mirrored_keys: {} } as never })?.error).toBe("invalid_payload");
    expect(err({ keys: KEYS, magic: { chiral_keys: [{ key: "a", same: { kind: "repeat" }, flip: ["a"] }] } as never })?.error).toBe("invalid_payload");
  });
  it.each([
    ["no positions", [{ ...OPP, key: "q" }]],
    ["one position", [{ ...OPP, key: "a" }]],
    ["three positions", [OPP]],
  ])("[LDB-F76] refuses a key on %s", (name, list) => {
    const keys = name === "three positions" ? [...KEYS, { char: "y", row: 2, col: 0, finger: "LP" }] : KEYS;
    const e = err(withM(list, keys));
    expect(e?.error).toBe("invalid_payload");
    expect(e?.path).toBe("/magic/mirrored_keys/0/key");
    expect(e?.message).toContain("exactly two positions");
  });
  it("[LDB-F76] refuses a mirrored char that is also a magic key or a chiral key, and two entries for one char", () => {
    expect(err(withM([OPP], KEYS, { magic_keys: [{ key: "y", default: { kind: "repeat" } }] }))?.error).toBeDefined();
    const c = err(withM([OPP], KEYS, { chiral_keys: [{ key: "y", same: { kind: "repeat" } }] }));
    expect(c).not.toBeNull();
    const d = err(withM([OPP, SAME]));
    expect(d?.error).toBe("invalid_payload");
    expect(d?.path).toBe("/magic/mirrored_keys/1/key");
  });
  it("[LDB-F76] the mirrored letter is on both hands without tripping the both-hands refusal for another chiral key", () => {
    const p = withM([OPP], KEYS, { chiral_keys: [{ key: "t", same: { kind: "char", char: "x" }, opposite: { kind: "repeat" } }] });
    expect(spark1.validate(p)).toEqual({ ok: true });
    // each copy is a prior key of its own hand for that key (the site compiles both): the right copy `y` and the stand-in
    expect(Object.keys(rowsOf(p))).toEqual(expect.arrayContaining(["yt", `${S}t`]));
    // a genuinely ambiguous OTHER letter still trips it
    const twoA = [...KEYS, { char: "a", row: 2, col: 9, finger: "RP" }];
    expect(err({ ...p, keys: twoA })?.error).toBe("magic_needs_unique_key");
  });
  it("[LDB-F76] names a mirrored letter in a swap or an except -> magic_needs_unique_key (a named char must be unique)", () => {
    expect(err(withM([OPP], KEYS, { adaptive_swaps: [{ trigger: "j", swap: ["l", "y"] }] }))?.error).toBe("magic_needs_unique_key");
  });
  it("[LDB-F76] setMagic carries mirrored_keys whole", () => {
    const magic = { mirrored_keys: [{ ...OPP, except: ["a", "th"] }] };
    const out = setMagic({ keys: KEYS }, magic) as Payload;
    expect(out.magic).toEqual(magic);
    expect(out.magic).not.toBe(magic);
    expect(spark1.validate(out)).toEqual({ ok: true });
  });
});

describe("[LDB-F77] mirrored_keys: compile", () => {
  it("[LDB-F77] prefer opposite: rows after right-hand keys only, over the stand-in; the right copy stays y", () => {
    expect(rowsOf(withM([OPP]))).toEqual({ [`j${S}`]: "jy", [`l${S}`]: "ly", [`o${S}`]: "oy", [`y${S}`]: "yy" }); // (y, the right copy, is a prior key too)
  });
  it("[LDB-F77] prefer same: rows after left-hand keys only (the mirrored y itself has no single hand)", () => {
    expect(rowsOf(withM([SAME]))).toEqual({ [`a${S}`]: "ay", [`t${S}`]: "ty", [`k${S}`]: "ky", [`${S}${S}`]: `${S}y` }); // (the stand-in, a left key, is a prior key too)
  });
  it("[LDB-F77] a one-character except turns the preference around for that character's hand", () => {
    // opposite: a (left) gains a row, j (right) loses its; l, o stay
    expect(rowsOf(withM([{ ...OPP, except: ["a", "j"] }]))).toEqual({ [`a${S}`]: "ay", [`l${S}`]: "ly", [`o${S}`]: "oy", [`y${S}`]: "yy" });
    expect(rowsOf(withM([{ ...SAME, except: ["a", "j"] }]))).toEqual({ [`j${S}`]: "jy", [`t${S}`]: "ty", [`k${S}`]: "ky", [`${S}${S}`]: `${S}y` });
  });
  it("[LDB-F77] a two-character except is a three-character row, the other value by the second character's hand", () => {
    const r = (m: MK) => rowsOf(withM([m]));
    expect(r({ ...OPP, except: ["ta"] })[`ta${S}`]).toBe("tay"); // b = a (left): the other value is `opposite` -> y
    expect(r({ ...OPP, except: ["tj"] })[`tj${S}`]).toBe(`tj${S}`); // b = j (right): the other value is `same`, empty -> the identity row
    expect(r({ ...SAME, except: ["tj"] })[`tj${S}`]).toBe("tjy"); // b = j (right): the other value is `opposite` -> y
    expect(r({ ...SAME, except: ["ta"] })[`ta${S}`]).toBe(`ta${S}`); // b = a (left): the other value is `same`... for same-prefer: opposite, empty -> identity
    // the ordinary one-back rows are untouched by a two-character entry
    expect(r({ ...OPP, except: ["ta"] })).toMatchObject(rowsOf(withM([OPP])));
  });
  it("[LDB-F77] a space: a one-character space is inert; `a ` is a three-character row by the space key's hand", () => {
    const keys: Key[] = [...KEYS, { char: " ", row: 3, col: 5, finger: "RT" }];
    const r = rowsOf(withM([{ ...OPP, except: [" ", "a "] }], keys));
    expect(r[` ${S}`]).toBeUndefined(); // whitespace is never enumerated
    expect(r[`a ${S}`]).toBe(`a ${S}`); // b = space (RT): the other value is `same`, empty -> identity
  });
  it("[LDB-F77] entries without a hand are inert", () => {
    const base = rowsOf(withM([OPP]));
    expect(rowsOf(withM([{ ...OPP, except: ["Z", "Zq", "aQ"] }]))).toEqual(base);
  });
  it("[LDB-F77] duplicate except entries collapse", () => {
    expect(rowsOf(withM([{ ...OPP, except: ["a", "a", "ta", "ta"] }]))).toEqual(rowsOf(withM([{ ...OPP, except: ["a", "ta"] }])));
  });
  it("[LDB-F77] the pair is off (no rows) on one hand, an unknown hand, or not exactly two positions", () => {
    const sameHand = KEYS.map((k) => (k.col === 9 ? { ...k, finger: "LI" } : k));
    expect(rowsOf(withM([OPP], sameHand))).toEqual({});
    const noFinger = KEYS.map((k) => (k.col === 9 ? { ...k, finger: "X" as never } : k));
    expect(rowsOf(withM([OPP], noFinger))).toEqual({});
    expect(rowsOf(withM([OPP], KEYS.filter((k) => !(k.char === "y" && k.col === 9))))).toEqual({});
    expect(rowsOf(withM([OPP], [...KEYS, { char: "y", row: 2, col: 0, finger: "LP" }]))).toEqual({});
  });
  it("[LDB-F77] thumbs belong to their hand", () => {
    const keys: Key[] = [...KEYS.filter((k) => k.col !== 9), { char: "y", row: 3, col: 4, finger: "RT" }];
    expect(rowsOf(withM([OPP], keys))).toEqual({ [`j${S}`]: "jy", [`l${S}`]: "ly", [`o${S}`]: "oy", [`y${S}`]: "yy" });
  });
  it("[LDB-F77] the stand-in is the first private-use code point not in keys; several mirrored keys take successive ones, in order", () => {
    const keys: Key[] = [
      ...KEYS,
      { char: "", row: 2, col: 0, finger: "LP" },
      { char: "n", row: 2, col: 1, finger: "LR" }, { char: "m", row: 2, col: 2, finger: "RR" },
      { char: "n", row: 2, col: 3, finger: "RM" }, { char: "m", row: 2, col: 4, finger: "LM" },
    ];
    const rows = rowsOf(withM([OPP, { key: "n", prefer: "same" }, { key: "m", prefer: "opposite" }], keys));
    expect(rows["j"]).toBe("jy"); // y: E001 (E000 is on the board)
    expect(rows["a"]).toBe("an"); // n: left copy is LR -> E002, prefer same, a is left
    expect(rows["j"]).toBe("jm"); // m: left copy is LM -> E003
    expect(rows["a"]).toBeUndefined();
  });
  it("[LDB-F77] the rows are `chiral`-typed, labelled mirrored_keys[i], and resolveRows-compatible; validate() accepts a rule set with no collisions", () => {
    const p = withM([OPP]);
    const rows = computeRows(p.magic, {}, p.keys);
    expect(rows.every((r) => r.type === "chiral" && r.from === "mirrored_keys[0]")).toBe(true);
    expect(spark1.validate(p)).toEqual({ ok: true });
    const lowered = spark1.compileMagic(p);
    expect(lowered).toContainEqual({ inputs: `j${S}`, output: "jy", type: "chiral" });
  });
  it("[LDB-F77] an adaptive swap on the same trigger and key beats a mirrored three-character row", () => {
    const p = withM([{ ...OPP, except: ["tj"] }]);
    const lowered = computeRows(p.magic, Object.fromEntries(KEYS.map((k) => [k.char!, k])), p.keys);
    const withSwap = computeRows({ ...p.magic!, adaptive_swaps: [{ trigger: "j", swap: [S, "l"] }] }, Object.fromEntries(KEYS.map((k) => [k.char!, k])), p.keys);
    expect(lowered.some((r) => r.inputs === `tj${S}`)).toBe(true);
    expect(withSwap.some((r) => r.inputs === `tj${S}`)).toBe(false);
  });
  it("[LDB-F77] with no mirrored_keys (absent or empty) the compile is byte for byte what it was, with or without the positions list", () => {
    const chiral = { chiral_keys: [{ key: "t", same: { kind: "char", char: "x" }, opposite: { kind: "repeat" }, except: ["k"] }], magic_keys: [{ key: "k", default: { kind: "repeat" } }], adaptive_swaps: [{ trigger: "a", swap: ["j", "l"] }] };
    const km = Object.fromEntries(KEYS.map((k) => [k.char!, k]).reverse());
    const plain = JSON.stringify(computeRows(chiral as never, km));
    expect(JSON.stringify(computeRows(chiral as never, km, KEYS))).toBe(plain);
    expect(JSON.stringify(computeRows({ ...chiral, mirrored_keys: [] } as never, km, KEYS))).toBe(plain);
  });
  it("[LDB-F77] a mirrored key leaves every other row alone (the compile with the field is the compile without it plus its own rows)", () => {
    const base = { chiral_keys: [{ key: "t", same: { kind: "char", char: "x" }, opposite: { kind: "repeat" } }] };
    const km = Object.fromEntries(KEYS.map((k) => [k.char!, k]).reverse());
    const without = computeRows(base as never, km, KEYS).filter((r) => r.inputs !== "yt" && r.inputs !== "yt");
    const withM2 = computeRows({ ...base, mirrored_keys: [OPP] } as never, km, KEYS);
    const own = (rows: typeof withM2) => rows.filter((r) => r.from.startsWith("chiral_keys") && !String(r.inputs).includes(S) && !String(r.inputs).startsWith("y")).map((r) => JSON.stringify([r.inputs, r.output]));
    expect(own(withM2)).toEqual(own(without)); // (the stand-in and the mirrored letter y as prior keys of the other chiral key take their own rows; everything else is as without)
  });
});

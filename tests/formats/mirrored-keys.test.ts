// [LDB-F76] [LDB-F77] mirrored keys (API 1.41): `magic.mirrored_keys: [{key, prefer, except?}]`. The letter sits on TWO positions of
// `keys`; the compile gives BOTH copies a private-use stand-in (left copy first) and compiles each as a chiral key over it. Regular chiral keys
// carry no new field.
import { describe, expect, it } from "vitest";
import * as spark1 from "../../formats/spark/1/index.ts";
import type { Payload, Key } from "../../formats/spark/1/index.ts";
import { computeRows } from "../../formats/spark/1/magic.ts";
import { setMagic } from "../../formats/spark/1/edits.ts";

const SL = "\ue000"; // the stand-in of the left-hand copy (the first free private-use code point)
const SR = "\ue001"; // ... and of the right-hand copy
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
const allRows = (p: Payload) => Object.fromEntries(computeRows(p.magic, Object.fromEntries(p.keys.map((k) => [k.char!, k]).reverse()), p.keys).map((r) => [r.inputs as string, r.output as string]));
// (the rows that start with a space are the word-start row: tested on its own below)
const rowsOf = (p: Payload) => Object.fromEntries(Object.entries(allRows(p)).filter(([i]) => !i.startsWith(" ")));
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
  it("[LDB-F76] [LDB-F79] the mirrored letter is on both hands without tripping the both-hands refusal for another chiral key", () => {
    const p = withM([OPP], KEYS, { chiral_keys: [{ key: "t", same: { kind: "char", char: "x" }, opposite: { kind: "repeat" } }] });
    expect(spark1.validate(p)).toEqual({ ok: true });
    // each stand-in is a prior key of its own hand (left: same -> x; right: opposite -> repeat); the letter itself is not a prior key
    const rows = rowsOf(p);
    expect(rows[`${SL}t`]).toBe(`${SL}x`);
    expect(rows[`${SR}t`]).toBe(`${SR}y`); // LDB-F79 (API 1.43): a repeat after a copy emits the letter (it emitted the stand-in before)
    expect(Object.keys(rows)).not.toContain("yt");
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

describe("[LDB-F77] mirrored_keys: compile (exact: both copies are stand-ins)", () => {
  const rowsFor = (m: MK, keys?: Key[]) => rowsOf(withM([m], keys));
  it("[LDB-F77] prefer opposite: after a right-hand key (or the right stand-in) the LEFT stand-in types y; after a left-hand key (or the left stand-in) the RIGHT one does", () => {
    expect(rowsOf(withM([OPP]))).toEqual({
      [`j${SL}`]: "jy", [`l${SL}`]: "ly", [`o${SL}`]: "oy", [`${SR}${SL}`]: `${SR}y`,
      [`a${SR}`]: "ay", [`t${SR}`]: "ty", [`k${SR}`]: "ky", [`${SL}${SR}`]: `${SL}y`,
    });
  });
  it("[LDB-F77] prefer same: the copy on the prior key's hand types y", () => {
    expect(rowsOf(withM([SAME]))).toEqual({
      [`a${SL}`]: "ay", [`t${SL}`]: "ty", [`k${SL}`]: "ky", [`${SL}${SL}`]: `${SL}y`,
      [`j${SR}`]: "jy", [`l${SR}`]: "ly", [`o${SR}`]: "oy", [`${SR}${SR}`]: `${SR}y`,
    });
  });
  it("[LDB-F77] a one-character except turns the choice around for that character", () => {
    expect(rowsOf(withM([{ ...OPP, except: ["a", "j"] }]))).toEqual({
      [`a${SL}`]: "ay", [`l${SL}`]: "ly", [`o${SL}`]: "oy", [`${SR}${SL}`]: `${SR}y`,
      [`j${SR}`]: "jy", [`t${SR}`]: "ty", [`k${SR}`]: "ky", [`${SL}${SR}`]: `${SL}y`,
    });
    expect(rowsOf(withM([{ ...SAME, except: ["a", "j"] }]))).toEqual({
      [`j${SL}`]: "jy", [`t${SL}`]: "ty", [`k${SL}`]: "ky", [`${SL}${SL}`]: `${SL}y`,
      [`a${SR}`]: "ay", [`l${SR}`]: "ly", [`o${SR}`]: "oy", [`${SR}${SR}`]: `${SR}y`,
    });
  });
  it("[LDB-F77] never both copies have a row after the same prior char, and exactly one has it after every handed prior char", () => {
    for (const m of [OPP, SAME, { ...OPP, except: ["a", "j", `${SL}`] }, { ...SAME, except: ["t", "o", `${SR}`] }, { ...OPP, except: ["ta", "tj", "a"] }]) {
      const rows = rowsFor(m);
      const typing = (stand: string) => new Set(Object.entries(rows).filter(([i, o]) => [...i].length === 2 && i.endsWith(stand) && o.endsWith("y")).map(([i]) => [...i][0]!));
      const l = typing(SL), r = typing(SR);
      for (const c of l) expect(r.has(c), `${JSON.stringify(m)} after ${c}`).toBe(false);
      expect([...l, ...r].sort()).toEqual(["a", "j", "k", "l", "o", "t", SL, SR].sort());
    }
  });
  it("[LDB-F77] a two-character except: the named row for the copy not chosen at the second character's hand, the identity row for the other", () => {
    const r = (m: MK) => rowsFor(m);
    expect(r({ ...OPP, except: ["ta"] })[`ta${SL}`]).toBe("tay"); // b = a (left): the left stand-in is the other copy -> y
    expect(r({ ...OPP, except: ["ta"] })[`ta${SR}`]).toBe(`ta${SR}`); // ... the right stand-in keeps the identity row
    expect(r({ ...OPP, except: ["tj"] })[`tj${SL}`]).toBe(`tj${SL}`);
    expect(r({ ...OPP, except: ["tj"] })[`tj${SR}`]).toBe("tjy");
    expect(r({ ...SAME, except: ["tj"] })[`tj${SL}`]).toBe("tjy");
    expect(r({ ...SAME, except: ["tj"] })[`tj${SR}`]).toBe(`tj${SR}`);
    expect(r({ ...SAME, except: ["ta"] })[`ta${SL}`]).toBe(`ta${SL}`);
    expect(r({ ...SAME, except: ["ta"] })[`ta${SR}`]).toBe("tay");
    // the ordinary one-back rows are untouched by a two-character entry
    expect(r({ ...OPP, except: ["ta"] })).toMatchObject(rowsOf(withM([OPP])));
  });
  it("[LDB-F77] a space: a one-character space is inert; `a ` is a three-character row by the space key's hand", () => {
    const keys: Key[] = [...KEYS, { char: " ", row: 3, col: 5, finger: "RT" }];
    const r = rowsOf(withM([{ ...OPP, except: [" ", "a "] }], keys));
    expect(r[` ${SL}`]).toBeUndefined(); // whitespace is never enumerated
    expect(r[`a ${SR}`]).toBe("a y"); // b = space (R): the right stand-in is the other copy
    expect(r[`a ${SL}`]).toBe(`a ${SL}`);
  });
  it("[LDB-F77] entries without a hand are inert", () => {
    expect(rowsOf(withM([{ ...OPP, except: ["Z", "Zq", "aQ"] }]))).toEqual(rowsOf(withM([OPP])));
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
    expect(rowsOf(withM([OPP], keys))).toEqual(rowsOf(withM([OPP])));
  });
  it("[LDB-F77] stand-ins are the first private-use code points not in keys; several mirrored keys take successive pairs (left copy first), in order", () => {
    const keys: Key[] = [
      ...KEYS,
      { char: "\ue000", row: 2, col: 0, finger: "LP" },
      { char: "n", row: 2, col: 1, finger: "LR" }, { char: "m", row: 2, col: 2, finger: "RR" },
      { char: "n", row: 2, col: 3, finger: "RM" }, { char: "m", row: 2, col: 4, finger: "LM" },
    ];
    const rows = rowsOf(withM([OPP, { key: "n", prefer: "same" }, { key: "m", prefer: "opposite" }], keys));
    expect(rows["j\ue001"]).toBe("jy"); // y: left E001, right E002 (E000 is on the board), prefer opposite
    expect(rows["a\ue002"]).toBe("ay");
    expect(rows["a\ue003"]).toBe("an"); // n: left copy is LR -> E003, right E004, prefer same
    expect(rows["j\ue004"]).toBe("jn");
    expect(rows["j\ue005"]).toBe("jm"); // m: left copy is LM -> E005, right E006, prefer opposite
    expect(rows["a\ue006"]).toBe("am");
    expect(rows["a\ue001"]).toBeUndefined();
  });
  it("[LDB-F77] the rows are `chiral`-typed, labelled mirrored_keys[i], and resolveRows-compatible; validate() accepts a rule set with no collisions", () => {
    const p = withM([OPP]);
    const rows = computeRows(p.magic, {}, p.keys);
    expect(rows.every((r) => r.type === "chiral" && r.from === "mirrored_keys[0]")).toBe(true);
    expect(spark1.validate(p)).toEqual({ ok: true });
    const lowered = spark1.compileMagic(p);
    expect(lowered).toContainEqual({ inputs: `j${SL}`, output: "jy", type: "chiral" });
    expect(lowered).toContainEqual({ inputs: `a${SR}`, output: "ay", type: "chiral" });
  });
  it("[LDB-F77] an adaptive swap on the same trigger and key beats a mirrored three-character row", () => {
    const p = withM([{ ...OPP, except: ["tj"] }]);
    const km = Object.fromEntries(KEYS.map((k) => [k.char!, k]));
    const lowered = computeRows(p.magic, km, p.keys);
    const withSwap = computeRows({ ...p.magic!, adaptive_swaps: [{ trigger: "j", swap: [SL, "l"] }] }, km, p.keys);
    expect(lowered.some((r) => r.inputs === `tj${SL}`)).toBe(true);
    expect(withSwap.some((r) => r.inputs === `tj${SL}`)).toBe(false);
  });
  it("[LDB-F77] with no mirrored_keys (absent or empty) the compile is byte for byte what it was, with or without the positions list", () => {
    const chiral = { chiral_keys: [{ key: "t", same: { kind: "char", char: "x" }, opposite: { kind: "repeat" }, except: ["k"] }], magic_keys: [{ key: "k", default: { kind: "repeat" } }], adaptive_swaps: [{ trigger: "a", swap: ["j", "l"] }] };
    const km = Object.fromEntries(KEYS.map((k) => [k.char!, k]).reverse());
    const plain = JSON.stringify(computeRows(chiral as never, km));
    expect(JSON.stringify(computeRows(chiral as never, km, KEYS))).toBe(plain);
    expect(JSON.stringify(computeRows({ ...chiral, mirrored_keys: [] } as never, km, KEYS))).toBe(plain);
  });
  it("[LDB-F77] a mirrored key leaves every other row alone (only the stand-ins' and the letter's rows as prior keys of another chiral key differ)", () => {
    const base = { chiral_keys: [{ key: "t", same: { kind: "char", char: "x" }, opposite: { kind: "repeat" } }] };
    const km = Object.fromEntries(KEYS.map((k) => [k.char!, k]).reverse());
    const without = computeRows(base as never, km, KEYS);
    const withM2 = computeRows({ ...base, mirrored_keys: [OPP] } as never, km, KEYS);
    const own = (rows: typeof withM2) => rows.filter((r) => r.from.startsWith("chiral_keys") && !String(r.inputs).includes(SL) && !String(r.inputs).includes(SR) && !String(r.inputs).startsWith("y")).map((r) => JSON.stringify([r.inputs, r.output]));
    expect(own(withM2)).toEqual(own(without));
  });
});

describe("[LDB-F76] [LDB-F77] mirrored_keys: word start", () => {
  it("[LDB-F76] start is left | right, nothing else", () => {
    for (const start of ["left", "right"]) expect(spark1.validate(withM([{ ...OPP, start }])), start).toEqual({ ok: true });
    for (const start of ["both", 1, null]) expect(err(withM([{ ...OPP, start }]))?.error, String(start)).toBe("invalid_payload");
  });
  it("[LDB-F77] with no hand on the space the left copy (default) or the right copy types the letter after a space; a space key with a hand makes it a prior like any other", () => {
    const left = Object.keys(allRows(withM([OPP]))).filter((i) => i.startsWith(" "));
    const right = Object.keys(allRows(withM([{ ...OPP, start: "right" }]))).filter((i) => i.startsWith(" "));
    expect(left.length).toBe(1);
    expect(right.length).toBe(1);
    expect(left[0]).not.toBe(right[0]);
    expect(Object.keys(allRows(withM([{ ...OPP, start: "right" }], [...KEYS, { char: " ", row: 3, col: 5, finger: "RT" }]))).filter((i) => i.startsWith(" "))).toEqual([]); // (akldb rows no whitespace prior: LDB-F43)
  });
});


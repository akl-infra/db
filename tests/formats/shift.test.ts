// [LDB-F82] API 1.44: spark/1's optional top-level `shift` (one-shot shift: which key chars are shift keys, optional
// shift-pair overrides). Structure only: akldb refuses a malformed shape and stores everything else as written.
import { describe, expect, it } from "vitest";
import * as spark1 from "../../formats/spark/1/index.ts";
import { translate } from "../../formats/index.ts";
import type { Payload } from "../../formats/spark/1/index.ts";

const KEYS = [
  { char: "a", row: 1, col: 0, finger: "LP" },
  { char: "'", row: 1, col: 9, finger: "RP" },
  { char: "⇧", row: 2, col: 0, finger: "LP" },
  { char: "⇪", row: 2, col: 9, finger: "RP" },
  { char: "⇧", row: 3, col: 9, finger: "RT" }, // the same char on a second position
];
const withShift = (shift: unknown): unknown => ({ keys: KEYS, shift });
const refusal = (p: unknown) => {
  const r = spark1.validate(p);
  return r.ok ? null : { error: r.error.error, path: String(r.error.path) };
};

describe("[LDB-F82] spark/1 shift", () => {
  const E = (key: string, f?: string) => (f === undefined ? { key } : { key, for: f });
  it("[LDB-F82] accepts: no `for`; a left/right pair; three entries (catch-all last); a char on two board keys; pairs with null", () => {
    expect(spark1.validate(withShift({ keys: [E("⇧")] })).ok).toBe(true);
    expect(spark1.validate(withShift({ keys: [E("⇧", "right"), E("⇪", "left")] })).ok).toBe(true);
    expect(spark1.validate(withShift({ keys: [E("⇧", "right"), E("⇪", "left"), E("a")] })).ok).toBe(true);
    expect(spark1.validate(withShift({ keys: [E("⇧")], pairs: [{ base: "'", shifted: "_" }, { base: ";", shifted: null }] })).ok).toBe(true);
    expect(spark1.validate(withShift({ keys: [E("⇧")], pairs: [] })).ok).toBe(true);
  });

  it("[LDB-F82] accepts a pairs-only shift: no shift key, only overrides of a reader's own default shift's pairs (aklgg's implicit pinky shifts)", () => {
    const shift = { keys: [], pairs: [{ base: "'", shifted: "_" }] };
    expect(spark1.validate(withShift(shift)).ok).toBe(true);
    expect(spark1.validate({ keys: KEYS.filter((k) => k.char !== "⇧" && k.char !== "⇪"), shift: { keys: [], pairs: [{ base: ";", shifted: null }] } }).ok).toBe(true); // no shift char on the board at all
    expect(refusal(withShift({ keys: [], pairs: [{ base: "'", shifted: "_" }, { base: "'", shifted: null }] }))).toMatchObject({ error: "invalid_payload", path: "/shift/pairs/1/base" }); // the pair checks still run
    expect(spark1.validate(spark1.edits!.setShift!({ keys: KEYS } as Payload, shift)).ok).toBe(true); // the PATCH verb's re-run
  });

  it("[LDB-F82] stores as written: an off-layout shift `key`, an off-layout base, astral chars, a shifted char that is a key", () => {
    expect(spark1.validate(withShift({ keys: [E("Z")] })).ok).toBe(true);
    expect(spark1.validate(withShift({ keys: [E("⇧")], pairs: [{ base: "∞", shifted: "a" }, { base: "😀", shifted: "⇧" }] })).ok).toBe(true);
  });

  it("[LDB-F82] refuses a malformed shape, naming the path", () => {
    const cases: [unknown, string][] = [
      [{}, "/shift"],
      [{ keys: [] }, "/shift"], // neither keys nor pairs (a pairs-only shift needs a pair)
      [{ keys: [], pairs: [] }, "/shift"],
      [{ keys: ["⇧"] }, "/shift/keys/0"], // the old string form
      [{ keys: [{}] }, "/shift/keys/0"],
      [{ keys: [E("⇧", "both")] }, "/shift/keys/0/for"],
      [{ keys: [E("⇧", "Left")] }, "/shift/keys/0/for"],
      [{ keys: [{ key: "⇧", for: null }] }, "/shift/keys/0/for"],
      [{ keys: [{ key: "⇧", x: 1 }] }, "/shift/keys/0"],
      [{ keys: [E("ab")] }, "/shift/keys/0/key"],
      [{ keys: [E("")] }, "/shift/keys/0/key"],
      [{ keys: [{ key: 1 }] }, "/shift/keys/0/key"],
      [{ keys: [E("⇧"), E("⇧", "left")] }, "/shift/keys/1/key"], // duplicate key
      [{ keys: [E("⇧")], chiral: true }, "/shift"],
      [{ keys: [E("⇧")], extra: 1 }, "/shift"],
      [{ keys: [E("⇧")], pairs: [{ base: "'" }] }, "/shift/pairs/0"],
      [{ keys: [E("⇧")], pairs: [{ base: "ab", shifted: "_" }] }, "/shift/pairs/0/base"],
      [{ keys: [E("⇧")], pairs: [{ base: "'", shifted: "__" }] }, "/shift/pairs/0/shifted"],
      [{ keys: [E("⇧")], pairs: [{ base: "'", shifted: "_" }, { base: "'", shifted: null }] }, "/shift/pairs/1/base"],
      [{ keys: [E("⇧")], pairs: [{ base: "'", shifted: "_", x: 1 }] }, "/shift/pairs/0"],
      [{ keys: [E("⇧")], pairs: {} }, "/shift/pairs"],
    ];
    for (const [shift, path] of cases) expect(refusal(withShift(shift)), JSON.stringify(shift)).toMatchObject({ error: "invalid_payload", path });
    expect(refusal({ keys: KEYS, shift: [] })).toMatchObject({ error: "invalid_payload", path: "/shift" });
    expect(refusal({ keys: KEYS, shift: null })).toMatchObject({ error: "invalid_payload", path: "/shift" });
  });

  it("[LDB-F82] magic-only shift: no board key carries the char, a magic rule emits it", () => {
    const p = { keys: KEYS.slice(0, 2), magic: { magic_keys: [{ key: "'", rules: [{ after: "a", emit: "⇧" }] }] }, shift: { keys: [{ key: "⇧" }] } };
    expect(spark1.validate(p).ok).toBe(true);
    expect(spark1.validate({ ...p, shift: { keys: [{ key: "⇧" }, { key: "⇧" }] } }).ok).toBe(false); // still unique
  });

  it("[LDB-F82] a combo or a chiral key may output a shift char, with no board key carrying it (aklgg's generic shift)", () => {
    const keys = KEYS.slice(0, 2);
    const combo = { keys, combos: [{ keys: ["a", "'"], output: "⇧" }], shift: { keys: [{ key: "⇧" }] } };
    expect(spark1.validate(combo).ok).toBe(true);
    const chiral = { keys, magic: { magic_keys: [], chiral_keys: [{ key: "'", same: { kind: "char", char: "⇧" }, opposite: { kind: "char", char: "⇧" } }] }, shift: { keys: [{ key: "⇧" }] } };
    expect(spark1.validate(chiral).ok).toBe(true);
    // stored as written: a validated payload re-validates unchanged after a JSON round trip (what the API stores and serves)
    for (const p of [combo, chiral]) {
      const back = JSON.parse(JSON.stringify(p));
      expect(back).toEqual(p);
      expect(spark1.validate(back).ok).toBe(true);
    }
  });

  it("[LDB-F82] shift and mirrored_keys validate independently and together", () => {
    const keys = [...KEYS, { char: "y", row: 0, col: 1, finger: "LP" }, { char: "y", row: 0, col: 8, finger: "RP" }];
    const mirrored = { magic_keys: [], mirrored_keys: [{ key: "y", prefer: "opposite" }] };
    const shift = { keys: [{ key: "⇧", for: "right" }] };
    expect(spark1.validate({ keys, magic: mirrored }).ok).toBe(true);
    expect(spark1.validate({ keys, shift }).ok).toBe(true);
    expect(spark1.validate({ keys, magic: mirrored, shift }).ok).toBe(true);
    expect(spark1.validate({ keys, magic: mirrored, shift: { keys: [] } }).ok).toBe(false);
    expect(spark1.validate({ keys, magic: { mirrored_keys: [{ key: "y", prefer: "x" }] }, shift }).ok).toBe(false);
  });

  it("[LDB-F82] a magic rule may emit a shift key's char", () => {
    const p = { keys: KEYS, magic: { magic_keys: [{ key: "'", rules: [{ after: "a", emit: "⇧" }] }] }, shift: { keys: [{ key: "⇧" }] } };
    expect(spark1.validate(p).ok).toBe(true);
  });

  it("[LDB-F82] has no envelope flag and does not change the other flags", () => {
    const p = { keys: KEYS, shift: { keys: [{ key: "⇧" }] } } as Payload;
    expect(spark1.hasAlts(p)).toBe(false);
    expect(spark1.hasCombos(p)).toBe(false);
    expect(spark1.hasMagic(p)).toBe(false);
  });

  it("[LDB-F82] setShift is pure, sets the whole object, and the validate() re-run judges it", () => {
    const base = { keys: KEYS } as Payload;
    const before = structuredClone(base);
    const shift = { keys: [{ key: "⇧", for: "left" }], pairs: [{ base: "'", shifted: null }] };
    const out = spark1.edits!.setShift!(base, shift) as Payload;
    expect(base).toEqual(before);
    expect(out.shift).toEqual(shift);
    expect(out.shift).not.toBe(shift);
    expect(spark1.validate(out).ok).toBe(true);
    expect(spark1.validate(spark1.edits!.setShift!(base, { keys: [{ key: "⇧" }, { key: "⇧" }] })).ok).toBe(false);
  });

  it("[LDB-F82] ?format=mana2/1 still exports a layout with shift, and drops the field (like alts)", () => {
    const p = { keys: KEYS, shift: { keys: [{ key: "⇧", for: "right" }], pairs: [{ base: "'", shifted: "_" }] } };
    const view = translate({ format: "spark/1", payload: p }, "mana2/1") as { held?: boolean; payload?: unknown };
    expect(view.held).toBeUndefined();
    const out = view.payload as Record<string, unknown>;
    expect(JSON.stringify(out)).not.toContain("shift");
    const plain = translate({ format: "spark/1", payload: { keys: KEYS } }, "mana2/1") as { payload?: unknown };
    expect(out).toEqual(plain.payload);
  });
});

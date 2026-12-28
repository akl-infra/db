// [LDB-F87] API 1.47: a spark/1 key may carry `output`, the two characters one press types (a `th` key), instead of `char`.
import { describe, expect, it } from "vitest";
import * as spark1 from "../../formats/spark/1/index.ts";
import * as mana2 from "../../formats/mana2/1/index.ts";
import { translate } from "../../formats/index.ts";
import type { Key, Payload } from "../../formats/spark/1/index.ts";
import { relabelMagicThumbKeys } from "../../src/core/relabelMagicThumbs";

const KEYS: Key[] = [
  { char: "t", row: 1, col: 0, finger: "LP" },
  { char: "h", row: 1, col: 1, finger: "LR" },
  { char: "e", row: 1, col: 2, finger: "LM" },
  { char: "*", row: 1, col: 4, finger: "LI" },
];
const AT = { row: 1, col: 3, finger: "LI" };
const TH: Key = { output: "th", ...AT };
const with_ = (...extra: unknown[]): unknown => ({ keys: [...KEYS, ...extra] });
const refusal = (p: unknown) => {
  const r = spark1.validate(p);
  return r.ok ? null : { error: r.error.error, path: r.error.path };
};

describe("[LDB-F87] a key that types two characters", () => {
  it("[LDB-F87] accepts `output` beside single t and h keys, on a layout with neither, on a thumb, and counts code points", () => {
    expect(refusal(with_(TH))).toBeNull();
    expect(refusal({ keys: [TH] })).toBeNull();
    expect(refusal(with_({ output: "th", row: 3, col: 4, finger: "LT" }, { ...AT, output: "ng" }))).toBeNull();
    expect(refusal(with_({ ...AT, output: "😀∞" }))).toBeNull(); // two code points, three UTF-16 units
  });

  it("[LDB-F87] stores as written: `ht` beside `th`, a doubled letter, one whitespace character of the two, a combo with the same output", () => {
    expect(refusal(with_(TH, { output: "ht", row: 0, col: 0, finger: "LP" }, { output: "ee", row: 0, col: 1, finger: "LR" }))).toBeNull();
    expect(refusal(with_({ ...AT, output: ". " }))).toBeNull();
    expect(refusal({ keys: [...KEYS, TH], combos: [{ keys: ["t", "h"], output: "th" }] })).toBeNull();
    // the old one-key layouts with a multi-character `char` still work, also beside the same `output`
    expect(refusal({ keys: [{ char: "th", row: 0, col: 0, finger: "LP" }, TH] })).toBeNull();
  });

  it("[LDB-F87] refuses both fields, a wrong length, whitespace only, a repeated output and a wrong type, each at the key's own path", () => {
    const at = (path: string) => ({ error: "invalid_payload", path });
    for (const char of ["t", "th", ""]) expect(refusal(with_({ ...TH, char })), char).toEqual(at("/keys/4/output"));
    for (const output of ["", "t", "the", "😀", "  ", " \t", 7, null, ["t", "h"]]) expect(refusal(with_({ ...AT, output })), JSON.stringify(output)).toEqual(at("/keys/4/output"));
    expect(refusal(with_(TH, { output: "th", row: 0, col: 0, finger: "LP" }))).toEqual(at("/keys/5/output"));
  });

  it("[LDB-F87] is no character of the layout: magic, combo keys and fingermap cannot name it, by its text or by a letter only it types", () => {
    const only = [{ char: "e", row: 1, col: 2, finger: "LM" }, TH];
    for (const key of ["th", "h"]) {
      expect(refusal({ keys: only, magic: { magic_keys: [{ key, default: { kind: "repeat" } }] } })?.error, key).toBe("invalid_payload");
      expect(refusal({ keys: only, combos: [{ keys: ["e", key], output: "x" }] }), key).toEqual({ error: "invalid_payload", path: "/combos/0/keys/1" });
      expect(spark1.edits.setFingermap({ keys: only }, { [key]: "LP" }), key).toMatchObject({ error: { error: "invalid_payload", path: "/keys" } });
    }
  });

  it("[LDB-F87] adds no magic rows and moves no flag: the same as with that position free", () => {
    const magic: Payload["magic"] = {
      magic_keys: [{ key: "*", default: { kind: "repeat" }, rules: [{ after: "th", emit: "e" }] }],
      adaptive_swaps: [{ trigger: "h", swap: ["t", "e"] }],
    };
    const p: Payload = { keys: [...KEYS, TH], magic };
    const free: Payload = { keys: [...KEYS, AT], magic };
    expect(spark1.validate(p)).toEqual({ ok: true });
    expect(spark1.compileMagic(p)).toEqual(spark1.compileMagic(free));
    expect(spark1.compileMagic(p)).toContainEqual({ inputs: "h*", output: "hh", type: "repeat" });
    const plain: Payload = { keys: [...KEYS, TH] };
    expect([spark1.hasMagic(plain), spark1.hasAlts(plain), spark1.hasCombos(plain)]).toEqual([false, false, false]);
  });

  it("[LDB-F87] edits and the thumb relabel carry the key through unchanged", () => {
    const p: Payload = { keys: [...KEYS, TH] };
    const out = spark1.edits.setFingermap(p, { t: "LR" }) as Payload;
    expect(out.keys.at(-1)).toEqual(TH);
    const low: Key = { output: "th", row: 3, col: 6, finger: "RI" };
    expect(relabelMagicThumbKeys([low])).toEqual({ keys: [low], relabeled: [] });
  });

  it("[LDB-F87] mana2/1 writes `skip` there, keeping position and finger, on the main grid and on a thumb; it equals the free position's form", () => {
    const thumb = { row: 3, col: 4, finger: "LT" };
    const last = { char: "x", row: 3, col: 5, finger: "LT" };
    const p: Payload = { keys: [...KEYS, TH, { output: "ng", ...thumb }, last] };
    const got = translate({ format: "spark/1", payload: p }, "mana2/1") as { payload: mana2.Payload };
    expect(mana2.validate(got.payload)).toEqual({ ok: true });
    expect(got.payload.layout.fingers[1]).toBe("t h e skip *");
    expect(got.payload.fingermap[1]!.split(" ")).toHaveLength(5);
    expect(got.payload.layout.thumbs).toEqual(["skip x", ""]);
    expect(got).toEqual(translate({ format: "spark/1", payload: { keys: [...KEYS, AT, thumb, last] } }, "mana2/1"));
  });
});

// [LDB-F79] a mirrored letter is a CONTEXT (API 1.43; saltorbit 2026-11-30: "under the hood, that looks like two magic rules really - e after left y and e
// after right y"; "you can't use a mirrored key in an adaptive swap, but it can be a context key for magic, chiral, adaptive swap"). validate() accepts a
// mirrored letter named as a rule's `after`, a magic or chiral key's `except` or a swap's trigger, and still refuses it as a magic key, a chiral key or a
// swap member; compileMagic() expands a key-keyed context to both copies and a repeat after a copy emits the letter.
// [LDB-F80] the shared table tests/formats/fixtures/mirrored-context-cases.json is a BYTE-IDENTICAL copy of aklgg's web/tests/fixtures/mirrored-context-cases.json
// (expected rows from an independent reference, aklgg handoff/chiral-flip/gen_mirror_context_cases.py; the site compile and the Rust engine read the
// original): every case's wire payload validates and compiles to exactly its `expected` rows.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import * as spark1 from "../../formats/spark/1/index.ts";
import type { Payload } from "../../formats/spark/1/index.ts";

interface Case { name: string; wire: Payload; expected: { inputs: unknown; output: unknown }[] }
const table = JSON.parse(readFileSync(path.join(import.meta.dirname, "fixtures", "mirrored-context-cases.json"), "utf8")) as { cases: Case[]; random: Case[] };
const canon = (rows: { inputs: unknown; output: unknown }[]): string[] => rows.map((r) => JSON.stringify({ inputs: r.inputs, output: r.output })).sort();
const err = (p: unknown) => { const r = spark1.validate(p); return r.ok ? null : r.error; };

const KEYS = [
  { char: "y", row: 0, col: 1, finger: "LP" }, { char: "l", row: 0, col: 2, finger: "LR" }, { char: "a", row: 1, col: 2, finger: "LR" },
  { char: "e", row: 1, col: 7, finger: "RM" }, { char: "o", row: 0, col: 8, finger: "RM" }, { char: "y", row: 0, col: 10, finger: "RP" },
  { char: "*", row: 2, col: 6, finger: "RI" }, { char: "#", row: 2, col: 4, finger: "LI" },
];
const Y = { key: "y", prefer: "opposite" };
const p = (magic: Record<string, unknown>) => ({ keys: KEYS, magic: { mirrored_keys: [Y], ...magic } });

describe("[LDB-F79] a mirrored letter as a context: validation", () => {
  it("[LDB-F79] accepts y as a rule's after (string and skip), a magic key's except, a chiral key's except, a swap trigger", () => {
    for (const magic of [
      { magic_keys: [{ key: "*", rules: [{ after: "y", emit: "e" }] }] },
      { magic_keys: [{ key: "*", rules: [{ after: ["y", null], emit: "e" }] }] },
      { magic_keys: [{ key: "*", default: { kind: "repeat" }, rules: [], except: ["y"] }] },
      { chiral_keys: [{ key: "#", same: { kind: "repeat" }, except: ["y"] }] },
      { adaptive_swaps: [{ trigger: "y", swap: ["a", "e"] }] },
    ]) expect(err(p(magic)), JSON.stringify(magic)).toBeNull();
  });
  it("[LDB-F79] still refuses y as a swap member (magic_needs_unique_key), as a magic key or a chiral key (mirrored_keys); a duplicate letter that is NOT mirrored is still refused as a context", () => {
    expect(err(p({ adaptive_swaps: [{ trigger: "a", swap: ["y", "e"] }] }))?.error).toBe("magic_needs_unique_key");
    expect(err(p({ adaptive_swaps: [{ trigger: "y", swap: ["a", "y"] }] }))?.error).toBe("magic_needs_unique_key");
    expect(err(p({ magic_keys: [{ key: "y", rules: [] }] }))?.message).toMatch(/both a magic key and a mirrored key/);
    expect(err(p({ chiral_keys: [{ key: "y", same: { kind: "repeat" } }] }))?.message).toMatch(/both a chiral key and a mirrored key/);
    const notMirrored = { keys: KEYS, magic: { magic_keys: [{ key: "*", rules: [{ after: "y", emit: "e" }] }] } };
    expect(err(notMirrored)?.error).toBe("magic_needs_unique_key");
  });
});

describe("[LDB-F79] [LDB-F80] a mirrored letter as a context: the compile", () => {
  it("[LDB-F80] the shared table: every wire payload validates and compiles to exactly the reference rows", () => {
    expect(table.cases.length).toBeGreaterThanOrEqual(15);
    expect(table.random.length).toBeGreaterThanOrEqual(200);
    for (const c of [...table.cases, ...table.random]) {
      expect(err(c.wire), c.name).toBeNull();
      expect(canon(spark1.compileMagic(c.wire)), c.name).toEqual(canon(c.expected));
    }
  });
  it("[LDB-F79] a repeat after either copy: y* -> yy (letter-keyed); a chiral repeat after a copy emits y; a swap triggered by y is one pair per copy", () => {
    const rows = (magic: Record<string, unknown>) => Object.fromEntries(spark1.compileMagic(p(magic) as Payload).filter((r) => typeof r.inputs === "string").map((r) => [r.inputs as string, r.output as string]));
    expect(rows({ magic_keys: [{ key: "*", default: { kind: "repeat" }, rules: [] }] })["y*"]).toBe("yy");
    const ch = rows({ chiral_keys: [{ key: "#", same: { kind: "repeat" }, opposite: { kind: "repeat" } }] });
    expect([ch["#"], ch["#"]]).toEqual(["y", "y"]);
    const sw = rows({ adaptive_swaps: [{ trigger: "y", swap: ["a", "e"] }] });
    expect([sw["a"], sw["e"], sw["a"], sw["e"], sw["ya"]]).toEqual(["e", "a", "e", "a", undefined]);
  });
});

describe("[LDB-F79] no double firing", () => {
  it("[LDB-F79] a swap triggered by y drops the letter-keyed rows of its members (a scaffold row, a rule after y on a member); other letter rows stay", () => {
    const pay = p({ magic_keys: [{ key: "*", default: { kind: "repeat" }, rules: [{ after: "y", emit: "e" }] }], adaptive_swaps: [{ trigger: "y", swap: ["*", "a"] }] }) as Payload;
    const rows = Object.fromEntries(spark1.compileMagic(pay).filter((r) => typeof r.inputs === "string").map((r) => [r.inputs as string, r.output as string]));
    expect(rows["y*"]).toBeUndefined(); // the swap decides what * types after either copy
    expect([rows["*"], rows["*"], rows["a"], rows["a"]]).toEqual(["a", "a", "e", "e"]);
    expect(rows["l*"]).toBe("ll"); // the scaffold elsewhere is untouched
  });
});

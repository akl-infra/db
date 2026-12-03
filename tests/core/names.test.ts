// [LDB-F83] [LDB-F84] docs/decisions/33-unicode-names.md: check_name accepts letters, marks and digits of any
// script, refuses invisible/format characters, whitespace and symbols; foldName is the one identity function
// and equals SQLite NOCASE on ASCII.
import { describe, expect, it } from "vitest";
import { checkName, foldName, normalizeName } from "../../src/core/names";

describe("[LDB-F83] checkName: any script", () => {
  it("[LDB-F83] Cyrillic in either case is accepted as typed", () => {
    expect(checkName("Гладкий")).toEqual({ ok: true });
    expect(checkName("гладкий")).toEqual({ ok: true });
    expect(checkName("日本語レイアウト")).toEqual({ ok: true });
    expect(checkName("עברית")).toEqual({ ok: true });
    expect(checkName("देवनागरी-१२")).toEqual({ ok: true }); // marks + digits of another script
  });

  it("[LDB-F83] a decomposed й (и + U+0306) is accepted: combining marks are allowed", () => {
    expect(checkName("гладй")).toEqual({ ok: true });
  });

  it("[LDB-F83] zero-width, bidi controls, any whitespace, emoji and symbols are refused", () => {
    for (const bad of ["ab​c", "ab‍c", "ab⁦c", "ab‮c", "ab﻿c", "ab­c", "ab c", "ab c", "ab　c", "ab\tc", "ab😀c", "ab$c", "ab.c"]) {
      const r = checkName(bad);
      expect(r.ok, JSON.stringify(bad)).toBe(false);
      if (!r.ok) expect(r.message).toMatch(/^names cannot contain `/);
    }
  });

  it("[LDB-F83] lengths count code points: 3 minimum, 64 maximum, one astral letter is one", () => {
    expect(checkName("ааа").ok).toBe(true);
    expect(checkName("аа")).toEqual({ ok: false, message: "names must be at least 3 characters long" });
    expect(checkName("а".repeat(64)).ok).toBe(true);
    expect(checkName("а".repeat(65))).toEqual({ ok: false, message: "names must be at most 64 characters long" });
    const astral = "\u{1D4D0}"; // MATHEMATICAL BOLD SCRIPT CAPITAL A, a letter outside the BMP
    expect(checkName(astral.repeat(3)).ok).toBe(true);
    expect(checkName(astral.repeat(64)).ok).toBe(true);
    expect(checkName(astral.repeat(65)).ok).toBe(false);
  });

  it("[LDB-F83] ASCII behaviour is unchanged", () => {
    expect(checkName("_abc")).toEqual({ ok: false, message: "names cannot start with an underscore" });
    expect(checkName("a.b;c")).toEqual({ ok: false, message: "names cannot contain `.`" });
    expect(checkName("a-b_c'd(e)f:g~h").ok).toBe(true);
    expect(checkName("01ARZ3NDEKTSV4RRFFQ69G5FAV")).toEqual({ ok: false, message: "names cannot look like a layout id" });
  });
});

describe("[LDB-F84] foldName", () => {
  it("[LDB-F84] for every ASCII char it equals SQLite NOCASE (A-Z fold, nothing else moves)", () => {
    for (let c = 0; c < 128; c++) {
      const ch = String.fromCharCode(c);
      const expected = c >= 65 && c <= 90 ? String.fromCharCode(c + 32) : ch;
      expect(foldName(ch)).toBe(expected);
    }
  });

  it("[LDB-F84] Cyrillic cases and composed/decomposed й are the same name; stored case is kept by normalizeName", () => {
    expect(foldName("Гладкий")).toBe(foldName("гладкий"));
    expect(foldName("Гладкий")).toBe(foldName("ГЛАДКИЙ"));
    expect(foldName("гладкй")).toBe(foldName("гладкй"));
    expect(normalizeName("Гладкий")).toBe("Гладкий");
    expect(normalizeName("Гладкий")).toBe("Гладкий"); // case kept
  });

  it("[LDB-F84] dump.ts's inline fold is this fold (it keeps type-only imports)", async () => {
    const { restoreSql } = await import("../../src/store/d1/dump");
    const name = "Гладкий";
    const records = [{ id: "X", name, owner: "o", n: 1, layout_rev: 1, created_at: "t", modified_at: "t", deleted: 0, like_count: 0 }];
    // every other table (and scalar) reads as empty
    const dump = new Proxy({ records } as Record<string, unknown>, { get: (t, k) => (k in t ? t[k as string] : []) });
    const stmts = restoreSql(dump as never);
    const ins = stmts.find((s) => s.startsWith("INSERT INTO layouts"))!;
    expect(ins).toContain(`'${foldName(name)}'`);
  });
});

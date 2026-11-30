// [SITE-50] list Modified column and "Recently modified" sort share one rule.
import { describe, expect, it } from "vitest";
import { byListModifiedDesc, listModifiedAt, listModifiedDate } from "../../src/lib/modified.ts";
import { readFileSync } from "node:fs";

const r = (author_modified_at: string | null | undefined, modified_at: string) => ({ author_modified_at, modified_at });

describe("[SITE-50] list modified date", () => {
  it("uses author_modified_at, falling back to modified_at when null or absent", () => {
    expect(listModifiedAt(r("2023-01-02T00:00:00Z", "2026-05-05T00:00:00Z"))).toBe("2023-01-02T00:00:00Z");
    expect(listModifiedAt(r(null, "2026-05-05T00:00:00Z"))).toBe("2026-05-05T00:00:00Z");
    expect(listModifiedAt(r(undefined, "2026-05-05T00:00:00Z"))).toBe("2026-05-05T00:00:00Z");
    expect(listModifiedDate(r("2023-01-02T09:00:00Z", "2026-05-05T00:00:00Z"))).toBe("2023-01-02");
  });

  it("the sort follows the same date, newest first", () => {
    const a = { name: "a", ...r("2023-01-01T00:00:00Z", "2026-09-01T00:00:00Z") }; // old author date, new record date
    const b = { name: "b", ...r(null, "2025-01-01T00:00:00Z") };
    const c = { name: "c", ...r("2024-06-01T00:00:00Z", "2024-06-02T00:00:00Z") };
    expect([a, b, c].sort(byListModifiedDesc).map((x) => x.name)).toEqual(["b", "c", "a"]);
  });

  it("Home and Author read the date only through the helper", () => {
    for (const f of ["Home", "Author"]) {
      const src = readFileSync(new URL(`../../src/pages/${f}.tsx`, import.meta.url), "utf8");
      expect(src).toContain("listModifiedDate(row)");
      expect(src).not.toMatch(/row\.modified_at/);
    }
    const home = readFileSync(new URL("../../src/pages/Home.tsx", import.meta.url), "utf8");
    expect(home).toContain("sorted.sort(byListModifiedDesc)");
  });
});

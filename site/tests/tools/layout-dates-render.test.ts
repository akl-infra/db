// [SITE-49] the layout page's two modified dates, author first, then record.
import { describe, expect, it } from "vitest";
import { renderToString } from "@solidjs/web";
import { copy } from "../../src/copy.ts";
import LayoutDates from "../../src/ui/LayoutDates.tsx";

const AUTHOR = "2026-11-20T10:00:00.000Z";
const RECORD = "2026-11-28T12:30:00.000Z";

describe("[SITE-49] layout page dates", () => {
  it("renders both rows, author date first", () => {
    const html = renderToString(() => LayoutDates({ record: { author_modified_at: AUTHOR, modified_at: RECORD } }));
    expect(html).toContain(copy.layout.authorModified);
    expect(html).toContain(copy.layout.recordModified);
    expect(html).toContain(AUTHOR);
    expect(html).toContain(RECORD);
    expect(html.indexOf(AUTHOR)).toBeLessThan(html.indexOf(RECORD));
    expect(html.indexOf(copy.layout.authorModified)).toBeLessThan(html.indexOf(copy.layout.recordModified));
  });

  it("a null or absent author date shows a muted dash", () => {
    for (const author_modified_at of [null, undefined]) {
      const html = renderToString(() => LayoutDates({ record: { author_modified_at, modified_at: RECORD } }));
      expect(html).toContain('<span class="akl-muted">—</span>');
      expect(html).toContain(RECORD);
      expect(html).not.toContain("null");
    }
  });
});

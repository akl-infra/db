import type { LayoutRecord } from "./types.ts";

// The one rule for "when was this layout last modified" on the Home and Author
// lists, and for the Home "Recently modified" sort: the last AUTHOR change
// (`author_modified_at`, API 1.42), falling back to the record's `modified_at`
// while it is null. The column and the sort both read this, so they agree.
export function listModifiedAt(r: Pick<LayoutRecord, "author_modified_at" | "modified_at">): string {
  return r.author_modified_at || r.modified_at;
}

/** The list column's cell text: the date part of `listModifiedAt`. */
export function listModifiedDate(r: Pick<LayoutRecord, "author_modified_at" | "modified_at">): string {
  return listModifiedAt(r).slice(0, 10);
}

/** Newest first by `listModifiedAt` (ISO timestamps compare as strings). */
export function byListModifiedDesc(
  x: Pick<LayoutRecord, "author_modified_at" | "modified_at">,
  y: Pick<LayoutRecord, "author_modified_at" | "modified_at">,
): number {
  return listModifiedAt(y).localeCompare(listModifiedAt(x));
}

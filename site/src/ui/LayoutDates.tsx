import type { Component } from "solid-js";
import { Show } from "solid-js";
import { copy } from "../copy.ts";
import type { LayoutRecord } from "../lib/types.ts";

// The layout page's two modified dates, as <dt>/<dd> pairs for its meta list:
// the author date (a person's last change to the layout itself; null until a
// person's write sets it, API 1.42) first, then the record date. Timestamps
// are shown raw, like Created.
const LayoutDates: Component<{ record: Pick<LayoutRecord, "author_modified_at" | "modified_at"> }> = (props) => (
  <>
    <dt>{copy.layout.authorModified}</dt>
    <dd>
      <Show when={props.record.author_modified_at} fallback={<span class="akl-muted">—</span>}>
        {(at) => at()}
      </Show>
    </dd>
    <dt>{copy.layout.recordModified}</dt>
    <dd>{props.record.modified_at}</dd>
  </>
);

export default LayoutDates;

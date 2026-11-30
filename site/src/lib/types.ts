// Minimal hand-written wire types for akldb's public API (db/docs/
// adoption.md, db/formats/spark/1/schema.json). Deliberately NOT imported
// from db/src/** or db/formats/** (SITE-9, design/akldb-site/01-plan.md S9)
// -- the site is a client, it reads the schema/docs to learn the shape and
// writes its own types, same as any outside adopter would.

export type Finger = "LP" | "LR" | "LM" | "LI" | "RI" | "RM" | "RR" | "RP" | "LT" | "RT" | "TB";

export interface SparkPosition {
  row: number;
  col: number;
  finger: Finger;
}

export interface SparkMagicKeyRule {
  after: string;
  emit: string; // what the key emits after `after` (design/layout-db/27-magic-emit.md)
}

export interface SparkMagicKey {
  key: string;
  default?: string;
  rules?: SparkMagicKeyRule[];
  except?: string[];
}

export interface SparkPayload {
  keys: Record<string, SparkPosition>;
  free?: SparkPosition[];
  magic?: {
    notes?: string;
    updated?: string;
    magic_keys?: SparkMagicKey[];
    chiral_keys?: unknown[];
    adaptive_swaps?: unknown[];
    rules?: unknown[];
  };
}

export interface FormatSource {
  client: string;
  version: string | null;
}

export interface LayoutFormatMeta {
  rev: number;
  created_at: string;
  modified_at: string;
  has_magic: boolean;
  source: FormatSource;
}

export interface LayoutRecord {
  id: string;
  name: string;
  owner: string;
  layout_rev: number;
  created_at: string;
  modified_at: string;
  // Last time a person changed the layout itself (API 1.42); null until a
  // person's write or an admin dates correction sets it.
  author_modified_at?: string | null;
  deleted: boolean;
  like_count: number;
  link?: string | null;
  upstream: { source: string; id: string; state: "following" | "forked" } | null;
  formats: Record<string, LayoutFormatMeta>;
  format?: string;
  derived_from?: string;
  payload?: SparkPayload;
  likes?: string[];
}

export interface LayoutListResponse {
  // The live endpoint answers a bare array for `?full=1` and a
  // `{items,next}`-shaped page otherwise -- both are read defensively in
  // api.ts (readLayoutList) rather than assumed here.
  items?: LayoutRecord[];
  next?: string | null;
}

export interface HistoryEvent {
  seq: number;
  format: string | null;
  rev: number | null;
  at: string;
  actor: string;
  via: string;
  kind: string;
  admin: boolean;
  detail?: unknown;
  source: FormatSource;
}

export interface ChangeEvent extends HistoryEvent {
  layout_id: string;
  name?: string;
  owner?: string;
  before?: unknown;
  after?: unknown;
}

export interface ChangesPage {
  next: number;
  items: ChangeEvent[];
}

export interface Author {
  user_id: string;
  name: string;
  name_source?: string;
}

export interface MeUser {
  user_id: string;
  name: string;
  via: string;
  admin: boolean;
  banned?: boolean;
}

export interface MeResponse {
  user: MeUser | null;
  signin: boolean;
}

export interface ApiErrorBody {
  error: string;
  message?: string;
  [k: string]: unknown;
}

// ── Moderation (L5, db/docs/adoption.md §10) ─────────────────────────────

export interface BanRow {
  user_id: string;
  name: string | null; // joined from authors, not stored
  by: string;
  at: string;
  reason: string | null;
}

export type LinkSubmissionStatus = "pending" | "approved" | "rejected" | "superseded";

export interface LinkSubmission {
  id: string;
  layout_id: string;
  url: string;
  submitted_by: string;
  submitted_at: string;
  status: LinkSubmissionStatus;
  decided_by: string | null;
  decided_at: string | null;
  reason: string | null;
}

/** `GET /v1/admin/link-queue`'s row: the submission plus the names it joins. */
export interface LinkQueueRow extends LinkSubmission {
  layout_name: string;
  submitter_name: string | null;
}

/** Private moderation history returned by the admin queue history endpoints. */
export interface ModerationHistoryEntry {
  action: "approved" | "rejected" | "reopened";
  actor: string;
  at: string;
  reason: string | null;
  review_version: number;
}

/** A WPM (typing-speed) submission, `POST /v1/wpm` / `POST /v1/admin/wpm`'s
 * `submission` (db/docs/decisions/28-wpm-records.md). `user_id` is whose
 * speed it is; `submitted_by` is the actor (the admin, for an on-behalf
 * entry). Same four statuses as a link submission. */
export interface WpmSubmission {
  id: string;
  layout_id: string;
  user_id: string;
  wpm: number;
  proof: string;
  submitted_by: string;
  via: string;
  submitted_at: string;
  status: LinkSubmissionStatus;
  decided_by: string | null;
  decided_at: string | null;
  reason: string | null;
}

/** `GET /v1/admin/wpm-queue`'s row: the submission plus the names it joins. */
export interface WpmQueueRow extends WpmSubmission {
  review_version: number;
  layout_name: string;
  user_name: string | null;
}

/** A layout comment submission, `PUT /v1/layouts/:ref/comment`'s
 * `submission` (db/docs/decisions/29-layout-comments.md). `body` is null once
 * the text has been erased (a delete, a removal, a replacement). */
export interface CommentSubmission {
  id: string;
  layout_id: string;
  user_id: string;
  body: string | null;
  via: string;
  submitted_at: string;
  status: LinkSubmissionStatus | "replaced" | "deleted" | "removed";
  decided_by: string | null;
  decided_at: string | null;
  reason: string | null;
}

/** `GET /v1/admin/comment-queue`'s row: the submission plus the names it
 * joins and `live_body`, the user's current approved text on that layout
 * (null for a first comment) so an edit can be shown as a diff. */
export interface CommentQueueRow extends CommentSubmission {
  review_version: number;
  layout_name: string;
  user_name: string | null;
  live_body: string | null;
}

/** `GET /v1/layouts/:ref/comments`: one approved comment per user. */
export interface PublicComment {
  id: string;
  user_id: string;
  name: string | null;
  body: string;
  approved_at: string;
  edited: boolean;
  /** How many users liked it; the API orders the list by this. */
  likes: number;
  /** The commenter is the layout's owner (the API lists that comment first). */
  is_author: boolean;
}

export interface AdminRow {
  user_id: string;
  added_by: string | null;
  added_at: string;
  note: string | null;
}

// ── Trusted-client moderation (LDB-A10..A14, `db/INVARIANTS.md`) ─────────

export type ClientStatus = "active" | "revoked" | "suspended";

/** `GET /v1/admin/clients`'s row shape exactly (`db/src/core/clients.ts`'s
 * `ClientRow` -- `listClients`'s own SELECT). Deliberately does NOT carry
 * `suspended_at`/`reason`: those live only in `import_state`, keyed per
 * client, and never appear on this route -- only on the public
 * `GET /v1/meta`'s `health.clients.suspended` (`SuspendedClientInfo`,
 * below). LDB-A14: the destructive-write BUDGET/THRESHOLD that triggers an
 * automatic suspension is never part of either shape, and this type must
 * never grow a field for it. */
export interface ClientRow {
  id: string;
  name: string;
  pubkey: string;
  owner_user_id: string;
  caps: string;
  discord_app_id: string | null;
  status: ClientStatus;
  created_at: string;
  revoked_at: string | null;
}

/** One entry of `GET /v1/meta`'s `health.clients.suspended` (LDB-A12) --
 * the only place `at`/`reason` for a suspension are public at all. */
export interface SuspendedClientInfo {
  id: string;
  name: string;
  at: string | null;
  reason: string | null;
}

/** The shared response shape of suspend/reactivate (`ClientStatusResult`,
 * `db/src/core/clients.ts`). */
export interface ClientStatusResult {
  id: string;
  status: ClientStatus;
  suspended_at: string | null;
  reason: string | null;
}

/** `DELETE /v1/admin/clients/:id`'s response shape (revoke -- terminal). */
export interface ClientRevokeResult {
  id: string;
  status: "revoked";
  revoked_at: string;
}

/** Any of these responses MAY carry a `seq` for the event they just
 * appended -- none observed in the live routes do today (every admin/owner
 * route's response is a row/record shape, not the raw event), but the
 * plan asks the UI to show one when present, so every action result is
 * read through this rather than assumed absent. */
export interface MaybeSeq {
  seq?: number;
}

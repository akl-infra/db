import typeggList200 from "./typegg/list-200.json" with { type: "json" };
import typeggFile400 from "./typegg/file-400-bad_request.json" with { type: "json" };
import typeggFile404 from "./typegg/file-404.json" with { type: "json" };
import typeggUploads401 from "./typegg/uploads-401-unauthorized.json" with { type: "json" };
import typeggUploads403 from "./typegg/uploads-403-missing_cap.json" with { type: "json" };
import typeggDonations401 from "./typegg/donations-401-unauthorized.json" with { type: "json" };
import typeggDonations403 from "./typegg/donations-403-missing_cap.json" with { type: "json" };
import typeggWithdraw401 from "./typegg/withdraw-401-unauthorized.json" with { type: "json" };
import typeggWithdraw403 from "./typegg/withdraw-403-missing_cap.json" with { type: "json" };
import wpmDiscordMessage401 from "./wpm/discord-message-401.json" with { type: "json" };
import wpmDiscordMessage404 from "./wpm/discord-message-404.json" with { type: "json" };
import wpmSubmission401 from "./wpm/submission-401.json" with { type: "json" };
import wpmSubmission404 from "./wpm/submission-404.json" with { type: "json" };
import commentreopen401 from "./admin-comment-queue/reopen-401-unauthorized.json" with { type: "json" };
import commentreopen403 from "./admin-comment-queue/reopen-403-not_admin.json" with { type: "json" };
import commentreopen404 from "./admin-comment-queue/reopen-404-not_found.json" with { type: "json" };
import commenthistory401 from "./admin-comment-queue/history-401-unauthorized.json" with { type: "json" };
import commenthistory403 from "./admin-comment-queue/history-403-not_admin.json" with { type: "json" };
import commenthistory404 from "./admin-comment-queue/history-404-not_found.json" with { type: "json" };
import wpmreopen401 from "./admin-wpm-queue/reopen-401-unauthorized.json" with { type: "json" };
import wpmreopen403 from "./admin-wpm-queue/reopen-403-not_admin.json" with { type: "json" };
import wpmreopen404 from "./admin-wpm-queue/reopen-404-not_found.json" with { type: "json" };
import wpmhistory401 from "./admin-wpm-queue/history-401-unauthorized.json" with { type: "json" };
import wpmhistory403 from "./admin-wpm-queue/history-403-not_admin.json" with { type: "json" };
import wpmhistory404 from "./admin-wpm-queue/history-404-not_found.json" with { type: "json" };
// The conformance case manifest (07 §6 S6): every `tests/conformance/
// <route>/<case>.json` fixture, statically imported. NOT read via `fs` at
// runtime -- `node:fs` inside a workers-project test file sees that test
// file's own module graph, not the host filesystem (tests/import/
// fake-upstream.ts's comment explains why; the same constraint applies
// here), so the case set is a hand-maintained list of imports rather than
// a directory glob. `tests/api/conformance.test.ts` cross-checks this list
// against the live route table (`app.routes`) and the error vocabulary
// (`core/errors.ts`) so an uncovered route or status still fails loudly.
import metaOk from "./meta/200.json" with { type: "json" };
import me401 from "./me/401.json" with { type: "json" };
import meta304 from "./meta/304.json" with { type: "json" };

import layoutsListOk from "./layouts-list/200.json" with { type: "json" };
import layoutsListBadLimit from "./layouts-list/400-bad_request.json" with { type: "json" };
import layoutsListBadFormat from "./layouts-list/400-unknown_format.json" with { type: "json" };
import layoutsList304 from "./layouts-list/304.json" with { type: "json" };

import layoutsDetailOk from "./layouts-detail/200.json" with { type: "json" };
import layoutsDetail400Cmini from "./layouts-detail/400-cmini.json" with { type: "json" };
import layoutsDetail404 from "./layouts-detail/404.json" with { type: "json" };
import layoutsDetailBadFormat from "./layouts-detail/400-unknown_format.json" with { type: "json" };

import layoutsLikesOk from "./layouts-likes/200.json" with { type: "json" };
import layoutsLikes404 from "./layouts-likes/404.json" with { type: "json" };

import layoutsHistoryOk from "./layouts-history/200.json" with { type: "json" };
import layoutsHistory404 from "./layouts-history/404.json" with { type: "json" };

import layoutsRevOk from "./layouts-rev/200.json" with { type: "json" };
import layoutsRev404 from "./layouts-rev/404.json" with { type: "json" };
import layoutsRevBadN from "./layouts-rev/400-bad_request.json" with { type: "json" };
import layoutsRevBadFormat from "./layouts-rev/400-unknown_format.json" with { type: "json" };

import authorsListOk from "./authors-list/200.json" with { type: "json" };
import authorsList304 from "./authors-list/304.json" with { type: "json" };
import authorsList400 from "./authors-list/400.json" with { type: "json" };
import authorsDetailOk from "./authors-detail/200.json" with { type: "json" };
import authorsDetail404 from "./authors-detail/404.json" with { type: "json" };

import formatsListOk from "./formats-list/200.json" with { type: "json" };
import formatsSchemaOk from "./formats-schema/200.json" with { type: "json" };
import formatsSchema404 from "./formats-schema/404.json" with { type: "json" };

import changesOk from "./changes/200.json" with { type: "json" };
import changes304 from "./changes/304.json" with { type: "json" };
import changesBadSince from "./changes/400-bad_request-since.json" with { type: "json" };
import changesBadKinds from "./changes/400-bad_request-kinds.json" with { type: "json" };

// X3 (12 §3 X3, §6.6): `layout=`/`actor=` on `/v1/changes`, and the
// changelog page (12 §4's own new route).
import changesOkLayout from "./changes/200-layout.json" with { type: "json" };
import changesOkActor from "./changes/200-actor.json" with { type: "json" };
import changes404 from "./changes/404.json" with { type: "json" };
import changelogOk from "./changelog/200.json" with { type: "json" };
import changelog304 from "./changelog/304.json" with { type: "json" };
import changelogBadRequest from "./changelog/400-bad_request.json" with { type: "json" };
import changelog404 from "./changelog/404.json" with { type: "json" };

import dump404 from "./dump/404.json" with { type: "json" };
import dumpLatest404 from "./dump-latest/404.json" with { type: "json" };
import dumpKey404 from "./dump-key/404.json" with { type: "json" };
import dumpMonthly404 from "./dump-monthly/404.json" with { type: "json" };

// 09 §3 T2's write verbs. Not yet cross-checked by the REQUIRED enumeration
// below (that rebuild -- a (method, status) sweep over every verb, T3-T5's
// admin/PATCH/like routes included -- is T6's), but these ARE exercised by
// the "conformance fixtures" describe loop like any other case.
import layoutsWritePostOk from "./layouts-write/post-201.json" with { type: "json" };
import layoutsWritePostInvalidName from "./layouts-write/post-400-invalid_name.json" with { type: "json" };
import layoutsWritePostNameTaken from "./layouts-write/post-409-name_taken.json" with { type: "json" };
import layoutsWritePutOk from "./layouts-write/put-200.json" with { type: "json" };
import layoutsWritePutStale from "./layouts-write/put-409-stale.json" with { type: "json" };
import layoutsWriteDeleteOk from "./layouts-write/delete-200.json" with { type: "json" };
import layoutsWriteRestoreOk from "./layouts-write/restore-200.json" with { type: "json" };
import layoutsWriteRestoreNotDeleted from "./layouts-write/restore-400-not_deleted.json" with { type: "json" };
import layoutsWriteTransferOk from "./layouts-write/transfer-200.json" with { type: "json" };
// T4's PATCH cases (09 §3 T4, §4): a 2xx and a `bad_request` -- following
// the same "not yet cross-checked by REQUIRED, but exercised by the
// conformance loop like any other case" note above (T6's sweep is what
// adds PATCH to REQUIRED). `unsupported_for_format` had a case here too
// (a hint-less colstag board on a cmini/1 record) until 20-spark.md S2:
// `patchLayout` now runs every record through `storedAsSpark` first, so
// `edits` is always spark's own (fingermap/magic uniformly
// supported) -- the refusal is genuinely unreachable with today's one
// stored format, and REQUIRED's own PATCH row drops the code with it
// (tests/api/conformance.test.ts).
import layoutsWritePatchOk from "./layouts-write/patch-200.json" with { type: "json" };
import layoutsWritePatchBadRequest from "./layouts-write/patch-400-bad_request.json" with { type: "json" };

// 09 §3 T3's admin routes. Only `GET /v1/admin/admins` is REQUIRED-enumerated
// below (the enumeration stays GET-only until T6's sweep, 09 §4) -- these
// three cases are what satisfies that requirement.
import adminAdminsOk from "./admin-admins/200.json" with { type: "json" };
import adminAdminsForbidden from "./admin-admins/403.json" with { type: "json" };
import adminAdminsUnauthorized from "./admin-admins/401.json" with { type: "json" };

// 10 C1: the client-lane admin routes -- same GET-only pattern as
// admin-admins above (T6's sweep hasn't reached these yet -- a future PR
// adds their own A-group + write-verb rows to T6_CASES). `me/200-signed`
// proves the `signed` step works end to end over a real live route.
import adminClientsOk from "./admin-clients/200.json" with { type: "json" };
import adminClientsForbidden from "./admin-clients/403.json" with { type: "json" };
import adminClientsUnauthorized from "./admin-clients/401.json" with { type: "json" };
import me200Signed from "./me/200-signed.json" with { type: "json" };
import adminClientsPost201 from "./admin-clients/post-201.json" with { type: "json" };
import adminClientsPost400BadRequest from "./admin-clients/post-400-bad_request.json" with { type: "json" };
import adminClientsPost401TokenInvalid from "./admin-clients/post-401-token_invalid.json" with { type: "json" };
import adminClientsPost401Unauthorized from "./admin-clients/post-401-unauthorized.json" with { type: "json" };
import adminClientsPost403NotAdmin from "./admin-clients/post-403-not_admin.json" with { type: "json" };
import adminClientsPost429 from "./admin-clients/post-429.json" with { type: "json" };
import adminClientsPost503IdentityUnavailable from "./admin-clients/post-503-identity_unavailable.json" with { type: "json" };
import adminClientsDelete200 from "./admin-clients/delete-200.json" with { type: "json" };
import adminClientsDelete401TokenInvalid from "./admin-clients/delete-401-token_invalid.json" with { type: "json" };
import adminClientsDelete401Unauthorized from "./admin-clients/delete-401-unauthorized.json" with { type: "json" };
import adminClientsDelete403NotAdmin from "./admin-clients/delete-403-not_admin.json" with { type: "json" };
import adminClientsDelete404 from "./admin-clients/delete-404.json" with { type: "json" };
import adminClientsDelete429 from "./admin-clients/delete-429.json" with { type: "json" };
import adminClientsDelete503IdentityUnavailable from "./admin-clients/delete-503-identity_unavailable.json" with { type: "json" };
// [LDB-A11] [LDB-A13] rogue-trusted-client hardening (2026-09-13):
// suspend/reactivate/revert.
import adminClientsSuspend200 from "./admin-clients/suspend-200.json" with { type: "json" };
import adminClientsSuspend401Unauthorized from "./admin-clients/suspend-401-unauthorized.json" with { type: "json" };
import adminClientsSuspend403NotAdmin from "./admin-clients/suspend-403-not_admin.json" with { type: "json" };
import adminClientsSuspend404 from "./admin-clients/suspend-404.json" with { type: "json" };
import adminClientsSuspend409ClientAlreadyRevoked from "./admin-clients/suspend-409-client_already_revoked.json" with { type: "json" };
import adminClientsReactivate200 from "./admin-clients/reactivate-200.json" with { type: "json" };
import adminClientsReactivate401Unauthorized from "./admin-clients/reactivate-401-unauthorized.json" with { type: "json" };
import adminClientsReactivate403NotAdmin from "./admin-clients/reactivate-403-not_admin.json" with { type: "json" };
import adminClientsReactivate404 from "./admin-clients/reactivate-404.json" with { type: "json" };
import adminClientsReactivate409ClientAlreadyRevoked from "./admin-clients/reactivate-409-client_already_revoked.json" with { type: "json" };
import adminClientsRevert200 from "./admin-clients/revert-200.json" with { type: "json" };
import adminClientsRevert400BadRequest from "./admin-clients/revert-400-bad_request.json" with { type: "json" };
import adminClientsRevert401Unauthorized from "./admin-clients/revert-401-unauthorized.json" with { type: "json" };
import adminClientsRevert403NotAdmin from "./admin-clients/revert-403-not_admin.json" with { type: "json" };
import adminClientsRevert404 from "./admin-clients/revert-404.json" with { type: "json" };
import adminClientsGet401TokenInvalid from "./admin-clients/get-401-token_invalid.json" with { type: "json" };
import adminClientsGet503IdentityUnavailable from "./admin-clients/get-503-identity_unavailable.json" with { type: "json" };

// T5's likes and write rate limit.
import layoutsLikePutOk from "./layouts-like/put-200.json" with { type: "json" };
import layoutsLikeDeleteOk from "./layouts-like/delete-200.json" with { type: "json" };
import layoutsLikeQwerty from "./layouts-like/put-400-qwerty.json" with { type: "json" };
import ratelimit429 from "./ratelimit/429.json" with { type: "json" };

// T6 (09 §3 T6, §4): the full (method, route, status[, code]) sweep. Every
// route the phase-2 error vocabulary reaches (09 §2.1) gets its own
// A-group (401 unauthorized / 401 token_invalid / 503 identity_unavailable)
// and, for every write route, its own 429 -- plus each route's own
// bad_request/invalid_payload/unknown_format/not_owner/not_found/stale/
// name_taken/last_admins rows per 09 §4. `T6_CASES` (below `kase()`) is
// spread into `CASES` after the T2-T5 cases above, so none of THEIR
// pinned literals (`put-409-stale`'s `last_write.seq`, e.g.) shift.
import me200 from "./me/200.json" with { type: "json" };
import me401TokenInvalid from "./me/401-token_invalid.json" with { type: "json" };
import me503IdentityUnavailable from "./me/503-identity_unavailable.json" with { type: "json" };
import layoutsWriteDelete400BadRequest from "./layouts-write/delete-400-bad_request.json" with { type: "json" };
import layoutsWriteDelete401TokenInvalid from "./layouts-write/delete-401-token_invalid.json" with { type: "json" };
import layoutsWriteDelete401Unauthorized from "./layouts-write/delete-401-unauthorized.json" with { type: "json" };
import layoutsWriteDelete403NotOwner from "./layouts-write/delete-403-not_owner.json" with { type: "json" };
import layoutsWriteDelete404 from "./layouts-write/delete-404.json" with { type: "json" };
import layoutsWriteDelete409Stale from "./layouts-write/delete-409-stale.json" with { type: "json" };
// [LDB-P2] saltorbit's rule (2026-09-09): no If-Match at all on an existing
// record -> 400 if_match_required, refused before any read or mutation.
import layoutsWriteDelete400IfMatchRequired from "./layouts-write/delete-400-if_match_required.json" with { type: "json" };
import layoutsWriteDelete429 from "./layouts-write/delete-429.json" with { type: "json" };
import layoutsWriteDelete503IdentityUnavailable from "./layouts-write/delete-503-identity_unavailable.json" with { type: "json" };
import layoutsWritePatch200Renamed from "./layouts-write/patch-200-renamed.json" with { type: "json" };
import layoutsWritePatch200Updated from "./layouts-write/patch-200-updated.json" with { type: "json" };
import layoutsWritePatch400InvalidName from "./layouts-write/patch-400-invalid_name.json" with { type: "json" };
import layoutsWritePatch400InvalidPayload from "./layouts-write/patch-400-invalid_payload.json" with { type: "json" };
import layoutsWritePatch401TokenInvalid from "./layouts-write/patch-401-token_invalid.json" with { type: "json" };
import layoutsWritePatch401Unauthorized from "./layouts-write/patch-401-unauthorized.json" with { type: "json" };
import layoutsWritePatch403NotOwner from "./layouts-write/patch-403-not_owner.json" with { type: "json" };
import layoutsWritePatch404 from "./layouts-write/patch-404.json" with { type: "json" };
import layoutsWritePatch409NameTaken from "./layouts-write/patch-409-name_taken.json" with { type: "json" };
import layoutsWritePatch409Stale from "./layouts-write/patch-409-stale.json" with { type: "json" };
import layoutsWritePatch400IfMatchRequired from "./layouts-write/patch-400-if_match_required.json" with { type: "json" };
import layoutsWritePatch429 from "./layouts-write/patch-429.json" with { type: "json" };
import layoutsWritePatch503IdentityUnavailable from "./layouts-write/patch-503-identity_unavailable.json" with { type: "json" };
import layoutsWritePost400BadRequest from "./layouts-write/post-400-bad_request.json" with { type: "json" };
import layoutsWritePost400InvalidPayload from "./layouts-write/post-400-invalid_payload.json" with { type: "json" };
import layoutsWritePost400UnknownFormat from "./layouts-write/post-400-unknown_format.json" with { type: "json" };
import layoutsWritePost401TokenInvalid from "./layouts-write/post-401-token_invalid.json" with { type: "json" };
import layoutsWritePost401Unauthorized from "./layouts-write/post-401-unauthorized.json" with { type: "json" };
import layoutsWritePost503IdentityUnavailable from "./layouts-write/post-503-identity_unavailable.json" with { type: "json" };
import layoutsWritePut400BadRequest from "./layouts-write/put-400-bad_request.json" with { type: "json" };
import layoutsWritePut400InvalidPayload from "./layouts-write/put-400-invalid_payload.json" with { type: "json" };
import layoutsWritePut400UnknownFormat from "./layouts-write/put-400-unknown_format.json" with { type: "json" };
import layoutsWritePut401TokenInvalid from "./layouts-write/put-401-token_invalid.json" with { type: "json" };
import layoutsWritePut401Unauthorized from "./layouts-write/put-401-unauthorized.json" with { type: "json" };
import layoutsWritePut403NotOwner from "./layouts-write/put-403-not_owner.json" with { type: "json" };
import layoutsWritePut404 from "./layouts-write/put-404.json" with { type: "json" };
import layoutsWritePut400IfMatchRequired from "./layouts-write/put-400-if_match_required.json" with { type: "json" };
import layoutsWritePut429 from "./layouts-write/put-429.json" with { type: "json" };
import layoutsWritePut503IdentityUnavailable from "./layouts-write/put-503-identity_unavailable.json" with { type: "json" };
import layoutsWriteRestore401TokenInvalid from "./layouts-write/restore-401-token_invalid.json" with { type: "json" };
import layoutsWriteRestore401Unauthorized from "./layouts-write/restore-401-unauthorized.json" with { type: "json" };
import layoutsWriteRestore403NotOwner from "./layouts-write/restore-403-not_owner.json" with { type: "json" };
import layoutsWriteRestore404 from "./layouts-write/restore-404.json" with { type: "json" };
import layoutsWriteRestore409NameTaken from "./layouts-write/restore-409-name_taken.json" with { type: "json" };
import layoutsWriteRestore429 from "./layouts-write/restore-429.json" with { type: "json" };
import layoutsWriteRestore503IdentityUnavailable from "./layouts-write/restore-503-identity_unavailable.json" with { type: "json" };
import layoutsWriteTransfer400BadRequest from "./layouts-write/transfer-400-bad_request.json" with { type: "json" };
import layoutsWriteTransfer401TokenInvalid from "./layouts-write/transfer-401-token_invalid.json" with { type: "json" };
import layoutsWriteTransfer401Unauthorized from "./layouts-write/transfer-401-unauthorized.json" with { type: "json" };
import layoutsWriteTransfer403NotOwner from "./layouts-write/transfer-403-not_owner.json" with { type: "json" };
import layoutsWriteTransfer404 from "./layouts-write/transfer-404.json" with { type: "json" };
import layoutsWriteTransfer400IfMatchRequired from "./layouts-write/transfer-400-if_match_required.json" with { type: "json" };
import layoutsWriteTransfer429 from "./layouts-write/transfer-429.json" with { type: "json" };
import layoutsWriteTransfer503IdentityUnavailable from "./layouts-write/transfer-503-identity_unavailable.json" with { type: "json" };
import layoutsLikeDelete400Qwerty from "./layouts-like/delete-400-qwerty.json" with { type: "json" };
import layoutsLikeDelete401TokenInvalid from "./layouts-like/delete-401-token_invalid.json" with { type: "json" };
import layoutsLikeDelete401Unauthorized from "./layouts-like/delete-401-unauthorized.json" with { type: "json" };
import layoutsLikeDelete404 from "./layouts-like/delete-404.json" with { type: "json" };
import layoutsLikeDelete429 from "./layouts-like/delete-429.json" with { type: "json" };
import layoutsLikeDelete503IdentityUnavailable from "./layouts-like/delete-503-identity_unavailable.json" with { type: "json" };
import layoutsLikePut401TokenInvalid from "./layouts-like/put-401-token_invalid.json" with { type: "json" };
import layoutsLikePut401Unauthorized from "./layouts-like/put-401-unauthorized.json" with { type: "json" };
import layoutsLikePut404 from "./layouts-like/put-404.json" with { type: "json" };
import layoutsLikePut429 from "./layouts-like/put-429.json" with { type: "json" };
import layoutsLikePut503IdentityUnavailable from "./layouts-like/put-503-identity_unavailable.json" with { type: "json" };
import adminAdminsDelete401TokenInvalid from "./admin-admins/delete-401-token_invalid.json" with { type: "json" };
import adminAdminsDelete401Unauthorized from "./admin-admins/delete-401-unauthorized.json" with { type: "json" };
import adminAdminsDelete429 from "./admin-admins/delete-429.json" with { type: "json" };
import adminAdminsDelete503IdentityUnavailable from "./admin-admins/delete-503-identity_unavailable.json" with { type: "json" };
import adminAdminsGet401TokenInvalid from "./admin-admins/get-401-token_invalid.json" with { type: "json" };
import adminAdminsGet503IdentityUnavailable from "./admin-admins/get-503-identity_unavailable.json" with { type: "json" };
import adminAdminsPost401TokenInvalid from "./admin-admins/post-401-token_invalid.json" with { type: "json" };
import adminAdminsPost401Unauthorized from "./admin-admins/post-401-unauthorized.json" with { type: "json" };
import adminAdminsPost429 from "./admin-admins/post-429.json" with { type: "json" };
import adminAdminsPost503IdentityUnavailable from "./admin-admins/post-503-identity_unavailable.json" with { type: "json" };
import adminAdminsDelete409LastAdmins from "./admin-admins/delete-409-last_admins.json" with { type: "json" };
import adminAdminsPost201 from "./admin-admins/post-201.json" with { type: "json" };
import adminAdminsPost200Idempotent from "./admin-admins/post-200-idempotent.json" with { type: "json" };
import adminAdminsDelete200 from "./admin-admins/delete-200.json" with { type: "json" };
import adminAdminsDelete404 from "./admin-admins/delete-404.json" with { type: "json" };
import adminAdminsPost400BadRequest from "./admin-admins/post-400-bad_request.json" with { type: "json" };
import adminAdminsPost403NotAdmin from "./admin-admins/post-403-not_admin.json" with { type: "json" };
import adminAdminsDelete403NotAdmin from "./admin-admins/delete-403-not_admin.json" with { type: "json" };

// [LDB-X2] The manual cmini-import-tick/diff-tick/unstall/restore-deleted
// admin routes (`POST /v1/admin/import/*`, `POST /v1/admin/diff/tick`) and
// `GET /v1/admin/health` -- and every fixture below that named them -- are
// gone along with the importer itself (pine's own upstream has been
// permanently dead since 2026-09-15, LDB-I27; "no consumer" removal, same
// posture LEDGER.md L4 used for webhooks -- see `db/CHANGELOG-API.md`).
//
// X4 follow-up 3: the manual nightly-job-set trigger (the three prunes +
// the R2 dump, `core/nightly.ts`'s `runNightly`) -- admin-only POST, no
// "paused" state -- is unaffected and stays.
import adminNightlyTick200 from "./admin-nightly/tick-200.json" with { type: "json" };
import adminNightlyTick401TokenInvalid from "./admin-nightly/tick-401-token_invalid.json" with { type: "json" };
import adminNightlyTick401Unauthorized from "./admin-nightly/tick-401-unauthorized.json" with { type: "json" };
import adminNightlyTick403NotAdmin from "./admin-nightly/tick-403-not_admin.json" with { type: "json" };
import adminNightlyTick429 from "./admin-nightly/tick-429.json" with { type: "json" };
import adminNightlyTick503IdentityUnavailable from "./admin-nightly/tick-503-identity_unavailable.json" with { type: "json" };

// [LDB-I28] docs/decisions/23-geometry.md §4.6a: the magic-thumb relabel
// one-off admin pass -- same full A-group sweep as admin-nightly/tick
// above (admin-only POST, no "paused" state). Its own `200` case calls
// `dry_run: true` on purpose: a real run against the seeded upstream-100
// corpus can genuinely correct a record (some of that corpus's cmini
// fixtures predate this rule too), which would bump the global event seq
// and desync every later conformance case's own hard-coded `seq` literal
// (`admin-dump/post-200`'s, in particular) -- same reasoning
// `admin-magic-seed`'s own sweep (below) has no real-write `200` case at
// all.
import adminRelabelMagicThumbs200 from "./admin-relabel-magic-thumbs/200.json" with { type: "json" };
import adminLayoutDates200 from "./admin-layout-dates/200.json" with { type: "json" };
import adminRelabelMagicThumbs401TokenInvalid from "./admin-relabel-magic-thumbs/401-token_invalid.json" with { type: "json" };
import adminLayoutDates401TokenInvalid from "./admin-layout-dates/401-token_invalid.json" with { type: "json" };
import adminRelabelMagicThumbs401Unauthorized from "./admin-relabel-magic-thumbs/401-unauthorized.json" with { type: "json" };
import adminLayoutDates401Unauthorized from "./admin-layout-dates/401-unauthorized.json" with { type: "json" };
import adminRelabelMagicThumbs403NotAdmin from "./admin-relabel-magic-thumbs/403-not_admin.json" with { type: "json" };
import adminLayoutDates403NotAdmin from "./admin-layout-dates/403-not_admin.json" with { type: "json" };
import adminRelabelMagicThumbs429 from "./admin-relabel-magic-thumbs/429.json" with { type: "json" };
import adminLayoutDates429 from "./admin-layout-dates/429.json" with { type: "json" };
import adminRelabelMagicThumbs503IdentityUnavailable from "./admin-relabel-magic-thumbs/503-identity_unavailable.json" with { type: "json" };
import adminLayoutDates503IdentityUnavailable from "./admin-layout-dates/503-identity_unavailable.json" with { type: "json" };

// LDB-A4 follow-up: the client lane's own five 401 codes (bad_signature,
// unknown_client, client_revoked, stale_timestamp, replay), swept over
// every A-group route (10 C1, 09 §2.1) -- generated by
// scripts/gen-client-lane-sweep.mjs, one fixture template stamped per
// route x code rather than hand-written.
import clMeBadSignature from "./me/401-bad_signature.json" with { type: "json" };
import clMeUnknownClient from "./me/401-unknown_client.json" with { type: "json" };
import clMeClientRevoked from "./me/401-client_revoked.json" with { type: "json" };
import clMeStaleTimestamp from "./me/401-stale_timestamp.json" with { type: "json" };
import clMeReplay from "./me/401-replay.json" with { type: "json" };
import clLayoutsWritePostBadSignature from "./layouts-write/post-401-bad_signature.json" with { type: "json" };
import clLayoutsWritePostUnknownClient from "./layouts-write/post-401-unknown_client.json" with { type: "json" };
import clLayoutsWritePostClientRevoked from "./layouts-write/post-401-client_revoked.json" with { type: "json" };
import clLayoutsWritePostStaleTimestamp from "./layouts-write/post-401-stale_timestamp.json" with { type: "json" };
import clLayoutsWritePostReplay from "./layouts-write/post-401-replay.json" with { type: "json" };
import clLayoutsWritePutBadSignature from "./layouts-write/put-401-bad_signature.json" with { type: "json" };
import clLayoutsWritePutUnknownClient from "./layouts-write/put-401-unknown_client.json" with { type: "json" };
import clLayoutsWritePutClientRevoked from "./layouts-write/put-401-client_revoked.json" with { type: "json" };
import clLayoutsWritePutStaleTimestamp from "./layouts-write/put-401-stale_timestamp.json" with { type: "json" };
import clLayoutsWritePutReplay from "./layouts-write/put-401-replay.json" with { type: "json" };
import clLayoutsWritePatchBadSignature from "./layouts-write/patch-401-bad_signature.json" with { type: "json" };
import clLayoutsWritePatchUnknownClient from "./layouts-write/patch-401-unknown_client.json" with { type: "json" };
import clLayoutsWritePatchClientRevoked from "./layouts-write/patch-401-client_revoked.json" with { type: "json" };
import clLayoutsWritePatchStaleTimestamp from "./layouts-write/patch-401-stale_timestamp.json" with { type: "json" };
import clLayoutsWritePatchReplay from "./layouts-write/patch-401-replay.json" with { type: "json" };
import clLayoutsWriteDeleteBadSignature from "./layouts-write/delete-401-bad_signature.json" with { type: "json" };
import clLayoutsWriteDeleteUnknownClient from "./layouts-write/delete-401-unknown_client.json" with { type: "json" };
import clLayoutsWriteDeleteClientRevoked from "./layouts-write/delete-401-client_revoked.json" with { type: "json" };
import clLayoutsWriteDeleteStaleTimestamp from "./layouts-write/delete-401-stale_timestamp.json" with { type: "json" };
import clLayoutsWriteDeleteReplay from "./layouts-write/delete-401-replay.json" with { type: "json" };
import clLayoutsWriteRestoreBadSignature from "./layouts-write/restore-401-bad_signature.json" with { type: "json" };
import clLayoutsWriteRestoreUnknownClient from "./layouts-write/restore-401-unknown_client.json" with { type: "json" };
import clLayoutsWriteRestoreClientRevoked from "./layouts-write/restore-401-client_revoked.json" with { type: "json" };
import clLayoutsWriteRestoreStaleTimestamp from "./layouts-write/restore-401-stale_timestamp.json" with { type: "json" };
import clLayoutsWriteRestoreReplay from "./layouts-write/restore-401-replay.json" with { type: "json" };
import clLayoutsWriteTransferBadSignature from "./layouts-write/transfer-401-bad_signature.json" with { type: "json" };
import clLayoutsWriteTransferUnknownClient from "./layouts-write/transfer-401-unknown_client.json" with { type: "json" };
import clLayoutsWriteTransferClientRevoked from "./layouts-write/transfer-401-client_revoked.json" with { type: "json" };
import clLayoutsWriteTransferStaleTimestamp from "./layouts-write/transfer-401-stale_timestamp.json" with { type: "json" };
import clLayoutsWriteTransferReplay from "./layouts-write/transfer-401-replay.json" with { type: "json" };
import clLayoutsLikePutBadSignature from "./layouts-like/put-401-bad_signature.json" with { type: "json" };
import clLayoutsLikePutUnknownClient from "./layouts-like/put-401-unknown_client.json" with { type: "json" };
import clLayoutsLikePutClientRevoked from "./layouts-like/put-401-client_revoked.json" with { type: "json" };
import clLayoutsLikePutStaleTimestamp from "./layouts-like/put-401-stale_timestamp.json" with { type: "json" };
import clLayoutsLikePutReplay from "./layouts-like/put-401-replay.json" with { type: "json" };
import clLayoutsLikeDeleteBadSignature from "./layouts-like/delete-401-bad_signature.json" with { type: "json" };
import clLayoutsLikeDeleteUnknownClient from "./layouts-like/delete-401-unknown_client.json" with { type: "json" };
import clLayoutsLikeDeleteClientRevoked from "./layouts-like/delete-401-client_revoked.json" with { type: "json" };
import clLayoutsLikeDeleteStaleTimestamp from "./layouts-like/delete-401-stale_timestamp.json" with { type: "json" };
import clLayoutsLikeDeleteReplay from "./layouts-like/delete-401-replay.json" with { type: "json" };
import clAdminAdminsGetBadSignature from "./admin-admins/get-401-bad_signature.json" with { type: "json" };
import clAdminAdminsGetUnknownClient from "./admin-admins/get-401-unknown_client.json" with { type: "json" };
import clAdminAdminsGetClientRevoked from "./admin-admins/get-401-client_revoked.json" with { type: "json" };
import clAdminAdminsGetStaleTimestamp from "./admin-admins/get-401-stale_timestamp.json" with { type: "json" };
import clAdminAdminsGetReplay from "./admin-admins/get-401-replay.json" with { type: "json" };
import clAdminAdminsPostBadSignature from "./admin-admins/post-401-bad_signature.json" with { type: "json" };
import clAdminAdminsPostUnknownClient from "./admin-admins/post-401-unknown_client.json" with { type: "json" };
import clAdminAdminsPostClientRevoked from "./admin-admins/post-401-client_revoked.json" with { type: "json" };
import clAdminAdminsPostStaleTimestamp from "./admin-admins/post-401-stale_timestamp.json" with { type: "json" };
import clAdminAdminsPostReplay from "./admin-admins/post-401-replay.json" with { type: "json" };
import clAdminAdminsDeleteBadSignature from "./admin-admins/delete-401-bad_signature.json" with { type: "json" };
import clAdminAdminsDeleteUnknownClient from "./admin-admins/delete-401-unknown_client.json" with { type: "json" };
import clAdminAdminsDeleteClientRevoked from "./admin-admins/delete-401-client_revoked.json" with { type: "json" };
import clAdminAdminsDeleteStaleTimestamp from "./admin-admins/delete-401-stale_timestamp.json" with { type: "json" };
import clAdminAdminsDeleteReplay from "./admin-admins/delete-401-replay.json" with { type: "json" };
import clAdminNightlyTickBadSignature from "./admin-nightly/tick-401-bad_signature.json" with { type: "json" };
import clAdminNightlyTickUnknownClient from "./admin-nightly/tick-401-unknown_client.json" with { type: "json" };
import clAdminNightlyTickClientRevoked from "./admin-nightly/tick-401-client_revoked.json" with { type: "json" };
import clAdminNightlyTickStaleTimestamp from "./admin-nightly/tick-401-stale_timestamp.json" with { type: "json" };
import clAdminNightlyTickReplay from "./admin-nightly/tick-401-replay.json" with { type: "json" };
// [LDB-I28] same client-lane sweep, hand-added alongside admin-nightly's
// own above -- this file's own header note on re-running the generator
// (scripts/gen-client-lane-sweep.mjs) applies: safe only against a
// manifest with no CLIENT_LANE_CASES block yet, so a new route since then
// is added by hand, matching the generator's exact fixture shape.
import clAdminRelabelMagicThumbsBadSignature from "./admin-relabel-magic-thumbs/401-bad_signature.json" with { type: "json" };
import clAdminLayoutDatesBadSignature from "./admin-layout-dates/401-bad_signature.json" with { type: "json" };
import clAdminRelabelMagicThumbsUnknownClient from "./admin-relabel-magic-thumbs/401-unknown_client.json" with { type: "json" };
import clAdminLayoutDatesUnknownClient from "./admin-layout-dates/401-unknown_client.json" with { type: "json" };
import clAdminRelabelMagicThumbsClientRevoked from "./admin-relabel-magic-thumbs/401-client_revoked.json" with { type: "json" };
import clAdminLayoutDatesClientRevoked from "./admin-layout-dates/401-client_revoked.json" with { type: "json" };
import clAdminRelabelMagicThumbsStaleTimestamp from "./admin-relabel-magic-thumbs/401-stale_timestamp.json" with { type: "json" };
import clAdminLayoutDatesStaleTimestamp from "./admin-layout-dates/401-stale_timestamp.json" with { type: "json" };
import clAdminRelabelMagicThumbsReplay from "./admin-relabel-magic-thumbs/401-replay.json" with { type: "json" };
import clAdminLayoutDatesReplay from "./admin-layout-dates/401-replay.json" with { type: "json" };
// LDB-I25/LDB-I26: same client-lane sweep, hand-added alongside the tick
// routes above (appended, per this file's own header note on re-running
// the generator: safe only against a manifest with no CLIENT_LANE_CASES
// block yet -- a NEW route since then is added by hand, matching the
// generator's exact fixture shape).
import clAdminClientsGetBadSignature from "./admin-clients/get-401-bad_signature.json" with { type: "json" };
import clAdminClientsGetUnknownClient from "./admin-clients/get-401-unknown_client.json" with { type: "json" };
import clAdminClientsGetClientRevoked from "./admin-clients/get-401-client_revoked.json" with { type: "json" };
import clAdminClientsGetStaleTimestamp from "./admin-clients/get-401-stale_timestamp.json" with { type: "json" };
import clAdminClientsGetReplay from "./admin-clients/get-401-replay.json" with { type: "json" };
import clAdminClientsPostBadSignature from "./admin-clients/post-401-bad_signature.json" with { type: "json" };
import clAdminClientsPostUnknownClient from "./admin-clients/post-401-unknown_client.json" with { type: "json" };
import clAdminClientsPostClientRevoked from "./admin-clients/post-401-client_revoked.json" with { type: "json" };
import clAdminClientsPostStaleTimestamp from "./admin-clients/post-401-stale_timestamp.json" with { type: "json" };
import clAdminClientsPostReplay from "./admin-clients/post-401-replay.json" with { type: "json" };
import clAdminClientsDeleteBadSignature from "./admin-clients/delete-401-bad_signature.json" with { type: "json" };
import clAdminClientsDeleteUnknownClient from "./admin-clients/delete-401-unknown_client.json" with { type: "json" };
import clAdminClientsDeleteClientRevoked from "./admin-clients/delete-401-client_revoked.json" with { type: "json" };
import clAdminClientsDeleteStaleTimestamp from "./admin-clients/delete-401-stale_timestamp.json" with { type: "json" };
import clAdminClientsDeleteReplay from "./admin-clients/delete-401-replay.json" with { type: "json" };
// M1: appended at the end (scripts/gen-client-lane-sweep.mjs's own ROUTES
// comment) -- a new A-group route's five client-lane 401 cases always join
// here, never inserted alongside an earlier route.
// above -- a new A-group route's five client-lane 401 cases always join
// here, never inserted alongside an earlier route.

// A single request as `runRequest` fires it -- shared by the main
// (asserted) request and, for a write case, its `setup` steps (fired first
// and discarded: e.g. the first of two POSTs that produces a name clash).
// L5 moderation (design/akldb-site/01-plan.md §4): bans, the like-count
// override, the author display-name override, `link` + its moderation
// queue -- one fixture per (route, status[, code]), generated the same
// hand-authored-JSON way every other route's own set is (no script:
// these need real setup per case, not a static header sweep). Placed
// dead last in CASES (see MODERATION_CASES' own comment below) so they
// never disturb an earlier fixture's pinned counters.
import modAdminLinkQueueGet200 from "./admin-link-queue/get-200.json" with { type: "json" };
import modAdminBansGet200 from "./admin-bans/get-200.json" with { type: "json" };
import modAdminBansPut201 from "./admin-bans/put-201.json" with { type: "json" };
import modAdminBansPut200Idempotent from "./admin-bans/put-200-idempotent.json" with { type: "json" };
import modAdminBansPut409CannotBanAdmin from "./admin-bans/put-409-cannot_ban_admin.json" with { type: "json" };
import modAdminBansPut401Unauthorized from "./admin-bans/put-401-unauthorized.json" with { type: "json" };
import modAdminBansPut403NotAdmin from "./admin-bans/put-403-not_admin.json" with { type: "json" };
import modAdminBansDelete200 from "./admin-bans/delete-200.json" with { type: "json" };
import modAdminBansDelete404 from "./admin-bans/delete-404.json" with { type: "json" };
import modAdminBansDelete401Unauthorized from "./admin-bans/delete-401-unauthorized.json" with { type: "json" };
import modAdminBansDelete403NotAdmin from "./admin-bans/delete-403-not_admin.json" with { type: "json" };
import modAdminBansGet401Unauthorized from "./admin-bans/get-401-unauthorized.json" with { type: "json" };
import modAdminBansGet403NotAdmin from "./admin-bans/get-403-not_admin.json" with { type: "json" };
import modAdminAuthorsPut200 from "./admin-authors/put-200.json" with { type: "json" };
import modAdminAuthorsPut400BadRequest from "./admin-authors/put-400-bad_request.json" with { type: "json" };
import modAdminAuthorsPut404 from "./admin-authors/put-404.json" with { type: "json" };
import modAdminAuthorsPut401Unauthorized from "./admin-authors/put-401-unauthorized.json" with { type: "json" };
import modAdminAuthorsPut403NotAdmin from "./admin-authors/put-403-not_admin.json" with { type: "json" };
import modLayoutsLinkPut202 from "./layouts-link/put-202.json" with { type: "json" };
import modLayoutsLinkGet200Pending from "./layouts-link/get-200-pending.json" with { type: "json" };
import modLayoutsLinkPut202AdminPending from "./layouts-link/put-202-admin-pending.json" with { type: "json" };
import modLayoutsLinkDelete200 from "./layouts-link/delete-200.json" with { type: "json" };
import modLayoutsLinkPut400InvalidLink from "./layouts-link/put-400-invalid_link.json" with { type: "json" };
import modLayoutsLinkPut400BadRequest from "./layouts-link/put-400-bad_request.json" with { type: "json" };
import modLayoutsLinkPut403NotOwner from "./layouts-link/put-403-not_owner.json" with { type: "json" };
import modLayoutsLinkPut404 from "./layouts-link/put-404.json" with { type: "json" };
import modLayoutsLinkGet403NotOwner from "./layouts-link/get-403-not_owner.json" with { type: "json" };
import modLayoutsLinkGet404 from "./layouts-link/get-404.json" with { type: "json" };
import modLayoutsLinkDelete403NotOwner from "./layouts-link/delete-403-not_owner.json" with { type: "json" };
import modLayoutsLinkDelete404 from "./layouts-link/delete-404.json" with { type: "json" };
import modLayoutsLinkPut401Unauthorized from "./layouts-link/put-401-unauthorized.json" with { type: "json" };
import modLayoutsLinkGet401Unauthorized from "./layouts-link/get-401-unauthorized.json" with { type: "json" };
import modLayoutsLinkDelete401Unauthorized from "./layouts-link/delete-401-unauthorized.json" with { type: "json" };
import modAdminLinkQueueGet400BadRequest from "./admin-link-queue/get-400-bad_request.json" with { type: "json" };
import modAdminLinkQueueGet401Unauthorized from "./admin-link-queue/get-401-unauthorized.json" with { type: "json" };
import modAdminLinkQueueGet403NotAdmin from "./admin-link-queue/get-403-not_admin.json" with { type: "json" };
import modAdminLinkQueueApprove404 from "./admin-link-queue/approve-404.json" with { type: "json" };
import modAdminLinkQueueApprove401Unauthorized from "./admin-link-queue/approve-401-unauthorized.json" with { type: "json" };
import modAdminLinkQueueApprove403NotAdmin from "./admin-link-queue/approve-403-not_admin.json" with { type: "json" };
import modAdminLinkQueueReject404 from "./admin-link-queue/reject-404.json" with { type: "json" };
import modAdminLinkQueueReject400BadRequest from "./admin-link-queue/reject-400-bad_request.json" with { type: "json" };
import modAdminLinkQueueReject401Unauthorized from "./admin-link-queue/reject-401-unauthorized.json" with { type: "json" };
import modAdminLinkQueueReject403NotAdmin from "./admin-link-queue/reject-403-not_admin.json" with { type: "json" };

// WPM records (docs/decisions/28-wpm-records.md): same lighter treatment as
// the L5 moderation fixtures above.
import wpmFxAdminWpmQueueGet200 from "./admin-wpm-queue/get-200.json" with { type: "json" };
import wpmFxWpmPost202 from "./wpm/post-202.json" with { type: "json" };
import wpmFxWpmPost202AdminPending from "./wpm/post-202-admin-pending.json" with { type: "json" };
import wpmFxWpmPost400BadRequest from "./wpm/post-400-bad_request.json" with { type: "json" };
import wpmFxWpmPost400InvalidWpm from "./wpm/post-400-invalid_wpm.json" with { type: "json" };
import wpmFxWpmPost400InvalidProof from "./wpm/post-400-invalid_proof.json" with { type: "json" };
import wpmFxWpmPost401Unauthorized from "./wpm/post-401-unauthorized.json" with { type: "json" };
import wpmFxWpmPost404 from "./wpm/post-404.json" with { type: "json" };
import dcFxRefresh200 from "./admin-discord-users/refresh-200.json" with { type: "json" };
import dcFxRefresh400 from "./admin-discord-users/refresh-400-bad_request.json" with { type: "json" };
import dcFxRefresh401 from "./admin-discord-users/refresh-401-unauthorized.json" with { type: "json" };
import dcFxRefresh403 from "./admin-discord-users/refresh-403-not_admin.json" with { type: "json" };
import wpmFxAdminWpmPost201 from "./admin-wpm/post-201.json" with { type: "json" };
import wpmFxAdminWpmPost400BadRequest from "./admin-wpm/post-400-bad_request.json" with { type: "json" };
import wpmFxAdminWpmPost401Unauthorized from "./admin-wpm/post-401-unauthorized.json" with { type: "json" };
import wpmFxAdminWpmPost403NotAdmin from "./admin-wpm/post-403-not_admin.json" with { type: "json" };
import wpmFxAdminWpmPost404 from "./admin-wpm/post-404.json" with { type: "json" };
import wpmFxWpmGet200 from "./wpm/get-200.json" with { type: "json" };
import wpmFxWpmGet304 from "./wpm/get-304.json" with { type: "json" };
import wpmFxWpmGet400BadRequest from "./wpm/get-400-bad_request.json" with { type: "json" };
import wpmFxWpmGet404 from "./wpm/get-404.json" with { type: "json" };
import wpmFxAdminWpmQueueGet400BadRequest from "./admin-wpm-queue/get-400-bad_request.json" with { type: "json" };
import wpmFxAdminWpmQueueGet401Unauthorized from "./admin-wpm-queue/get-401-unauthorized.json" with { type: "json" };
import wpmFxAdminWpmQueueGet403NotAdmin from "./admin-wpm-queue/get-403-not_admin.json" with { type: "json" };
import wpmFxAdminWpmQueueApprove401Unauthorized from "./admin-wpm-queue/approve-401-unauthorized.json" with { type: "json" };
import wpmFxAdminWpmQueueApprove403NotAdmin from "./admin-wpm-queue/approve-403-not_admin.json" with { type: "json" };
import wpmFxAdminWpmQueueApprove404 from "./admin-wpm-queue/approve-404.json" with { type: "json" };
import wpmFxAdminWpmQueueReject400BadRequest from "./admin-wpm-queue/reject-400-bad_request.json" with { type: "json" };
import wpmFxAdminWpmQueueReject401Unauthorized from "./admin-wpm-queue/reject-401-unauthorized.json" with { type: "json" };
import wpmFxAdminWpmQueueReject403NotAdmin from "./admin-wpm-queue/reject-403-not_admin.json" with { type: "json" };
import wpmFxAdminWpmQueueReject404 from "./admin-wpm-queue/reject-404.json" with { type: "json" };

// Layout comments (docs/decisions/29-layout-comments.md): same lighter treatment as
// the WPM fixtures above.
import cmtFxAdminCommentQueueGet200 from "./admin-comment-queue/get-200.json" with { type: "json" };
import cmtFxLayoutsCommentPut202 from "./layouts-comment/put-202.json" with { type: "json" };
import cmtFxLayoutsCommentPut202AdminPending from "./layouts-comment/put-202-admin-pending.json" with { type: "json" };
import cmtFxLayoutsCommentPut400BadRequest from "./layouts-comment/put-400-bad_request.json" with { type: "json" };
import cmtFxLayoutsCommentPut400InvalidComment from "./layouts-comment/put-400-invalid_comment.json" with { type: "json" };
import cmtFxLayoutsCommentPut401Unauthorized from "./layouts-comment/put-401-unauthorized.json" with { type: "json" };
import cmtFxLayoutsCommentPut404 from "./layouts-comment/put-404.json" with { type: "json" };
import cmtFxLayoutsCommentGet200 from "./layouts-comment/get-200.json" with { type: "json" };
import cmtFxLayoutsCommentGet401Unauthorized from "./layouts-comment/get-401-unauthorized.json" with { type: "json" };
import cmtFxLayoutsCommentGet404 from "./layouts-comment/get-404.json" with { type: "json" };
import cmtFxLayoutsCommentDelete204 from "./layouts-comment/delete-204.json" with { type: "json" };
import cmtFxLayoutsCommentDelete401Unauthorized from "./layouts-comment/delete-401-unauthorized.json" with { type: "json" };
import cmtFxLayoutsCommentDelete404 from "./layouts-comment/delete-404.json" with { type: "json" };
import cmtFxLayoutsCommentsGet200 from "./layouts-comments/get-200.json" with { type: "json" };
import cmtFxCommentCountsGet200 from "./comment-counts/get-200.json" with { type: "json" };
import cmtFxCommentsGet200 from "./comments/get-200.json" with { type: "json" };
import cmtFxCommentsGet400BadRequest from "./comments/get-400-bad_request.json" with { type: "json" };
import cmtFxLayoutsCommentsGet304 from "./layouts-comments/get-304.json" with { type: "json" };
import cmtFxLayoutsCommentsGet404 from "./layouts-comments/get-404.json" with { type: "json" };
import cmtFxLayoutsCommentsGet400BadRequest from "./layouts-comments/get-400-bad_request.json" with { type: "json" };
import cmtFxLayoutsCommentsGet200SortNewest from "./layouts-comments/get-200-sort-newest.json" with { type: "json" };
import cmtFxAdminCommentQueueGet400BadRequest from "./admin-comment-queue/get-400-bad_request.json" with { type: "json" };
import cmtFxAdminCommentQueueGet401Unauthorized from "./admin-comment-queue/get-401-unauthorized.json" with { type: "json" };
import cmtFxAdminCommentQueueGet403NotAdmin from "./admin-comment-queue/get-403-not_admin.json" with { type: "json" };
import cmtFxAdminCommentQueueApprove401Unauthorized from "./admin-comment-queue/approve-401-unauthorized.json" with { type: "json" };
import cmtFxAdminCommentQueueApprove403NotAdmin from "./admin-comment-queue/approve-403-not_admin.json" with { type: "json" };
import cmtFxAdminCommentQueueApprove404 from "./admin-comment-queue/approve-404.json" with { type: "json" };
import cmtFxAdminCommentQueueReject401Unauthorized from "./admin-comment-queue/reject-401-unauthorized.json" with { type: "json" };
import cmtFxAdminCommentQueueReject403NotAdmin from "./admin-comment-queue/reject-403-not_admin.json" with { type: "json" };
import cmtFxAdminCommentQueueReject404 from "./admin-comment-queue/reject-404.json" with { type: "json" };
import cmtFxAdminCommentQueueReject400BadRequest from "./admin-comment-queue/reject-400-bad_request.json" with { type: "json" };
import cmtFxAdminCommentsRemove401Unauthorized from "./admin-comments/remove-401-unauthorized.json" with { type: "json" };
import cmtFxAdminCommentsRemove403NotAdmin from "./admin-comments/remove-403-not_admin.json" with { type: "json" };
import cmtFxAdminCommentsRemove404 from "./admin-comments/remove-404.json" with { type: "json" };
import cmtFxAdminCommentsRemove400BadRequest from "./admin-comments/remove-400-bad_request.json" with { type: "json" };
import cmtFxLayoutsCommentLikePut204 from "./layouts-comment-like/put-204.json" with { type: "json" };
import cmtFxLayoutsCommentLikePut400BadRequest from "./layouts-comment-like/put-400-bad_request.json" with { type: "json" };
import cmtFxLayoutsCommentLikePut400OwnComment from "./layouts-comment-like/put-400-own_comment.json" with { type: "json" };
import cmtFxLayoutsCommentLikePut401Unauthorized from "./layouts-comment-like/put-401-unauthorized.json" with { type: "json" };
import cmtFxLayoutsCommentLikePut404 from "./layouts-comment-like/put-404.json" with { type: "json" };
import cmtFxLayoutsCommentLikeDelete204 from "./layouts-comment-like/delete-204.json" with { type: "json" };
import cmtFxLayoutsCommentLikeDelete401Unauthorized from "./layouts-comment-like/delete-401-unauthorized.json" with { type: "json" };
import cmtFxMeCommentsGet200 from "./me-comments/get-200.json" with { type: "json" };
import cmtFxMeCommentsGet401Unauthorized from "./me-comments/get-401-unauthorized.json" with { type: "json" };
import cmtFxMeCommentLikesGet200 from "./me-comment-likes/get-200.json" with { type: "json" };
import cmtFxMeCommentLikesGet401Unauthorized from "./me-comment-likes/get-401-unauthorized.json" with { type: "json" };
// The cutover follow-up (design/layout-db/23-geometry.md, "admin dump
// route"): same lighter treatment as the L5 moderation rows just above
// (unauthorized + the route's own domain error, not the full A-group
// sweep -- LDB-A1 already proves every non-GET route 401s structurally).
import modAdminDumpPost200 from "./admin-dump/post-200.json" with { type: "json" };
import modAdminDumpPost401Unauthorized from "./admin-dump/post-401-unauthorized.json" with { type: "json" };
import modAdminDumpPost403NotAdmin from "./admin-dump/post-403-not_admin.json" with { type: "json" };
import modAdminMagicSeedPost400 from "./admin-magic-seed/post-400-bad_request.json" with { type: "json" };
import modAdminMagicSeedPost401 from "./admin-magic-seed/post-401-unauthorized.json" with { type: "json" };
import modAdminMagicSeedPost403 from "./admin-magic-seed/post-403-not_admin.json" with { type: "json" };

export interface ConformanceStep {
  method: string;
  path: string;
  bearer?: string; // Authorization: Bearer <bearer> (09 §3 T2's write routes)
  // 10 C1: sign this request on the client lane instead of a bearer --
  // `actor` is the asserted Discord user id; the five X-Akl-* headers are
  // computed at fire time (tests/api/support.ts's fireConformanceStep) with
  // the conformance seed's well-known client (CONFORMANCE_CLIENT_ID, the
  // vectors' k1 key) -- mutually exclusive with `bearer`. `nonce` (LDB-A4
  // follow-up), when given, is a base64url 16-byte value forwarded verbatim
  // to `signHeaders` instead of a fresh random one -- the ONLY way a
  // `replay` fixture can share one nonce between its `setup` step and the
  // asserted one while still signing with a real, freshly-timestamped
  // request each run (a frozen signature would eventually fail on
  // `stale_timestamp` instead, since the auth clock is always
  // `systemClock`, never `TEST_CLOCK` -- see CLIENT_LANE_CASES' own comment
  // below).
  signed?: { actor: string; nonce?: string };
  body?: unknown; // JSON.stringify'd, Content-Type set
  headers?: Record<string, string>; // e.g. If-Match -- merged in on top of bearer/Content-Type
}

export interface ConformanceRequest extends ConformanceStep {
  // First GET the same path with no conditional header to learn the live
  // ETag, then replay with `If-None-Match` set to it (03 §5's ETag is
  // derived from the live event-log head, so no fixed fixture value would
  // stay correct across seeds).
  ifNoneMatchSelf?: boolean;
  // Fired in order before the asserted request, responses discarded --
  // e.g. a first POST that must land so the second one collides on the
  // name, or a first PUT whose rev the asserted one is now stale against.
  setup?: ConformanceStep[];
}

export interface ConformanceResponse {
  status: number;
  headers?: Record<string, string>; // exact-match subset, case-insensitive names
  body?: unknown; // compared via canonical(normalizeIds(...)); absent for 304s
  // LDB-A4 follow-up: top-level keys stripped from the ACTUAL response body
  // before the byte-exact compare -- for a field that is genuinely
  // non-deterministic per request and can never be pinned as a fixture
  // literal. The one real case of this in the whole suite: client-lane
  // `stale_timestamp`'s `skew` (`staleTimestamp()`, src/core/errors.ts) is
  // `now - <the fixture's frozen timestamp>`, computed against the real
  // wall clock (never `TEST_CLOCK` -- see ConformanceStep.signed's own
  // comment), so it grows every day the fixture exists. `error`/`message`
  // on these same cases stay byte-exact in `body` -- this is never a way to
  // avoid pinning something a fixture COULD pin.
  omitBodyKeys?: string[];
}

export interface ConformanceCase {
  id: string;
  // Hono's own path-template spelling (":param", not "{param}") -- must
  // match a live entry in `app.routes` (checked by conformance.test.ts).
  routeTemplate: string;
  request: ConformanceRequest;
  response: ConformanceResponse;
  // T6: true iff the case's bearer needs `conformance.test.ts`'s
  // `ensureWriteFixtures()` (the stubbed FakeDiscord + the T2-T5 write
  // fixtures) to resolve -- i.e. every case whose request carries a
  // `bearer` naming one of `seedWriteFixtures`'s tokens, plus any case that
  // addresses a record `seedWriteFixtures` creates. Drives two things: (1)
  // `conformance.test.ts`'s own describe loop, which triggers
  // `ensureWriteFixtures()` before such a case instead of a hand-listed set
  // of id prefixes (the previous mechanism -- prefixes can't distinguish
  // "me/401", which needs no Discord stub, from a later "me/200" that
  // does, without breaking the ordering `meta/200`/`authors-list/200`'s
  // pinned counts depend on, 07 §6 S6); (2) `tests/rehost.test.ts`'s
  // replay set, which excludes every `needsSeed` case for the same reason
  // it always has (no FakeDiscord stub, no write fixtures, there).
  needsSeed?: boolean;
}

function kase(id: string, routeTemplate: string, data: unknown, needsSeed?: boolean): ConformanceCase {
  const d = data as { request: ConformanceRequest; response: ConformanceResponse };
  return { id, routeTemplate, request: d.request, response: d.response, ...(needsSeed ? { needsSeed: true } : {}) };
}

// T6 (09 §3 T6, §4): the (method, route, status[, code]) sweep, grouped by
// route in the same order the imports above declare them. The
// admin-admins mutating cases (409 last_admins, the two add cases, the
// delete cases) are hand-ordered at the end of that group so the admins
// table starts at exactly one row (the 409 case) before anything else
// changes its count -- moving one of those six without preserving that
// order breaks the 409 case's `count: 1` literal.
export const T6_CASES: ConformanceCase[] = [
  kase("me/200", "/v1/me", me200, true),
  kase("me/401-token_invalid", "/v1/me", me401TokenInvalid, true),
  kase("me/503-identity_unavailable", "/v1/me", me503IdentityUnavailable, true),
  kase("layouts-write/delete-400-bad_request", "/v1/layouts/:ref", layoutsWriteDelete400BadRequest, true),
  kase("layouts-write/delete-401-token_invalid", "/v1/layouts/:ref", layoutsWriteDelete401TokenInvalid, true),
  kase("layouts-write/delete-401-unauthorized", "/v1/layouts/:ref", layoutsWriteDelete401Unauthorized, true),
  kase("layouts-write/delete-403-not_owner", "/v1/layouts/:ref", layoutsWriteDelete403NotOwner, true),
  kase("layouts-write/delete-404", "/v1/layouts/:ref", layoutsWriteDelete404, true),
  kase("layouts-write/delete-409-stale", "/v1/layouts/:ref", layoutsWriteDelete409Stale, true),
  // [LDB-P2] saltorbit's rule (2026-09-09): no If-Match at all -> 400 if_match_required.
  kase("layouts-write/delete-400-if_match_required", "/v1/layouts/:ref", layoutsWriteDelete400IfMatchRequired, true),
  kase("layouts-write/delete-429", "/v1/layouts/:ref", layoutsWriteDelete429, true),
  kase("layouts-write/delete-503-identity_unavailable", "/v1/layouts/:ref", layoutsWriteDelete503IdentityUnavailable, true),
  kase("layouts-write/patch-200-renamed", "/v1/layouts/:ref", layoutsWritePatch200Renamed, true),
  kase("layouts-write/patch-200-updated", "/v1/layouts/:ref", layoutsWritePatch200Updated, true),
  kase("layouts-write/patch-400-invalid_name", "/v1/layouts/:ref", layoutsWritePatch400InvalidName, true),
  kase("layouts-write/patch-400-invalid_payload", "/v1/layouts/:ref", layoutsWritePatch400InvalidPayload, true),
  kase("layouts-write/patch-401-token_invalid", "/v1/layouts/:ref", layoutsWritePatch401TokenInvalid, true),
  kase("layouts-write/patch-401-unauthorized", "/v1/layouts/:ref", layoutsWritePatch401Unauthorized, true),
  kase("layouts-write/patch-403-not_owner", "/v1/layouts/:ref", layoutsWritePatch403NotOwner, true),
  kase("layouts-write/patch-404", "/v1/layouts/:ref", layoutsWritePatch404, true),
  kase("layouts-write/patch-409-name_taken", "/v1/layouts/:ref", layoutsWritePatch409NameTaken, true),
  kase("layouts-write/patch-409-stale", "/v1/layouts/:ref", layoutsWritePatch409Stale, true),
  // [LDB-P2] saltorbit's rule (2026-09-09): no If-Match at all -> 400 if_match_required.
  kase("layouts-write/patch-400-if_match_required", "/v1/layouts/:ref", layoutsWritePatch400IfMatchRequired, true),
  kase("layouts-write/patch-429", "/v1/layouts/:ref", layoutsWritePatch429, true),
  kase("layouts-write/patch-503-identity_unavailable", "/v1/layouts/:ref", layoutsWritePatch503IdentityUnavailable, true),
  kase("layouts-write/post-400-bad_request", "/v1/layouts", layoutsWritePost400BadRequest, true),
  kase("layouts-write/post-400-invalid_payload", "/v1/layouts", layoutsWritePost400InvalidPayload, true),
  kase("layouts-write/post-400-unknown_format", "/v1/layouts", layoutsWritePost400UnknownFormat, true),
  kase("layouts-write/post-401-token_invalid", "/v1/layouts", layoutsWritePost401TokenInvalid, true),
  kase("layouts-write/post-401-unauthorized", "/v1/layouts", layoutsWritePost401Unauthorized, true),
  kase("layouts-write/post-503-identity_unavailable", "/v1/layouts", layoutsWritePost503IdentityUnavailable, true),
  kase("layouts-write/put-400-bad_request", "/v1/layouts/:ref", layoutsWritePut400BadRequest, true),
  kase("layouts-write/put-400-invalid_payload", "/v1/layouts/:ref", layoutsWritePut400InvalidPayload, true),
  kase("layouts-write/put-400-unknown_format", "/v1/layouts/:ref", layoutsWritePut400UnknownFormat, true),
  kase("layouts-write/put-401-token_invalid", "/v1/layouts/:ref", layoutsWritePut401TokenInvalid, true),
  kase("layouts-write/put-401-unauthorized", "/v1/layouts/:ref", layoutsWritePut401Unauthorized, true),
  kase("layouts-write/put-403-not_owner", "/v1/layouts/:ref", layoutsWritePut403NotOwner, true),
  kase("layouts-write/put-404", "/v1/layouts/:ref", layoutsWritePut404, true),
  // [LDB-P2] saltorbit's rule (2026-09-09): no If-Match at all -> 400 if_match_required.
  kase("layouts-write/put-400-if_match_required", "/v1/layouts/:ref", layoutsWritePut400IfMatchRequired, true),
  kase("layouts-write/put-429", "/v1/layouts/:ref", layoutsWritePut429, true),
  kase("layouts-write/put-503-identity_unavailable", "/v1/layouts/:ref", layoutsWritePut503IdentityUnavailable, true),
  kase("layouts-write/restore-401-token_invalid", "/v1/layouts/:ref/restore", layoutsWriteRestore401TokenInvalid, true),
  kase("layouts-write/restore-401-unauthorized", "/v1/layouts/:ref/restore", layoutsWriteRestore401Unauthorized, true),
  kase("layouts-write/restore-403-not_owner", "/v1/layouts/:ref/restore", layoutsWriteRestore403NotOwner, true),
  kase("layouts-write/restore-404", "/v1/layouts/:ref/restore", layoutsWriteRestore404, true),
  kase("layouts-write/restore-409-name_taken", "/v1/layouts/:ref/restore", layoutsWriteRestore409NameTaken, true),
  kase("layouts-write/restore-429", "/v1/layouts/:ref/restore", layoutsWriteRestore429, true),
  kase("layouts-write/restore-503-identity_unavailable", "/v1/layouts/:ref/restore", layoutsWriteRestore503IdentityUnavailable, true),
  kase("layouts-write/transfer-400-bad_request", "/v1/layouts/:ref/transfer", layoutsWriteTransfer400BadRequest, true),
  kase("layouts-write/transfer-401-token_invalid", "/v1/layouts/:ref/transfer", layoutsWriteTransfer401TokenInvalid, true),
  kase("layouts-write/transfer-401-unauthorized", "/v1/layouts/:ref/transfer", layoutsWriteTransfer401Unauthorized, true),
  kase("layouts-write/transfer-403-not_owner", "/v1/layouts/:ref/transfer", layoutsWriteTransfer403NotOwner, true),
  kase("layouts-write/transfer-404", "/v1/layouts/:ref/transfer", layoutsWriteTransfer404, true),
  // [LDB-P2] saltorbit's rule (2026-09-09): no If-Match at all -> 400
  // if_match_required. Transfer's presence-only check (no rev matching,
  // core/write.ts's own comment on `transferLayout`).
  kase("layouts-write/transfer-400-if_match_required", "/v1/layouts/:ref/transfer", layoutsWriteTransfer400IfMatchRequired, true),
  kase("layouts-write/transfer-429", "/v1/layouts/:ref/transfer", layoutsWriteTransfer429, true),
  kase("layouts-write/transfer-503-identity_unavailable", "/v1/layouts/:ref/transfer", layoutsWriteTransfer503IdentityUnavailable, true),
  kase("layouts-like/delete-400-qwerty", "/v1/layouts/:ref/like", layoutsLikeDelete400Qwerty, true),
  kase("layouts-like/delete-401-token_invalid", "/v1/layouts/:ref/like", layoutsLikeDelete401TokenInvalid, true),
  kase("layouts-like/delete-401-unauthorized", "/v1/layouts/:ref/like", layoutsLikeDelete401Unauthorized, true),
  kase("layouts-like/delete-404", "/v1/layouts/:ref/like", layoutsLikeDelete404, true),
  kase("layouts-like/delete-429", "/v1/layouts/:ref/like", layoutsLikeDelete429, true),
  kase("layouts-like/delete-503-identity_unavailable", "/v1/layouts/:ref/like", layoutsLikeDelete503IdentityUnavailable, true),
  kase("layouts-like/put-401-token_invalid", "/v1/layouts/:ref/like", layoutsLikePut401TokenInvalid, true),
  kase("layouts-like/put-401-unauthorized", "/v1/layouts/:ref/like", layoutsLikePut401Unauthorized, true),
  kase("layouts-like/put-404", "/v1/layouts/:ref/like", layoutsLikePut404, true),
  kase("layouts-like/put-429", "/v1/layouts/:ref/like", layoutsLikePut429, true),
  kase("layouts-like/put-503-identity_unavailable", "/v1/layouts/:ref/like", layoutsLikePut503IdentityUnavailable, true),
  kase("admin-admins/delete-401-token_invalid", "/v1/admin/admins/:user_id", adminAdminsDelete401TokenInvalid, true),
  kase("admin-admins/delete-401-unauthorized", "/v1/admin/admins/:user_id", adminAdminsDelete401Unauthorized, true),
  kase("admin-admins/delete-429", "/v1/admin/admins/:user_id", adminAdminsDelete429, true),
  kase("admin-admins/delete-503-identity_unavailable", "/v1/admin/admins/:user_id", adminAdminsDelete503IdentityUnavailable, true),
  kase("admin-admins/get-401-token_invalid", "/v1/admin/admins", adminAdminsGet401TokenInvalid, true),
  kase("admin-admins/get-503-identity_unavailable", "/v1/admin/admins", adminAdminsGet503IdentityUnavailable, true),
  kase("admin-admins/post-401-token_invalid", "/v1/admin/admins", adminAdminsPost401TokenInvalid, true),
  kase("admin-admins/post-401-unauthorized", "/v1/admin/admins", adminAdminsPost401Unauthorized, true),
  kase("admin-admins/post-429", "/v1/admin/admins", adminAdminsPost429, true),
  kase("admin-admins/post-503-identity_unavailable", "/v1/admin/admins", adminAdminsPost503IdentityUnavailable, true),
  // Hand-ordered from here (see the block comment above T6_CASES): the
  // admins table is exactly {bootstrap} until this line runs.
  kase("admin-admins/delete-409-last_admins", "/v1/admin/admins/:user_id", adminAdminsDelete409LastAdmins, true),
  kase("admin-admins/post-201", "/v1/admin/admins", adminAdminsPost201, true),
  kase("admin-admins/post-200-idempotent", "/v1/admin/admins", adminAdminsPost200Idempotent, true),
  kase("admin-admins/delete-200", "/v1/admin/admins/:user_id", adminAdminsDelete200, true),
  kase("admin-admins/delete-404", "/v1/admin/admins/:user_id", adminAdminsDelete404, true),
  kase("admin-admins/post-400-bad_request", "/v1/admin/admins", adminAdminsPost400BadRequest, true),
  kase("admin-admins/post-403-not_admin", "/v1/admin/admins", adminAdminsPost403NotAdmin, true),
  kase("admin-admins/delete-403-not_admin", "/v1/admin/admins/:user_id", adminAdminsDelete403NotAdmin, true),

  // 10 C1: the client-lane admin routes' own A-group + write-verb rows,
  // following T6's shape (no 409 -- client ids are freshly minted ULIDs,
  // no name-uniqueness surface to collide on; POST is not idempotent, so
  // no 200-idempotent case either).
  kase("admin-clients/get-401-token_invalid", "/v1/admin/clients", adminClientsGet401TokenInvalid, true),
  kase("admin-clients/get-503-identity_unavailable", "/v1/admin/clients", adminClientsGet503IdentityUnavailable, true),
  kase("admin-clients/post-401-token_invalid", "/v1/admin/clients", adminClientsPost401TokenInvalid, true),
  kase("admin-clients/post-401-unauthorized", "/v1/admin/clients", adminClientsPost401Unauthorized, true),
  kase("admin-clients/post-403-not_admin", "/v1/admin/clients", adminClientsPost403NotAdmin, true),
  kase("admin-clients/post-429", "/v1/admin/clients", adminClientsPost429, true),
  kase("admin-clients/post-503-identity_unavailable", "/v1/admin/clients", adminClientsPost503IdentityUnavailable, true),
  kase("admin-clients/post-400-bad_request", "/v1/admin/clients", adminClientsPost400BadRequest, true),
  kase("admin-clients/post-201", "/v1/admin/clients", adminClientsPost201, true),
  kase("admin-clients/delete-401-token_invalid", "/v1/admin/clients/:id", adminClientsDelete401TokenInvalid, true),
  kase("admin-clients/delete-401-unauthorized", "/v1/admin/clients/:id", adminClientsDelete401Unauthorized, true),
  kase("admin-clients/delete-403-not_admin", "/v1/admin/clients/:id", adminClientsDelete403NotAdmin, true),
  kase("admin-clients/delete-404", "/v1/admin/clients/:id", adminClientsDelete404, true),
  kase("admin-clients/delete-429", "/v1/admin/clients/:id", adminClientsDelete429, true),
  kase("admin-clients/delete-503-identity_unavailable", "/v1/admin/clients/:id", adminClientsDelete503IdentityUnavailable, true),
  kase("admin-clients/delete-200", "/v1/admin/clients/:id", adminClientsDelete200, true),

  // X4 (12 §3 X4, §4).

  // X4 follow-up 3: the manual nightly-job-set trigger.
  kase("admin-nightly/tick-401-unauthorized", "/v1/admin/nightly/tick", adminNightlyTick401Unauthorized, true),
  kase("admin-nightly/tick-401-token_invalid", "/v1/admin/nightly/tick", adminNightlyTick401TokenInvalid, true),
  kase("admin-nightly/tick-503-identity_unavailable", "/v1/admin/nightly/tick", adminNightlyTick503IdentityUnavailable, true),
  kase("admin-nightly/tick-403-not_admin", "/v1/admin/nightly/tick", adminNightlyTick403NotAdmin, true),
  kase("admin-nightly/tick-429", "/v1/admin/nightly/tick", adminNightlyTick429, true),
  kase("admin-nightly/tick-200", "/v1/admin/nightly/tick", adminNightlyTick200, true),
  kase("admin-relabel-magic-thumbs/401-unauthorized", "/v1/admin/relabel-magic-thumbs", adminRelabelMagicThumbs401Unauthorized, true),
  kase("admin-layout-dates/401-unauthorized", "/v1/admin/layouts/dates", adminLayoutDates401Unauthorized, true),
  kase("admin-relabel-magic-thumbs/401-token_invalid", "/v1/admin/relabel-magic-thumbs", adminRelabelMagicThumbs401TokenInvalid, true),
  kase("admin-layout-dates/401-token_invalid", "/v1/admin/layouts/dates", adminLayoutDates401TokenInvalid, true),
  kase("admin-relabel-magic-thumbs/503-identity_unavailable", "/v1/admin/relabel-magic-thumbs", adminRelabelMagicThumbs503IdentityUnavailable, true),
  kase("admin-layout-dates/503-identity_unavailable", "/v1/admin/layouts/dates", adminLayoutDates503IdentityUnavailable, true),
  kase("admin-relabel-magic-thumbs/403-not_admin", "/v1/admin/relabel-magic-thumbs", adminRelabelMagicThumbs403NotAdmin, true),
  kase("admin-layout-dates/403-not_admin", "/v1/admin/layouts/dates", adminLayoutDates403NotAdmin, true),
  kase("admin-relabel-magic-thumbs/429", "/v1/admin/relabel-magic-thumbs", adminRelabelMagicThumbs429, true),
  kase("admin-layout-dates/429", "/v1/admin/layouts/dates", adminLayoutDates429, true),
  kase("admin-relabel-magic-thumbs/200", "/v1/admin/relabel-magic-thumbs", adminRelabelMagicThumbs200, true),
  kase("admin-layout-dates/200", "/v1/admin/layouts/dates", adminLayoutDates200, true),
];

// LDB-A4 follow-up: the client lane's own five 401 codes, swept over
// every route in the A-group (REQUIRED's shared 401/401/503 auth rows,
// conformance.test.ts). `bad_signature`/`unknown_client`/`client_revoked`/
// `stale_timestamp` fail inside `verifyClientRequest` before any DB
// write (steps 1-3, src/auth/client.ts) -- fully static headers, no
// per-run drift. `replay` alone needs a live signature (a frozen one
// would eventually fail on `stale_timestamp` instead, since the auth
// clock is always `systemClock`, never `TEST_CLOCK`) -- its `setup` step
// signs a harmless `GET /v1/me` with the SAME nonce (nonces are keyed
// only by (client_id, nonce), never by route) so consuming it can never
// have a side effect on the route actually under test.
export const CLIENT_LANE_CASES: ConformanceCase[] = [
  kase("me/401-bad_signature", "/v1/me", clMeBadSignature, true),
  kase("me/401-unknown_client", "/v1/me", clMeUnknownClient, true),
  kase("me/401-client_revoked", "/v1/me", clMeClientRevoked, true),
  kase("me/401-stale_timestamp", "/v1/me", clMeStaleTimestamp, true),
  kase("me/401-replay", "/v1/me", clMeReplay, true),
  kase("layouts-write/post-401-bad_signature", "/v1/layouts", clLayoutsWritePostBadSignature, true),
  kase("layouts-write/post-401-unknown_client", "/v1/layouts", clLayoutsWritePostUnknownClient, true),
  kase("layouts-write/post-401-client_revoked", "/v1/layouts", clLayoutsWritePostClientRevoked, true),
  kase("layouts-write/post-401-stale_timestamp", "/v1/layouts", clLayoutsWritePostStaleTimestamp, true),
  kase("layouts-write/post-401-replay", "/v1/layouts", clLayoutsWritePostReplay, true),
  kase("layouts-write/put-401-bad_signature", "/v1/layouts/:ref", clLayoutsWritePutBadSignature, true),
  kase("layouts-write/put-401-unknown_client", "/v1/layouts/:ref", clLayoutsWritePutUnknownClient, true),
  kase("layouts-write/put-401-client_revoked", "/v1/layouts/:ref", clLayoutsWritePutClientRevoked, true),
  kase("layouts-write/put-401-stale_timestamp", "/v1/layouts/:ref", clLayoutsWritePutStaleTimestamp, true),
  kase("layouts-write/put-401-replay", "/v1/layouts/:ref", clLayoutsWritePutReplay, true),
  kase("layouts-write/patch-401-bad_signature", "/v1/layouts/:ref", clLayoutsWritePatchBadSignature, true),
  kase("layouts-write/patch-401-unknown_client", "/v1/layouts/:ref", clLayoutsWritePatchUnknownClient, true),
  kase("layouts-write/patch-401-client_revoked", "/v1/layouts/:ref", clLayoutsWritePatchClientRevoked, true),
  kase("layouts-write/patch-401-stale_timestamp", "/v1/layouts/:ref", clLayoutsWritePatchStaleTimestamp, true),
  kase("layouts-write/patch-401-replay", "/v1/layouts/:ref", clLayoutsWritePatchReplay, true),
  kase("layouts-write/delete-401-bad_signature", "/v1/layouts/:ref", clLayoutsWriteDeleteBadSignature, true),
  kase("layouts-write/delete-401-unknown_client", "/v1/layouts/:ref", clLayoutsWriteDeleteUnknownClient, true),
  kase("layouts-write/delete-401-client_revoked", "/v1/layouts/:ref", clLayoutsWriteDeleteClientRevoked, true),
  kase("layouts-write/delete-401-stale_timestamp", "/v1/layouts/:ref", clLayoutsWriteDeleteStaleTimestamp, true),
  kase("layouts-write/delete-401-replay", "/v1/layouts/:ref", clLayoutsWriteDeleteReplay, true),
  kase("layouts-write/restore-401-bad_signature", "/v1/layouts/:ref/restore", clLayoutsWriteRestoreBadSignature, true),
  kase("layouts-write/restore-401-unknown_client", "/v1/layouts/:ref/restore", clLayoutsWriteRestoreUnknownClient, true),
  kase("layouts-write/restore-401-client_revoked", "/v1/layouts/:ref/restore", clLayoutsWriteRestoreClientRevoked, true),
  kase("layouts-write/restore-401-stale_timestamp", "/v1/layouts/:ref/restore", clLayoutsWriteRestoreStaleTimestamp, true),
  kase("layouts-write/restore-401-replay", "/v1/layouts/:ref/restore", clLayoutsWriteRestoreReplay, true),
  kase("layouts-write/transfer-401-bad_signature", "/v1/layouts/:ref/transfer", clLayoutsWriteTransferBadSignature, true),
  kase("layouts-write/transfer-401-unknown_client", "/v1/layouts/:ref/transfer", clLayoutsWriteTransferUnknownClient, true),
  kase("layouts-write/transfer-401-client_revoked", "/v1/layouts/:ref/transfer", clLayoutsWriteTransferClientRevoked, true),
  kase("layouts-write/transfer-401-stale_timestamp", "/v1/layouts/:ref/transfer", clLayoutsWriteTransferStaleTimestamp, true),
  kase("layouts-write/transfer-401-replay", "/v1/layouts/:ref/transfer", clLayoutsWriteTransferReplay, true),
  kase("layouts-like/put-401-bad_signature", "/v1/layouts/:ref/like", clLayoutsLikePutBadSignature, true),
  kase("layouts-like/put-401-unknown_client", "/v1/layouts/:ref/like", clLayoutsLikePutUnknownClient, true),
  kase("layouts-like/put-401-client_revoked", "/v1/layouts/:ref/like", clLayoutsLikePutClientRevoked, true),
  kase("layouts-like/put-401-stale_timestamp", "/v1/layouts/:ref/like", clLayoutsLikePutStaleTimestamp, true),
  kase("layouts-like/put-401-replay", "/v1/layouts/:ref/like", clLayoutsLikePutReplay, true),
  kase("layouts-like/delete-401-bad_signature", "/v1/layouts/:ref/like", clLayoutsLikeDeleteBadSignature, true),
  kase("layouts-like/delete-401-unknown_client", "/v1/layouts/:ref/like", clLayoutsLikeDeleteUnknownClient, true),
  kase("layouts-like/delete-401-client_revoked", "/v1/layouts/:ref/like", clLayoutsLikeDeleteClientRevoked, true),
  kase("layouts-like/delete-401-stale_timestamp", "/v1/layouts/:ref/like", clLayoutsLikeDeleteStaleTimestamp, true),
  kase("layouts-like/delete-401-replay", "/v1/layouts/:ref/like", clLayoutsLikeDeleteReplay, true),
  kase("admin-admins/get-401-bad_signature", "/v1/admin/admins", clAdminAdminsGetBadSignature, true),
  kase("admin-admins/get-401-unknown_client", "/v1/admin/admins", clAdminAdminsGetUnknownClient, true),
  kase("admin-admins/get-401-client_revoked", "/v1/admin/admins", clAdminAdminsGetClientRevoked, true),
  kase("admin-admins/get-401-stale_timestamp", "/v1/admin/admins", clAdminAdminsGetStaleTimestamp, true),
  kase("admin-admins/get-401-replay", "/v1/admin/admins", clAdminAdminsGetReplay, true),
  kase("admin-admins/post-401-bad_signature", "/v1/admin/admins", clAdminAdminsPostBadSignature, true),
  kase("admin-admins/post-401-unknown_client", "/v1/admin/admins", clAdminAdminsPostUnknownClient, true),
  kase("admin-admins/post-401-client_revoked", "/v1/admin/admins", clAdminAdminsPostClientRevoked, true),
  kase("admin-admins/post-401-stale_timestamp", "/v1/admin/admins", clAdminAdminsPostStaleTimestamp, true),
  kase("admin-admins/post-401-replay", "/v1/admin/admins", clAdminAdminsPostReplay, true),
  kase("admin-admins/delete-401-bad_signature", "/v1/admin/admins/:user_id", clAdminAdminsDeleteBadSignature, true),
  kase("admin-admins/delete-401-unknown_client", "/v1/admin/admins/:user_id", clAdminAdminsDeleteUnknownClient, true),
  kase("admin-admins/delete-401-client_revoked", "/v1/admin/admins/:user_id", clAdminAdminsDeleteClientRevoked, true),
  kase("admin-admins/delete-401-stale_timestamp", "/v1/admin/admins/:user_id", clAdminAdminsDeleteStaleTimestamp, true),
  kase("admin-admins/delete-401-replay", "/v1/admin/admins/:user_id", clAdminAdminsDeleteReplay, true),
  kase("admin-nightly/tick-401-bad_signature", "/v1/admin/nightly/tick", clAdminNightlyTickBadSignature, true),
  kase("admin-nightly/tick-401-unknown_client", "/v1/admin/nightly/tick", clAdminNightlyTickUnknownClient, true),
  kase("admin-nightly/tick-401-client_revoked", "/v1/admin/nightly/tick", clAdminNightlyTickClientRevoked, true),
  kase("admin-nightly/tick-401-stale_timestamp", "/v1/admin/nightly/tick", clAdminNightlyTickStaleTimestamp, true),
  kase("admin-nightly/tick-401-replay", "/v1/admin/nightly/tick", clAdminNightlyTickReplay, true),
  kase("admin-relabel-magic-thumbs/401-bad_signature", "/v1/admin/relabel-magic-thumbs", clAdminRelabelMagicThumbsBadSignature, true),
  kase("admin-layout-dates/401-bad_signature", "/v1/admin/layouts/dates", clAdminLayoutDatesBadSignature, true),
  kase("admin-relabel-magic-thumbs/401-unknown_client", "/v1/admin/relabel-magic-thumbs", clAdminRelabelMagicThumbsUnknownClient, true),
  kase("admin-layout-dates/401-unknown_client", "/v1/admin/layouts/dates", clAdminLayoutDatesUnknownClient, true),
  kase("admin-relabel-magic-thumbs/401-client_revoked", "/v1/admin/relabel-magic-thumbs", clAdminRelabelMagicThumbsClientRevoked, true),
  kase("admin-layout-dates/401-client_revoked", "/v1/admin/layouts/dates", clAdminLayoutDatesClientRevoked, true),
  kase("admin-relabel-magic-thumbs/401-stale_timestamp", "/v1/admin/relabel-magic-thumbs", clAdminRelabelMagicThumbsStaleTimestamp, true),
  kase("admin-layout-dates/401-stale_timestamp", "/v1/admin/layouts/dates", clAdminLayoutDatesStaleTimestamp, true),
  kase("admin-relabel-magic-thumbs/401-replay", "/v1/admin/relabel-magic-thumbs", clAdminRelabelMagicThumbsReplay, true),
  kase("admin-layout-dates/401-replay", "/v1/admin/layouts/dates", clAdminLayoutDatesReplay, true),
  kase("admin-clients/get-401-bad_signature", "/v1/admin/clients", clAdminClientsGetBadSignature, true),
  kase("admin-clients/get-401-unknown_client", "/v1/admin/clients", clAdminClientsGetUnknownClient, true),
  kase("admin-clients/get-401-client_revoked", "/v1/admin/clients", clAdminClientsGetClientRevoked, true),
  kase("admin-clients/get-401-stale_timestamp", "/v1/admin/clients", clAdminClientsGetStaleTimestamp, true),
  kase("admin-clients/get-401-replay", "/v1/admin/clients", clAdminClientsGetReplay, true),
  kase("admin-clients/post-401-bad_signature", "/v1/admin/clients", clAdminClientsPostBadSignature, true),
  kase("admin-clients/post-401-unknown_client", "/v1/admin/clients", clAdminClientsPostUnknownClient, true),
  kase("admin-clients/post-401-client_revoked", "/v1/admin/clients", clAdminClientsPostClientRevoked, true),
  kase("admin-clients/post-401-stale_timestamp", "/v1/admin/clients", clAdminClientsPostStaleTimestamp, true),
  kase("admin-clients/post-401-replay", "/v1/admin/clients", clAdminClientsPostReplay, true),
  kase("admin-clients/delete-401-bad_signature", "/v1/admin/clients/:id", clAdminClientsDeleteBadSignature, true),
  kase("admin-clients/delete-401-unknown_client", "/v1/admin/clients/:id", clAdminClientsDeleteUnknownClient, true),
  kase("admin-clients/delete-401-client_revoked", "/v1/admin/clients/:id", clAdminClientsDeleteClientRevoked, true),
  kase("admin-clients/delete-401-stale_timestamp", "/v1/admin/clients/:id", clAdminClientsDeleteStaleTimestamp, true),
  kase("admin-clients/delete-401-replay", "/v1/admin/clients/:id", clAdminClientsDeleteReplay, true),
];

// L5 moderation: order matters -- "admin-link-queue/get-200" and
// "admin-bans/get-200" must run before anything else here creates a
// row in their own table (the empty-list case would otherwise see
// whatever an earlier case left behind); every other case either creates
// its own state via its own `setup` or names a ref/id that deliberately
// never exists.
export const MODERATION_CASES: ConformanceCase[] = [
  kase("admin-link-queue/get-200", "/v1/admin/link-queue", modAdminLinkQueueGet200, true),
  kase("admin-bans/get-200", "/v1/admin/bans", modAdminBansGet200, true),
  kase("admin-bans/put-201", "/v1/admin/bans/:user_id", modAdminBansPut201, true),
  kase("admin-bans/put-200-idempotent", "/v1/admin/bans/:user_id", modAdminBansPut200Idempotent, true),
  kase("admin-bans/put-409-cannot_ban_admin", "/v1/admin/bans/:user_id", modAdminBansPut409CannotBanAdmin, true),
  kase("admin-bans/put-401-unauthorized", "/v1/admin/bans/:user_id", modAdminBansPut401Unauthorized, true),
  kase("admin-bans/put-403-not_admin", "/v1/admin/bans/:user_id", modAdminBansPut403NotAdmin, true),
  kase("admin-bans/delete-200", "/v1/admin/bans/:user_id", modAdminBansDelete200, true),
  kase("admin-bans/delete-404", "/v1/admin/bans/:user_id", modAdminBansDelete404, true),
  kase("admin-bans/delete-401-unauthorized", "/v1/admin/bans/:user_id", modAdminBansDelete401Unauthorized, true),
  kase("admin-bans/delete-403-not_admin", "/v1/admin/bans/:user_id", modAdminBansDelete403NotAdmin, true),
  kase("admin-bans/get-401-unauthorized", "/v1/admin/bans", modAdminBansGet401Unauthorized, true),
  kase("admin-bans/get-403-not_admin", "/v1/admin/bans", modAdminBansGet403NotAdmin, true),
  kase("admin-authors/put-200", "/v1/admin/authors/:user_id", modAdminAuthorsPut200, true),
  kase("admin-authors/put-400-bad_request", "/v1/admin/authors/:user_id", modAdminAuthorsPut400BadRequest, true),
  kase("admin-authors/put-404", "/v1/admin/authors/:user_id", modAdminAuthorsPut404, true),
  kase("admin-authors/put-401-unauthorized", "/v1/admin/authors/:user_id", modAdminAuthorsPut401Unauthorized, true),
  kase("admin-authors/put-403-not_admin", "/v1/admin/authors/:user_id", modAdminAuthorsPut403NotAdmin, true),
  kase("layouts-link/put-202", "/v1/layouts/:ref/link", modLayoutsLinkPut202, true),
  kase("layouts-link/get-200-pending", "/v1/layouts/:ref/link", modLayoutsLinkGet200Pending, true),
  kase("layouts-link/put-202-admin-pending", "/v1/layouts/:ref/link", modLayoutsLinkPut202AdminPending, true),
  kase("layouts-link/delete-200", "/v1/layouts/:ref/link", modLayoutsLinkDelete200, true),
  kase("layouts-link/put-400-invalid_link", "/v1/layouts/:ref/link", modLayoutsLinkPut400InvalidLink, true),
  kase("layouts-link/put-400-bad_request", "/v1/layouts/:ref/link", modLayoutsLinkPut400BadRequest, true),
  kase("layouts-link/put-403-not_owner", "/v1/layouts/:ref/link", modLayoutsLinkPut403NotOwner, true),
  kase("layouts-link/put-404", "/v1/layouts/:ref/link", modLayoutsLinkPut404, true),
  kase("layouts-link/get-403-not_owner", "/v1/layouts/:ref/link", modLayoutsLinkGet403NotOwner, true),
  kase("layouts-link/get-404", "/v1/layouts/:ref/link", modLayoutsLinkGet404, true),
  kase("layouts-link/delete-403-not_owner", "/v1/layouts/:ref/link", modLayoutsLinkDelete403NotOwner, true),
  kase("layouts-link/delete-404", "/v1/layouts/:ref/link", modLayoutsLinkDelete404, true),
  kase("layouts-link/put-401-unauthorized", "/v1/layouts/:ref/link", modLayoutsLinkPut401Unauthorized, true),
  kase("layouts-link/get-401-unauthorized", "/v1/layouts/:ref/link", modLayoutsLinkGet401Unauthorized, true),
  kase("layouts-link/delete-401-unauthorized", "/v1/layouts/:ref/link", modLayoutsLinkDelete401Unauthorized, true),
  kase("admin-link-queue/get-400-bad_request", "/v1/admin/link-queue", modAdminLinkQueueGet400BadRequest, true),
  kase("admin-link-queue/get-401-unauthorized", "/v1/admin/link-queue", modAdminLinkQueueGet401Unauthorized, true),
  kase("admin-link-queue/get-403-not_admin", "/v1/admin/link-queue", modAdminLinkQueueGet403NotAdmin, true),
  kase("admin-link-queue/approve-404", "/v1/admin/link-queue/:id/approve", modAdminLinkQueueApprove404, true),
  kase("admin-link-queue/approve-401-unauthorized", "/v1/admin/link-queue/:id/approve", modAdminLinkQueueApprove401Unauthorized, true),
  kase("admin-link-queue/approve-403-not_admin", "/v1/admin/link-queue/:id/approve", modAdminLinkQueueApprove403NotAdmin, true),
  kase("admin-link-queue/reject-404", "/v1/admin/link-queue/:id/reject", modAdminLinkQueueReject404, true),
  kase("admin-link-queue/reject-400-bad_request", "/v1/admin/link-queue/:id/reject", modAdminLinkQueueReject400BadRequest, true),
  kase("admin-link-queue/reject-401-unauthorized", "/v1/admin/link-queue/:id/reject", modAdminLinkQueueReject401Unauthorized, true),
  kase("admin-link-queue/reject-403-not_admin", "/v1/admin/link-queue/:id/reject", modAdminLinkQueueReject403NotAdmin, true),
  // WPM records: "admin-wpm-queue/get-200" (the empty queue) runs before any
  // case here that submits one; "wpm/get-*" run after "admin-wpm/post-201"
  // has approved the record they read.
  kase("admin-wpm-queue/get-200", "/v1/admin/wpm-queue", wpmFxAdminWpmQueueGet200, true),
  kase("wpm/discord-message-401", "/v1/wpm/submissions/:id/discord-message", wpmDiscordMessage401, true),
  kase("wpm/discord-message-404", "/v1/wpm/submissions/:id/discord-message", wpmDiscordMessage404, true),
  kase("wpm/submission-401", "/v1/wpm/submissions/:id", wpmSubmission401, true),
  kase("wpm/submission-404", "/v1/wpm/submissions/:id", wpmSubmission404, true),
  kase("wpm/post-202", "/v1/wpm", wpmFxWpmPost202, true),
  kase("wpm/post-202-admin-pending", "/v1/wpm", wpmFxWpmPost202AdminPending, true),
  kase("wpm/post-400-bad_request", "/v1/wpm", wpmFxWpmPost400BadRequest, true),
  kase("wpm/post-400-invalid_wpm", "/v1/wpm", wpmFxWpmPost400InvalidWpm, true),
  kase("wpm/post-400-invalid_proof", "/v1/wpm", wpmFxWpmPost400InvalidProof, true),
  kase("wpm/post-401-unauthorized", "/v1/wpm", wpmFxWpmPost401Unauthorized, true),
  kase("wpm/post-404", "/v1/wpm", wpmFxWpmPost404, true),
  kase("admin-wpm/post-201", "/v1/admin/wpm", wpmFxAdminWpmPost201, true),
  kase("admin-wpm/post-400-bad_request", "/v1/admin/wpm", wpmFxAdminWpmPost400BadRequest, true),
  kase("admin-wpm/post-401-unauthorized", "/v1/admin/wpm", wpmFxAdminWpmPost401Unauthorized, true),
  kase("admin-wpm/post-403-not_admin", "/v1/admin/wpm", wpmFxAdminWpmPost403NotAdmin, true),
  kase("admin-wpm/post-404", "/v1/admin/wpm", wpmFxAdminWpmPost404, true),
  kase("admin-discord-users/refresh-200", "/v1/admin/discord-users/refresh", dcFxRefresh200, true),
  kase("admin-discord-users/refresh-400-bad_request", "/v1/admin/discord-users/refresh", dcFxRefresh400, true),
  kase("admin-discord-users/refresh-401-unauthorized", "/v1/admin/discord-users/refresh", dcFxRefresh401, true),
  kase("admin-discord-users/refresh-403-not_admin", "/v1/admin/discord-users/refresh", dcFxRefresh403, true),
  kase("wpm/get-200", "/v1/wpm", wpmFxWpmGet200, true),
  kase("wpm/get-304", "/v1/wpm", wpmFxWpmGet304, true),
  kase("wpm/get-400-bad_request", "/v1/wpm", wpmFxWpmGet400BadRequest, true),
  kase("wpm/get-404", "/v1/wpm", wpmFxWpmGet404, true),
  kase("admin-wpm-queue/get-400-bad_request", "/v1/admin/wpm-queue", wpmFxAdminWpmQueueGet400BadRequest, true),
  kase("admin-wpm-queue/get-401-unauthorized", "/v1/admin/wpm-queue", wpmFxAdminWpmQueueGet401Unauthorized, true),
  kase("admin-wpm-queue/get-403-not_admin", "/v1/admin/wpm-queue", wpmFxAdminWpmQueueGet403NotAdmin, true),
  kase("admin-wpm-queue/approve-401-unauthorized", "/v1/admin/wpm-queue/:id/approve", wpmFxAdminWpmQueueApprove401Unauthorized, true),
  kase("admin-wpm-queue/approve-403-not_admin", "/v1/admin/wpm-queue/:id/approve", wpmFxAdminWpmQueueApprove403NotAdmin, true),
  kase("admin-wpm-queue/approve-404", "/v1/admin/wpm-queue/:id/approve", wpmFxAdminWpmQueueApprove404, true),
  kase("admin-wpm-queue/reject-400-bad_request", "/v1/admin/wpm-queue/:id/reject", wpmFxAdminWpmQueueReject400BadRequest, true),
  kase("admin-wpm-queue/reject-401-unauthorized", "/v1/admin/wpm-queue/:id/reject", wpmFxAdminWpmQueueReject401Unauthorized, true),
  kase("admin-wpm-queue/reject-403-not_admin", "/v1/admin/wpm-queue/:id/reject", wpmFxAdminWpmQueueReject403NotAdmin, true),
  kase("admin-wpm-queue/reject-404", "/v1/admin/wpm-queue/:id/reject", wpmFxAdminWpmQueueReject404, true),
  // Layout comments: "admin-comment-queue/get-200" (the empty queue) runs before any
  // case here that submits one; the public and own reads run after the cases
  // that write the comment they read.
  kase("comment-counts/get-200", "/v1/comment-counts", cmtFxCommentCountsGet200, true),
  kase("admin-comment-queue/get-200", "/v1/admin/comment-queue", cmtFxAdminCommentQueueGet200, true),
  kase("layouts-comment/put-202", "/v1/layouts/:ref/comment", cmtFxLayoutsCommentPut202, true),
  kase("layouts-comment/put-202-admin-pending", "/v1/layouts/:ref/comment", cmtFxLayoutsCommentPut202AdminPending, true),
  kase("layouts-comment/put-400-bad_request", "/v1/layouts/:ref/comment", cmtFxLayoutsCommentPut400BadRequest, true),
  kase("layouts-comment/put-400-invalid_comment", "/v1/layouts/:ref/comment", cmtFxLayoutsCommentPut400InvalidComment, true),
  kase("layouts-comment/put-401-unauthorized", "/v1/layouts/:ref/comment", cmtFxLayoutsCommentPut401Unauthorized, true),
  kase("layouts-comment/put-404", "/v1/layouts/:ref/comment", cmtFxLayoutsCommentPut404, true),
  kase("layouts-comment/get-200", "/v1/layouts/:ref/comment", cmtFxLayoutsCommentGet200, true),
  kase("layouts-comment/get-401-unauthorized", "/v1/layouts/:ref/comment", cmtFxLayoutsCommentGet401Unauthorized, true),
  kase("layouts-comment/get-404", "/v1/layouts/:ref/comment", cmtFxLayoutsCommentGet404, true),
  kase("layouts-comment/delete-204", "/v1/layouts/:ref/comment", cmtFxLayoutsCommentDelete204, true),
  kase("layouts-comment/delete-401-unauthorized", "/v1/layouts/:ref/comment", cmtFxLayoutsCommentDelete401Unauthorized, true),
  kase("layouts-comment/delete-404", "/v1/layouts/:ref/comment", cmtFxLayoutsCommentDelete404, true),
  kase("layouts-comments/get-200", "/v1/layouts/:ref/comments", cmtFxLayoutsCommentsGet200, true),
  kase("layouts-comments/get-304", "/v1/layouts/:ref/comments", cmtFxLayoutsCommentsGet304, true),
  kase("layouts-comments/get-404", "/v1/layouts/:ref/comments", cmtFxLayoutsCommentsGet404, true),
  kase("layouts-comments/get-400-bad_request", "/v1/layouts/:ref/comments", cmtFxLayoutsCommentsGet400BadRequest, true),
  kase("layouts-comments/get-200-sort-newest", "/v1/layouts/:ref/comments", cmtFxLayoutsCommentsGet200SortNewest, true),
  kase("comments/get-200", "/v1/comments", cmtFxCommentsGet200, true),
  kase("comments/get-400-bad_request", "/v1/comments", cmtFxCommentsGet400BadRequest, true),
  kase("admin-comment-queue/get-400-bad_request", "/v1/admin/comment-queue", cmtFxAdminCommentQueueGet400BadRequest, true),
  kase("admin-comment-queue/get-401-unauthorized", "/v1/admin/comment-queue", cmtFxAdminCommentQueueGet401Unauthorized, true),
  kase("admin-comment-queue/get-403-not_admin", "/v1/admin/comment-queue", cmtFxAdminCommentQueueGet403NotAdmin, true),
  kase("admin-comment-queue/approve-401-unauthorized", "/v1/admin/comment-queue/:id/approve", cmtFxAdminCommentQueueApprove401Unauthorized, true),
  kase("admin-comment-queue/approve-403-not_admin", "/v1/admin/comment-queue/:id/approve", cmtFxAdminCommentQueueApprove403NotAdmin, true),
  kase("admin-comment-queue/approve-404", "/v1/admin/comment-queue/:id/approve", cmtFxAdminCommentQueueApprove404, true),
  kase("admin-comment-queue/reject-401-unauthorized", "/v1/admin/comment-queue/:id/reject", cmtFxAdminCommentQueueReject401Unauthorized, true),
  kase("admin-comment-queue/reject-403-not_admin", "/v1/admin/comment-queue/:id/reject", cmtFxAdminCommentQueueReject403NotAdmin, true),
  kase("admin-comment-queue/reject-404", "/v1/admin/comment-queue/:id/reject", cmtFxAdminCommentQueueReject404, true),
  kase("admin-comment-queue/reject-400-bad_request", "/v1/admin/comment-queue/:id/reject", cmtFxAdminCommentQueueReject400BadRequest, true),
  kase("admin-comments/remove-401-unauthorized", "/v1/admin/comments/:id/remove", cmtFxAdminCommentsRemove401Unauthorized, true),
  kase("admin-comments/remove-403-not_admin", "/v1/admin/comments/:id/remove", cmtFxAdminCommentsRemove403NotAdmin, true),
  kase("admin-comments/remove-404", "/v1/admin/comments/:id/remove", cmtFxAdminCommentsRemove404, true),
  kase("admin-comments/remove-400-bad_request", "/v1/admin/comments/:id/remove", cmtFxAdminCommentsRemove400BadRequest, true),
  kase("layouts-comment-like/put-204", "/v1/layouts/:ref/comments/:author_id/like", cmtFxLayoutsCommentLikePut204, true),
  kase("layouts-comment-like/put-400-bad_request", "/v1/layouts/:ref/comments/:author_id/like", cmtFxLayoutsCommentLikePut400BadRequest, true),
  kase("layouts-comment-like/put-400-own_comment", "/v1/layouts/:ref/comments/:author_id/like", cmtFxLayoutsCommentLikePut400OwnComment, true),
  kase("layouts-comment-like/put-401-unauthorized", "/v1/layouts/:ref/comments/:author_id/like", cmtFxLayoutsCommentLikePut401Unauthorized, true),
  kase("layouts-comment-like/put-404", "/v1/layouts/:ref/comments/:author_id/like", cmtFxLayoutsCommentLikePut404, true),
  kase("layouts-comment-like/delete-204", "/v1/layouts/:ref/comments/:author_id/like", cmtFxLayoutsCommentLikeDelete204, true),
  kase("layouts-comment-like/delete-401-unauthorized", "/v1/layouts/:ref/comments/:author_id/like", cmtFxLayoutsCommentLikeDelete401Unauthorized, true),
  kase("me-comments/get-200", "/v1/me/comments", cmtFxMeCommentsGet200, true),
  kase("me-comments/get-401-unauthorized", "/v1/me/comments", cmtFxMeCommentsGet401Unauthorized, true),
  kase("me-comment-likes/get-200", "/v1/me/comment-likes", cmtFxMeCommentLikesGet200, true),
  kase("me-comment-likes/get-401-unauthorized", "/v1/me/comment-likes", cmtFxMeCommentLikesGet401Unauthorized, true),
  // The cutover follow-up (design/layout-db/23-geometry.md): placed dead
  // last, same as every other row here -- its 200 case performs a REAL
  // dump write (R2 + import_state), which no earlier-recorded fixture
  // (meta/200, the dump.test.ts suite's own routes, etc.) ever re-reads.
  kase("admin-dump/post-200", "/v1/admin/dump", modAdminDumpPost200, true),
  kase("admin-dump/post-401-unauthorized", "/v1/admin/dump", modAdminDumpPost401Unauthorized, true),
  kase("admin-dump/post-403-not_admin", "/v1/admin/dump", modAdminDumpPost403NotAdmin, true),
  kase("admin-magic-seed/post-400-bad_request", "/v1/admin/magic-seed", modAdminMagicSeedPost400, true),
  kase("admin-magic-seed/post-401-unauthorized", "/v1/admin/magic-seed", modAdminMagicSeedPost401, true),
  kase("admin-magic-seed/post-403-not_admin", "/v1/admin/magic-seed", modAdminMagicSeedPost403, true),
];

export const CASES: ConformanceCase[] = [
  kase("meta/200", "/v1/meta", metaOk),
  kase("meta/304", "/v1/meta", meta304),
  kase("me/401", "/v1/me", me401),

  kase("layouts-list/200", "/v1/layouts", layoutsListOk),
  kase("layouts-list/400-bad_request", "/v1/layouts", layoutsListBadLimit),
  kase("layouts-list/400-unknown_format", "/v1/layouts", layoutsListBadFormat),
  kase("layouts-list/304", "/v1/layouts", layoutsList304),

  kase("layouts-detail/200", "/v1/layouts/:ref", layoutsDetailOk),
  kase("layouts-detail/400-cmini", "/v1/layouts/:ref", layoutsDetail400Cmini),
  kase("layouts-detail/404", "/v1/layouts/:ref", layoutsDetail404),
  kase("layouts-detail/400-unknown_format", "/v1/layouts/:ref", layoutsDetailBadFormat),

  kase("layouts-likes/200", "/v1/layouts/:ref/likes", layoutsLikesOk),
  kase("layouts-likes/404", "/v1/layouts/:ref/likes", layoutsLikes404),

  kase("layouts-history/200", "/v1/layouts/:ref/history", layoutsHistoryOk),
  kase("layouts-history/404", "/v1/layouts/:ref/history", layoutsHistory404),

  kase("layouts-rev/200", "/v1/layouts/:ref/rev/:n", layoutsRevOk),
  kase("layouts-rev/404", "/v1/layouts/:ref/rev/:n", layoutsRev404),
  kase("layouts-rev/400-bad_request", "/v1/layouts/:ref/rev/:n", layoutsRevBadN),
  kase("layouts-rev/400-unknown_format", "/v1/layouts/:ref/rev/:n", layoutsRevBadFormat),

  kase("authors-list/200", "/v1/authors", authorsListOk),
  kase("authors-list/304", "/v1/authors", authorsList304),
  kase("authors-list/400", "/v1/authors", authorsList400),
  kase("authors-detail/200", "/v1/authors/:user_id", authorsDetailOk),
  kase("authors-detail/404", "/v1/authors/:user_id", authorsDetail404),

  kase("formats-list/200", "/v1/formats", formatsListOk),
  kase("formats-schema/200", "/v1/formats/:name/:major/schema.json", formatsSchemaOk),
  kase("formats-schema/404", "/v1/formats/:name/:major/schema.json", formatsSchema404),

  kase("changes/200", "/v1/changes", changesOk),
  kase("changes/304", "/v1/changes", changes304),
  kase("changes/400-bad_request-since", "/v1/changes", changesBadSince),
  kase("changes/400-bad_request-kinds", "/v1/changes", changesBadKinds),
  kase("changes/200-layout", "/v1/changes", changesOkLayout),
  kase("changes/200-actor", "/v1/changes", changesOkActor),
  kase("changes/404", "/v1/changes", changes404),

  kase("changelog/200", "/admin/changelog", changelogOk),
  kase("changelog/304", "/admin/changelog", changelog304),
  kase("changelog/400-bad_request", "/admin/changelog", changelogBadRequest),
  kase("changelog/404", "/admin/changelog", changelog404),

  // No dump exists in the conformance seed (`seedUpstream100()` runs only
  // the cmini import tick, never the `0 3 * * *` dump cron) -- every dump
  // route 404s deterministically (07 §6 S7).
  kase("dump/404", "/v1/dump", dump404),
  kase("dump-latest/404", "/v1/dump/latest.json", dumpLatest404),
  kase("dump-key/404", "/v1/dump/:key", dumpKey404),
  kase("dump-monthly/404", "/v1/dump/monthly/:key", dumpMonthly404),

  kase("layouts-write/post-201", "/v1/layouts", layoutsWritePostOk, true),
  kase("layouts-write/post-400-invalid_name", "/v1/layouts", layoutsWritePostInvalidName, true),
  kase("layouts-write/post-409-name_taken", "/v1/layouts", layoutsWritePostNameTaken, true),
  kase("layouts-write/put-200", "/v1/layouts/:ref", layoutsWritePutOk, true),
  kase("layouts-write/put-409-stale", "/v1/layouts/:ref", layoutsWritePutStale, true),
  kase("layouts-write/delete-200", "/v1/layouts/:ref", layoutsWriteDeleteOk, true),
  kase("layouts-write/restore-200", "/v1/layouts/:ref/restore", layoutsWriteRestoreOk, true),
  kase("layouts-write/restore-400-not_deleted", "/v1/layouts/:ref/restore", layoutsWriteRestoreNotDeleted, true),
  kase("layouts-write/transfer-200", "/v1/layouts/:ref/transfer", layoutsWriteTransferOk, true),

  kase("admin-admins/200", "/v1/admin/admins", adminAdminsOk, true),
  kase("admin-admins/403", "/v1/admin/admins", adminAdminsForbidden, true),
  kase("admin-admins/401", "/v1/admin/admins", adminAdminsUnauthorized, true),

  // 10 C1: same GET-only shape as admin-admins above.
  kase("admin-clients/200", "/v1/admin/clients", adminClientsOk, true),
  kase("admin-clients/403", "/v1/admin/clients", adminClientsForbidden, true),
  kase("admin-clients/401", "/v1/admin/clients", adminClientsUnauthorized, true),

  // [LDB-A11] [LDB-A13] rogue-trusted-client hardening (2026-09-13):
  // suspend/reactivate/revert -- declared AFTER admin-clients/200's own
  // listing snapshot above (which pins `conformance-client-suspend-1` as
  // still `active`), since `suspend-200` mutates it.
  kase("admin-clients/suspend-200", "/v1/admin/clients/:id/suspend", adminClientsSuspend200, true),
  kase("admin-clients/suspend-401-unauthorized", "/v1/admin/clients/:id/suspend", adminClientsSuspend401Unauthorized, true),
  kase("admin-clients/suspend-403-not_admin", "/v1/admin/clients/:id/suspend", adminClientsSuspend403NotAdmin, true),
  kase("admin-clients/suspend-404", "/v1/admin/clients/:id/suspend", adminClientsSuspend404, true),
  kase("admin-clients/suspend-409-client_already_revoked", "/v1/admin/clients/:id/suspend", adminClientsSuspend409ClientAlreadyRevoked, true),
  kase("admin-clients/reactivate-200", "/v1/admin/clients/:id/reactivate", adminClientsReactivate200, true),
  kase("admin-clients/reactivate-401-unauthorized", "/v1/admin/clients/:id/reactivate", adminClientsReactivate401Unauthorized, true),
  kase("admin-clients/reactivate-403-not_admin", "/v1/admin/clients/:id/reactivate", adminClientsReactivate403NotAdmin, true),
  kase("admin-clients/reactivate-404", "/v1/admin/clients/:id/reactivate", adminClientsReactivate404, true),
  kase("admin-clients/reactivate-409-client_already_revoked", "/v1/admin/clients/:id/reactivate", adminClientsReactivate409ClientAlreadyRevoked, true),
  kase("admin-clients/revert-200", "/v1/admin/clients/:id/revert", adminClientsRevert200, true),
  kase("admin-clients/revert-400-bad_request", "/v1/admin/clients/:id/revert", adminClientsRevert400BadRequest, true),
  kase("admin-clients/revert-401-unauthorized", "/v1/admin/clients/:id/revert", adminClientsRevert401Unauthorized, true),
  kase("admin-clients/revert-403-not_admin", "/v1/admin/clients/:id/revert", adminClientsRevert403NotAdmin, true),
  kase("admin-clients/revert-404", "/v1/admin/clients/:id/revert", adminClientsRevert404, true),

  kase("me/200-signed", "/v1/me", me200Signed, true),

  // T4: each case creates its own record via its own `request.setup` (see
  // conformance.test.ts's seedWriteFixtures comment) -- no shared seed, no
  // ordering dependency between these three.
  kase("layouts-write/patch-400-bad_request", "/v1/layouts/:ref", layoutsWritePatchBadRequest, true),
  kase("layouts-write/patch-200", "/v1/layouts/:ref", layoutsWritePatchOk, true),

  kase("layouts-like/put-200", "/v1/layouts/:ref/like", layoutsLikePutOk, true),
  kase("layouts-like/delete-200", "/v1/layouts/:ref/like", layoutsLikeDeleteOk, true),
  kase("layouts-like/put-400-qwerty", "/v1/layouts/:ref/like", layoutsLikeQwerty, true),

  kase("ratelimit/429", "/v1/layouts", ratelimit429, true),

  // X1: the stream's 200 (headers + first-frame shape only, no body
  // comparison -- an open SSE response can't be byte-pinned) and its
  // Free-plan 503 (conformance.test.ts's own `it()` loop toggles
  // `STREAM_MAX_MS` around this one case's id, see there).

  ...T6_CASES,

  ...CLIENT_LANE_CASES,

  ...MODERATION_CASES,
  // API 1.45 (docs/decisions/34-typegg-donations.md): what a request without the portal's signature sees. The service lane
  // itself (a signed typegg:donate client and a bucket) is exercised end to end by tests/api/typegg.test.ts (LDB-TG*).
  kase("typegg/list-200", "/v1/typegg/donations", typeggList200),
  kase("typegg/file-400-bad_request", "/v1/typegg/donations/:username/:kind", typeggFile400),
  kase("typegg/file-404", "/v1/typegg/donations/:username/:kind", typeggFile404),
  kase("typegg/uploads-401-unauthorized", "/v1/typegg/uploads", typeggUploads401),
  kase("typegg/uploads-403-missing_cap", "/v1/typegg/uploads", typeggUploads403, true),
  kase("typegg/donations-401-unauthorized", "/v1/typegg/donations", typeggDonations401),
  kase("typegg/donations-403-missing_cap", "/v1/typegg/donations", typeggDonations403, true),
  kase("typegg/withdraw-401-unauthorized", "/v1/typegg/donations/:typeggUserId", typeggWithdraw401),
  kase("typegg/withdraw-403-missing_cap", "/v1/typegg/donations/:typeggUserId", typeggWithdraw403, true),
  kase("admin-comment-queue/reopen-401-unauthorized", "/v1/admin/comment-queue/:id/reopen", commentreopen401, true),
  kase("admin-comment-queue/reopen-403-not_admin", "/v1/admin/comment-queue/:id/reopen", commentreopen403, true),
  kase("admin-comment-queue/reopen-404-not_found", "/v1/admin/comment-queue/:id/reopen", commentreopen404, true),
  kase("admin-comment-queue/history-401-unauthorized", "/v1/admin/comment-queue/:id/history", commenthistory401, true),
  kase("admin-comment-queue/history-403-not_admin", "/v1/admin/comment-queue/:id/history", commenthistory403, true),
  kase("admin-comment-queue/history-404-not_found", "/v1/admin/comment-queue/:id/history", commenthistory404, true),
  kase("admin-wpm-queue/reopen-401-unauthorized", "/v1/admin/wpm-queue/:id/reopen", wpmreopen401, true),
  kase("admin-wpm-queue/reopen-403-not_admin", "/v1/admin/wpm-queue/:id/reopen", wpmreopen403, true),
  kase("admin-wpm-queue/reopen-404-not_found", "/v1/admin/wpm-queue/:id/reopen", wpmreopen404, true),
  kase("admin-wpm-queue/history-401-unauthorized", "/v1/admin/wpm-queue/:id/history", wpmhistory401, true),
  kase("admin-wpm-queue/history-403-not_admin", "/v1/admin/wpm-queue/:id/history", wpmhistory403, true),
  kase("admin-wpm-queue/history-404-not_found", "/v1/admin/wpm-queue/:id/history", wpmhistory404, true),
];

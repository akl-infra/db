// D1 implementation of `AuthStore` (src/store/port.ts). Owner: P1 agent B
// (design/p1-briefs.md). The SQL is today's, moved verbatim from auth/*.ts
// and core/{ratelimit,idempotency}.ts.
import type { AuthCacheRow, AuthStore } from "../port";
import type { ClientRow } from "../../core/clients";
import type { IdempotencyRow } from "../../core/idempotency";

const CACHE_FAILURE_SQL = `INSERT INTO auth_cache (token_hash, user_id, name, app_id, ok, expires_at) VALUES (?, NULL, NULL, NULL, 0, ?)
         ON CONFLICT(token_hash) DO UPDATE SET user_id = NULL, name = NULL, app_id = NULL, ok = 0, expires_at = excluded.expires_at`;

// Mirrors the reservation status in core/idempotency.ts (PENDING_STATUS).
const PENDING_STATUS = 0;

// ASCII-only lowering (A-Z): the compare `X-Akl-Actor-Name` is held to (its charset is lowercase already).
function asciiLower(s: string): string {
  return s.replace(/[A-Z]/g, (c) => c.toLowerCase());
}

export function d1AuthStore(db: D1Database): AuthStore {
  return {
    async client(id) {
      return await db
        .prepare("SELECT id, pubkey, owner_user_id, caps, status FROM clients WHERE id = ?")
        .bind(id)
        .first<Pick<ClientRow, "id" | "pubkey" | "owner_user_id" | "caps" | "status">>();
    },
    async insertNonce(clientId, nonce, at) {
      try {
        await db.prepare("INSERT INTO nonces (client_id, nonce, at) VALUES (?, ?, ?)").bind(clientId, nonce, at).run();
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (/UNIQUE constraint failed: nonces/.test(msg)) return false;
        throw e;
      }
      return true;
    },
    async pruneNonces(beforeIso) {
      await db.prepare("DELETE FROM nonces WHERE at < ?").bind(beforeIso).run();
    },
    async touchClientAuthor(userId, at, staleBefore, actorName) {
      const known = await db
        .prepare("SELECT name, last_seen_at, name_source FROM authors WHERE user_id = ?")
        .bind(userId)
        .first<{ name: string; last_seen_at: string | null; name_source: string }>();
      const due = !known || known.last_seen_at === null || known.last_seen_at < staleBefore;
      // [LDB-A20] A validated actor name that really differs (ASCII case-insensitively) from the stored one, on a row
      // nobody admin-named: ONE conditional UPDATE, the sign-in rename (`name_source = 'user'`), that also moves
      // `last_seen_at` to `at` (never backwards), because `authors_head_on_rename` takes `modified_at` from it. `name IS ?` is the compare-and-set: an admin rename or a sign-in landing between the
      // read above and this write makes it match nothing, and that write wins.
      if (known && actorName && known.name_source !== "admin" && asciiLower(known.name) !== actorName) {
        const renamed = await db
          .prepare(
            `UPDATE authors SET name = ?1, name_source = 'user',
               last_seen_at = CASE WHEN last_seen_at IS NULL OR last_seen_at < ?2 THEN ?2 ELSE last_seen_at END
             WHERE user_id = ?3 AND name_source <> 'admin' AND name IS ?4
             RETURNING name`,
          )
          .bind(actorName, at, userId, known.name)
          .first<{ name: string }>();
        if (renamed) return renamed.name;
        return (await db.prepare("SELECT name FROM authors WHERE user_id = ?").bind(userId).first<{ name: string }>())?.name ?? null;
      }
      let name = known?.name;
      if (due) {
        // A new author takes the validated actor name when there is one (LDB-A20), else the id placeholder.
        const authorRow = await db
          .prepare(
            `INSERT INTO authors (user_id, name, first_seen_at, last_seen_at, name_source) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET last_seen_at = excluded.last_seen_at
         WHERE authors.last_seen_at IS NULL OR authors.last_seen_at < ?
         RETURNING name`,
          )
          .bind(userId, actorName || userId, at, at, actorName ? "user" : "client", staleBefore)
          .first<{ name: string }>();
        name = authorRow?.name ?? name ?? (await db.prepare("SELECT name FROM authors WHERE user_id = ?").bind(userId).first<{ name: string }>())?.name;
      }
      return name ?? null;
    },
    async authCache(tokenHash) {
      return await db
        .prepare("SELECT user_id, name, app_id, ok, expires_at FROM auth_cache WHERE token_hash = ?")
        .bind(tokenHash)
        .first<AuthCacheRow>();
    },
    async cacheAuthFailure(tokenHash, expiresAt) {
      await db.prepare(CACHE_FAILURE_SQL).bind(tokenHash, expiresAt).run();
    },
    async cacheAuthSuccess(r) {
      await db.batch([
        db
          .prepare(
            `INSERT INTO auth_cache (token_hash, user_id, name, app_id, ok, expires_at) VALUES (?, ?, ?, ?, 1, ?)
         ON CONFLICT(token_hash) DO UPDATE SET user_id = excluded.user_id, name = excluded.name, app_id = excluded.app_id, ok = 1, expires_at = excluded.expires_at`,
          )
          .bind(r.tokenHash, r.userId, r.name, r.appId, r.expiresAt),
        db
          .prepare(
            // LDB-I17 (historical -- the cmini importer this row's `name_source`
            // vocabulary predates is gone): the user lane always sets its own
            // name and marks it `name_source = 'user'`. §4.3 (LDB-MD4): an `admin`
            // override is STICKIER than that -- this WHERE guard is what keeps
            // an admin-set name from being overwritten by the very next
            // sign-in. [LDB-A19] The row is written only when something
            // changed: the name, the source, or a `last_seen_at` older than
            // `staleBefore` (a day); `last_seen_at` never moves backwards. The
            // second statement moves `last_seen_at` on the admin-named rows
            // this one's WHERE clause skipped, under the same staleness rule.
            `INSERT INTO authors (user_id, name, first_seen_at, last_seen_at, name_source) VALUES (?1, ?2, ?3, ?3, 'user')
         ON CONFLICT(user_id) DO UPDATE SET name = excluded.name, name_source = 'user',
           last_seen_at = CASE WHEN authors.last_seen_at IS NULL OR authors.last_seen_at < excluded.last_seen_at THEN excluded.last_seen_at ELSE authors.last_seen_at END
         WHERE authors.name_source <> 'admin'
           AND (authors.name IS NOT excluded.name OR authors.name_source IS NOT 'user' OR authors.last_seen_at IS NULL OR authors.last_seen_at < ?4)`,
          )
          .bind(r.userId, r.name, r.at, r.staleBefore),
        db
          .prepare("UPDATE authors SET last_seen_at = ? WHERE user_id = ? AND name_source = 'admin' AND (last_seen_at IS NULL OR last_seen_at < ?)")
          .bind(r.at, r.userId, r.staleBefore),
      ]);
    },
    async pruneAuthCache(nowIso) {
      await db.prepare("DELETE FROM auth_cache WHERE expires_at < ?").bind(nowIso).run();
    },
    async rolesOf(userId) {
      const row = await db
        .prepare(
          `SELECT EXISTS(SELECT 1 FROM admins WHERE user_id = ?1) AS admin,
              EXISTS(SELECT 1 FROM bans WHERE user_id = ?1) AS banned`,
        )
        .bind(userId)
        .first<{ admin: number; banned: number }>();
      return { admin: row?.admin === 1, banned: row?.banned === 1 };
    },
    async authorName(userId) {
      const row = await db.prepare("SELECT name FROM authors WHERE user_id = ?").bind(userId).first<{ name: string }>();
      return row?.name ?? null;
    },
    async authors(order) {
      const sql = order === "name" ? "SELECT user_id, name FROM authors ORDER BY name" : "SELECT user_id, name FROM authors ORDER BY user_id";
      const { results } = await db.prepare(sql).all<{ user_id: string; name: string }>();
      return results;
    },
    async author(userId) {
      return await db.prepare("SELECT user_id, name FROM authors WHERE user_id = ?").bind(userId).first<{ user_id: string; name: string }>();
    },
    async hitWindow(key, windowStart) {
      const row = await db
        .prepare(
          `INSERT INTO ratelimit (key, window_start, n) VALUES (?1, ?2, 1)
       ON CONFLICT(key) DO UPDATE SET
         n = CASE WHEN window_start = excluded.window_start THEN n + 1 ELSE 1 END,
         window_start = excluded.window_start
       RETURNING n, window_start`,
        )
        .bind(key, windowStart)
        .first<{ n: number; window_start: number }>();
      if (row === null) throw new Error("ratelimit.take: upsert returned no row");
      return row;
    },
    async pruneRateLimits(beforeWindowStart) {
      await db.prepare("DELETE FROM ratelimit WHERE window_start < ?").bind(beforeWindowStart).run();
    },
    async getIdempotency(scope, key) {
      return await db.prepare("SELECT * FROM idempotency WHERE scope = ? AND key = ?").bind(scope, key).first<IdempotencyRow>();
    },
    async reserveIdempotency(row) {
      const result = await db
        .prepare(
          `INSERT INTO idempotency (scope, key, method, path, request_hash, status, response_body, at)
       VALUES (?, ?, ?, ?, ?, ${PENDING_STATUS}, '', ?)
       ON CONFLICT(scope, key) DO NOTHING`,
        )
        .bind(row.scope, row.key, row.method, row.path, row.request_hash, row.at)
        .run();
      return (result.meta.changes ?? 0) > 0;
    },
    async takeOverIdempotency(row) {
      const result = await db
        .prepare(
          `UPDATE idempotency SET method = ?, path = ?, request_hash = ?, status = ${PENDING_STATUS}, response_body = '', at = ?
       WHERE scope = ? AND key = ? AND at = ?`,
        )
        .bind(row.method, row.path, row.request_hash, row.at, row.scope, row.key, row.expectedAt)
        .run();
      return (result.meta.changes ?? 0) > 0;
    },
    async completeIdempotency(scope, key, status, responseBody, at) {
      await db
        .prepare("UPDATE idempotency SET status = ?, response_body = ?, at = ? WHERE scope = ? AND key = ?")
        .bind(status, responseBody, at, scope, key)
        .run();
    },
    async deleteIdempotency(scope, key) {
      await db.prepare("DELETE FROM idempotency WHERE scope = ? AND key = ?").bind(scope, key).run();
    },
    async pruneIdempotency(beforeIso) {
      await db.prepare("DELETE FROM idempotency WHERE at < ?").bind(beforeIso).run();
    },
  };
}

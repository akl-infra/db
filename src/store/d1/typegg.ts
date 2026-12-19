// D1 implementation of `TypeggStore` (src/store/port.ts; docs/decisions/34-typegg-donations.md): the ONLY file that
// reads or writes `typegg_uploads`, `typegg_donations` and `typegg_head` (migrations/0042), apart from the dump's pager
// and restore (store/d1/dump.ts). The swap is one batch: the conditional upsert of the user's single row, then the
// upload's consumption, conditional on the swap having landed -- deterministic SQL over the database's own state, so a
// re-executed unit (the shim, SH5) decides the same way.
import type { TypeggDonationRow, TypeggStore, TypeggUploadRow } from "../port";

const DONATION_COLUMNS = "typegg_user_id, donation_id, username, races, first_race_at, last_race_at, segments_json, files_json, clean_engine, via, created_at";

export function d1TypeggStore(db: D1Database): TypeggStore {
  return {
    async insertUpload(row) {
      await db
        .prepare("INSERT INTO typegg_uploads (id, typegg_user_id, files_json, via, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(row.id, row.typegg_user_id, row.files_json, row.via, row.created_at, row.expires_at)
        .run();
    },
    async upload(id) {
      return db.prepare("SELECT id, typegg_user_id, files_json, via, created_at, expires_at FROM typegg_uploads WHERE id = ?").bind(id).first<TypeggUploadRow>();
    },
    async current(typeggUserId) {
      return db.prepare(`SELECT ${DONATION_COLUMNS} FROM typegg_donations WHERE typegg_user_id = ?`).bind(typeggUserId).first<TypeggDonationRow>();
    },
    async byUsername(username) {
      return db
        .prepare(`SELECT ${DONATION_COLUMNS} FROM typegg_donations WHERE username = ? COLLATE NOCASE ORDER BY created_at DESC, typegg_user_id ASC LIMIT 1`)
        .bind(username)
        .first<TypeggDonationRow>();
    },
    async list() {
      const { results } = await db.prepare(`SELECT ${DONATION_COLUMNS} FROM typegg_donations ORDER BY created_at DESC, typegg_user_id ASC`).all<TypeggDonationRow>();
      return results;
    },
    async version() {
      const row = await db.prepare("SELECT version FROM typegg_head WHERE id = 1").first<{ version: number }>();
      return row?.version ?? 0;
    },
    async commit(r) {
      const row = r.row;
      const previousIs =
        r.previousDonationId === null
          ? "NOT EXISTS (SELECT 1 FROM typegg_donations WHERE typegg_user_id = ?1)"
          : "EXISTS (SELECT 1 FROM typegg_donations WHERE typegg_user_id = ?1 AND donation_id = ?14)";
      const [swap] = await db.batch([
        db
          .prepare(
            `INSERT INTO typegg_donations (${DONATION_COLUMNS})
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11
       WHERE EXISTS (SELECT 1 FROM typegg_uploads WHERE id = ?12 AND typegg_user_id = ?1 AND expires_at > ?13)
         AND ${previousIs}
       ON CONFLICT (typegg_user_id) DO UPDATE SET donation_id = excluded.donation_id, username = excluded.username, races = excluded.races,
         first_race_at = excluded.first_race_at, last_race_at = excluded.last_race_at, segments_json = excluded.segments_json,
         files_json = excluded.files_json, clean_engine = excluded.clean_engine, via = excluded.via, created_at = excluded.created_at`,
          )
          .bind(
            ...[row.typegg_user_id, row.donation_id, row.username, row.races, row.first_race_at, row.last_race_at, row.segments_json, row.files_json, row.clean_engine, row.via, row.created_at, r.uploadId, r.nowIso],
            ...(r.previousDonationId === null ? [] : [r.previousDonationId]),
          ),
        db
          .prepare("DELETE FROM typegg_uploads WHERE id = ? AND EXISTS (SELECT 1 FROM typegg_donations WHERE typegg_user_id = ? AND donation_id = ?)")
          .bind(r.uploadId, row.typegg_user_id, row.donation_id),
      ]);
      return (swap!.meta.changes ?? 0) > 0; // > 0, not === 1: D1 counts the typegg_head trigger's row too
    },
    async withdraw(typeggUserId, donationId) {
      const uploads = db.prepare("DELETE FROM typegg_uploads WHERE typegg_user_id = ?").bind(typeggUserId);
      // null: the caller saw no donation, so none is deleted -- one committed meanwhile keeps its row AND its files
      if (donationId === null) {
        await uploads.run();
        return false;
      }
      const [gone] = await db.batch([db.prepare("DELETE FROM typegg_donations WHERE typegg_user_id = ? AND donation_id = ?").bind(typeggUserId, donationId), uploads]);
      return (gone!.meta.changes ?? 0) > 0; // the trigger's row counts too (see commit)
    },
    async pruneUploads(beforeIso) {
      const res = await db.prepare("DELETE FROM typegg_uploads WHERE expires_at < ?").bind(beforeIso).run();
      return res.meta.changes ?? 0;
    },
  };
}

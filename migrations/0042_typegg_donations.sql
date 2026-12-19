-- TypeGG race-history donations (docs/decisions/34-typegg-donations.md,
-- LDB-TG1..). A TypeGG typist donates their race history through the portal
-- (a registered client holding the `typegg:donate` cap); the files live in S3
-- under `typegg/`, these tables hold the metadata only. PURELY ADDITIVE: new
-- tables, an index each and the head's triggers; no existing column or row is
-- touched.

-- A staged upload: what the portal declared before it PUT the files to the
-- presigned URLs. Private and short-lived (never dumped); a commit consumes it.
--   id              -- ULID, also the S3 staging folder (typegg/staging/<id>/)
--   typegg_user_id  -- whose upload it is; a commit for another user refuses
--   files_json      -- canonical [{kind, bytes, sha256}] (hex), kind-ordered
--   via             -- 'client:<id>', the portal that asked
--   created_at, expires_at
CREATE TABLE typegg_uploads (
  id TEXT PRIMARY KEY,
  typegg_user_id TEXT NOT NULL,
  files_json TEXT NOT NULL,
  via TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX typegg_uploads_user ON typegg_uploads(typegg_user_id, expires_at);

-- The current donation of each TypeGG user: one row per user (the primary
-- key), replaced by a re-donation and deleted by a withdraw. Public and dumped.
--   donation_id     -- ULID, also the S3 folder typegg/donations/<user>/<id>/
--   username        -- the TypeGG username it is published under
--   segments_json   -- canonical [{layoutId, layoutRev, from, to, board, altsMode, alts?}]
--   files_json      -- canonical {raw: {bytes, sha256}, clean?: {...}}
--   clean_engine    -- the portal's clean-file builder version, or NULL
CREATE TABLE typegg_donations (
  typegg_user_id TEXT PRIMARY KEY,
  donation_id TEXT NOT NULL UNIQUE,
  username TEXT NOT NULL,
  races INTEGER NOT NULL,
  first_race_at TEXT,
  last_race_at TEXT,
  segments_json TEXT NOT NULL,
  files_json TEXT NOT NULL,
  clean_engine TEXT,
  via TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX typegg_donations_username ON typegg_donations(username COLLATE NOCASE, created_at);

-- The validator `GET /v1/typegg/donations`' ETag folds in (the companion of
-- `discord_users_head`, 0036): +1 on every insert, update and delete of a
-- donation, so the list's ETag moves on every commit and withdraw.
CREATE TABLE typegg_head (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  version INTEGER NOT NULL
);

INSERT INTO typegg_head (id, version) VALUES (1, 0);

CREATE TRIGGER typegg_head_on_insert AFTER INSERT ON typegg_donations
BEGIN
  UPDATE typegg_head SET version = version + 1 WHERE id = 1;
END;

CREATE TRIGGER typegg_head_on_update AFTER UPDATE ON typegg_donations
BEGIN
  UPDATE typegg_head SET version = version + 1 WHERE id = 1;
END;

CREATE TRIGGER typegg_head_on_delete AFTER DELETE ON typegg_donations
BEGIN
  UPDATE typegg_head SET version = version + 1 WHERE id = 1;
END;

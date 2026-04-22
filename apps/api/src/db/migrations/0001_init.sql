-- videos: um registro por vídeo ingerido.
-- file_hash (sha256) é UNIQUE → dedup: se o mesmo arquivo for submetido,
-- a gente reusa o registro existente e não reprocessa.
CREATE TABLE IF NOT EXISTS videos (
  id                  TEXT PRIMARY KEY,
  file_name           TEXT NOT NULL,
  file_hash           TEXT NOT NULL UNIQUE,
  duration_s          REAL,
  original_lang       TEXT,
  status              TEXT NOT NULL,                 -- queued | processing | done | failed
  stage               TEXT,                          -- audio | transcribe | translate | chunk | embed | summarize
  progress            INTEGER NOT NULL DEFAULT 0,    -- 0..100
  error               TEXT,
  path                TEXT NOT NULL,                 -- pasta do vídeo em storage/videos/processed/<id>/
  transcript_orig     TEXT,
  transcript_pt       TEXT,
  transcript_en       TEXT,
  summary             TEXT,
  structured_summary  TEXT,                          -- JSON serializado
  created_at          INTEGER NOT NULL,              -- ms epoch
  processed_at        INTEGER                        -- ms epoch
);

CREATE INDEX IF NOT EXISTS idx_videos_status ON videos(status);
CREATE INDEX IF NOT EXISTS idx_videos_created_at ON videos(created_at DESC);

-- chunks: pedaços do transcript usados para busca semântica.
-- O embedding vive na virtual table chunk_vec (criada em runtime porque
-- a dimensão depende de AI_EMBED_DIM).
CREATE TABLE IF NOT EXISTS chunks (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  video_id    TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  start_ms    INTEGER NOT NULL,
  end_ms      INTEGER NOT NULL,
  language    TEXT NOT NULL,                         -- original | pt | en
  text        TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chunks_video_id ON chunks(video_id);
CREATE INDEX IF NOT EXISTS idx_chunks_language ON chunks(language);

-- tabela de controle de migrations.
CREATE TABLE IF NOT EXISTS _migrations (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  applied_at  INTEGER NOT NULL
);

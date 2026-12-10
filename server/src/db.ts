import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { config } from './config';

// Ensure the data directory exists before opening the file.
fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });

export const db = new Database(config.dbPath);

// Durability + correctness pragmas.
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON'); // enforces ON DELETE CASCADE (hard-delete correctness)

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  created_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS documents (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL,
  name        TEXT NOT NULL,          -- logical name (same name across versions)
  version     INTEGER NOT NULL,       -- 1,2,3... per (user_id, name)
  status      TEXT NOT NULL,          -- 'active' | 'superseded'
  pages       INTEGER NOT NULL DEFAULT 0,
  bytes       INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Only ONE active version per (user, name) can exist. This makes the
-- "answers must not come from the old version" rule a hard DB invariant.
CREATE UNIQUE INDEX IF NOT EXISTS idx_documents_one_active
  ON documents(user_id, name) WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_documents_user ON documents(user_id);

CREATE TABLE IF NOT EXISTS chunks (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL,          -- denormalised for airtight tenant filtering
  document_id TEXT NOT NULL,
  page        INTEGER NOT NULL,
  chunk_index INTEGER NOT NULL,
  text        TEXT NOT NULL,
  embedding   BLOB NOT NULL,          -- Float32Array buffer
  tokens      INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_chunks_user ON chunks(user_id);
CREATE INDEX IF NOT EXISTS idx_chunks_document ON chunks(document_id);

-- FTS5 keyword index for the BM25 half of hybrid retrieval. Standalone (not
-- external-content) so we can manage rows by our TEXT uuid. Kept in sync in the
-- same transactions that write/delete chunks.
CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
  text,
  chunk_id UNINDEXED,
  user_id  UNINDEXED,
  tokenize = 'porter unicode61'
);

-- Conversation history (M-07 / FR-40). Scoped to the owning user.
CREATE TABLE IF NOT EXISTS conversations (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL,
  title       TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_conversations_user ON conversations(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS messages (
  id              TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  user_id         TEXT NOT NULL,          -- denormalised for airtight tenant filtering
  role            TEXT NOT NULL,          -- 'user' | 'assistant'
  content         TEXT NOT NULL,
  answered        INTEGER NOT NULL DEFAULT 1,
  citations       TEXT NOT NULL DEFAULT '[]',  -- JSON array of resolved citations
  created_at      INTEGER NOT NULL,
  FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id, created_at);

-- Answer feedback (M-17 / FB-01/02). One active rating per message (last write wins).
CREATE TABLE IF NOT EXISTS feedback (
  id          TEXT PRIMARY KEY,
  message_id  TEXT NOT NULL,
  user_id     TEXT NOT NULL,
  rating      TEXT NOT NULL,          -- 'up' | 'down'
  reason      TEXT,                   -- for 'down': one of the fixed reasons
  comment     TEXT,
  created_at  INTEGER NOT NULL,
  FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_feedback_one_per_message ON feedback(message_id);
`);

// --- Embedding (de)serialisation: Float32Array <-> BLOB ---
export function embeddingToBlob(vec: number[]): Buffer {
  return Buffer.from(new Float32Array(vec).buffer);
}
export function blobToEmbedding(buf: Buffer): Float32Array {
  // Copy into an aligned buffer to be safe across platforms.
  return new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
}

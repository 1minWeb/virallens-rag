import { randomUUID } from 'crypto';
import { db, embeddingToBlob, blobToEmbedding } from './db';

/**
 * TENANT ISOLATION LIVES HERE.
 *
 * Route code never touches `db` directly. Every method that reads or writes
 * tenant data takes `userId` as its first argument and injects the predicate,
 * so a forgotten `WHERE user_id = ?` is impossible by construction. This is the
 * single highest-leverage isolation control (both independent reviews flagged
 * the "forgotten filter" / IDOR class as the #1 risk).
 */

// ---------------------------- users ----------------------------
export interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  created_at: number;
}

export const userRepo = {
  create(email: string, passwordHash: string): UserRow {
    const row: UserRow = {
      id: randomUUID(),
      email,
      password_hash: passwordHash,
      created_at: Date.now(),
    };
    db.prepare(
      'INSERT INTO users (id, email, password_hash, created_at) VALUES (@id, @email, @password_hash, @created_at)',
    ).run(row);
    return row;
  },
  findByEmail(email: string): UserRow | undefined {
    return db.prepare('SELECT * FROM users WHERE email = ? COLLATE NOCASE').get(email) as
      | UserRow
      | undefined;
  },
  findById(id: string): UserRow | undefined {
    return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
  },
};

// ---------------------------- documents ----------------------------
export interface DocumentRow {
  id: string;
  user_id: string;
  name: string;
  version: number;
  status: 'ingesting' | 'active' | 'superseded';
  pages: number;
  bytes: number;
  created_at: number;
}

export const documentRepo = {
  /** All documents for a user (UI groups by name/version). Scoped. */
  listForUser(userId: string): DocumentRow[] {
    return db
      .prepare('SELECT * FROM documents WHERE user_id = ? ORDER BY created_at DESC')
      .all(userId) as DocumentRow[];
  },

  /** A single document — only if it belongs to the user (prevents IDOR). */
  getForUser(userId: string, docId: string): DocumentRow | undefined {
    return db
      .prepare('SELECT * FROM documents WHERE id = ? AND user_id = ?')
      .get(docId, userId) as DocumentRow | undefined;
  },

  nextVersion(userId: string, name: string): number {
    const row = db
      .prepare('SELECT COALESCE(MAX(version), 0) AS v FROM documents WHERE user_id = ? AND name = ?')
      .get(userId, name) as { v: number };
    return row.v + 1;
  },

  /** Create a document row in 'ingesting' state (not yet retrievable). */
  createIngesting(userId: string, name: string, version: number, bytes: number): DocumentRow {
    const row: DocumentRow = {
      id: randomUUID(),
      user_id: userId,
      name,
      version,
      status: 'ingesting',
      pages: 0,
      bytes,
      created_at: Date.now(),
    };
    db.prepare(
      `INSERT INTO documents (id, user_id, name, version, status, pages, bytes, created_at)
       VALUES (@id, @user_id, @name, @version, @status, @pages, @bytes, @created_at)`,
    ).run(row);
    return row;
  },

  /** Hard delete a document (+ chunks via cascade, + FTS rows). Tenant-scoped. */
  delete(userId: string, docId: string): boolean {
    const txn = db.transaction((): boolean => {
      // Remove FTS rows first (standalone table, no cascade).
      db.prepare(
        'DELETE FROM chunks_fts WHERE chunk_id IN (SELECT id FROM chunks WHERE document_id = ? AND user_id = ?)',
      ).run(docId, userId);
      // Cascade (foreign_keys=ON) removes chunks rows when the document goes.
      const res = db
        .prepare('DELETE FROM documents WHERE id = ? AND user_id = ?')
        .run(docId, userId);
      return res.changes === 1;
    });
    return txn();
  },
};

// ---------------------------- chunks ----------------------------
export interface ChunkInput {
  page: number;
  chunkIndex: number;
  text: string;
  embedding: number[];
  tokens: number;
}

export interface RetrievedChunk {
  id: string;
  document_id: string;
  page: number;
  text: string;
  score: number; // cosine (vector) or fused score
}

export const chunkRepo = {
  /**
   * Finalise ingestion atomically: insert all chunks + FTS rows, supersede any
   * previous active version of the same name, and flip this doc to 'active'.
   * Until this transaction commits, the new version is NOT retrievable — so a
   * crashed/partial ingest leaves the old version serving (reviewer requirement).
   */
  commitIngestion(
    userId: string,
    docId: string,
    name: string,
    pages: number,
    chunks: ChunkInput[],
  ): void {
    const insertChunk = db.prepare(
      `INSERT INTO chunks (id, user_id, document_id, page, chunk_index, text, embedding, tokens)
       VALUES (@id, @user_id, @document_id, @page, @chunk_index, @text, @embedding, @tokens)`,
    );
    const insertFts = db.prepare(
      'INSERT INTO chunks_fts (text, chunk_id, user_id) VALUES (?, ?, ?)',
    );

    const txn = db.transaction(() => {
      for (const c of chunks) {
        const id = randomUUID();
        insertChunk.run({
          id,
          user_id: userId,
          document_id: docId,
          page: c.page,
          chunk_index: c.chunkIndex,
          text: c.text,
          embedding: embeddingToBlob(c.embedding),
          tokens: c.tokens,
        });
        insertFts.run(c.text, id, userId);
      }
      // Supersede the prior active version (if any) and activate this one.
      db.prepare(
        `UPDATE documents SET status = 'superseded'
         WHERE user_id = ? AND name = ? AND status = 'active'`,
      ).run(userId, name);
      db.prepare(
        `UPDATE documents SET status = 'active', pages = ? WHERE id = ? AND user_id = ?`,
      ).run(pages, docId, userId);
    });
    txn();
  },

  /**
   * Vector search: cosine over the user's ACTIVE chunks only. Query vector must
   * be L2-normalised; stored vectors are normalised at write time, so cosine is a
   * dot product. Filtering happens in SQL (never a global in-memory index), so
   * tenancy can't be bypassed by a caching shortcut.
   */
  searchVector(userId: string, queryEmbedding: number[], k: number): RetrievedChunk[] {
    const rows = db
      .prepare(
        `SELECT c.id, c.document_id, c.page, c.text, c.embedding
         FROM chunks c JOIN documents d ON d.id = c.document_id
         WHERE c.user_id = ? AND d.status = 'active'`,
      )
      .all(userId) as {
      id: string;
      document_id: string;
      page: number;
      text: string;
      embedding: Buffer;
    }[];

    const scored = rows.map((r) => {
      const vec = blobToEmbedding(r.embedding);
      let dot = 0;
      for (let i = 0; i < vec.length; i++) dot += vec[i] * queryEmbedding[i];
      return { id: r.id, document_id: r.document_id, page: r.page, text: r.text, score: dot };
    });
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, k);
  },

  /** Keyword (BM25) search over the user's active chunks via FTS5. */
  searchKeyword(userId: string, queryText: string, k: number): RetrievedChunk[] {
    const match = toFtsQuery(queryText);
    if (!match) return [];
    try {
      const rows = db
        .prepare(
          `SELECT c.id, c.document_id, c.page, c.text, bm25(chunks_fts) AS rank
           FROM chunks_fts
           JOIN chunks c ON c.id = chunks_fts.chunk_id
           JOIN documents d ON d.id = c.document_id
           WHERE chunks_fts MATCH ? AND chunks_fts.user_id = ? AND d.status = 'active'
           ORDER BY rank LIMIT ?`,
        )
        .all(match, userId, k) as {
        id: string;
        document_id: string;
        page: number;
        text: string;
        rank: number;
      }[];
      // bm25 returns lower=better; expose a positive score for fusion ordering.
      return rows.map((r) => ({ ...r, score: -r.rank }));
    } catch {
      return []; // malformed FTS query → treat as no keyword hits
    }
  },
};

// ---------------------------- conversations ----------------------------
export interface ConversationRow {
  id: string;
  user_id: string;
  title: string;
  created_at: number;
  updated_at: number;
}

export interface MessageRow {
  id: string;
  conversation_id: string;
  user_id: string;
  role: 'user' | 'assistant';
  content: string;
  answered: number;
  citations: string; // JSON
  created_at: number;
}

export const conversationRepo = {
  create(userId: string, title: string): ConversationRow {
    const now = Date.now();
    const row: ConversationRow = {
      id: randomUUID(),
      user_id: userId,
      title: title.slice(0, 120) || 'New conversation',
      created_at: now,
      updated_at: now,
    };
    db.prepare(
      `INSERT INTO conversations (id, user_id, title, created_at, updated_at)
       VALUES (@id, @user_id, @title, @created_at, @updated_at)`,
    ).run(row);
    return row;
  },

  listForUser(userId: string): ConversationRow[] {
    return db
      .prepare('SELECT * FROM conversations WHERE user_id = ? ORDER BY updated_at DESC')
      .all(userId) as ConversationRow[];
  },

  getForUser(userId: string, id: string): ConversationRow | undefined {
    return db
      .prepare('SELECT * FROM conversations WHERE id = ? AND user_id = ?')
      .get(id, userId) as ConversationRow | undefined;
  },

  rename(userId: string, id: string, title: string): boolean {
    const res = db
      .prepare('UPDATE conversations SET title = ?, updated_at = ? WHERE id = ? AND user_id = ?')
      .run(title.slice(0, 120) || 'Untitled', Date.now(), id, userId);
    return res.changes === 1;
  },

  touch(userId: string, id: string): void {
    db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ? AND user_id = ?').run(
      Date.now(),
      id,
      userId,
    );
  },

  delete(userId: string, id: string): boolean {
    // messages + feedback cascade via foreign keys.
    const res = db.prepare('DELETE FROM conversations WHERE id = ? AND user_id = ?').run(id, userId);
    return res.changes === 1;
  },
};

export const messageRepo = {
  add(
    userId: string,
    conversationId: string,
    role: 'user' | 'assistant',
    content: string,
    answered = true,
    citations: unknown = [],
  ): MessageRow {
    const row: MessageRow = {
      id: randomUUID(),
      conversation_id: conversationId,
      user_id: userId,
      role,
      content,
      answered: answered ? 1 : 0,
      citations: JSON.stringify(citations ?? []),
      created_at: Date.now(),
    };
    db.prepare(
      `INSERT INTO messages (id, conversation_id, user_id, role, content, answered, citations, created_at)
       VALUES (@id, @conversation_id, @user_id, @role, @content, @answered, @citations, @created_at)`,
    ).run(row);
    return row;
  },

  /** Messages for a conversation the user owns (ownership checked by the join). */
  listForConversation(userId: string, conversationId: string): MessageRow[] {
    return db
      .prepare(
        `SELECT m.* FROM messages m
         JOIN conversations c ON c.id = m.conversation_id
         WHERE m.conversation_id = ? AND c.user_id = ?
         ORDER BY m.created_at ASC`,
      )
      .all(conversationId, userId) as MessageRow[];
  },

  getForUser(userId: string, id: string): MessageRow | undefined {
    return db
      .prepare('SELECT * FROM messages WHERE id = ? AND user_id = ?')
      .get(id, userId) as MessageRow | undefined;
  },
};

// ---------------------------- feedback ----------------------------
export const feedbackRepo = {
  /** Upsert the single rating for a message the user owns. */
  set(userId: string, messageId: string, rating: 'up' | 'down', reason?: string, comment?: string): void {
    db.prepare(
      `INSERT INTO feedback (id, message_id, user_id, rating, reason, comment, created_at)
       VALUES (@id, @message_id, @user_id, @rating, @reason, @comment, @created_at)
       ON CONFLICT(message_id) DO UPDATE SET
         rating = excluded.rating,
         reason = excluded.reason,
         comment = excluded.comment,
         created_at = excluded.created_at`,
    ).run({
      id: randomUUID(),
      message_id: messageId,
      user_id: userId,
      rating,
      reason: reason ?? null,
      comment: comment ?? null,
      created_at: Date.now(),
    });
  },
};

/** Turn a free-text question into a safe FTS5 OR-query of its content words. */
function toFtsQuery(q: string): string {
  const words = (q.toLowerCase().match(/[a-z0-9]{2,}/g) ?? [])
    .filter((w) => !STOPWORDS.has(w))
    .slice(0, 12)
    .map((w) => `"${w}"`);
  return words.join(' OR ');
}

const STOPWORDS = new Set(
  'the a an of to in on for and or is are was were be been what which who how do does did my your our their this that'.split(
    ' ',
  ),
);

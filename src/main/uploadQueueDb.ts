import fs from 'node:fs/promises'
import path from 'node:path'
import { app } from 'electron'
import type {
  OperationalMode,
  UploadJobRecord,
  UploadJobStatus
} from '../shared/types'
import { getSessionDir } from './paths'

interface SqliteStatement {
  run: (...params: unknown[]) => unknown
  get: (...params: unknown[]) => Record<string, unknown> | undefined
  all: (...params: unknown[]) => Array<Record<string, unknown>>
}

interface SqliteDatabase {
  exec: (sql: string) => void
  prepare: (sql: string) => SqliteStatement
  close: () => void
}

let dbInstance: SqliteDatabase | null = null

function getDbPath(): string {
  return path.join(app.getPath('userData'), 'upload-queue.db')
}

export function initUploadQueueDb(): SqliteDatabase {
  if (dbInstance) return dbInstance

  // Built-in native SQLite in Electron 35 (Node 22.16+) — zero C++ rebuild issues on Windows
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { DatabaseSync } = require('node:sqlite') as {
    DatabaseSync: new (filePath: string) => SqliteDatabase
  }

  const db = new DatabaseSync(getDbPath())
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;

    CREATE TABLE IF NOT EXISTS upload_jobs (
      session_id TEXT PRIMARY KEY,
      qr_url TEXT NOT NULL,
      event_id TEXT,
      event_name TEXT NOT NULL,
      event_date TEXT NOT NULL,
      venue TEXT NOT NULL DEFAULT '',
      frame_name TEXT NOT NULL,
      strip_label TEXT NOT NULL,
      strip_path TEXT NOT NULL,
      raw_photo_paths_json TEXT NOT NULL DEFAULT '[]',
      live_video_path TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      created_at TEXT NOT NULL,
      uploaded_at TEXT,
      updated_at TEXT NOT NULL,
      cleaned_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_upload_jobs_status
      ON upload_jobs(status, created_at);

    CREATE TABLE IF NOT EXISTS transaction_sync_queue (
      tx_id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      created_at TEXT NOT NULL,
      synced_at TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_tx_sync_status
      ON transaction_sync_queue(status, created_at);
  `)

  // Safe schema migrations for existing SQLite databases
  try {
    db.exec(`ALTER TABLE upload_jobs ADD COLUMN live_video_path TEXT;`)
  } catch {
    // Column already exists
  }
  try {
    db.exec(`ALTER TABLE upload_jobs ADD COLUMN session_mode TEXT;`)
  } catch {
    // Column already exists
  }

  // Reset any job stuck in 'uploading' if the app crashed mid-upload previously
  db.prepare(
    `UPDATE upload_jobs SET status = 'pending', updated_at = ? WHERE status = 'uploading'`
  ).run(new Date().toISOString())

  dbInstance = db
  return db
}

function rowToJob(row: Record<string, unknown>): UploadJobRecord {
  let rawPaths: string[] = []
  try {
    const parsed = JSON.parse(String(row.raw_photo_paths_json ?? '[]'))
    if (Array.isArray(parsed)) rawPaths = parsed.map(String)
  } catch {
    rawPaths = []
  }

  const rawMode = row.session_mode ? String(row.session_mode) : ''
  const sessionMode: OperationalMode | undefined =
    rawMode === 'self-service' ||
    rawMode === 'event' ||
    rawMode === 'special-event'
      ? rawMode
      : undefined

  return {
    sessionId: String(row.session_id),
    qrUrl: String(row.qr_url),
    eventId: row.event_id ? String(row.event_id) : null,
    eventName: String(row.event_name ?? 'Snap With Friends Event'),
    eventDate: String(row.event_date ?? ''),
    sessionMode,
    venue: String(row.venue ?? ''),
    frameName: String(row.frame_name ?? ''),
    stripLabel: String(row.strip_label ?? 'Photo Strip'),
    stripPath: String(row.strip_path ?? ''),
    rawPhotoPaths: rawPaths,
    liveVideoPath: row.live_video_path ? String(row.live_video_path) : null,
    status: String(row.status) as UploadJobStatus,
    attempts: Number(row.attempts ?? 0),
    lastError: row.last_error ? String(row.last_error) : null,
    createdAt: String(row.created_at),
    uploadedAt: row.uploaded_at ? String(row.uploaded_at) : null,
    updatedAt: String(row.updated_at)
  }
}

export function enqueueUploadJob(input: {
  sessionId: string
  qrUrl: string
  eventId: string | null
  eventName: string
  eventDate: string
  sessionMode?: OperationalMode
  venue: string
  frameName: string
  stripLabel: string
  stripPath: string
  rawPhotoPaths: string[]
  liveVideoPath?: string | null
}): UploadJobRecord {
  const db = initUploadQueueDb()
  const now = new Date().toISOString()
  const code = input.sessionId.trim().toUpperCase()

  db.prepare(
    `INSERT OR REPLACE INTO upload_jobs (
      session_id, qr_url, event_id, event_name, event_date, session_mode, venue,
      frame_name, strip_label, strip_path, raw_photo_paths_json, live_video_path,
      status, attempts, last_error, created_at, uploaded_at, updated_at, cleaned_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, NULL, ?, NULL, ?, NULL)`
  ).run(
    code,
    input.qrUrl,
    input.eventId,
    input.eventName,
    input.eventDate,
    input.sessionMode ?? null,
    input.venue,
    input.frameName,
    input.stripLabel,
    input.stripPath,
    JSON.stringify(input.rawPhotoPaths),
    input.liveVideoPath ?? null,
    now,
    now
  )

  return getUploadJobByCode(code)!
}

export function getUploadJobByCode(code: string): UploadJobRecord | null {
  const db = initUploadQueueDb()
  const normalized = code.trim().toUpperCase()
  const row = db
    .prepare(`SELECT * FROM upload_jobs WHERE UPPER(session_id) = ? LIMIT 1`)
    .get(normalized)
  return row ? rowToJob(row) : null
}

export function listUploadJobs(limit = 150): UploadJobRecord[] {
  const db = initUploadQueueDb()
  const rows = db
    .prepare(`SELECT * FROM upload_jobs ORDER BY created_at DESC LIMIT ?`)
    .all(limit)
  return rows.map(rowToJob)
}

export function getNextPendingJob(): UploadJobRecord | null {
  const db = initUploadQueueDb()
  const row = db
    .prepare(
      `SELECT * FROM upload_jobs
       WHERE status = 'pending'
       ORDER BY created_at ASC
       LIMIT 1`
    )
    .get()
  return row ? rowToJob(row) : null
}

export function markJobUploading(sessionId: string): void {
  const db = initUploadQueueDb()
  db.prepare(
    `UPDATE upload_jobs
     SET status = 'uploading', attempts = attempts + 1, updated_at = ?
     WHERE session_id = ?`
  ).run(new Date().toISOString(), sessionId)
}

export function markJobUploaded(sessionId: string): void {
  const db = initUploadQueueDb()
  const now = new Date().toISOString()
  db.prepare(
    `UPDATE upload_jobs
     SET status = 'uploaded', last_error = NULL, uploaded_at = ?, updated_at = ?
     WHERE session_id = ?`
  ).run(now, now, sessionId)
}

export function markJobDeleted(sessionId: string, reason?: string): void {
  const db = initUploadQueueDb()
  const now = new Date().toISOString()
  db.prepare(
    `UPDATE upload_jobs
     SET status = 'deleted', last_error = ?, updated_at = ?
     WHERE UPPER(session_id) = ?`
  ).run(
    (reason || 'Dihapus atau kadaluarsa di cloud').slice(0, 200),
    now,
    sessionId.trim().toUpperCase()
  )
}

export function listUploadedJobsForReconcile(limit = 40): UploadJobRecord[] {
  const db = initUploadQueueDb()
  const rows = db
    .prepare(
      `SELECT * FROM upload_jobs
       WHERE status = 'uploaded'
       ORDER BY updated_at DESC
       LIMIT ?`
    )
    .all(limit)
  return rows.map(rowToJob)
}

export function markJobFailed(
  sessionId: string,
  errorMessage: string,
  keepPendingIfRetryable = true
): void {
  const db = initUploadQueueDb()
  const current = getUploadJobByCode(sessionId)
  const maxRetries = 8
  const nextStatus: UploadJobStatus =
    keepPendingIfRetryable && current && current.attempts < maxRetries
      ? 'pending'
      : 'failed'

  db.prepare(
    `UPDATE upload_jobs
     SET status = ?, last_error = ?, updated_at = ?
     WHERE session_id = ?`
  ).run(nextStatus, errorMessage.slice(0, 300), new Date().toISOString(), sessionId)
}

export function retryUploadJob(sessionId: string): void {
  const db = initUploadQueueDb()
  db.prepare(
    `UPDATE upload_jobs
     SET status = 'pending', attempts = 0, last_error = NULL, updated_at = ?
     WHERE session_id = ?`
  ).run(new Date().toISOString(), sessionId)
}

export function retryAllFailedUploadJobs(): number {
  const db = initUploadQueueDb()
  const now = new Date().toISOString()
  const failed = db
    .prepare(`SELECT session_id FROM upload_jobs WHERE status = 'failed'`)
    .all()
  db.prepare(
    `UPDATE upload_jobs
     SET status = 'pending', attempts = 0, last_error = NULL, updated_at = ?
     WHERE status = 'failed'`
  ).run(now)
  return failed.length
}

export function deleteUploadJobsByCodes(sessionIds: string[]): number {
  const db = initUploadQueueDb()
  let removed = 0
  const stmt = db.prepare(
    `DELETE FROM upload_jobs WHERE UPPER(session_id) = ?`
  )
  for (const id of sessionIds) {
    const clean = id.trim().toUpperCase()
    if (!clean) continue
    stmt.run(clean)
    removed += 1
  }
  return removed
}

export function clearCompletedUploadJobs(): number {
  const db = initUploadQueueDb()
  const rows = db
    .prepare(
      `SELECT session_id FROM upload_jobs WHERE status IN ('uploaded', 'deleted')`
    )
    .all()
  db.prepare(
    `DELETE FROM upload_jobs WHERE status IN ('uploaded', 'deleted')`
  ).run()
  return rows.length
}

/** Auto-prune completed/deleted SQLite queue rows older than 30 days on startup (never touches local photos). */
export function pruneOldCompletedJobs(retentionDays = 30): number {
  const db = initUploadQueueDb()
  const cutoff = new Date(
    Date.now() - retentionDays * 24 * 60 * 60 * 1000
  ).toISOString()
  const rows = db
    .prepare(
      `SELECT session_id FROM upload_jobs
       WHERE status IN ('uploaded', 'deleted')
         AND updated_at < ?`
    )
    .all(cutoff)
  db.prepare(
    `DELETE FROM upload_jobs
     WHERE status IN ('uploaded', 'deleted')
       AND updated_at < ?`
  ).run(cutoff)
  return rows.length
}

export function getQueueCounts(): {
  pending: number
  uploading: number
  uploaded: number
  failed: number
  deleted: number
} {
  const db = initUploadQueueDb()
  const rows = db
    .prepare(`SELECT status, COUNT(*) as cnt FROM upload_jobs GROUP BY status`)
    .all()

  const counts = { pending: 0, uploading: 0, uploaded: 0, failed: 0, deleted: 0 }
  for (const r of rows) {
    const s = String(r.status) as UploadJobStatus
    if (s in counts) counts[s] = Number(r.cnt ?? 0)
  }
  return counts
}

/**
 * PRD Non-Functional Requirement #3:
 * On startup, delete local temporary session files for sessions already `uploaded`
 * and older than 7 days (never touches permanent event `prints/` archive!).
 */
export async function cleanupOldUploadedSessions(
  retentionDays = 7
): Promise<number> {
  const db = initUploadQueueDb()
  const cutoff = new Date(
    Date.now() - retentionDays * 24 * 60 * 60 * 1000
  ).toISOString()

  const rows = db
    .prepare(
      `SELECT session_id, event_id FROM upload_jobs
       WHERE status = 'uploaded'
         AND cleaned_at IS NULL
         AND uploaded_at IS NOT NULL
         AND uploaded_at < ?`
    )
    .all(cutoff)

  let cleaned = 0
  const now = new Date().toISOString()

  for (const row of rows) {
    const sessionId = String(row.session_id)
    const eventId = row.event_id ? String(row.event_id) : null
    const sessionDir = getSessionDir(sessionId, eventId)

    try {
      await fs.rm(sessionDir, { recursive: true, force: true })
      db.prepare(
        `UPDATE upload_jobs SET cleaned_at = ? WHERE session_id = ?`
      ).run(now, sessionId)
      cleaned++
    } catch {
      // Ignore locked/missing files
    }
  }

  return cleaned
}

export interface QueuedTransactionRecord {
  txId: string
  sessionId: string
  payload: Record<string, unknown>
}

export function enqueueTransactionSync(input: {
  txId: string
  sessionId: string
  payload: Record<string, unknown>
}): void {
  const db = initUploadQueueDb()
  const now = new Date().toISOString()
  db.prepare(
    `INSERT OR REPLACE INTO transaction_sync_queue (
      tx_id, session_id, payload_json, status, attempts, last_error, created_at, synced_at, updated_at
    ) VALUES (?, ?, ?, 'pending', 0, NULL, ?, NULL, ?)`
  ).run(
    input.txId.trim(),
    input.sessionId.trim().toUpperCase(),
    JSON.stringify(input.payload),
    now,
    now
  )
}

export function listPendingTransactionSyncs(
  limit = 50,
  includeFailed = false
): QueuedTransactionRecord[] {
  const db = initUploadQueueDb()
  const sql = includeFailed
    ? `SELECT tx_id, session_id, payload_json FROM transaction_sync_queue
       WHERE status IN ('pending', 'failed')
       ORDER BY created_at ASC LIMIT ?`
    : `SELECT tx_id, session_id, payload_json FROM transaction_sync_queue
       WHERE status = 'pending' OR (status = 'failed' AND attempts < 12)
       ORDER BY created_at ASC LIMIT ?`
  const rows = db.prepare(sql).all(limit)
  const out: QueuedTransactionRecord[] = []
  for (const row of rows) {
    try {
      const payload = JSON.parse(String(row.payload_json ?? '{}')) as Record<
        string,
        unknown
      >
      out.push({
        txId: String(row.tx_id),
        sessionId: String(row.session_id),
        payload
      })
    } catch {
      // Skip malformed entry
    }
  }
  return out
}

export function markTransactionsSynced(txIds: string[]): void {
  if (txIds.length === 0) return
  const db = initUploadQueueDb()
  const now = new Date().toISOString()
  const stmt = db.prepare(
    `UPDATE transaction_sync_queue
     SET status = 'synced', last_error = NULL, synced_at = ?, updated_at = ?
     WHERE tx_id = ?`
  )
  for (const id of txIds) {
    stmt.run(now, now, id)
  }
}

export function markTransactionsFailed(txIds: string[], reason: string): void {
  if (txIds.length === 0) return
  const db = initUploadQueueDb()
  const now = new Date().toISOString()
  const cleanReason = reason.slice(0, 240)
  const stmt = db.prepare(
    `UPDATE transaction_sync_queue
     SET status = 'failed', attempts = attempts + 1, last_error = ?, updated_at = ?
     WHERE tx_id = ?`
  )
  for (const id of txIds) {
    stmt.run(cleanReason, now, id)
  }
}

export function closeUploadQueueDb(): void {
  if (dbInstance) {
    try {
      dbInstance.close()
    } catch {
      // ignore
    }
    dbInstance = null
  }
}

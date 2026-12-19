import fsp from 'node:fs/promises'
import type {
  CloudSyncConfig,
  CloudSyncStatus,
  UploadJobRecord
} from '../shared/types'
import {
  buildGallerySessionPayload,
  formatIndonesianDeadlineWib,
  getLocalServerStatus
} from './localGalleryServer'
import { loadSettings, updatePrintLogUploadStatus } from './settingsStore'
import {
  clearCompletedUploadJobs,
  getNextPendingJob,
  getQueueCounts,
  listPendingTransactionSyncs,
  listUploadedJobsForReconcile,
  markJobDeleted,
  markJobFailed,
  markJobUploaded,
  markJobUploading,
  markTransactionsFailed,
  markTransactionsSynced
} from './uploadQueueDb'

const SYNC_INTERVAL_MS = 10_000
const RECONCILE_INTERVAL_MS = 5 * 60_000

let intervalHandle: NodeJS.Timeout | null = null
let isTickRunning = false
let lastTickAt: string | null = null
let lastReconcileAtMs = 0

interface FileToUpload {
  id: string
  filename: string
  contentType: string
  filePath: string
  buffer: Buffer
}

function buildAuthHeaders(apiKey: string): Record<string, string> {
  const trimmed = apiKey.trim()
  if (!trimmed) return {}
  return {
    Authorization: `Bearer ${trimmed}`,
    'x-booth-api-key': trimmed
  }
}

function normalizeBaseUrl(rawUrl: string): string {
  return rawUrl.trim().replace(/\/+$/, '')
}

async function readJobFiles(
  job: UploadJobRecord,
  includeRawPhotos: boolean
): Promise<{
  strip: FileToUpload
  raws: FileToUpload[]
  liveVideo: FileToUpload | null
}> {
  const stripBuffer = await fsp.readFile(job.stripPath)
  const strip: FileToUpload = {
    id: 'strip',
    filename: 'strip.jpg',
    contentType: 'image/jpeg',
    filePath: job.stripPath,
    buffer: stripBuffer
  }

  let liveVideo: FileToUpload | null = null
  if (job.liveVideoPath) {
    try {
      const buf = await fsp.readFile(job.liveVideoPath)
      if (buf.byteLength >= 1024) {
        const isWebm = job.liveVideoPath.toLowerCase().endsWith('.webm')
        liveVideo = {
          id: 'live-video',
          filename: isWebm ? 'live-photo.webm' : 'live-photo.mp4',
          contentType: isWebm ? 'video/webm' : 'video/mp4',
          filePath: job.liveVideoPath,
          buffer: buf
        }
      }
    } catch {
      liveVideo = null
    }
  }

  const raws: FileToUpload[] = []
  if (includeRawPhotos) {
    for (let i = 0; i < job.rawPhotoPaths.length; i++) {
      const p = job.rawPhotoPaths[i]
      try {
        const buf = await fsp.readFile(p)
        const num = String(i + 1).padStart(2, '0')
        raws.push({
          id: `raw-${i + 1}`,
          filename: `pose-${num}.jpg`,
          contentType: 'image/jpeg',
          filePath: p,
          buffer: buf
        })
      } catch {
        // Skip missing raw file gracefully rather than failing the whole strip
      }
    }
  }

  return { strip, raws, liveVideo }
}

async function uploadViaPresignedApi(
  job: UploadJobRecord,
  config: CloudSyncConfig
): Promise<void> {
  const baseUrl = normalizeBaseUrl(config.apiBaseUrl)
  const authHeaders = buildAuthHeaders(config.apiKey)
  const { strip, raws, liveVideo } = await readJobFiles(
    job,
    config.includeRawPhotos
  )
  const allFiles = liveVideo ? [strip, liveVideo, ...raws] : [strip, ...raws]

  // Step 1: Request presigned PUT URLs from Cloud API
  const initRes = await fetch(`${baseUrl}/api/sessions/init`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...authHeaders
    },
    body: JSON.stringify({
      code: job.sessionId,
      eventName: job.eventName,
      eventDate: job.eventDate,
      venue: job.venue,
      files: allFiles.map((f) => ({
        id: f.id,
        filename: f.filename,
        contentType: f.contentType,
        sizeBytes: f.buffer.byteLength
      }))
    }),
    signal: AbortSignal.timeout(20_000)
  })

  if (!initRes.ok) {
    throw new Error(`Init gagal (HTTP ${initRes.status})`)
  }

  const initJson = (await initRes.json()) as {
    uploads?: Array<{ id: string; uploadUrl: string; publicUrl: string }>
    uploadUrls?: Record<string, { uploadUrl: string; publicUrl: string }>
    uploadUrl?: string
    publicUrl?: string
  }

  const targetMap = new Map<string, { uploadUrl: string; publicUrl: string }>()
  if (Array.isArray(initJson.uploads)) {
    for (const item of initJson.uploads) {
      targetMap.set(item.id, {
        uploadUrl: item.uploadUrl,
        publicUrl: item.publicUrl
      })
    }
  } else if (initJson.uploadUrls && typeof initJson.uploadUrls === 'object') {
    for (const [k, v] of Object.entries(initJson.uploadUrls)) {
      targetMap.set(k, v)
    }
  } else if (initJson.uploadUrl) {
    targetMap.set('strip', {
      uploadUrl: initJson.uploadUrl,
      publicUrl: initJson.publicUrl || ''
    })
  }

  // Step 2: PUT binary files directly to object storage (R2 / S3)
  let stripPublicUrl = ''
  let liveVideoPublicUrl: string | null = null
  const rawPublicUrls: string[] = []

  for (const file of allFiles) {
    const target = targetMap.get(file.id)
    if (!target?.uploadUrl) {
      if (file.id === 'strip') {
        throw new Error('Server tidak mengembalikan uploadUrl untuk strip')
      }
      continue
    }

    const putRes = await fetch(target.uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': file.contentType
      },
      body: new Uint8Array(file.buffer),
      signal: AbortSignal.timeout(30_000)
    })

    if (!putRes.ok) {
      throw new Error(`Upload ${file.filename} gagal (HTTP ${putRes.status})`)
    }

    if (file.id === 'strip') {
      stripPublicUrl = target.publicUrl
    } else if (file.id === 'live-video') {
      liveVideoPublicUrl = target.publicUrl
    } else {
      rawPublicUrls.push(target.publicUrl)
    }
  }

  // Step 3: Notify backend with complete GALLERY-INTEGRATION.md payload
  const galleryPayload = buildGallerySessionPayload(job, {
    stripUrl: stripPublicUrl,
    rawPhotoUrls: rawPublicUrls,
    liveVideoUrl: liveVideoPublicUrl,
    liveVideoExt: liveVideo?.filename.endsWith('.webm') ? 'webm' : 'mp4'
  })

  const completeRes = await fetch(`${baseUrl}/api/sessions/complete`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...authHeaders
    },
    body: JSON.stringify(galleryPayload),
    signal: AbortSignal.timeout(20_000)
  })

  if (!completeRes.ok) {
    throw new Error(`Complete gagal (HTTP ${completeRes.status})`)
  }
}

async function uploadViaRestSessions(
  job: UploadJobRecord,
  config: CloudSyncConfig
): Promise<void> {
  const baseUrl = normalizeBaseUrl(config.apiBaseUrl)
  const authHeaders = buildAuthHeaders(config.apiKey)
  const { strip, raws, liveVideo } = await readJobFiles(
    job,
    config.includeRawPhotos
  )

  const form = new FormData()
  form.append(
    'metadata',
    JSON.stringify({
      code: job.sessionId,
      eventName: job.eventName,
      eventDate: job.eventDate,
      ...(job.sessionMode ? { sessionMode: job.sessionMode } : {}),
      venue: job.venue,
      stripLabel: job.stripLabel,
      expiresAt: formatIndonesianDeadlineWib(job.createdAt, 7)
    })
  )
  form.append(
    'strip',
    new Blob([new Uint8Array(strip.buffer)], { type: 'image/jpeg' }),
    `${job.sessionId}-photo-strip.jpg`
  )
  if (liveVideo) {
    form.append(
      'liveVideo',
      new Blob([new Uint8Array(liveVideo.buffer)], {
        type: liveVideo.contentType
      }),
      `${job.sessionId}-${liveVideo.filename}`
    )
  }
  for (let i = 0; i < raws.length; i++) {
    const num = String(i + 1).padStart(2, '0')
    form.append(
      `rawPhotos`,
      new Blob([new Uint8Array(raws[i].buffer)], { type: 'image/jpeg' }),
      `${job.sessionId}-pose-${num}.jpg`
    )
  }

  const res = await fetch(`${baseUrl}/sessions`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      ...authHeaders
    },
    body: form,
    signal: AbortSignal.timeout(45_000)
  })

  if (!res.ok) {
    throw new Error(`POST /sessions gagal (HTTP ${res.status})`)
  }
}

async function processNextJob(): Promise<void> {
  const settings = await loadSettings()
  const config = settings.cloudSync

  if (!config.enabled || !config.apiBaseUrl.trim()) {
    return
  }

  const job = getNextPendingJob()
  if (!job) return

  markJobUploading(job.sessionId)

  try {
    if (config.syncProtocol === 'rest-sessions') {
      await uploadViaRestSessions(job, config)
    } else {
      await uploadViaPresignedApi(job, config)
    }

    markJobUploaded(job.sessionId)
    await updatePrintLogUploadStatus(job.sessionId, 'uploaded')
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Gagal menghubungi server cloud'
    markJobFailed(job.sessionId, message, true)
    await updatePrintLogUploadStatus(job.sessionId, 'failed')
  }
}

async function reconcileCloudStatuses(force = false): Promise<void> {
  const nowMs = Date.now()
  if (!force && nowMs - lastReconcileAtMs < RECONCILE_INTERVAL_MS) {
    return
  }

  const settings = await loadSettings()
  const config = settings.cloudSync
  if (!config.apiBaseUrl.trim()) return

  const uploadedJobs = listUploadedJobsForReconcile(40)
  if (uploadedJobs.length === 0) {
    lastReconcileAtMs = nowMs
    return
  }

  lastReconcileAtMs = nowMs
  const baseUrl = normalizeBaseUrl(config.apiBaseUrl)
  const authHeaders = buildAuthHeaders(config.apiKey)

  // Check in small parallel batches of 5 so reconciliation finishes quickly without hammering Vercel
  for (let i = 0; i < uploadedJobs.length; i += 5) {
    const batch = uploadedJobs.slice(i, i + 5)
    await Promise.all(
      batch.map(async (job) => {
        try {
          const res = await fetch(
            `${baseUrl}/sessions/${encodeURIComponent(job.sessionId)}`,
            {
              method: 'GET',
              headers: {
                Accept: 'application/json',
                ...authHeaders
              },
              signal: AbortSignal.timeout(7_000)
            }
          )

          if (res.status === 404) {
            markJobDeleted(job.sessionId, 'Dihapus dari cloud')
            await updatePrintLogUploadStatus(job.sessionId, 'deleted')
            return
          }

          if (res.ok) {
            const data = (await res.json()) as { isExpired?: boolean }
            if (data?.isExpired === true) {
              markJobDeleted(job.sessionId, 'Masa simpan cloud berakhir')
              await updatePrintLogUploadStatus(job.sessionId, 'deleted')
            }
          }
        } catch {
          // Network offline or transient timeout — never mark deleted on network errors
        }
      })
    )
  }
}

async function syncPendingTransactions(forceRetry = false): Promise<void> {
  const settings = await loadSettings()
  const config = settings.cloudSync
  if (!config.enabled || !config.apiBaseUrl.trim()) {
    return
  }

  const pending = listPendingTransactionSyncs(50, forceRetry)
  if (pending.length === 0) return

  const baseUrl = normalizeBaseUrl(config.apiBaseUrl)
  const authHeaders = buildAuthHeaders(config.apiKey)
  const txIds = pending.map((p) => p.txId)

  try {
    const res = await fetch(`${baseUrl}/transactions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...authHeaders
      },
      body: JSON.stringify({
        transactions: pending.map((p) => p.payload)
      }),
      signal: AbortSignal.timeout(20_000)
    })

    if (!res.ok) {
      markTransactionsFailed(txIds, `POST /transactions gagal (HTTP ${res.status})`)
      return
    }

    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean
      syncedIds?: string[]
    }
    if (Array.isArray(json.syncedIds) && json.syncedIds.length > 0) {
      markTransactionsSynced(json.syncedIds)
    } else if (json.ok !== false) {
      markTransactionsSynced(txIds)
    }
  } catch (err) {
    markTransactionsFailed(
      txIds,
      err instanceof Error ? err.message : 'Gagal sync transaksi'
    )
  }
}

export async function triggerSyncNow(options?: {
  reconcile?: boolean
}): Promise<CloudSyncStatus> {
  if (!isTickRunning) {
    isTickRunning = true
    lastTickAt = new Date().toISOString()
    try {
      await processNextJob()
      await syncPendingTransactions(Boolean(options?.reconcile))
      await reconcileCloudStatuses(Boolean(options?.reconcile))
    } finally {
      isTickRunning = false
    }
  }
  return getSyncStatus()
}

export function clearCompletedQueue(): {
  cleared: number
  status: CloudSyncStatus
} {
  const cleared = clearCompletedUploadJobs()
  return { cleared, status: getSyncStatus() }
}

export function startSyncWorker(): void {
  if (intervalHandle) return
  intervalHandle = setInterval(() => {
    triggerSyncNow().catch(() => {})
  }, SYNC_INTERVAL_MS)
}

export function stopSyncWorker(): void {
  if (intervalHandle) {
    clearInterval(intervalHandle)
    intervalHandle = null
  }
}

export function getSyncStatus(): CloudSyncStatus {
  const local = getLocalServerStatus()
  return {
    workerRunning: intervalHandle !== null,
    localServerRunning: local.running,
    localServerUrl: local.url,
    counts: getQueueCounts(),
    lastTickAt
  }
}

export async function testCloudConnection(
  apiBaseUrl: string,
  apiKey: string
): Promise<{ ok: boolean; status?: number; message: string }> {
  const baseUrl = normalizeBaseUrl(apiBaseUrl)
  if (!baseUrl) {
    return { ok: false, message: 'URL Backend API masih kosong.' }
  }

  try {
    const healthRes = await fetch(`${baseUrl}/health`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        ...buildAuthHeaders(apiKey)
      },
      signal: AbortSignal.timeout(8_000)
    })

    if (healthRes.ok) {
      return {
        ok: true,
        status: healthRes.status,
        message: `Terhubung ke ${baseUrl} (HTTP ${healthRes.status})`
      }
    }

    // Some APIs don't expose /health — fallback probe on /sessions/SWF-PING
    const probeRes = await fetch(`${baseUrl}/sessions/SWF-PING`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        ...buildAuthHeaders(apiKey)
      },
      signal: AbortSignal.timeout(8_000)
    })

    if (probeRes.ok || probeRes.status === 404) {
      return {
        ok: true,
        status: probeRes.status,
        message: `Endpoint merespons valid (HTTP ${probeRes.status})`
      }
    }

    return {
      ok: false,
      status: probeRes.status,
      message: `Server merespons HTTP ${probeRes.status}`
    }
  } catch (err) {
    return {
      ok: false,
      message:
        err instanceof Error
          ? `Tidak dapat dijangkau: ${err.message}`
          : 'Tidak dapat menghubungi server'
    }
  }
}

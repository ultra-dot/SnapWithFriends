import fs from 'node:fs/promises'
import path from 'node:path'
import { dialog, shell, type BrowserWindow } from 'electron'
import type {
  FilterId,
  LocalGalleryOverview,
  LocalGallerySession,
  OperationalMode,
  PrintJobResult,
  UploadJobStatus
} from '../shared/types'
import { getAppPaths, getSessionDir } from './paths'
import { createPrinterAdapter } from './printerAdapter'
import { toMediaUrl } from './protocol'
import {
  deletePrintLogsBySessionIds,
  loadPrintLogs,
  loadSettings,
  updatePrintLogUploadStatus
} from './settingsStore'
import { triggerSyncNow } from './syncWorker'
import {
  cleanupOldUploadedSessions,
  deleteUploadJobsByCodes,
  enqueueUploadJob,
  getUploadJobByCode,
  listUploadJobs,
  retryUploadJob
} from './uploadQueueDb'

function absPathToMediaUrl(absPath: string): string | null {
  const paths = getAppPaths()
  const resolved = path.resolve(absPath)

  const roots: Array<{
    cat: 'sessions' | 'mock-prints' | 'events'
    dir: string
  }> = [
    { cat: 'sessions', dir: path.resolve(paths.sessionsDir) },
    { cat: 'events', dir: path.resolve(paths.eventsDir) },
    { cat: 'mock-prints', dir: path.resolve(paths.mockPrintsDir) }
  ]

  for (const r of roots) {
    if (resolved.startsWith(r.dir + path.sep)) {
      const rel = path.relative(r.dir, resolved)
      return toMediaUrl(r.cat, rel)
    }
  }
  return null
}

async function fileExists(p: string | null | undefined): Promise<boolean> {
  if (!p) return false
  try {
    await fs.access(p)
    return true
  } catch {
    return false
  }
}

async function getDirDiskStats(dirPath: string): Promise<{
  bytes: number
  fileCount: number
  files: string[]
}> {
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true })
    let bytes = 0
    let fileCount = 0
    const files: string[] = []
    for (const entry of entries) {
      if (!entry.isFile()) continue
      const full = path.join(dirPath, entry.name)
      try {
        const st = await fs.stat(full)
        bytes += st.size
        fileCount += 1
        files.push(entry.name)
      } catch {
        // skip
      }
    }
    return { bytes, fileCount, files }
  } catch {
    return { bytes: 0, fileCount: 0, files: [] }
  }
}

export async function listLocalGallerySessions(): Promise<LocalGalleryOverview> {
  const [jobs, logs] = await Promise.all([
    Promise.resolve(listUploadJobs(300)),
    loadPrintLogs()
  ])

  // Merge SQLite upload jobs and print-logs by uppercase sessionId
  const map = new Map<
    string,
    {
      sessionId: string
      qrUrl: string
      eventId: string | null
      eventName: string
      eventDate: string
      frameName: string
      copies: number
      filter: FilterId
      mode: OperationalMode
      printedAt: string
      uploadStatus: UploadJobStatus
      stripPathHint: string | null
      printOutputHint: string | null
      rawPathsHint: string[]
      guestName: string | null
      guestEmail: string | null
      guestWhatsapp: string | null
    }
  >()

  for (const job of jobs) {
    const key = job.sessionId.trim().toUpperCase()
    map.set(key, {
      sessionId: job.sessionId,
      qrUrl: job.qrUrl,
      eventId: job.eventId,
      eventName: job.eventName,
      eventDate: job.eventDate,
      frameName: job.frameName,
      copies: 1,
      filter: 'original',
      mode: job.eventId ? 'special-event' : 'self-service',
      printedAt: job.createdAt,
      uploadStatus: job.status,
      stripPathHint: job.stripPath || null,
      printOutputHint: null,
      rawPathsHint: job.rawPhotoPaths,
      guestName: null,
      guestEmail: null,
      guestWhatsapp: null
    })
  }

  for (const log of logs) {
    const key = log.sessionId.trim().toUpperCase()
    const existing = map.get(key)
    if (existing) {
      existing.copies = log.copies
      existing.filter = log.filter
      existing.mode = log.mode
      existing.printedAt = log.printedAt
      existing.printOutputHint = log.printOutputPath ?? existing.printOutputHint
      if (log.frameName) existing.frameName = log.frameName
      if (log.eventName) existing.eventName = log.eventName
      if (log.guestName) existing.guestName = log.guestName
      if (log.guestEmail) existing.guestEmail = log.guestEmail
      if (log.guestWhatsapp) existing.guestWhatsapp = log.guestWhatsapp
    } else {
      map.set(key, {
        sessionId: log.sessionId,
        qrUrl: log.qrUrl,
        eventId: log.eventId ?? null,
        eventName: log.eventName || 'Reguler',
        eventDate: new Date(log.printedAt).toLocaleDateString('id-ID', {
          day: 'numeric',
          month: 'long',
          year: 'numeric'
        }),
        frameName: log.frameName,
        copies: log.copies,
        filter: log.filter,
        mode: log.mode,
        printedAt: log.printedAt,
        uploadStatus: log.uploadStatus,
        stripPathHint: null,
        printOutputHint: log.printOutputPath ?? null,
        rawPathsHint: [],
        guestName: log.guestName ?? null,
        guestEmail: log.guestEmail ?? null,
        guestWhatsapp: log.guestWhatsapp ?? null
      })
    }
  }

  const sessions: LocalGallerySession[] = []

  for (const item of map.values()) {
    const sessionDir = getSessionDir(item.sessionId, item.eventId)
    const disk = await getDirDiskStats(sessionDir)

    // Resolve strip preview path (prefer strip.jpg, then web-share.webp, then print-300dpi.jpg, then archived print)
    const stripCandidates = [
      item.stripPathHint,
      path.join(sessionDir, 'strip.jpg'),
      path.join(sessionDir, 'web-share.webp'),
      path.join(sessionDir, 'print-300dpi.jpg'),
      item.printOutputHint
    ]
    let stripPath: string | null = null
    for (const c of stripCandidates) {
      if (await fileExists(c)) {
        stripPath = c!
        break
      }
    }

    // Resolve 300 DPI print path for Reprint
    const printCandidates = [
      path.join(sessionDir, 'print-300dpi.jpg'),
      item.printOutputHint,
      stripPath
    ]
    let printPath: string | null = null
    for (const c of printCandidates) {
      if (await fileExists(c)) {
        printPath = c!
        break
      }
    }

    // Resolve individual pose URLs (pose-01.jpg..NN.jpg or raw shot-*.jpg fallback)
    let rawPaths: string[] = []
    if (item.rawPathsHint.length > 0) {
      for (const rp of item.rawPathsHint) {
        if (await fileExists(rp)) rawPaths.push(rp)
      }
    }
    if (rawPaths.length === 0 && disk.files.length > 0) {
      const poseFiles = disk.files
        .filter((f) => /^pose-\d+\.jpg$/i.test(f))
        .sort()
      const shotFiles = disk.files
        .filter((f) => /^(shot|dslr)-.*\.(jpg|jpeg|png)$/i.test(f))
        .sort()
      const chosen = poseFiles.length > 0 ? poseFiles : shotFiles
      rawPaths = chosen.map((f) => path.join(sessionDir, f))
    }

    const rawPhotoUrls = rawPaths
      .map(absPathToMediaUrl)
      .filter((u): u is string => Boolean(u))

    // Include print archive size if strip only lives in mock-prints/prints
    let totalBytes = disk.bytes
    let fileCount = disk.fileCount
    if (
      item.printOutputHint &&
      !path.resolve(item.printOutputHint).startsWith(path.resolve(sessionDir) + path.sep)
    ) {
      try {
        const st = await fs.stat(item.printOutputHint)
        totalBytes += st.size
        fileCount += 1
      } catch {
        // ignore
      }
    }

    const printPathCandidate = printPath

    let liveVideoPath: string | null = null
    for (const lv of [
      path.join(sessionDir, 'live-photo.mp4'),
      path.join(sessionDir, 'live-photo.webm')
    ]) {
      if (await fileExists(lv)) {
        liveVideoPath = lv
        break
      }
    }

    sessions.push({
      sessionId: item.sessionId,
      qrUrl: item.qrUrl,
      eventId: item.eventId,
      eventName: item.eventName,
      eventDate: item.eventDate,
      frameName: item.frameName,
      copies: item.copies,
      filter: item.filter,
      mode: item.mode,
      printedAt: item.printedAt,
      uploadStatus: item.uploadStatus,
      stripPath,
      stripUrl: stripPath ? absPathToMediaUrl(stripPath) : null,
      printPath: printPathCandidate,
      liveVideoUrl: liveVideoPath ? absPathToMediaUrl(liveVideoPath) : null,
      rawPhotoUrls,
      sessionDir,
      totalBytes,
      fileCount,
      hasLocalFiles: Boolean(stripPath || printPath || disk.fileCount > 0),
      guestName: item.guestName,
      guestEmail: item.guestEmail,
      guestWhatsapp: item.guestWhatsapp
    })
  }

  sessions.sort(
    (a, b) => Date.parse(b.printedAt) - Date.parse(a.printedAt)
  )

  let totalCopies = 0
  let totalBytes = 0
  let uploadedCount = 0
  let pendingCount = 0

  for (const s of sessions) {
    totalCopies += s.copies
    totalBytes += s.totalBytes
    if (s.uploadStatus === 'uploaded') uploadedCount += 1
    else pendingCount += 1
  }

  return {
    sessions,
    stats: {
      totalSessions: sessions.length,
      totalCopies,
      totalBytes,
      uploadedCount,
      pendingCount
    }
  }
}

export async function deleteLocalSessions(
  sessionIds: string[]
): Promise<{ deletedCount: number }> {
  const targets = new Set(sessionIds.map((s) => s.trim().toUpperCase()))
  if (targets.size === 0) return { deletedCount: 0 }

  const overview = await listLocalGallerySessions()
  const logs = await loadPrintLogs()
  let deletedCount = 0

  for (const session of overview.sessions) {
    if (!targets.has(session.sessionId.trim().toUpperCase())) continue

    // Delete session directory (strip.jpg, print-300dpi.jpg, pose-01..N.jpg, raw shots)
    await fs.rm(session.sessionDir, { recursive: true, force: true }).catch(() => {})

    // Also delete matching archived print copy if stored outside sessionDir
    for (const log of logs) {
      if (
        log.sessionId.trim().toUpperCase() ===
          session.sessionId.trim().toUpperCase() &&
        log.printOutputPath
      ) {
        await fs.rm(log.printOutputPath, { force: true }).catch(() => {})
      }
    }
    deletedCount += 1
  }

  deleteUploadJobsByCodes(Array.from(targets))
  await deletePrintLogsBySessionIds(Array.from(targets))

  return { deletedCount }
}

export async function reprintLocalSession(
  sessionId: string,
  copies = 1
): Promise<PrintJobResult> {
  const overview = await listLocalGallerySessions()
  const normalized = sessionId.trim().toUpperCase()
  const target = overview.sessions.find(
    (s) => s.sessionId.trim().toUpperCase() === normalized
  )

  if (!target || !target.printPath) {
    return {
      success: false,
      adapter: 'mock',
      message: `File cetak untuk sesi ${sessionId} sudah tidak tersedia di disk.`
    }
  }

  const settings = await loadSettings()
  const adapter = createPrinterAdapter(
    settings.printerAdapter,
    settings.selectedPrinterName,
    {
      tray: settings.printerTray,
      quality: settings.printerQuality,
      paperSize: settings.printerPaperSize,
      calibration: settings.printerCalibration
    }
  )

  return adapter.print({
    sessionId: target.sessionId,
    filePath: target.printPath,
    copies: Math.max(1, Math.min(4, Math.round(copies || 1))),
    frameName: target.frameName,
    mode: target.mode,
    filter: target.filter,
    eventId: target.eventId,
    eventName: target.eventName
  })
}

export async function openLocalSessionFolder(
  sessionId: string
): Promise<boolean> {
  const overview = await listLocalGallerySessions()
  const normalized = sessionId.trim().toUpperCase()
  const target = overview.sessions.find(
    (s) => s.sessionId.trim().toUpperCase() === normalized
  )
  if (!target) return false

  if (await fileExists(target.sessionDir)) {
    await shell.openPath(target.sessionDir)
    return true
  }
  if (target.printPath && (await fileExists(target.printPath))) {
    shell.showItemInFolder(target.printPath)
    return true
  }
  return false
}

export async function reuploadLocalSession(
  sessionId: string
): Promise<{ ok: boolean; status: UploadJobStatus; message: string }> {
  const overview = await listLocalGallerySessions()
  const normalized = sessionId.trim().toUpperCase()
  const target = overview.sessions.find(
    (s) => s.sessionId.trim().toUpperCase() === normalized
  )

  if (!target || !target.stripPath) {
    return {
      ok: false,
      status: 'failed',
      message: `File foto sesi ${sessionId} sudah tidak ada di disk.`
    }
  }

  const settings = await loadSettings()
  const existingJob = getUploadJobByCode(target.sessionId)

  if (existingJob) {
    retryUploadJob(target.sessionId)
  } else {
    // Re-create SQLite job if it was previously cleared via "Bersihkan Selesai"
    const disk = await getDirDiskStats(target.sessionDir)
    const poseFiles = disk.files
      .filter((f) => /^pose-\d+\.jpg$/i.test(f))
      .sort()
      .map((f) => path.join(target.sessionDir, f))

    const baseGallery = (
      settings.cloudSync.galleryBaseUrl || 'https://www.swfriends.my.id'
    )
      .trim()
      .replace(/\/+$/, '')

    const livePath = (await fileExists(path.join(target.sessionDir, 'live-photo.mp4')))
      ? path.join(target.sessionDir, 'live-photo.mp4')
      : (await fileExists(path.join(target.sessionDir, 'live-photo.webm')))
        ? path.join(target.sessionDir, 'live-photo.webm')
        : null

    enqueueUploadJob({
      sessionId: target.sessionId,
      qrUrl: `${baseGallery}/g/${target.sessionId.toUpperCase()}`,
      eventId: target.eventId,
      eventName: target.eventName || settings.brandName || 'Snap With Friends',
      eventDate: target.eventDate,
      sessionMode: target.mode,
      venue: settings.cloudSync.defaultVenue.trim(),
      frameName: target.frameName,
      stripLabel: 'Photo Strip · 2×6',
      stripPath: target.stripPath,
      rawPhotoPaths: poseFiles,
      liveVideoPath: livePath
    })
  }

  await updatePrintLogUploadStatus(target.sessionId, 'pending')

  if (!settings.cloudSync.enabled || !settings.cloudSync.apiBaseUrl.trim()) {
    return {
      ok: true,
      status: 'pending',
      message:
        'Masuk antrean — aktifkan Auto Upload On di tab Cloud & Galeri untuk mengunggah'
    }
  }

  await triggerSyncNow()
  const after = getUploadJobByCode(target.sessionId)
  const finalStatus = after?.status ?? 'pending'

  if (finalStatus === 'uploaded') {
    return {
      ok: true,
      status: 'uploaded',
      message: `Sesi ${target.sessionId} berhasil diunggah ulang ke cloud`
    }
  }

  return {
    ok: false,
    status: finalStatus,
    message: after?.lastError
      ? `Gagal upload ${target.sessionId}: ${after.lastError}`
      : `Sesi ${target.sessionId} masuk antrean upload`
  }
}

export async function cleanupLocalTempSessions(): Promise<{ cleaned: number }> {
  const cleaned = await cleanupOldUploadedSessions(7)
  return { cleaned }
}

function csvEscape(value: string | number): string {
  const str = String(value ?? '')
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

export async function exportLocalGalleryCsv(
  win: BrowserWindow | null,
  eventFilter: string = 'all'
): Promise<{ canceled: boolean; filePath?: string; rowCount?: number }> {
  const overview = await listLocalGallerySessions()
  const rows = overview.sessions.filter((s) => {
    if (eventFilter === 'all') return true
    if (eventFilter === 'regular') return !s.eventId
    return s.eventId === eventFilter
  })

  const today = new Date().toISOString().slice(0, 10)
  const defaultName = `SWF-Laporan-Galeri-${today}.csv`

  const saveResult = win
    ? await dialog.showSaveDialog(win, {
        title: 'Export Laporan Galeri Lokal (CSV)',
        defaultPath: defaultName,
        filters: [{ name: 'CSV Spreadsheet', extensions: ['csv'] }]
      })
    : await dialog.showSaveDialog({
        title: 'Export Laporan Galeri Lokal (CSV)',
        defaultPath: defaultName,
        filters: [{ name: 'CSV Spreadsheet', extensions: ['csv'] }]
      })

  if (saveResult.canceled || !saveResult.filePath) {
    return { canceled: true }
  }

  const header = [
    'Kode Sesi',
    'Waktu Cetak',
    'Event',
    'Nama Tamu',
    'Email',
    'No. WhatsApp',
    'Frame',
    'Mode',
    'Filter',
    'Jumlah Lembar',
    'Status Cloud',
    'Ukuran Lokal (KB)',
    'Link QR'
  ]

  const lines = [
    header.join(','),
    ...rows.map((s) =>
      [
        s.sessionId,
        new Date(s.printedAt).toLocaleString('id-ID'),
        s.eventName,
        s.guestName || '',
        s.guestEmail || '',
        s.guestWhatsapp || '',
        s.frameName,
        s.mode,
        s.filter,
        s.copies,
        s.uploadStatus,
        Math.round(s.totalBytes / 1024),
        s.qrUrl
      ]
        .map(csvEscape)
        .join(',')
    )
  ]

  // UTF-8 BOM so Microsoft Excel opens Indonesian characters cleanly
  await fs.writeFile(saveResult.filePath, '\uFEFF' + lines.join('\r\n'), 'utf-8')

  return {
    canceled: false,
    filePath: saveResult.filePath,
    rowCount: rows.length
  }
}

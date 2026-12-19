import fs from 'node:fs/promises'
import path from 'node:path'
import { app, BrowserWindow, clipboard, dialog, ipcMain, shell } from 'electron'
import { customAlphabet } from 'nanoid'
import QRCode from 'qrcode'
import { IPC_CHANNELS } from '../shared/ipc'
import type {
  BoothSettings,
  CompositeRequest,
  CreateEventRequest,
  PrintJobRequest,
  SaveFrameRequest,
  SavedCapture,
  UpdateEventRequest,
  VoucherValidationRequest,
  VoucherValidationResult
} from '../shared/types'
import { compositeSession } from './compositor'
import {
  createEvent,
  deleteEvent,
  getEventById,
  listEvents,
  updateEvent
} from './eventManager'
import {
  deleteCustomFrame,
  pickAndAnalyzeFrameFile,
  saveCustomFrame,
  updateFramePrice
} from './frameBuilder'
import {
  listEventCustomFrames,
  listFrames,
  listKioskFrames
} from './frameEngine'
import {
  captureDslrPhoto,
  fetchDslrLiveViewFrame,
  getDslrBridgeStatus,
  getDslrDiagnostics,
  launchDslrBridgeApp,
  openDslrDownloadPage,
  startDslrLiveView,
  stopDslrLiveView,
  testDslrCapture
} from './dslrBridge'
import {
  pickHotFolder,
  startHotFolderWatch,
  stopHotFolderWatch
} from './hotFolderWatcher'
import {
  cleanupLocalTempSessions,
  deleteLocalSessions,
  exportLocalGalleryCsv,
  listLocalGallerySessions,
  openLocalSessionFolder,
  reprintLocalSession,
  reuploadLocalSession
} from './localGalleryManager'
import { syncLocalGalleryServerWithSettings } from './localGalleryServer'
import { getAppPaths, getEventPaths, getSessionDir } from './paths'
import {
  createPrinterAdapter,
  getPrinterCapabilities,
  listAvailablePrinters,
  openPrinterPreferences
} from './printerAdapter'
import { toMediaUrl } from './protocol'
import {
  appendPrintLog,
  loadPrintLogs,
  loadSettings,
  saveSettings,
  updatePrintLogUploadStatus
} from './settingsStore'
import {
  clearCompletedQueue,
  getSyncStatus,
  testCloudConnection,
  triggerSyncNow
} from './syncWorker'
import {
  enqueueTransactionSync,
  enqueueUploadJob,
  listUploadJobs,
  retryAllFailedUploadJobs,
  retryUploadJob
} from './uploadQueueDb'
import { redeemVoucherCode, validateVoucherRequest } from './voucherEngine'

// Gallery-friendly uppercase 5-char code (no ambiguous 0/O/I/1) -> SWF-XXXXX
const createShortCode = customAlphabet('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', 5)

function createSessionId(): string {
  return `SWF-${createShortCode()}`
}

function buildGalleryQrUrl(galleryBaseUrl: string, sessionId: string): string {
  const base = (galleryBaseUrl || 'https://swfriends.my.id')
    .trim()
    .replace(/\/+$/, '')
  return `${base}/g/${sessionId.toUpperCase()}`
}

const ID_MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember'
]

function formatIndonesianDate(date: Date): string {
  return `${date.getDate()} ${ID_MONTHS[date.getMonth()]} ${date.getFullYear()}`
}

export function registerIpcHandlers(
  getMainWindow: () => BrowserWindow | null
): void {
  ipcMain.handle(IPC_CHANNELS.SETTINGS_GET, async () => {
    return loadSettings()
  })

  ipcMain.handle(
    IPC_CHANNELS.SETTINGS_UPDATE,
    async (_event, patch: Partial<BoothSettings>) => {
      const updated = await saveSettings(patch)
      if (patch.cloudSync) {
        await syncLocalGalleryServerWithSettings()
      }
      return updated
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.SETTINGS_VERIFY_PIN,
    async (_event, candidatePin: string) => {
      const settings = await loadSettings()
      return candidatePin.trim() === settings.operatorPin
    }
  )

  ipcMain.handle(IPC_CHANNELS.FRAMES_LIST, async () => {
    const frames = await listFrames()
    return frames.map(({ overlayAbsPath: _omit, ...publicFrame }) => publicFrame)
  })

  ipcMain.handle(IPC_CHANNELS.FRAMES_LIST_KIOSK, async () => {
    const frames = await listKioskFrames()
    return frames.map(({ overlayAbsPath: _omit, ...publicFrame }) => publicFrame)
  })

  ipcMain.handle(IPC_CHANNELS.FRAMES_PICK_AND_ANALYZE, async () => {
    return pickAndAnalyzeFrameFile(getMainWindow())
  })

  ipcMain.handle(
    IPC_CHANNELS.FRAMES_SAVE,
    async (_event, req: SaveFrameRequest) => {
      return saveCustomFrame(req)
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.FRAMES_SET_PRICE,
    async (
      _event,
      payload: { frameId: string; price: number | null; eventId?: string | null }
    ) => {
      return updateFramePrice(payload)
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.FRAMES_DELETE,
    async (
      _event,
      payload: string | { frameId: string; eventId?: string | null }
    ) => {
      if (typeof payload === 'string') {
        await deleteCustomFrame(payload)
      } else {
        await deleteCustomFrame(payload.frameId, payload.eventId)
      }
      return true
    }
  )

  // Special Event handlers
  ipcMain.handle(IPC_CHANNELS.EVENTS_LIST, async () => {
    return listEvents()
  })

  ipcMain.handle(
    IPC_CHANNELS.EVENTS_CREATE,
    async (_event, req: CreateEventRequest) => {
      return createEvent(req)
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.EVENTS_UPDATE,
    async (_event, req: UpdateEventRequest) => {
      return updateEvent(req)
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.EVENTS_DELETE,
    async (_event, eventId: string) => {
      await deleteEvent(eventId)
      return true
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.EVENTS_LIST_FRAMES,
    async (_event, eventId: string) => {
      const frames = await listEventCustomFrames(eventId)
      return frames.map(({ overlayAbsPath: _omit, ...publicFrame }) => publicFrame)
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.EVENTS_OPEN_FOLDER,
    async (
      _event,
      payload: { eventId: string; sub?: 'root' | 'prints' | 'sessions' | 'frames' }
    ) => {
      const ep = getEventPaths(payload.eventId)
      const target =
        payload.sub === 'prints'
          ? ep.printsDir
          : payload.sub === 'sessions'
            ? ep.sessionsDir
            : payload.sub === 'frames'
              ? ep.framesDir
              : ep.root
      await fs.mkdir(target, { recursive: true })
      await shell.openPath(target)
      return true
    }
  )

  ipcMain.handle(IPC_CHANNELS.SESSION_CREATE, async () => {
    const settings = await loadSettings()
    const activeEvent =
      settings.mode === 'special-event' && settings.activeEventId
        ? await getEventById(settings.activeEventId)
        : null

    const sessionId = createSessionId()
    const eventId = activeEvent?.id ?? null
    const dir = getSessionDir(sessionId, eventId)
    await fs.mkdir(dir, { recursive: true })
    return {
      sessionId,
      qrUrl: buildGalleryQrUrl(settings.cloudSync.galleryBaseUrl, sessionId),
      eventId,
      eventName: activeEvent?.name ?? null
    }
  })

  // Binary transfer (Uint8Array / Buffer) — strictly no Base64 strings over IPC
  ipcMain.handle(
    IPC_CHANNELS.SESSION_SAVE_CAPTURE,
    async (
      _event,
      payload: {
        sessionId: string
        shotIndex: number
        bytes: Uint8Array
        eventId?: string | null
      }
    ): Promise<SavedCapture> => {
      const dir = getSessionDir(payload.sessionId, payload.eventId)
      await fs.mkdir(dir, { recursive: true })

      const filename = `shot-${payload.shotIndex + 1}-${Date.now()}.jpg`
      const filePath = path.join(dir, filename)
      await fs.writeFile(filePath, Buffer.from(payload.bytes))

      const mediaUrl = payload.eventId
        ? toMediaUrl(
            'events',
            path.join(payload.eventId, 'sessions', payload.sessionId, filename)
          )
        : toMediaUrl('sessions', path.join(payload.sessionId, filename))

      return {
        shotIndex: payload.shotIndex,
        filePath,
        mediaUrl
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.SESSION_SAVE_LIVE_VIDEO,
    async (
      _event,
      payload: {
        sessionId: string
        bytes: Uint8Array
        ext?: 'mp4' | 'webm'
        eventId?: string | null
      }
    ): Promise<{ filePath: string; mediaUrl: string }> => {
      if (!payload.bytes || payload.bytes.byteLength < 1024) {
        throw new Error('Video Live Photo kosong atau tidak valid')
      }
      const dir = getSessionDir(payload.sessionId, payload.eventId)
      await fs.mkdir(dir, { recursive: true })

      const ext = payload.ext === 'webm' ? 'webm' : 'mp4'
      const filename = `live-photo.${ext}`
      const filePath = path.join(dir, filename)
      await fs.writeFile(filePath, Buffer.from(payload.bytes))

      const stamp = Date.now()
      const mediaUrl = payload.eventId
        ? toMediaUrl(
            'events',
            path.join(payload.eventId, 'sessions', payload.sessionId, filename),
            stamp
          )
        : toMediaUrl('sessions', path.join(payload.sessionId, filename), stamp)

      return { filePath, mediaUrl }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.SESSION_COMPOSITE,
    async (_event, req: CompositeRequest) => {
      return compositeSession(req)
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.SESSION_GENERATE_QR,
    async (_event, targetUrl: string) => {
      return QRCode.toString(targetUrl, {
        type: 'svg',
        margin: 1,
        width: 280,
        color: {
          dark: '#1A1A1A',
          light: '#FFFFFF'
        }
      })
    }
  )

  // DSLR / Mirrorless Hot-Folder Camera Watcher
  ipcMain.handle(IPC_CHANNELS.CAMERA_PICK_HOTFOLDER, async () => {
    return pickHotFolder(getMainWindow())
  })

  ipcMain.handle(
    IPC_CHANNELS.CAMERA_HOTFOLDER_START,
    async (
      _event,
      payload: {
        folderPath: string
        sessionId: string
        eventId?: string | null
      }
    ) => {
      return startHotFolderWatch({
        ...payload,
        getMainWindow
      })
    }
  )

  ipcMain.handle(IPC_CHANNELS.CAMERA_HOTFOLDER_STOP, async () => {
    await stopHotFolderWatch()
    return true
  })

  // DSLR / Mirrorless Direct USB Bridge (digiCamControl — Canon, Nikon, Sony, Fuji, etc.)
  ipcMain.handle(
    IPC_CHANNELS.CAMERA_DSLR_STATUS,
    async (_event, baseUrl?: string) => {
      const settings = await loadSettings()
      return getDslrBridgeStatus(baseUrl ?? settings.dslrBridge.baseUrl)
    }
  )

  ipcMain.handle(IPC_CHANNELS.CAMERA_DSLR_LAUNCH, async () => {
    const settings = await loadSettings()
    return launchDslrBridgeApp(settings.dslrBridge.baseUrl)
  })

  ipcMain.handle(IPC_CHANNELS.CAMERA_DSLR_OPEN_DOWNLOAD, async () => {
    return openDslrDownloadPage()
  })

  ipcMain.handle(IPC_CHANNELS.CAMERA_DSLR_START_LIVEVIEW, async () => {
    const settings = await loadSettings()
    return startDslrLiveView(
      settings.dslrBridge.baseUrl,
      settings.dslrBridge.autoLaunchApp
    )
  })

  ipcMain.handle(IPC_CHANNELS.CAMERA_DSLR_STOP_LIVEVIEW, async () => {
    const settings = await loadSettings()
    return stopDslrLiveView(settings.dslrBridge.baseUrl)
  })

  ipcMain.handle(IPC_CHANNELS.CAMERA_DSLR_LIVEVIEW_FRAME, async () => {
    const settings = await loadSettings()
    return fetchDslrLiveViewFrame(settings.dslrBridge.baseUrl)
  })

  ipcMain.handle(
    IPC_CHANNELS.CAMERA_DSLR_CAPTURE,
    async (
      _event,
      payload: {
        sessionId: string
        shotIndex: number
        eventId?: string | null
        mirror?: boolean
      }
    ) => {
      const settings = await loadSettings()
      return captureDslrPhoto({
        baseUrl: settings.dslrBridge.baseUrl,
        captureNoAf: settings.dslrBridge.captureNoAf,
        sessionId: payload.sessionId,
        shotIndex: payload.shotIndex,
        eventId: payload.eventId ?? null,
        mirror: Boolean(payload.mirror)
      })
    }
  )

  ipcMain.handle(IPC_CHANNELS.CAMERA_DSLR_TEST_CAPTURE, async () => {
    const settings = await loadSettings()
    return testDslrCapture({
      baseUrl: settings.dslrBridge.baseUrl,
      captureNoAf: settings.dslrBridge.captureNoAf
    })
  })

  ipcMain.handle(
    IPC_CHANNELS.CAMERA_DSLR_DIAGNOSTICS,
    async (_event, baseUrl?: string) => {
      const settings = await loadSettings()
      return getDslrDiagnostics(baseUrl || settings.dslrBridge.baseUrl)
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.PAYMENT_VALIDATE_VOUCHER,
    async (
      _event,
      req: VoucherValidationRequest | string
    ): Promise<VoucherValidationResult> => {
      if (typeof req === 'string') {
        return validateVoucherRequest({ code: req, copies: 1, subtotal: 0 })
      }
      return validateVoucherRequest(req)
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.PAYMENT_REDEEM_VOUCHER,
    async (_event, code: string) => {
      return redeemVoucherCode(code)
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.PAYMENT_GENERATE_MOCK_QRIS,
    async (_event, payload: { amount: number; copies: number }) => {
      const ref = `SWF-QRIS-${Date.now().toString(36).toUpperCase()}`
      const qrisPayload = `00020101021226580014ID.SWF.BOOTH0118${ref}5303360540${payload.amount}5802ID5917SNAP WITH FRIENDS6007JAKARTA6304SWF1`
      const svg = await QRCode.toString(qrisPayload, {
        type: 'svg',
        margin: 1,
        width: 240,
        color: {
          dark: '#1A1A1A',
          light: '#FFFFFF'
        }
      })
      return { ref, svg, amount: payload.amount, copies: payload.copies }
    }
  )

  ipcMain.handle(IPC_CHANNELS.PRINTER_LIST, async () => {
    return listAvailablePrinters(getMainWindow())
  })

  ipcMain.handle(
    IPC_CHANNELS.PRINTER_CAPABILITIES,
    async (_event, printerName: string) => {
      return getPrinterCapabilities(printerName)
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.PRINTER_OPEN_PREFERENCES,
    async (_event, printerName: string) => {
      return openPrinterPreferences(printerName)
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.PRINTER_PRINT,
    async (_event, req: PrintJobRequest) => {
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
      const result = await adapter.print(req)

      const qrUrl = buildGalleryQrUrl(
        settings.cloudSync.galleryBaseUrl,
        req.sessionId
      )
      const now = new Date()
      const stripLabel =
        req.frameFormat === 'grid-4r'
          ? 'Photo Grid · 4R'
          : 'Photo Strip · 2×6'

      enqueueUploadJob({
        sessionId: req.sessionId,
        qrUrl,
        eventId: req.eventId ?? null,
        eventName: req.eventName?.trim() || settings.brandName || 'Snap With Friends',
        eventDate: formatIndonesianDate(now),
        sessionMode: req.mode,
        venue: settings.cloudSync.defaultVenue.trim(),
        frameName: req.frameName,
        stripLabel,
        stripPath: req.webStripPath || req.filePath,
        rawPhotoPaths: req.webRawPaths ?? [],
        liveVideoPath: req.liveVideoPath ?? null
      })

      // Queue live financial transaction(s) ONLY for paid/voucher sessions or paid add-ons
      // (free event sessions are intentionally skipped to prevent zero-rupiah analytics noise)
      if (req.payment) {
        const code = req.sessionId.trim().toUpperCase()
        const eventType = req.eventName?.trim() || 'Walk-in Self-Service'

        if (
          req.payment.baseFinalAmount > 0 ||
          Boolean(req.payment.voucherCode) ||
          req.payment.discountAmount > 0
        ) {
          enqueueTransactionSync({
            txId: `APP-${code}`,
            sessionId: code,
            payload: {
              id: `APP-${code}`,
              timestamp: now.toISOString(),
              kategori: 'Pemasukan',
              subKategori: 'Walk-in Booth',
              itemDeskripsi: `${req.frameName} (${req.payment.baseCopies} lembar)`,
              sessionCode: code,
              jenisAcara: eventType,
              qty: req.payment.baseCopies,
              unitPrice: req.payment.unitPrice,
              voucherCode: req.payment.voucherCode || '',
              discount: req.payment.discountAmount,
              paymentMethod:
                req.payment.paidVia === 'voucher' &&
                req.payment.baseFinalAmount === 0
                  ? 'Voucher'
                  : 'QRIS',
              amount: req.payment.baseFinalAmount
            }
          })
        }

        if (req.payment.addOnCopies > 0 && req.payment.addOnAmount > 0) {
          enqueueTransactionSync({
            txId: `APP-${code}-ADDON`,
            sessionId: code,
            payload: {
              id: `APP-${code}-ADDON`,
              timestamp: now.toISOString(),
              kategori: 'Pemasukan',
              subKategori: 'Add-on',
              itemDeskripsi: `Tambah Cetak (${req.payment.addOnCopies} lembar)`,
              sessionCode: code,
              jenisAcara: eventType,
              qty: req.payment.addOnCopies,
              unitPrice: req.payment.addOnUnitPrice,
              voucherCode: '',
              discount: 0,
              paymentMethod: 'QRIS',
              amount: req.payment.addOnAmount
            }
          })
        }
      }

      await appendPrintLog({
        id: createSessionId(),
        sessionId: req.sessionId,
        frameName: req.frameName,
        copies: req.copies,
        mode: req.mode,
        filter: req.filter,
        printedAt: now.toISOString(),
        printOutputPath: result.outputPath,
        qrUrl,
        uploadStatus: 'pending',
        eventId: req.eventId ?? null,
        eventName: req.eventName ?? null,
        guestName: req.guestName?.trim() || null,
        guestEmail: req.guestEmail?.trim() || null,
        guestWhatsapp: req.guestWhatsapp?.trim() || null
      })

      // Kick off background cloud sync non-blockingly so QR stays instant
      triggerSyncNow().catch(() => {})

      return result
    }
  )

  ipcMain.handle(IPC_CHANNELS.PRINTER_TEST_PRINT, async () => {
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
    return adapter.testPrint()
  })

  ipcMain.handle(IPC_CHANNELS.PRINTER_LOGS, async () => {
    return loadPrintLogs()
  })

  // Offline Queue & Cloud Sync handlers
  ipcMain.handle(IPC_CHANNELS.SYNC_LIST_JOBS, async () => {
    return listUploadJobs(150)
  })

  ipcMain.handle(IPC_CHANNELS.SYNC_GET_STATUS, async () => {
    return getSyncStatus()
  })

  ipcMain.handle(IPC_CHANNELS.SYNC_TRIGGER_NOW, async () => {
    return triggerSyncNow({ reconcile: true })
  })

  ipcMain.handle(IPC_CHANNELS.SYNC_CLEAR_COMPLETED, async () => {
    return clearCompletedQueue()
  })

  ipcMain.handle(
    IPC_CHANNELS.SYNC_RETRY_JOB,
    async (_event, sessionId: string) => {
      retryUploadJob(sessionId)
      await updatePrintLogUploadStatus(sessionId, 'pending')
      return triggerSyncNow()
    }
  )

  ipcMain.handle(IPC_CHANNELS.SYNC_RETRY_ALL, async () => {
    const count = retryAllFailedUploadJobs()
    if (count > 0) {
      triggerSyncNow().catch(() => {})
    }
    return { retried: count, status: getSyncStatus() }
  })

  ipcMain.handle(
    IPC_CHANNELS.SYNC_TEST_CONNECTION,
    async (_event, payload: { apiBaseUrl: string; apiKey: string }) => {
      return testCloudConnection(payload.apiBaseUrl, payload.apiKey)
    }
  )

  // Local Gallery Management handlers
  ipcMain.handle(IPC_CHANNELS.GALLERY_LIST_LOCAL, async () => {
    return listLocalGallerySessions()
  })

  ipcMain.handle(
    IPC_CHANNELS.GALLERY_DELETE_LOCAL,
    async (_event, sessionIds: string[]) => {
      return deleteLocalSessions(sessionIds)
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.GALLERY_REPRINT,
    async (_event, payload: { sessionId: string; copies?: number }) => {
      return reprintLocalSession(payload.sessionId, payload.copies ?? 1)
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.GALLERY_REUPLOAD,
    async (_event, sessionId: string) => {
      return reuploadLocalSession(sessionId)
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.GALLERY_OPEN_SESSION_FOLDER,
    async (_event, sessionId: string) => {
      return openLocalSessionFolder(sessionId)
    }
  )

  ipcMain.handle(IPC_CHANNELS.GALLERY_CLEANUP_TEMP, async () => {
    return cleanupLocalTempSessions()
  })

  ipcMain.handle(
    IPC_CHANNELS.GALLERY_EXPORT_CSV,
    async (_event, eventFilter?: string) => {
      return exportLocalGalleryCsv(getMainWindow(), eventFilter ?? 'all')
    }
  )

  // Branding & Custom Theme Media Pickers (supports Images & MP4/WebM Video Loops)
  ipcMain.handle(IPC_CHANNELS.BRANDING_PICK_BACKGROUND, async () => {
    const win = getMainWindow()
    const options: Electron.OpenDialogOptions = {
      title: 'Pilih Background Gambar atau Video Loop (MP4 / WebM)',
      properties: ['openFile'],
      filters: [
        {
          name: 'Gambar & Video Loop',
          extensions: ['jpg', 'jpeg', 'png', 'webp', 'mp4', 'webm', 'mov']
        },
        { name: 'Video Loop', extensions: ['mp4', 'webm', 'mov'] },
        { name: 'Gambar', extensions: ['jpg', 'jpeg', 'png', 'webp'] }
      ]
    }
    const picked = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options)
    if (picked.canceled || picked.filePaths.length === 0) {
      return { canceled: true }
    }

    const src = picked.filePaths[0]
    const ext = path.extname(src).toLowerCase() || '.jpg'
    const isVideo = ['.mp4', '.webm', '.mov'].includes(ext)
    const { brandingDir } = getAppPaths()
    await fs.mkdir(brandingDir, { recursive: true })

    // Clean up older background files so brandingDir doesn't accumulate large videos
    const existing = await fs.readdir(brandingDir).catch(() => [])
    for (const f of existing) {
      if (f.startsWith('bg-')) {
        await fs.rm(path.join(brandingDir, f), { force: true }).catch(() => {})
      }
    }

    const stamp = Date.now()
    const filename = `bg-${stamp}${ext}`
    await fs.copyFile(src, path.join(brandingDir, filename))

    return {
      canceled: false,
      mode: isVideo ? ('video' as const) : ('image' as const),
      file: filename,
      url: toMediaUrl('branding', filename, stamp)
    }
  })

  ipcMain.handle(IPC_CHANNELS.BRANDING_PICK_LOGO, async () => {
    const win = getMainWindow()
    const options: Electron.OpenDialogOptions = {
      title: 'Pilih Logo Custom (PNG / SVG / WebP)',
      properties: ['openFile'],
      filters: [
        { name: 'Logo Gambar', extensions: ['png', 'svg', 'webp', 'jpg', 'jpeg'] }
      ]
    }
    const picked = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options)
    if (picked.canceled || picked.filePaths.length === 0) {
      return { canceled: true }
    }

    const src = picked.filePaths[0]
    const ext = path.extname(src).toLowerCase() || '.png'
    const { brandingDir } = getAppPaths()
    await fs.mkdir(brandingDir, { recursive: true })

    const existing = await fs.readdir(brandingDir).catch(() => [])
    for (const f of existing) {
      if (f.startsWith('logo-')) {
        await fs.rm(path.join(brandingDir, f), { force: true }).catch(() => {})
      }
    }

    const stamp = Date.now()
    const filename = `logo-${stamp}${ext}`
    await fs.copyFile(src, path.join(brandingDir, filename))

    return {
      canceled: false,
      file: filename,
      url: toMediaUrl('branding', filename, stamp)
    }
  })

  ipcMain.handle(IPC_CHANNELS.BRANDING_PICK_QRIS, async () => {
    const win = getMainWindow()
    const options: Electron.OpenDialogOptions = {
      title: 'Pilih Gambar QRIS (PNG / JPG / WebP)',
      properties: ['openFile'],
      filters: [
        { name: 'Gambar QRIS', extensions: ['png', 'jpg', 'jpeg', 'webp'] }
      ]
    }
    const picked = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options)
    if (picked.canceled || picked.filePaths.length === 0) {
      return { canceled: true }
    }

    const src = picked.filePaths[0]
    const ext = path.extname(src).toLowerCase() || '.png'
    const { brandingDir } = getAppPaths()
    await fs.mkdir(brandingDir, { recursive: true })

    const existing = await fs.readdir(brandingDir).catch(() => [])
    for (const f of existing) {
      if (f.startsWith('qris-')) {
        await fs.rm(path.join(brandingDir, f), { force: true }).catch(() => {})
      }
    }

    const stamp = Date.now()
    const filename = `qris-${stamp}${ext}`
    await fs.copyFile(src, path.join(brandingDir, filename))

    return {
      canceled: false,
      file: filename,
      url: toMediaUrl('branding', filename, stamp)
    }
  })

  ipcMain.handle(IPC_CHANNELS.APP_GET_PATHS, async () => {
    return {
      ...getAppPaths(),
      appVersion: app.getVersion()
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.APP_OPEN_FOLDER,
    async (_event, key: 'sessions' | 'mock-prints' | 'frames' | 'events') => {
      const paths = getAppPaths()
      const target =
        key === 'sessions'
          ? paths.sessionsDir
          : key === 'mock-prints'
            ? paths.mockPrintsDir
            : key === 'events'
              ? paths.eventsDir
              : paths.framesDir
      await shell.openPath(target)
      return true
    }
  )

  ipcMain.handle(IPC_CHANNELS.APP_COPY_TEXT, async (_event, text: string) => {
    clipboard.writeText(String(text ?? ''))
    return true
  })

  ipcMain.handle(IPC_CHANNELS.APP_OPEN_EXTERNAL, async (_event, rawUrl: string) => {
    const clean = String(rawUrl ?? '').trim()
    if (!/^https:\/\//i.test(clean)) return false
    await shell.openExternal(clean)
    return true
  })

  ipcMain.handle(IPC_CHANNELS.APP_TOGGLE_FULLSCREEN, async () => {
    const win = getMainWindow()
    if (!win) return false
    const next = !win.isFullScreen()
    win.setFullScreen(next)
    return next
  })

  ipcMain.handle(IPC_CHANNELS.APP_EXIT_TO_DESKTOP, async () => {
    app.quit()
  })
}

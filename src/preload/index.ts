import { contextBridge, ipcRenderer } from 'electron'
import { IPC_CHANNELS } from '../shared/ipc'
import type {
  AnalyzedFrameUpload,
  BoothSettings,
  CloudSyncStatus,
  CompositeRequest,
  CompositeResult,
  CreateEventRequest,
  DslrBridgeStatus,
  EventProfile,
  FrameTemplate,
  LocalGalleryOverview,
  PrintJobRequest,
  PrintJobResult,
  PrintLogEntry,
  PrinterCapabilitiesInfo,
  SaveFrameRequest,
  SavedCapture,
  SystemPathsInfo,
  UpdateEventRequest,
  UploadJobRecord,
  VoucherValidationRequest,
  VoucherValidationResult
} from '../shared/types'

export interface SwfApi {
  getSettings: () => Promise<BoothSettings>
  updateSettings: (patch: Partial<BoothSettings>) => Promise<BoothSettings>
  verifyOperatorPin: (pin: string) => Promise<boolean>

  listFrames: () => Promise<FrameTemplate[]>
  listKioskFrames: () => Promise<FrameTemplate[]>
  pickAndAnalyzeFrame: () => Promise<AnalyzedFrameUpload>
  saveFrame: (req: SaveFrameRequest) => Promise<FrameTemplate>
  setFramePrice: (payload: {
    frameId: string
    price: number | null
    eventId?: string | null
  }) => Promise<boolean>
  deleteFrame: (
    payload: string | { frameId: string; eventId?: string | null }
  ) => Promise<boolean>

  listEvents: () => Promise<EventProfile[]>
  createEvent: (req: CreateEventRequest) => Promise<EventProfile>
  updateEvent: (req: UpdateEventRequest) => Promise<EventProfile>
  deleteEvent: (eventId: string) => Promise<boolean>
  listEventFrames: (eventId: string) => Promise<FrameTemplate[]>
  openEventFolder: (payload: {
    eventId: string
    sub?: 'root' | 'prints' | 'sessions' | 'frames'
  }) => Promise<boolean>

  createSession: () => Promise<{
    sessionId: string
    qrUrl: string
    eventId: string | null
    eventName: string | null
  }>
  saveCapture: (payload: {
    sessionId: string
    shotIndex: number
    bytes: Uint8Array
    eventId?: string | null
  }) => Promise<SavedCapture>
  saveLiveVideo: (payload: {
    sessionId: string
    bytes: Uint8Array
    ext?: 'mp4' | 'webm'
    eventId?: string | null
  }) => Promise<{ filePath: string; mediaUrl: string }>
  compositeSession: (req: CompositeRequest) => Promise<CompositeResult>
  generateQrSvg: (url: string) => Promise<string>

  pickHotFolder: () => Promise<{ canceled: boolean; folderPath?: string }>
  startHotFolderWatch: (payload: {
    folderPath: string
    sessionId: string
    eventId?: string | null
  }) => Promise<{ ok: boolean; message: string }>
  stopHotFolderWatch: () => Promise<boolean>
  onHotFolderPhoto: (
    callback: (photo: {
      filePath: string
      mediaUrl: string
      sourceFilename: string
    }) => void
  ) => () => void

  getDslrStatus: (baseUrl?: string) => Promise<DslrBridgeStatus>
  launchDslrBridge: () => Promise<{ ok: boolean; message: string }>
  openDslrDownload: () => Promise<boolean>
  startDslrLiveView: () => Promise<{ ok: boolean; message: string }>
  stopDslrLiveView: () => Promise<boolean>
  fetchDslrLiveViewFrame: () => Promise<Uint8Array | null>
  captureDslrPhoto: (payload: {
    sessionId: string
    shotIndex: number
    eventId?: string | null
    mirror?: boolean
  }) => Promise<SavedCapture>
  testDslrCapture: () => Promise<{
    ok: boolean
    message: string
    filename?: string
    width?: number
    height?: number
  }>
  getDslrDiagnostics: (baseUrl?: string) => Promise<{
    generatedAt: string
    summary: string
    reportText: string
    appLogPath: string
  }>

  validateVoucher: (
    req: VoucherValidationRequest
  ) => Promise<VoucherValidationResult>
  redeemVoucher: (code: string) => Promise<BoothSettings>
  generateMockQris: (payload: {
    amount: number
    copies: number
  }) => Promise<{ ref: string; svg: string; amount: number; copies: number }>

  listPrinters: () => Promise<
    Array<{
      name: string
      displayName: string
      isDefault: boolean
      adapter: 'mock' | 'windows-silent'
    }>
  >
  getPrinterCapabilities: (
    printerName: string
  ) => Promise<PrinterCapabilitiesInfo>
  openPrinterPreferences: (
    printerName: string
  ) => Promise<{ ok: boolean; message: string }>
  printPhoto: (req: PrintJobRequest) => Promise<PrintJobResult>
  testPrint: () => Promise<PrintJobResult>
  getPrintLogs: () => Promise<PrintLogEntry[]>

  listUploadJobs: () => Promise<UploadJobRecord[]>
  getSyncStatus: () => Promise<CloudSyncStatus>
  triggerSyncNow: () => Promise<CloudSyncStatus>
  retryUploadJob: (sessionId: string) => Promise<CloudSyncStatus>
  retryAllFailedUploads: () => Promise<{
    retried: number
    status: CloudSyncStatus
  }>
  testCloudConnection: (payload: {
    apiBaseUrl: string
    apiKey: string
  }) => Promise<{ ok: boolean; status?: number; message: string }>
  clearCompletedUploads: () => Promise<{
    cleared: number
    status: CloudSyncStatus
  }>

  listLocalGallery: () => Promise<LocalGalleryOverview>
  deleteLocalSessions: (sessionIds: string[]) => Promise<{ deletedCount: number }>
  reprintLocalSession: (payload: {
    sessionId: string
    copies?: number
  }) => Promise<PrintJobResult>
  reuploadLocalSession: (sessionId: string) => Promise<{
    ok: boolean
    status: 'pending' | 'uploading' | 'uploaded' | 'failed' | 'deleted'
    message: string
  }>
  openLocalSessionFolder: (sessionId: string) => Promise<boolean>
  cleanupLocalTemp: () => Promise<{ cleaned: number }>
  exportLocalGalleryCsv: (eventFilter?: string) => Promise<{
    canceled: boolean
    filePath?: string
    rowCount?: number
  }>

  pickBrandingBackground: () => Promise<{
    canceled: boolean
    mode?: 'image' | 'video'
    file?: string
    url?: string
  }>
  pickBrandingLogo: () => Promise<{
    canceled: boolean
    file?: string
    url?: string
  }>
  pickBrandingQris: () => Promise<{
    canceled: boolean
    file?: string
    url?: string
  }>

  getPaths: () => Promise<SystemPathsInfo>
  copyText: (text: string) => Promise<boolean>
  openExternalUrl: (url: string) => Promise<boolean>
  openFolder: (
    key: 'sessions' | 'mock-prints' | 'frames' | 'events'
  ) => Promise<boolean>
  toggleFullscreen: () => Promise<boolean>
  exitToDesktop: () => Promise<void>
}

const swfApi: SwfApi = {
  getSettings: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET),
  updateSettings: (patch) =>
    ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_UPDATE, patch),
  verifyOperatorPin: (pin) =>
    ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_VERIFY_PIN, pin),

  listFrames: () => ipcRenderer.invoke(IPC_CHANNELS.FRAMES_LIST),
  listKioskFrames: () => ipcRenderer.invoke(IPC_CHANNELS.FRAMES_LIST_KIOSK),
  pickAndAnalyzeFrame: () =>
    ipcRenderer.invoke(IPC_CHANNELS.FRAMES_PICK_AND_ANALYZE),
  saveFrame: (req) => ipcRenderer.invoke(IPC_CHANNELS.FRAMES_SAVE, req),
  setFramePrice: (payload) =>
    ipcRenderer.invoke(IPC_CHANNELS.FRAMES_SET_PRICE, payload),
  deleteFrame: (payload) =>
    ipcRenderer.invoke(IPC_CHANNELS.FRAMES_DELETE, payload),

  listEvents: () => ipcRenderer.invoke(IPC_CHANNELS.EVENTS_LIST),
  createEvent: (req) => ipcRenderer.invoke(IPC_CHANNELS.EVENTS_CREATE, req),
  updateEvent: (req) => ipcRenderer.invoke(IPC_CHANNELS.EVENTS_UPDATE, req),
  deleteEvent: (eventId) =>
    ipcRenderer.invoke(IPC_CHANNELS.EVENTS_DELETE, eventId),
  listEventFrames: (eventId) =>
    ipcRenderer.invoke(IPC_CHANNELS.EVENTS_LIST_FRAMES, eventId),
  openEventFolder: (payload) =>
    ipcRenderer.invoke(IPC_CHANNELS.EVENTS_OPEN_FOLDER, payload),

  createSession: () => ipcRenderer.invoke(IPC_CHANNELS.SESSION_CREATE),
  saveCapture: (payload) =>
    ipcRenderer.invoke(IPC_CHANNELS.SESSION_SAVE_CAPTURE, payload),
  saveLiveVideo: (payload) =>
    ipcRenderer.invoke(IPC_CHANNELS.SESSION_SAVE_LIVE_VIDEO, payload),
  compositeSession: (req) =>
    ipcRenderer.invoke(IPC_CHANNELS.SESSION_COMPOSITE, req),
  generateQrSvg: (url) =>
    ipcRenderer.invoke(IPC_CHANNELS.SESSION_GENERATE_QR, url),

  pickHotFolder: () => ipcRenderer.invoke(IPC_CHANNELS.CAMERA_PICK_HOTFOLDER),
  startHotFolderWatch: (payload) =>
    ipcRenderer.invoke(IPC_CHANNELS.CAMERA_HOTFOLDER_START, payload),
  stopHotFolderWatch: () =>
    ipcRenderer.invoke(IPC_CHANNELS.CAMERA_HOTFOLDER_STOP),
  onHotFolderPhoto: (callback) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      photo: { filePath: string; mediaUrl: string; sourceFilename: string }
    ) => {
      callback(photo)
    }
    ipcRenderer.on(IPC_CHANNELS.CAMERA_HOTFOLDER_PHOTO, listener)
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.CAMERA_HOTFOLDER_PHOTO, listener)
    }
  },

  getDslrStatus: (baseUrl) =>
    ipcRenderer.invoke(IPC_CHANNELS.CAMERA_DSLR_STATUS, baseUrl),
  launchDslrBridge: () => ipcRenderer.invoke(IPC_CHANNELS.CAMERA_DSLR_LAUNCH),
  openDslrDownload: () =>
    ipcRenderer.invoke(IPC_CHANNELS.CAMERA_DSLR_OPEN_DOWNLOAD),
  startDslrLiveView: () =>
    ipcRenderer.invoke(IPC_CHANNELS.CAMERA_DSLR_START_LIVEVIEW),
  stopDslrLiveView: () =>
    ipcRenderer.invoke(IPC_CHANNELS.CAMERA_DSLR_STOP_LIVEVIEW),
  fetchDslrLiveViewFrame: () =>
    ipcRenderer.invoke(IPC_CHANNELS.CAMERA_DSLR_LIVEVIEW_FRAME),
  captureDslrPhoto: (payload) =>
    ipcRenderer.invoke(IPC_CHANNELS.CAMERA_DSLR_CAPTURE, payload),
  testDslrCapture: () =>
    ipcRenderer.invoke(IPC_CHANNELS.CAMERA_DSLR_TEST_CAPTURE),
  getDslrDiagnostics: (baseUrl) =>
    ipcRenderer.invoke(IPC_CHANNELS.CAMERA_DSLR_DIAGNOSTICS, baseUrl),

  validateVoucher: (req) =>
    ipcRenderer.invoke(IPC_CHANNELS.PAYMENT_VALIDATE_VOUCHER, req),
  redeemVoucher: (code) =>
    ipcRenderer.invoke(IPC_CHANNELS.PAYMENT_REDEEM_VOUCHER, code),
  generateMockQris: (payload) =>
    ipcRenderer.invoke(IPC_CHANNELS.PAYMENT_GENERATE_MOCK_QRIS, payload),

  listPrinters: () => ipcRenderer.invoke(IPC_CHANNELS.PRINTER_LIST),
  getPrinterCapabilities: (printerName) =>
    ipcRenderer.invoke(IPC_CHANNELS.PRINTER_CAPABILITIES, printerName),
  openPrinterPreferences: (printerName) =>
    ipcRenderer.invoke(IPC_CHANNELS.PRINTER_OPEN_PREFERENCES, printerName),
  printPhoto: (req) => ipcRenderer.invoke(IPC_CHANNELS.PRINTER_PRINT, req),
  testPrint: () => ipcRenderer.invoke(IPC_CHANNELS.PRINTER_TEST_PRINT),
  getPrintLogs: () => ipcRenderer.invoke(IPC_CHANNELS.PRINTER_LOGS),

  listUploadJobs: () => ipcRenderer.invoke(IPC_CHANNELS.SYNC_LIST_JOBS),
  getSyncStatus: () => ipcRenderer.invoke(IPC_CHANNELS.SYNC_GET_STATUS),
  triggerSyncNow: () => ipcRenderer.invoke(IPC_CHANNELS.SYNC_TRIGGER_NOW),
  retryUploadJob: (sessionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.SYNC_RETRY_JOB, sessionId),
  retryAllFailedUploads: () => ipcRenderer.invoke(IPC_CHANNELS.SYNC_RETRY_ALL),
  testCloudConnection: (payload) =>
    ipcRenderer.invoke(IPC_CHANNELS.SYNC_TEST_CONNECTION, payload),
  clearCompletedUploads: () =>
    ipcRenderer.invoke(IPC_CHANNELS.SYNC_CLEAR_COMPLETED),

  listLocalGallery: () => ipcRenderer.invoke(IPC_CHANNELS.GALLERY_LIST_LOCAL),
  deleteLocalSessions: (sessionIds) =>
    ipcRenderer.invoke(IPC_CHANNELS.GALLERY_DELETE_LOCAL, sessionIds),
  reprintLocalSession: (payload) =>
    ipcRenderer.invoke(IPC_CHANNELS.GALLERY_REPRINT, payload),
  reuploadLocalSession: (sessionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GALLERY_REUPLOAD, sessionId),
  openLocalSessionFolder: (sessionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GALLERY_OPEN_SESSION_FOLDER, sessionId),
  cleanupLocalTemp: () => ipcRenderer.invoke(IPC_CHANNELS.GALLERY_CLEANUP_TEMP),
  exportLocalGalleryCsv: (eventFilter) =>
    ipcRenderer.invoke(IPC_CHANNELS.GALLERY_EXPORT_CSV, eventFilter),

  pickBrandingBackground: () =>
    ipcRenderer.invoke(IPC_CHANNELS.BRANDING_PICK_BACKGROUND),
  pickBrandingLogo: () => ipcRenderer.invoke(IPC_CHANNELS.BRANDING_PICK_LOGO),
  pickBrandingQris: () => ipcRenderer.invoke(IPC_CHANNELS.BRANDING_PICK_QRIS),

  getPaths: () => ipcRenderer.invoke(IPC_CHANNELS.APP_GET_PATHS),
  copyText: (text) => ipcRenderer.invoke(IPC_CHANNELS.APP_COPY_TEXT, text),
  openExternalUrl: (url) =>
    ipcRenderer.invoke(IPC_CHANNELS.APP_OPEN_EXTERNAL, url),
  openFolder: (key) => ipcRenderer.invoke(IPC_CHANNELS.APP_OPEN_FOLDER, key),
  toggleFullscreen: () => ipcRenderer.invoke(IPC_CHANNELS.APP_TOGGLE_FULLSCREEN),
  exitToDesktop: () => ipcRenderer.invoke(IPC_CHANNELS.APP_EXIT_TO_DESKTOP)
}

contextBridge.exposeInMainWorld('swfApi', swfApi)

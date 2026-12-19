export type OperationalMode = 'event' | 'self-service' | 'special-event'

export type FilterId =
  | 'original'
  | 'bw'
  | 'vintage'
  | 'soft-glow'
  | 'cool-film'
  | 'matte'
  | 'warm-peach'
  | 'dramatic'

export type ScreenId =
  | 'idle'
  | 'guest-info'
  | 'payment'
  | 'frame-select'
  | 'capture'
  | 'review'
  | 'printing'

export type GuestFieldMode = 'hidden' | 'optional' | 'required'

export interface GuestInfoConfig {
  enabled: boolean
  nameField: GuestFieldMode
  emailField: GuestFieldMode
  whatsappField: GuestFieldMode
}

export interface GuestInfoData {
  name: string
  email: string
  whatsapp: string
}

export interface FrameSlot {
  /** Which captured shot index (0-based) fills this slot. Allows 2-up 2x6 strips to reuse shots. */
  shotIndex: number
  x: number
  y: number
  width: number
  height: number
  rotation?: number
}

export interface FrameMetadata {
  id: string
  name: string
  subtitle: string
  format: 'strip-2x6' | 'grid-4r'
  shotCount: number
  canvasWidth: number
  canvasHeight: number
  badgeColor: 'coral' | 'purple' | 'yellow'
  slots: FrameSlot[]
  overlayFile: string
  previewFile?: string
  /** Optional custom price in IDR. Null/0/undefined means free (in event mode) or booth default (in self-service). */
  price?: number | null
}

export interface FrameTemplate extends FrameMetadata {
  overlayUrl: string
  previewUrl: string
  enabled: boolean
}

export type VoucherType = 'free' | 'percent' | 'fixed'

export interface VoucherItem {
  id: string
  code: string
  type: VoucherType
  value: number
  maxUses: number | null
  usedCount: number
  maxCopies: number | null
  expiresAt: string | null
  enabled: boolean
  createdAt: string
}

export type CloudSyncProtocol = 'presigned-api' | 'rest-sessions'

export interface CloudSyncConfig {
  enabled: boolean
  galleryBaseUrl: string
  apiBaseUrl: string
  apiKey: string
  syncProtocol: CloudSyncProtocol
  includeRawPhotos: boolean
  localServerEnabled: boolean
  localServerPort: number
  defaultVenue: string
}

export type UploadJobStatus =
  | 'pending'
  | 'uploading'
  | 'uploaded'
  | 'failed'
  | 'deleted'

export interface UploadJobRecord {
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
  status: UploadJobStatus
  attempts: number
  lastError: string | null
  createdAt: string
  uploadedAt: string | null
  updatedAt: string
}

export interface CloudSyncStatus {
  workerRunning: boolean
  localServerRunning: boolean
  localServerUrl: string | null
  counts: {
    pending: number
    uploading: number
    uploaded: number
    failed: number
    deleted: number
  }
  lastTickAt: string | null
}

export type FontPresetId = 'modern' | 'editorial' | 'playful' | 'mono'
export type BackgroundMode = 'default' | 'color' | 'image' | 'video'

export interface CustomThemeConfig {
  backgroundMode: BackgroundMode
  backgroundColor: string
  backgroundFile: string | null
  backgroundUrl: string | null
  backgroundScope: 'idle-only' | 'all-screens'
  overlayOpacity: number
  accentColor: string | null
  textColor: string | null
  fontPreset: FontPresetId
  idleHeadline: string
  idleCtaText: string
  customLogoFile: string | null
  customLogoUrl: string | null
  showIdleShowcase: boolean
}

export interface DslrBridgeConfig {
  /** digiCamControl built-in webserver URL (default http://127.0.0.1:5513) */
  baseUrl: string
  /** Bypass autofocus on shutter (CaptureNoAf) to avoid focus hunting in dim booths */
  captureNoAf: boolean
  /** Auto-launch digiCamControl if installed when entering capture screen */
  autoLaunchApp: boolean
}

export interface DslrBridgeStatus {
  bundled: boolean
  installed: boolean
  executablePath: string | null
  webserverReachable: boolean
  cameras: string[]
  activeCamera: string | null
  liveViewAvailable: boolean
  message: string
}

export type PrintQualityPreset = 'default' | 'draft' | 'normal' | 'high'

export interface PrinterCalibrationConfig {
  /** Print scale percentage in [80, 120] (default 100) */
  zoomPercent: number
  /** Horizontal offset in mm in [-15, 15] (positive = right, negative = left) */
  offsetXMm: number
  /** Vertical offset in mm in [-15, 15] (positive = down, negative = up) */
  offsetYMm: number
}

export interface PrinterPreset {
  id: string
  name: string
  printerName: string
  adapter: 'mock' | 'windows-silent'
  tray: string
  paperSize: string
  quality: PrintQualityPreset
  calibration: PrinterCalibrationConfig
}

export interface PrinterCapabilitiesInfo {
  printerName: string
  trays: string[]
  paperSizes: string[]
  resolutions: string[]
  supportsColor: boolean
}

export interface QrisCropConfig {
  /** Normalized pan offset (fraction of square frame width/height) */
  panX: number
  panY: number
  /** Zoom multiplier in [1, 3.5] */
  zoom: number
}

export interface BoothSettings {
  mode: OperationalMode
  operatorPin: string
  countdownSeconds: 0 | 3 | 5
  autoAdvanceShots: boolean
  interShotDelaySeconds: 2 | 3
  maxRetakes: number
  defaultPrintCopies: number
  maxEventCopies: number
  maxAddOnCopies: number
  baseSessionPrice: number
  extraCopyPrice: number
  customQrisFile: string | null
  customQrisUrl: string | null
  customQrisCrop: QrisCropConfig
  cameraAdapter: 'webcam' | 'dslr-bridge' | 'hotfolder'
  selectedCameraDeviceId: string | null
  hotFolderPath: string
  dslrBridge: DslrBridgeConfig
  mirrorLiveView: boolean
  shutterSound: boolean
  livePhotoAspect: '9:16' | '2:3'
  guestInfo: GuestInfoConfig
  printerAdapter: 'mock' | 'windows-silent'
  selectedPrinterName: string
  printerTray: string
  printerQuality: PrintQualityPreset
  printerPaperSize: string
  printerCalibration: PrinterCalibrationConfig
  printerPresets: PrinterPreset[]
  activePrinterPresetId: string | null
  themePreset: 'light' | 'dark'
  brandName: string
  stripFooter: string
  autoResetSeconds: number
  voucherCodes: string[]
  vouchers: VoucherItem[]
  disabledFrameIds: string[]
  activeEventId: string | null
  cloudSync: CloudSyncConfig
  customTheme: CustomThemeConfig
}

export interface EventProfile {
  id: string
  name: string
  createdAt: string
  defaultCopies: number
  autoSkipSingleFrame: boolean
  showTitleOnIdle: boolean
  includedRegularFrameIds: string[]
  folderPath: string
  customFrameCount: number
  printCount: number
}

export interface CreateEventRequest {
  name: string
  defaultCopies?: number
  autoSkipSingleFrame?: boolean
  showTitleOnIdle?: boolean
}

export interface UpdateEventRequest {
  id: string
  name?: string
  defaultCopies?: number
  autoSkipSingleFrame?: boolean
  showTitleOnIdle?: boolean
  includedRegularFrameIds?: string[]
}

export const DEFAULT_BOOTH_SETTINGS: BoothSettings = {
  mode: 'self-service',
  operatorPin: '1234',
  countdownSeconds: 3,
  autoAdvanceShots: true,
  interShotDelaySeconds: 2,
  maxRetakes: 1,
  defaultPrintCopies: 1,
  maxEventCopies: 4,
  maxAddOnCopies: 10,
  baseSessionPrice: 25000,
  extraCopyPrice: 10000,
  customQrisFile: null,
  customQrisUrl: null,
  customQrisCrop: { panX: 0, panY: 0, zoom: 1 },
  cameraAdapter: 'webcam',
  selectedCameraDeviceId: null,
  hotFolderPath: '',
  dslrBridge: {
    baseUrl: 'http://127.0.0.1:5513',
    captureNoAf: false,
    autoLaunchApp: true
  },
  mirrorLiveView: true,
  shutterSound: true,
  livePhotoAspect: '9:16',
  guestInfo: {
    enabled: false,
    nameField: 'required',
    emailField: 'optional',
    whatsappField: 'required'
  },
  printerAdapter: 'mock',
  selectedPrinterName: 'Mock Local Printer',
  printerTray: '',
  printerQuality: 'default',
  printerPaperSize: '',
  printerCalibration: {
    zoomPercent: 100,
    offsetXMm: 0,
    offsetYMm: 0
  },
  printerPresets: [],
  activePrinterPresetId: null,
  themePreset: 'light',
  brandName: 'Snap With Friends',
  stripFooter: 'swfriends.my.id',
  autoResetSeconds: 45,
  voucherCodes: ['SWFVIP', 'SWF2026', 'FREE'],
  vouchers: [
    {
      id: 'v-swfvip',
      code: 'SWFVIP',
      type: 'free',
      value: 100,
      maxUses: null,
      usedCount: 0,
      maxCopies: null,
      expiresAt: null,
      enabled: true,
      createdAt: '2026-01-01T00:00:00.000Z'
    },
    {
      id: 'v-swf2026',
      code: 'SWF2026',
      type: 'percent',
      value: 20,
      maxUses: 50,
      usedCount: 0,
      maxCopies: null,
      expiresAt: null,
      enabled: true,
      createdAt: '2026-01-01T00:00:00.000Z'
    },
    {
      id: 'v-free',
      code: 'FREE',
      type: 'free',
      value: 100,
      maxUses: 1,
      usedCount: 0,
      maxCopies: 1,
      expiresAt: null,
      enabled: true,
      createdAt: '2026-01-01T00:00:00.000Z'
    }
  ],
  disabledFrameIds: [],
  activeEventId: null,
  cloudSync: {
    enabled: false,
    galleryBaseUrl: 'https://www.swfriends.my.id',
    apiBaseUrl: 'https://www.swfriends.my.id/api/booth',
    apiKey: '',
    syncProtocol: 'rest-sessions',
    includeRawPhotos: true,
    localServerEnabled: true,
    localServerPort: 4000,
    defaultVenue: ''
  },
  customTheme: {
    backgroundMode: 'default',
    backgroundColor: '#EFEFED',
    backgroundFile: null,
    backgroundUrl: null,
    backgroundScope: 'idle-only',
    overlayOpacity: 0.25,
    accentColor: null,
    textColor: null,
    fontPreset: 'modern',
    idleHeadline: 'Yuk, foto!',
    idleCtaText: 'Mulai Foto',
    customLogoFile: null,
    customLogoUrl: null,
    showIdleShowcase: true
  }
}

export interface SavedCapture {
  shotIndex: number
  filePath: string
  mediaUrl: string
}

export interface SlotEditConfig {
  /** Which captured photo index (0-based) is placed in this slot */
  photoIndex: number
  /** Normalized horizontal pan in [-1, 1] (0 = center) */
  panX: number
  /** Normalized vertical pan in [-1, 1] (0 = center) */
  panY: number
  /** Zoom multiplier in [1, 1.8] (1 = cover fit) */
  zoom: number
}

export interface CompositeRequest {
  sessionId: string
  frameId: string
  photoPaths: string[]
  filter: FilterId
  previewOnly?: boolean
  eventId?: string | null
  slotEdits?: SlotEditConfig[]
}

export interface CompositeResult {
  sessionId: string
  printPath: string
  printUrl: string
  webPath: string
  webUrl: string
  webRawPaths: string[]
  webSizeBytes: number
  durationMs: number
}

export interface PaymentReceiptInfo {
  paidVia: 'qris' | 'voucher'
  baseCopies: number
  unitPrice: number
  subtotal: number
  voucherCode: string | null
  discountAmount: number
  finalAmount: number
}

export interface ReviewAddOnInfo {
  extraCopiesCount: number
  extraCopyPrice: number
  addOnAmount: number
}

export interface PrintJobPaymentInfo {
  paidVia: 'qris' | 'voucher'
  baseCopies: number
  unitPrice: number
  voucherCode: string | null
  discountAmount: number
  baseFinalAmount: number
  addOnCopies: number
  addOnUnitPrice: number
  addOnAmount: number
}

export interface PrintJobRequest {
  sessionId: string
  filePath: string
  webStripPath?: string
  webRawPaths?: string[]
  liveVideoPath?: string | null
  copies: number
  frameName: string
  frameFormat?: 'strip-2x6' | 'grid-4r'
  mode: OperationalMode
  filter: FilterId
  eventId?: string | null
  eventName?: string | null
  guestName?: string | null
  guestEmail?: string | null
  guestWhatsapp?: string | null
  payment?: PrintJobPaymentInfo | null
}

export interface PrintJobResult {
  success: boolean
  adapter: 'mock' | 'windows-silent'
  outputPath?: string
  message: string
}

export interface PrintLogEntry {
  id: string
  sessionId: string
  frameName: string
  copies: number
  mode: OperationalMode
  filter: FilterId
  printedAt: string
  printOutputPath?: string
  qrUrl: string
  uploadStatus: 'pending' | 'uploaded' | 'failed' | 'deleted'
  eventId?: string | null
  eventName?: string | null
  guestName?: string | null
  guestEmail?: string | null
  guestWhatsapp?: string | null
}

export interface VoucherValidationRequest {
  code: string
  copies: number
  subtotal: number
}

export interface VoucherValidationResult {
  valid: boolean
  code: string
  message: string
  voucher?: VoucherItem
  discountAmount?: number
  finalAmount?: number
  isFullyFree?: boolean
}

export interface SystemPathsInfo {
  userDataDir: string
  sessionsDir: string
  mockPrintsDir: string
  framesDir: string
  eventsDir: string
  brandingDir: string
  appVersion?: string
}

export interface AnalyzedFrameUpload {
  canceled: boolean
  draftPath?: string
  draftUrl?: string
  suggestedName?: string
  chromaKeyed?: boolean
  detectedSlots?: FrameSlot[]
}

export interface SaveFrameRequest {
  id?: string
  name: string
  format: 'strip-2x6' | 'grid-4r'
  slots: FrameSlot[]
  sourceOverlayPath?: string
  eventId?: string | null
  price?: number | null
}

export interface LocalGallerySession {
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
  stripPath: string | null
  stripUrl: string | null
  printPath: string | null
  liveVideoUrl?: string | null
  rawPhotoUrls: string[]
  sessionDir: string
  totalBytes: number
  fileCount: number
  hasLocalFiles: boolean
  guestName?: string | null
  guestEmail?: string | null
  guestWhatsapp?: string | null
}

export interface LocalGalleryOverview {
  sessions: LocalGallerySession[]
  stats: {
    totalSessions: number
    totalCopies: number
    totalBytes: number
    uploadedCount: number
    pendingCount: number
  }
}

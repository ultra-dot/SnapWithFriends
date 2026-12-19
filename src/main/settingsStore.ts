import fs from 'node:fs/promises'
import {
  DEFAULT_BOOTH_SETTINGS,
  type BoothSettings,
  type PrintLogEntry
} from '../shared/types'
import { getPrintLogsFilePath, getSettingsFilePath } from './paths'
import { toMediaUrl } from './protocol'

let cachedSettings: BoothSettings | null = null

function hydrateCustomTheme(
  rawTheme?: Partial<BoothSettings['customTheme']>
): BoothSettings['customTheme'] {
  const merged = {
    ...DEFAULT_BOOTH_SETTINGS.customTheme,
    ...(rawTheme ?? {})
  }
  return {
    ...merged,
    backgroundUrl: merged.backgroundFile
      ? toMediaUrl('branding', merged.backgroundFile)
      : null,
    customLogoUrl: merged.customLogoFile
      ? toMediaUrl('branding', merged.customLogoFile)
      : null
  }
}

function hydrateGuestInfo(
  raw?: Partial<BoothSettings['guestInfo']> & {
    requireFields?: boolean
    showName?: boolean
    showEmail?: boolean
    showWhatsapp?: boolean
  }
): BoothSettings['guestInfo'] {
  if (!raw) return { ...DEFAULT_BOOTH_SETTINGS.guestInfo }
  const legacyReq = raw.requireFields !== false
  const resolveField = (
    explicit: BoothSettings['guestInfo']['nameField'] | undefined,
    legacyShow: boolean | undefined,
    fallback: BoothSettings['guestInfo']['nameField']
  ): BoothSettings['guestInfo']['nameField'] => {
    if (explicit === 'hidden' || explicit === 'optional' || explicit === 'required') {
      return explicit
    }
    if (typeof legacyShow === 'boolean') {
      return legacyShow ? (legacyReq ? 'required' : 'optional') : 'hidden'
    }
    return fallback
  }
  return {
    enabled: Boolean(raw.enabled),
    nameField: resolveField(
      raw.nameField,
      raw.showName,
      DEFAULT_BOOTH_SETTINGS.guestInfo.nameField
    ),
    emailField: resolveField(
      raw.emailField,
      raw.showEmail,
      DEFAULT_BOOTH_SETTINGS.guestInfo.emailField
    ),
    whatsappField: resolveField(
      raw.whatsappField,
      raw.showWhatsapp,
      DEFAULT_BOOTH_SETTINGS.guestInfo.whatsappField
    )
  }
}

export async function loadSettings(): Promise<BoothSettings> {
  if (cachedSettings) return cachedSettings

  try {
    const raw = await fs.readFile(getSettingsFilePath(), 'utf-8')
    const parsed = JSON.parse(raw) as Partial<BoothSettings>
    // Migrate legacy flat voucherCodes into structured vouchers array if missing
    let migratedVouchers = parsed.vouchers
    if (!Array.isArray(migratedVouchers)) {
      if (Array.isArray(parsed.voucherCodes) && parsed.voucherCodes.length > 0) {
        migratedVouchers = parsed.voucherCodes.map((code, idx) => ({
          id: `v-legacy-${idx}-${code.toLowerCase()}`,
          code: code.trim().toUpperCase(),
          type: 'free' as const,
          value: 100,
          maxUses: null,
          usedCount: 0,
          maxCopies: null,
          expiresAt: null,
          enabled: true,
          createdAt: new Date().toISOString()
        }))
      } else {
        migratedVouchers = [...DEFAULT_BOOTH_SETTINGS.vouchers]
      }
    }

    const customQrisFile = parsed.customQrisFile ?? null
    cachedSettings = {
      ...DEFAULT_BOOTH_SETTINGS,
      ...parsed,
      customQrisFile,
      customQrisUrl: customQrisFile
        ? toMediaUrl('branding', customQrisFile)
        : null,
      customQrisCrop: {
        ...DEFAULT_BOOTH_SETTINGS.customQrisCrop,
        ...(parsed.customQrisCrop ?? {})
      },
      vouchers: migratedVouchers,
      cloudSync: {
        ...DEFAULT_BOOTH_SETTINGS.cloudSync,
        ...(parsed.cloudSync ?? {})
      },
      dslrBridge: {
        ...DEFAULT_BOOTH_SETTINGS.dslrBridge,
        ...(parsed.dslrBridge ?? {})
      },
      printerCalibration: {
        ...DEFAULT_BOOTH_SETTINGS.printerCalibration,
        ...(parsed.printerCalibration ?? {})
      },
      printerPresets: Array.isArray(parsed.printerPresets)
        ? parsed.printerPresets.map((p) => ({
            ...p,
            calibration: {
              ...DEFAULT_BOOTH_SETTINGS.printerCalibration,
              ...(p.calibration ?? {})
            }
          }))
        : [],
      activePrinterPresetId: parsed.activePrinterPresetId ?? null,
      guestInfo: hydrateGuestInfo(parsed.guestInfo),
      customTheme: hydrateCustomTheme(parsed.customTheme)
    }
  } catch {
    cachedSettings = { ...DEFAULT_BOOTH_SETTINGS }
    await saveSettings(cachedSettings)
  }

  return cachedSettings
}

export async function saveSettings(
  patch: Partial<BoothSettings>
): Promise<BoothSettings> {
  const current = cachedSettings ?? DEFAULT_BOOTH_SETTINGS
  const nextCustomQrisFile =
    patch.customQrisFile !== undefined
      ? patch.customQrisFile
      : current.customQrisFile
  const next: BoothSettings = {
    ...current,
    ...patch,
    customQrisFile: nextCustomQrisFile,
    customQrisUrl: nextCustomQrisFile
      ? toMediaUrl('branding', nextCustomQrisFile)
      : null,
    customQrisCrop: patch.customQrisCrop
      ? { ...current.customQrisCrop, ...patch.customQrisCrop }
      : current.customQrisCrop,
    cloudSync: patch.cloudSync
      ? { ...current.cloudSync, ...patch.cloudSync }
      : current.cloudSync,
    dslrBridge: patch.dslrBridge
      ? { ...current.dslrBridge, ...patch.dslrBridge }
      : current.dslrBridge,
    customTheme: patch.customTheme
      ? hydrateCustomTheme({ ...current.customTheme, ...patch.customTheme })
      : hydrateCustomTheme(current.customTheme)
  }
  cachedSettings = next
  await fs.writeFile(
    getSettingsFilePath(),
    JSON.stringify(next, null, 2),
    'utf-8'
  )
  return next
}

export async function loadPrintLogs(): Promise<PrintLogEntry[]> {
  try {
    const raw = await fs.readFile(getPrintLogsFilePath(), 'utf-8')
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as PrintLogEntry[]) : []
  } catch {
    return []
  }
}

export async function appendPrintLog(entry: PrintLogEntry): Promise<void> {
  const logs = await loadPrintLogs()
  logs.unshift(entry)
  const trimmed = logs.slice(0, 200)
  await fs.writeFile(
    getPrintLogsFilePath(),
    JSON.stringify(trimmed, null, 2),
    'utf-8'
  )
}

export async function updatePrintLogUploadStatus(
  sessionId: string,
  status: 'pending' | 'uploaded' | 'failed' | 'deleted'
): Promise<void> {
  const logs = await loadPrintLogs()
  const normalized = sessionId.trim().toUpperCase()
  let changed = false
  for (const log of logs) {
    if (log.sessionId.trim().toUpperCase() === normalized) {
      if (log.uploadStatus !== status) {
        log.uploadStatus = status
        changed = true
      }
    }
  }
  if (!changed) return
  await fs.writeFile(
    getPrintLogsFilePath(),
    JSON.stringify(logs, null, 2),
    'utf-8'
  )
}

export async function deletePrintLogsBySessionIds(
  sessionIds: string[]
): Promise<number> {
  const targets = new Set(sessionIds.map((id) => id.trim().toUpperCase()))
  if (targets.size === 0) return 0
  const logs = await loadPrintLogs()
  const kept = logs.filter(
    (entry) => !targets.has(entry.sessionId.trim().toUpperCase())
  )
  const removed = logs.length - kept.length
  if (removed > 0) {
    await fs.writeFile(
      getPrintLogsFilePath(),
      JSON.stringify(kept, null, 2),
      'utf-8'
    )
  }
  return removed
}

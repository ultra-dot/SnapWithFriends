import fs from 'node:fs/promises'
import path from 'node:path'
import { BrowserWindow, dialog } from 'electron'
import sharp from 'sharp'
import type {
  AnalyzedFrameUpload,
  FrameMetadata,
  FrameSlot,
  FrameTemplate,
  SaveFrameRequest
} from '../shared/types'
import { getAppPaths, getEventPaths } from './paths'
import { toMediaUrl } from './protocol'
import { loadSettings, saveSettings } from './settingsStore'

sharp.cache(false)

const TARGET_WIDTH = 1200
const TARGET_HEIGHT = 1800

function isCoreChromaGreen(r: number, g: number, b: number): boolean {
  return g >= 170 && g - r >= 85 && g - b >= 85 && b <= 95
}

function detectGreenSlots(
  data: Buffer,
  width: number,
  height: number
): Array<{ x: number; y: number; width: number; height: number }> {
  const total = width * height
  const visited = new Uint8Array(total)
  const mask = new Uint8Array(total)

  for (let idx = 0; idx < total; idx++) {
    const p = idx * 4
    if (isCoreChromaGreen(data[p], data[p + 1], data[p + 2])) {
      mask[idx] = 1
    }
  }

  const boxes: Array<{ x: number; y: number; width: number; height: number }> =
    []
  const queue = new Int32Array(total)
  const minArea = Math.round(total * 0.02)

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const start = y * width + x
      if (!mask[start] || visited[start]) continue

      let head = 0
      let tail = 0
      queue[tail++] = start
      visited[start] = 1

      let minX = x
      let maxX = x
      let minY = y
      let maxY = y
      let area = 0

      while (head < tail) {
        const curr = queue[head++]
        const cy = Math.floor(curr / width)
        const cx = curr - cy * width
        area++

        if (cx < minX) minX = cx
        if (cx > maxX) maxX = cx
        if (cy < minY) minY = cy
        if (cy > maxY) maxY = cy

        const neighbors = [
          cx > 0 ? curr - 1 : -1,
          cx < width - 1 ? curr + 1 : -1,
          cy > 0 ? curr - width : -1,
          cy < height - 1 ? curr + width : -1
        ]

        for (const n of neighbors) {
          if (n >= 0 && mask[n] && !visited[n]) {
            visited[n] = 1
            queue[tail++] = n
          }
        }
      }

      if (area >= minArea) {
        boxes.push({
          x: minX,
          y: minY,
          width: maxX - minX + 1,
          height: maxY - minY + 1
        })
      }
    }
  }

  // Sort left strip top->bottom, then right strip top->bottom
  const midX = width / 2
  boxes.sort((a, b) => {
    const colA = a.x + a.width / 2 < midX ? 0 : 1
    const colB = b.x + b.width / 2 < midX ? 0 : 1
    if (colA !== colB) return colA - colB
    return a.y - b.y
  })

  return boxes
}

function chromaKeyAndDespillInPlace(
  data: Buffer,
  width: number,
  height: number,
  rawBoxes: Array<{ x: number; y: number; width: number; height: number }>
): void {
  const pad = 4
  const paddedBoxes = rawBoxes.map((b) => ({
    x0: Math.max(0, b.x - pad),
    y0: Math.max(0, b.y - pad),
    x1: Math.min(width - 1, b.x + b.width + pad),
    y1: Math.min(height - 1, b.y + b.height + pad)
  }))

  for (const box of paddedBoxes) {
    for (let y = box.y0; y <= box.y1; y++) {
      for (let x = box.x0; x <= box.x1; x++) {
        const p = (y * width + x) * 4
        const r = data[p]
        const g = data[p + 1]
        const b = data[p + 2]
        const a = data[p + 3]
        if (a === 0) continue

        const maxRB = Math.max(r, b)
        const greenDiff = g - maxRB

        if (isCoreChromaGreen(r, g, b)) {
          data[p] = 0
          data[p + 1] = 0
          data[p + 2] = 0
          data[p + 3] = 0
        } else if (greenDiff > 18 && b < 130) {
          const spillFactor = Math.min(1, (greenDiff - 18) / 95)
          const nextAlpha = Math.round(a * (1 - spillFactor))
          data[p + 1] = Math.min(g, maxRB)
          data[p + 3] = nextAlpha
        }
      }
    }
  }
}

function buildPreviewPlaceholderSvg(slots: FrameSlot[]): string {
  const palette = [
    '#FFD6CC',
    '#DDD6FE',
    '#FEF08A',
    '#BAE6FD',
    '#BBF7D0',
    '#FBCFE8'
  ]
  const rects = slots
    .map((s) => {
      const color = palette[s.shotIndex % palette.length]
      const cx = Math.round(s.x + s.width * 0.5)
      const cy = Math.round(s.y + s.height * 0.5)
      const radius = Math.round(Math.min(s.width, s.height) * 0.16)
      return `
        <g>
          <rect x="${s.x}" y="${s.y}" width="${s.width}" height="${s.height}" fill="${color}" />
          <circle cx="${cx}" cy="${cy}" r="${radius}" fill="rgba(26,26,26,0.12)" />
          <text x="${cx}" y="${cy + 16}" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-weight="800" font-size="46" fill="rgba(26,26,26,0.45)">#${s.shotIndex + 1}</text>
        </g>
      `
    })
    .join('\n')

  return `
    <svg xmlns="http://www.w3.org/2000/svg" width="${TARGET_WIDTH}" height="${TARGET_HEIGHT}" viewBox="0 0 ${TARGET_WIDTH} ${TARGET_HEIGHT}">
      <rect width="${TARGET_WIDTH}" height="${TARGET_HEIGHT}" fill="#E4E4E7" />
      ${rects}
    </svg>
  `
}

function slugifyFrameId(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
  const suffix = Date.now().toString(36).slice(-4)
  return `swf-${base || 'custom'}-${suffix}`
}

export async function pickAndAnalyzeFrameFile(
  win: BrowserWindow | null
): Promise<AnalyzedFrameUpload> {
  const dialogOptions: Electron.OpenDialogOptions = {
    title: 'Pilih Gambar Template Frame (PNG Transparan atau Greenscreen)',
    properties: ['openFile'],
    filters: [
      { name: 'Gambar Frame', extensions: ['png', 'webp', 'jpg', 'jpeg'] }
    ]
  }

  const result = win
    ? await dialog.showOpenDialog(win, dialogOptions)
    : await dialog.showOpenDialog(dialogOptions)

  if (result.canceled || result.filePaths.length === 0) {
    return { canceled: true }
  }

  const srcPath = result.filePaths[0]
  const rawBaseName = path.basename(srcPath, path.extname(srcPath))
  const suggestedName = rawBaseName
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  const { sessionsDir } = getAppPaths()
  const draftDir = path.join(sessionsDir, '_frame-drafts')
  await fs.mkdir(draftDir, { recursive: true })

  sharp.concurrency(1)
  const { data, info } = await sharp(srcPath)
    .resize(TARGET_WIDTH, TARGET_HEIGHT, { fit: 'fill', kernel: 'lanczos3' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })

  const rawBoxes = detectGreenSlots(data, info.width, info.height)
  const chromaKeyed = rawBoxes.length > 0

  if (chromaKeyed) {
    chromaKeyAndDespillInPlace(data, info.width, info.height, rawBoxes)
  }

  const draftFilename = `draft-${Date.now()}.png`
  const draftPath = path.join(draftDir, draftFilename)

  await sharp(data, {
    raw: { width: info.width, height: info.height, channels: 4 }
  })
    .withMetadata({ density: 300 })
    .png({ compressionLevel: 8 })
    .toFile(draftPath)

  const bleed = 2
  const detectedSlots: FrameSlot[] = rawBoxes.map((b, index) => {
    const x = Math.max(0, b.x - bleed)
    const y = Math.max(0, b.y - bleed)
    const w = Math.min(TARGET_WIDTH - x, b.width + bleed * 2)
    const h = Math.min(TARGET_HEIGHT - y, b.height + bleed * 2)
    return {
      shotIndex: index,
      x,
      y,
      width: w,
      height: h
    }
  })

  return {
    canceled: false,
    draftPath,
    draftUrl: toMediaUrl(
      'sessions',
      path.join('_frame-drafts', draftFilename),
      Date.now()
    ),
    suggestedName,
    chromaKeyed,
    detectedSlots
  }
}

export async function saveCustomFrame(
  req: SaveFrameRequest
): Promise<FrameTemplate> {
  if (!req.name.trim()) {
    throw new Error('Nama frame wajib diisi')
  }
  if (!req.slots || req.slots.length === 0) {
    throw new Error('Minimal harus ada 1 kotak foto')
  }

  const baseFramesDir = req.eventId
    ? getEventPaths(req.eventId).framesDir
    : getAppPaths().framesDir
  const frameId = req.id ? req.id.replace(/[^a-zA-Z0-9_-]/g, '') : slugifyFrameId(req.name)
  const frameDir = path.join(baseFramesDir, frameId)
  await fs.mkdir(frameDir, { recursive: true })

  const overlayPath = path.join(frameDir, 'overlay.png')

  if (req.sourceOverlayPath) {
    await sharp(req.sourceOverlayPath)
      .resize(TARGET_WIDTH, TARGET_HEIGHT, { fit: 'fill' })
      .ensureAlpha()
      .withMetadata({ density: 300 })
      .png({ compressionLevel: 9 })
      .toFile(overlayPath)
  } else {
    // Editing existing frame without replacing PNG
    await fs.access(overlayPath)
  }

  // Clamp and normalize slot coordinates cleanly inside 1200x1800
  const normalizedSlots: FrameSlot[] = req.slots.map((s) => {
    const x = Math.max(0, Math.min(TARGET_WIDTH - 40, Math.round(s.x)))
    const y = Math.max(0, Math.min(TARGET_HEIGHT - 40, Math.round(s.y)))
    const width = Math.max(40, Math.min(TARGET_WIDTH - x, Math.round(s.width)))
    const height = Math.max(40, Math.min(TARGET_HEIGHT - y, Math.round(s.height)))
    return {
      shotIndex: Math.max(0, Math.round(s.shotIndex)),
      x,
      y,
      width,
      height
    }
  })

  // Compact shotIndex numbers (e.g. if user deleted #2 and has 0, 2 -> keep unique count accurate)
  const uniqueIndices = Array.from(
    new Set(normalizedSlots.map((s) => s.shotIndex))
  ).sort((a, b) => a - b)
  const indexRemap = new Map<number, number>(
    uniqueIndices.map((val, i) => [val, i])
  )
  const finalSlots = normalizedSlots.map((s) => ({
    ...s,
    shotIndex: indexRemap.get(s.shotIndex) ?? 0
  }))
  const shotCount = uniqueIndices.length

  // Render crisp 400x600 preview thumbnail
  const previewPath = path.join(frameDir, 'preview.png')
  const fullPreviewBuf = await sharp(
    Buffer.from(buildPreviewPlaceholderSvg(finalSlots))
  )
    .composite([{ input: overlayPath }])
    .png()
    .toBuffer()

  await sharp(fullPreviewBuf)
    .resize(400, 600)
    .png({ compressionLevel: 9 })
    .toFile(previewPath)

  const isDuplicatedStrip = finalSlots.length > shotCount
  const subtitle = isDuplicatedStrip
    ? `2×6 Strip • ${shotCount} Foto (×2)`
    : `${req.format === 'strip-2x6' ? '4R Strip' : '4R Grid'} • ${shotCount} Foto`

  const normalizedPrice =
    typeof req.price === 'number' && Number.isFinite(req.price) && req.price > 0
      ? Math.round(req.price)
      : null

  const metadata: FrameMetadata = {
    id: frameId,
    name: req.name.trim(),
    subtitle,
    format: req.format,
    shotCount,
    canvasWidth: TARGET_WIDTH,
    canvasHeight: TARGET_HEIGHT,
    badgeColor: 'coral',
    slots: finalSlots,
    overlayFile: 'overlay.png',
    previewFile: 'preview.png',
    ...(normalizedPrice ? { price: normalizedPrice } : {})
  }

  await fs.writeFile(
    path.join(frameDir, 'frame.json'),
    JSON.stringify(metadata, null, 2),
    'utf-8'
  )

  const stamp = Date.now()
  const overlayUrl = req.eventId
    ? toMediaUrl(
        'events',
        path.join(req.eventId, 'frames', frameId, 'overlay.png'),
        stamp
      )
    : toMediaUrl('frames', path.join(frameId, 'overlay.png'), stamp)
  const previewUrl = req.eventId
    ? toMediaUrl(
        'events',
        path.join(req.eventId, 'frames', frameId, 'preview.png'),
        stamp
      )
    : toMediaUrl('frames', path.join(frameId, 'preview.png'), stamp)

  return {
    ...metadata,
    overlayUrl,
    previewUrl,
    enabled: true
  }
}

export async function updateFramePrice(options: {
  frameId: string
  price: number | null
  eventId?: string | null
}): Promise<boolean> {
  const baseDir = options.eventId
    ? getEventPaths(options.eventId).framesDir
    : getAppPaths().framesDir

  let metaPath: string | null = null
  const directPath = path.join(
    baseDir,
    options.frameId.replace(/[^a-zA-Z0-9_-]/g, ''),
    'frame.json'
  )

  try {
    await fs.access(directPath)
    metaPath = directPath
  } catch {
    // Fallback: scan directory to match meta.id
    const entries = await fs.readdir(baseDir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const candidate = path.join(baseDir, entry.name, 'frame.json')
      try {
        const raw = await fs.readFile(candidate, 'utf-8')
        const parsed = JSON.parse(raw) as FrameMetadata
        if (parsed.id === options.frameId) {
          metaPath = candidate
          break
        }
      } catch {
        // Ignore malformed
      }
    }
  }

  if (!metaPath) return false

  const raw = await fs.readFile(metaPath, 'utf-8')
  const meta = JSON.parse(raw) as FrameMetadata
  const normalizedPrice =
    typeof options.price === 'number' &&
    Number.isFinite(options.price) &&
    options.price > 0
      ? Math.round(options.price)
      : null

  if (normalizedPrice) {
    meta.price = normalizedPrice
  } else {
    delete meta.price
  }

  await fs.writeFile(metaPath, JSON.stringify(meta, null, 2), 'utf-8')
  return true
}

export async function deleteCustomFrame(
  frameId: string,
  eventId?: string | null
): Promise<void> {
  const safeId = frameId.replace(/[^a-zA-Z0-9_-]/g, '')

  if (eventId) {
    const targetDir = path.join(getEventPaths(eventId).framesDir, safeId)
    await fs.rm(targetDir, { recursive: true, force: true })
    return
  }

  const { framesDir } = getAppPaths()
  const entries = await fs.readdir(framesDir)
  if (entries.length <= 1) {
    throw new Error('Minimal 1 template frame harus tersisa di aplikasi')
  }

  const targetDir = path.join(framesDir, safeId)
  await fs.rm(targetDir, { recursive: true, force: true })

  // Remove from disabledFrameIds if present
  const settings = await loadSettings()
  if (settings.disabledFrameIds.includes(safeId)) {
    await saveSettings({
      disabledFrameIds: settings.disabledFrameIds.filter((id) => id !== safeId)
    })
  }
}

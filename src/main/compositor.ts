import fs from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import type {
  CompositeRequest,
  CompositeResult,
  FilterId,
  SlotEditConfig
} from '../shared/types'
import { getFrameById } from './frameEngine'
import { getSessionDir } from './paths'
import { toMediaUrl } from './protocol'

// PRD Non-Functional Requirement: disable sharp cache on Windows to avoid file locking
sharp.cache(false)

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function applyFilterToPipeline(
  pipeline: sharp.Sharp,
  filter: FilterId
): sharp.Sharp {
  if (filter === 'bw') {
    return pipeline.grayscale().linear(1.12, -10)
  }
  if (filter === 'dramatic') {
    return pipeline.grayscale().linear(1.32, -26).gamma(1.04)
  }
  if (filter === 'vintage') {
    return pipeline
      .modulate({ saturation: 0.78, brightness: 1.03 })
      .recomb([
        [1.06, 0.08, 0.04],
        [0.02, 0.98, 0.04],
        [0.0, 0.04, 0.84]
      ])
      .gamma(1.06)
  }
  if (filter === 'soft-glow') {
    return pipeline
      .modulate({ brightness: 1.08, saturation: 1.06 })
      .gamma(1.12)
      .blur(0.45)
  }
  if (filter === 'cool-film') {
    return pipeline
      .modulate({ saturation: 0.92, brightness: 1.02 })
      .recomb([
        [0.92, 0.03, 0.03],
        [0.02, 1.0, 0.04],
        [0.02, 0.05, 1.08]
      ])
      .linear(1.05, -4)
  }
  if (filter === 'matte') {
    return pipeline
      .modulate({ saturation: 0.86, brightness: 1.04 })
      .linear(0.88, 20)
  }
  if (filter === 'warm-peach') {
    return pipeline
      .modulate({ brightness: 1.06, saturation: 1.1 })
      .recomb([
        [1.08, 0.04, 0.02],
        [0.03, 1.0, 0.01],
        [0.01, 0.02, 0.92]
      ])
  }
  return pipeline
}

async function processPhotoForSlot(
  photoPath: string,
  slotW: number,
  slotH: number,
  filter: FilterId,
  edit: SlotEditConfig,
  rotation?: number
): Promise<Buffer> {
  const panX = clamp(edit.panX || 0, -1, 1)
  const panY = clamp(edit.panY || 0, -1, 1)
  const zoom = clamp(edit.zoom || 1, 1, 1.8)

  // Read oriented dimensions so cover-fit + pan + zoom match the 60fps CSS preview pixel-for-pixel
  const rotatedBase = sharp(photoPath).rotate()
  const meta = await rotatedBase.metadata()
  const swapDims = meta.orientation !== undefined && meta.orientation >= 5
  const imgW = (swapDims ? meta.height : meta.width) || slotW
  const imgH = (swapDims ? meta.width : meta.height) || slotH

  const coverScale = Math.max(slotW / imgW, slotH / imgH)
  const resizedW = Math.max(slotW, Math.round(imgW * coverScale * zoom))
  const resizedH = Math.max(slotH, Math.round(imgH * coverScale * zoom))

  const maxLeft = Math.max(0, resizedW - slotW)
  const maxTop = Math.max(0, resizedH - slotH)
  const extractLeft = clamp(
    Math.round((maxLeft * (1 - panX)) / 2),
    0,
    maxLeft
  )
  const extractTop = clamp(Math.round((maxTop * (1 - panY)) / 2), 0, maxTop)

  let pipeline = sharp(photoPath)
    .rotate()
    .resize(resizedW, resizedH, { fit: 'fill' })
    .extract({
      left: extractLeft,
      top: extractTop,
      width: slotW,
      height: slotH
    })

  pipeline = applyFilterToPipeline(pipeline, filter)

  if (rotation && rotation !== 0) {
    pipeline = pipeline.rotate(rotation, {
      background: { r: 0, g: 0, b: 0, alpha: 0 }
    })
  }

  return pipeline.png().toBuffer()
}

export async function compositeSession(
  req: CompositeRequest
): Promise<CompositeResult> {
  const startedAt = performance.now()
  const frame = await getFrameById(req.frameId, req.eventId)
  if (!frame) {
    throw new Error(`Frame template not found: ${req.frameId}`)
  }

  const sessionDir = getSessionDir(req.sessionId, req.eventId)
  await fs.mkdir(sessionDir, { recursive: true })

  const toSessionMediaUrl = (filename: string, stamp: number) =>
    req.eventId
      ? toMediaUrl(
          'events',
          path.join(req.eventId, 'sessions', req.sessionId, filename),
          stamp
        )
      : toMediaUrl('sessions', path.join(req.sessionId, filename), stamp)

  // Cache processed buffers per unique (photoIndex + dimensions + pan/zoom + filter)
  const slotBufferCache = new Map<string, Buffer>()
  const compositeInputs: sharp.OverlayOptions[] = []

  for (let i = 0; i < frame.slots.length; i++) {
    const slot = frame.slots[i]
    const edit: SlotEditConfig = req.slotEdits?.[i] ?? {
      photoIndex: slot.shotIndex,
      panX: 0,
      panY: 0,
      zoom: 1
    }

    const sourcePhoto = req.photoPaths[edit.photoIndex] ?? req.photoPaths[0]
    if (!sourcePhoto) {
      throw new Error(`Missing photo for photoIndex ${edit.photoIndex}`)
    }

    const cacheKey = `${edit.photoIndex}:${slot.width}x${slot.height}:${slot.rotation ?? 0}:${req.filter}:${edit.panX.toFixed(3)}:${edit.panY.toFixed(3)}:${edit.zoom.toFixed(3)}`
    let buffer = slotBufferCache.get(cacheKey)
    if (!buffer) {
      buffer = await processPhotoForSlot(
        sourcePhoto,
        slot.width,
        slot.height,
        req.filter,
        edit,
        slot.rotation
      )
      slotBufferCache.set(cacheKey, buffer)
    }

    compositeInputs.push({
      input: buffer,
      left: slot.x,
      top: slot.y
    })
  }

  // Place transparent 300 DPI PNG frame overlay on top of all photo slots
  compositeInputs.push({
    input: frame.overlayAbsPath,
    left: 0,
    top: 0
  })

  const baseCanvas = sharp({
    create: {
      width: frame.canvasWidth,
      height: frame.canvasHeight,
      channels: 4,
      background: { r: 250, g: 250, b: 247, alpha: 1 }
    }
  }).composite(compositeInputs)

  const stamp = Date.now()

  // Materialize composite before any subsequent resize
  const masterBuffer = await baseCanvas.png().toBuffer()

  if (req.previewOnly) {
    const previewFilename = `preview-${req.filter}.webp`
    const previewPath = path.join(sessionDir, previewFilename)
    const info = await sharp(masterBuffer)
      .resize({ width: 720, withoutEnlargement: true })
      .webp({ quality: 82 })
      .toFile(previewPath)

    const previewUrl = toSessionMediaUrl(previewFilename, stamp)

    return {
      sessionId: req.sessionId,
      printPath: previewPath,
      printUrl: previewUrl,
      webPath: previewPath,
      webUrl: previewUrl,
      webRawPaths: [],
      webSizeBytes: info.size,
      durationMs: Math.round(performance.now() - startedAt)
    }
  }

  const printFilename = 'print-300dpi.jpg'
  // Universal sRGB JPEG strip.jpg for iOS/Android gallery download compatibility
  const webFilename = 'strip.jpg'
  const printPath = path.join(sessionDir, printFilename)
  const webPath = path.join(sessionDir, webFilename)

  // Also export individual guest poses (pose-01.jpg..pose-NN.jpg) with chosen filter applied
  const rawExports = req.photoPaths.map((srcPath, idx) => {
    const num = String(idx + 1).padStart(2, '0')
    const outPath = path.join(sessionDir, `pose-${num}.jpg`)
    return { srcPath, outPath }
  })

  const [, webInfo] = await Promise.all([
    sharp(masterBuffer)
      .toColorspace('srgb')
      .withMetadata({ density: 300 })
      .jpeg({ quality: 95, chromaSubsampling: '4:4:4' })
      .toFile(printPath),
    sharp(masterBuffer)
      .toColorspace('srgb')
      .resize({ width: 1200, withoutEnlargement: true })
      .jpeg({ quality: 85, mozjpeg: true })
      .toFile(webPath),
    ...rawExports.map(({ srcPath, outPath }) =>
      applyFilterToPipeline(
        sharp(srcPath)
          .rotate()
          .resize({ width: 1600, withoutEnlargement: true }),
        req.filter
      )
        .toColorspace('srgb')
        .jpeg({ quality: 84, mozjpeg: true })
        .toFile(outPath)
    )
  ])

  const printUrl = toSessionMediaUrl(printFilename, stamp)
  const webUrl = toSessionMediaUrl(webFilename, stamp)

  return {
    sessionId: req.sessionId,
    printPath,
    printUrl,
    webPath,
    webUrl,
    webRawPaths: rawExports.map((r) => r.outPath),
    webSizeBytes: webInfo.size,
    durationMs: Math.round(performance.now() - startedAt)
  }
}

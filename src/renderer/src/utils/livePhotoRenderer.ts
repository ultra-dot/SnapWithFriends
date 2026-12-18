import type { FrameTemplate, SlotEditConfig } from '../../../shared/types'

const RING_SIZE = 14
const SAMPLE_INTERVAL_MS = 110
const RING_TARGET_WIDTH = 480

/**
 * Lightweight rolling ring buffer that keeps the last ~1.5 seconds of live camera
 * frames in a fixed pool of small offscreen canvases (zero GC spikes, ~8 MB total).
 */
export class LiveClipRecorder {
  private pool: HTMLCanvasElement[] = []
  private writeIndex = 0
  private filledCount = 0
  private timerId: number | null = null
  private videoEl: HTMLVideoElement | null = null
  private mirror = true

  start(videoEl: HTMLVideoElement, mirror: boolean): void {
    this.stop()
    this.videoEl = videoEl
    this.mirror = mirror
    this.writeIndex = 0
    this.filledCount = 0

    this.timerId = window.setInterval(() => {
      this.captureTick()
    }, SAMPLE_INTERVAL_MS)
  }

  setMirror(mirror: boolean): void {
    this.mirror = mirror
  }

  private captureTick(): void {
    const v = this.videoEl
    if (!v || v.readyState < 2 || v.videoWidth === 0 || v.videoHeight === 0) {
      return
    }
    this.pushFrame(v, v.videoWidth, v.videoHeight, this.mirror)
  }

  /**
   * Pushes an arbitrary frame source (webcam video or DSLR live-view ImageBitmap/canvas)
   * into the rolling ring buffer so Live Photo MP4 works identically on DSLR Direct USB.
   */
  pushFrame(
    source: CanvasImageSource,
    srcWidth: number,
    srcHeight: number,
    mirror: boolean
  ): void {
    if (srcWidth <= 0 || srcHeight <= 0) return

    const targetW = Math.min(RING_TARGET_WIDTH, srcWidth)
    const targetH = Math.max(2, Math.round((srcHeight / srcWidth) * targetW))

    let slotCanvas = this.pool[this.writeIndex]
    if (!slotCanvas) {
      slotCanvas = document.createElement('canvas')
      this.pool[this.writeIndex] = slotCanvas
    }
    if (slotCanvas.width !== targetW || slotCanvas.height !== targetH) {
      slotCanvas.width = targetW
      slotCanvas.height = targetH
    }

    const ctx = slotCanvas.getContext('2d')
    if (!ctx) return

    ctx.save()
    if (mirror) {
      ctx.translate(targetW, 0)
      ctx.scale(-1, 1)
    }
    ctx.drawImage(source, 0, 0, targetW, targetH)
    ctx.restore()

    this.writeIndex = (this.writeIndex + 1) % RING_SIZE
    if (this.filledCount < RING_SIZE) {
      this.filledCount += 1
    }
  }

  /**
   * Freezes and clones the last ~1.5s frames in chronological order (oldest -> newest)
   * right at the moment the shutter triggers.
   */
  snapshotClip(): HTMLCanvasElement[] {
    if (this.filledCount === 0) return []

    const ordered: HTMLCanvasElement[] = []
    const startIdx =
      this.filledCount < RING_SIZE ? 0 : this.writeIndex

    for (let i = 0; i < this.filledCount; i++) {
      const src = this.pool[(startIdx + i) % RING_SIZE]
      if (!src || src.width === 0 || src.height === 0) continue
      const clone = document.createElement('canvas')
      clone.width = src.width
      clone.height = src.height
      const ctx = clone.getContext('2d')
      if (ctx) {
        ctx.drawImage(src, 0, 0)
        ordered.push(clone)
      }
    }

    return ordered
  }

  stop(): void {
    if (this.timerId !== null) {
      window.clearInterval(this.timerId)
      this.timerId = null
    }
    this.videoEl = null
    this.pool = []
    this.writeIndex = 0
    this.filledCount = 0
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(`Failed to load image: ${src}`))
    img.src = src
  })
}

function pickSupportedVideoCodec(): {
  mimeType: string
  ext: 'mp4' | 'webm'
} {
  const candidates: Array<{ mimeType: string; ext: 'mp4' | 'webm' }> = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E', ext: 'mp4' },
    { mimeType: 'video/mp4;codecs=avc1.4D401E', ext: 'mp4' },
    { mimeType: 'video/mp4;codecs=avc1', ext: 'mp4' },
    { mimeType: 'video/mp4', ext: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9', ext: 'webm' },
    { mimeType: 'video/webm;codecs=vp8', ext: 'webm' },
    { mimeType: 'video/webm', ext: 'webm' }
  ]

  for (const c of candidates) {
    if (
      typeof MediaRecorder !== 'undefined' &&
      MediaRecorder.isTypeSupported(c.mimeType)
    ) {
      return c
    }
  }
  return { mimeType: 'video/webm', ext: 'webm' }
}

function drawCoverWithPanZoom(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  destX: number,
  destY: number,
  destW: number,
  destH: number,
  panX: number,
  panY: number,
  zoom: number
): void {
  const safeZoom = Math.max(1, Math.min(2.0, zoom || 1))
  const coverScale = Math.max(destW / srcW, destH / srcH)
  const drawW = srcW * coverScale * safeZoom
  const drawH = srcH * coverScale * safeZoom
  const maxOffsetX = Math.max(0, drawW - destW)
  const maxOffsetY = Math.max(0, drawH - destH)
  const offsetX = -((maxOffsetX * (1 - panX)) / 2)
  const offsetY = -((maxOffsetY * (1 - panY)) / 2)

  ctx.save()
  ctx.beginPath()
  ctx.rect(destX, destY, destW, destH)
  ctx.clip()
  ctx.drawImage(source, destX + offsetX, destY + offsetY, drawW, drawH)
  ctx.restore()
}

export interface RenderedLiveVideo {
  bytes: Uint8Array
  mimeType: string
  ext: 'mp4' | 'webm'
}

/**
 * Composites every shot's live motion clip into the exact frame slots (matching
 * ReviewScreen's pan/zoom/photoIndex/filter) and encodes a smooth looping 720x1080
 * H.264 MP4 Live Photo video natively via Electron's MediaRecorder.
 */
export async function renderLivePhotoVideo(options: {
  frame: FrameTemplate
  slotEdits: SlotEditConfig[]
  liveClips: Array<HTMLCanvasElement[] | null | undefined>
  stillMediaUrls: string[]
  cssFilter: string
}): Promise<RenderedLiveVideo> {
  const { frame, slotEdits, liveClips, stillMediaUrls, cssFilter } = options

  // Output vertical HD 720x1080 (exact 2:3 aspect ratio matching 1200x1800)
  const outW = 720
  const outH = Math.round((frame.canvasHeight / frame.canvasWidth) * outW)
  const scaleX = outW / frame.canvasWidth
  const scaleY = outH / frame.canvasHeight

  const [overlayImg, ...stillImgs] = await Promise.all([
    loadImage(frame.overlayUrl),
    ...stillMediaUrls.map((u) => loadImage(u).catch(() => null))
  ])

  // Build normalized frame timelines per captured photoIndex
  const hasRealMotion = liveClips.some((c) => c && c.length >= 2)
  const maxRawFrames = Math.max(
    1,
    ...liveClips.map((c) => (c ? c.length : 0))
  )

  // Boomerang timeline: forward (0 -> M-1), brief peak hold, reverse (M-2 -> 1)
  // For still-only fallback (e.g. DSLR Hot-Folder without HDMI), run 24 smooth Ken Burns frames
  const timelineIndices: number[] = []
  if (hasRealMotion) {
    for (let i = 0; i < maxRawFrames; i++) timelineIndices.push(i)
    // Gentle hold at peak shutter frame (authentic iPhone Live Photo feel)
    timelineIndices.push(maxRawFrames - 1, maxRawFrames - 1)
    for (let i = maxRawFrames - 2; i >= 1; i--) timelineIndices.push(i)
  } else {
    for (let i = 0; i < 24; i++) timelineIndices.push(i)
  }

  const canvas = document.createElement('canvas')
  canvas.width = outW
  canvas.height = outH
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable for Live Photo')
  }

  const { mimeType, ext } = pickSupportedVideoCodec()
  const stream = canvas.captureStream(24)
  const chunks: Blob[] = []

  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: 2_600_000
  })

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) {
      chunks.push(ev.data)
    }
  }

  const stoppedPromise = new Promise<void>((resolve, reject) => {
    recorder.onstop = () => resolve()
    recorder.onerror = () => reject(new Error('MediaRecorder encoding failed'))
  })

  const drawStep = (stepIdx: number) => {
    ctx.fillStyle = '#FAFAF7'
    ctx.fillRect(0, 0, outW, outH)

    const tVal = timelineIndices[stepIdx] ?? 0
    // Subtle breathing zoom (1.00 -> 1.05 -> 1.00) when falling back to stills
    const breathProgress = Math.sin((stepIdx / Math.max(1, timelineIndices.length)) * Math.PI)

    for (let slotIdx = 0; slotIdx < frame.slots.length; slotIdx++) {
      const slot = frame.slots[slotIdx]
      const edit = slotEdits[slotIdx] ?? {
        photoIndex: slot.shotIndex,
        panX: 0,
        panY: 0,
        zoom: 1
      }

      const clip = liveClips[edit.photoIndex]
      const still = stillImgs[edit.photoIndex] ?? stillImgs[0]
      let source: CanvasImageSource | null = null
      let srcW = 480
      let srcH = 360
      let extraZoom = 1

      if (clip && clip.length > 0) {
        const mappedIdx = Math.min(
          clip.length - 1,
          Math.floor((tVal / Math.max(1, maxRawFrames - 1)) * (clip.length - 1))
        )
        const cFrame = clip[mappedIdx]
        source = cFrame
        srcW = cFrame.width
        srcH = cFrame.height
      } else if (still && still.naturalWidth > 0) {
        source = still
        srcW = still.naturalWidth
        srcH = still.naturalHeight
        extraZoom = 1 + breathProgress * 0.055
      }

      if (!source) continue

      const dx = Math.round(slot.x * scaleX)
      const dy = Math.round(slot.y * scaleY)
      const dw = Math.round(slot.width * scaleX)
      const dh = Math.round(slot.height * scaleY)

      ctx.save()
      ctx.filter = cssFilter || 'none'
      drawCoverWithPanZoom(
        ctx,
        source,
        srcW,
        srcH,
        dx,
        dy,
        dw,
        dh,
        edit.panX,
        edit.panY,
        edit.zoom * extraZoom
      )
      ctx.restore()
    }

    // Composite official frame overlay PNG sharply on top of all moving slots
    ctx.filter = 'none'
    ctx.drawImage(overlayImg, 0, 0, outW, outH)
  }

  // Draw initial frame before starting recorder so frame 0 is never blank
  drawStep(0)
  recorder.start()

  // ~95ms per step (~10.5 fps source cadence, ~2.6s total crisp boomerang loop)
  const stepDelayMs = hasRealMotion ? 95 : 100
  for (let i = 0; i < timelineIndices.length; i++) {
    drawStep(i)
    await new Promise<void>((r) => window.setTimeout(r, stepDelayMs))
  }

  recorder.stop()
  await stoppedPromise

  for (const track of stream.getTracks()) {
    track.stop()
  }

  const blob = new Blob(chunks, { type: mimeType })
  const buffer = await blob.arrayBuffer()

  return {
    bytes: new Uint8Array(buffer),
    mimeType,
    ext
  }
}

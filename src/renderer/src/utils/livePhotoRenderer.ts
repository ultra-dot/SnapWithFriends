import { ArrayBufferTarget, Muxer } from 'mp4-muxer'
import type { FrameTemplate, SlotEditConfig } from '../../../shared/types'

const RING_SIZE = 14
const SAMPLE_INTERVAL_MS = 110
const RING_TARGET_WIDTH = 720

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

function getSupportedVideoCodecs(): Array<{
  mimeType: string | null
  ext: 'mp4' | 'webm'
}> {
  // Note: 720x1080 = 3,060 macroblocks, which EXCEEDS H.264 Level 3.0 (1,620 max, `1E`).
  // Strict Intel/AMD Windows Media Foundation encoders silently output 0 bytes if given
  // Level 3.0 (`avc1.42E01E`). Always request Level 4.0 (`28`) / 3.1 (`1F`) first,
  // and keep VP8/VP9 WebM software fallbacks ready if hardware MP4 encoding fails.
  const candidates: Array<{ mimeType: string; ext: 'mp4' | 'webm' }> = [
    { mimeType: 'video/mp4;codecs=avc1.42E02A', ext: 'mp4' },
    { mimeType: 'video/mp4;codecs=avc1.4D402A', ext: 'mp4' },
    { mimeType: 'video/mp4;codecs=avc1.42E028', ext: 'mp4' },
    { mimeType: 'video/mp4;codecs=avc1.4D4028', ext: 'mp4' },
    { mimeType: 'video/mp4;codecs=avc1', ext: 'mp4' },
    { mimeType: 'video/mp4', ext: 'mp4' },
    { mimeType: 'video/webm;codecs=vp8', ext: 'webm' },
    { mimeType: 'video/webm;codecs=vp9', ext: 'webm' },
    { mimeType: 'video/webm', ext: 'webm' }
  ]

  const supported: Array<{ mimeType: string | null; ext: 'mp4' | 'webm' }> = []
  if (typeof MediaRecorder !== 'undefined') {
    for (const c of candidates) {
      try {
        if (MediaRecorder.isTypeSupported(c.mimeType)) {
          supported.push(c)
        }
      } catch {
        // Ignore invalid mime probe
      }
    }
  }
  // Final guaranteed fallback: let Chromium pick its own default encoder
  supported.push({ mimeType: null, ext: 'webm' })
  return supported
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
function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

export async function renderLivePhotoVideo(options: {
  frame: FrameTemplate
  slotEdits: SlotEditConfig[]
  liveClips: Array<HTMLCanvasElement[] | null | undefined>
  stillMediaUrls: string[]
  cssFilter: string
  aspect?: '9:16' | '2:3'
}): Promise<RenderedLiveVideo> {
  const {
    frame,
    slotEdits,
    liveClips,
    stillMediaUrls,
    cssFilter,
    aspect = '9:16'
  } = options

  const isStory916 = aspect === '9:16'

  // Output Full HD vertical (guaranteed even dims for YUV420):
  // - '9:16': 1080x1920 (fullscreen IG Story / Reels / TikTok with ambient blurred backdrop)
  // - '2:3':  1080x1620 (exact 2:3 full-bleed photostrip)
  const outW = 1080
  const outH = isStory916
    ? 1920
    : Math.round((frame.canvasHeight / frame.canvasWidth) * outW) & ~1

  // Strip canvas dimensions:
  // In 9:16 mode, float the 2:3 strip cleanly centered at 864x1296 (80% width, 312px top/bottom IG safe zone)
  const stripW = isStory916 ? 864 : outW
  const stripH = Math.round((frame.canvasHeight / frame.canvasWidth) * stripW) & ~1
  const stripX = Math.round((outW - stripW) / 2)
  const stripY = Math.round((outH - stripH) / 2)
  const scaleX = stripW / frame.canvasWidth
  const scaleY = stripH / frame.canvasHeight

  const [overlayImg, ...stillImgs] = await Promise.all([
    loadImage(frame.overlayUrl),
    ...stillMediaUrls.map((u) => loadImage(u).catch(() => null))
  ])

  // Build normalized frame timelines per captured photoIndex.
  // Target ~4.8-5.0 seconds total (2 smooth boomerang cycles) so Instagram Stories/Reels,
  // TikTok, WhatsApp, and iOS Photos all recognize real duration (> 3s) cleanly.
  const hasRealMotion = liveClips.some((c) => c && c.length >= 2)
  const maxRawFrames = Math.max(
    1,
    ...liveClips.map((c) => (c ? c.length : 0))
  )

  const singleCycle: number[] = []
  if (hasRealMotion) {
    for (let i = 0; i < maxRawFrames; i++) singleCycle.push(i)
    // Gentle hold at peak shutter frame (authentic iPhone Live Photo feel)
    singleCycle.push(maxRawFrames - 1, maxRawFrames - 1)
    for (let i = maxRawFrames - 2; i >= 1; i--) singleCycle.push(i)
  } else {
    for (let i = 0; i < 24; i++) singleCycle.push(i)
  }

  // Repeat boomerang cycle twice for a clean ~4.8-5.0s video
  const timelineIndices: number[] = [...singleCycle, ...singleCycle]

  const canvas = document.createElement('canvas')
  canvas.width = outW
  canvas.height = outH
  // Temporarily attach offscreen canvas to DOM so Chromium GPU/captureStream never
  // throttles detached canvases to 0 frames on integrated laptops.
  canvas.style.position = 'fixed'
  canvas.style.left = '-9999px'
  canvas.style.top = '-9999px'
  canvas.style.width = '1px'
  canvas.style.height = '1px'
  canvas.style.opacity = '0'
  canvas.style.pointerEvents = 'none'
  document.body.appendChild(canvas)

  const ctx = canvas.getContext('2d')
  if (!ctx) {
    canvas.remove()
    throw new Error('Canvas 2D context unavailable for Live Photo')
  }

  // Offscreen strip canvas (used in 9:16 mode so we clip rounded corners + drop shadow cleanly)
  const stripCanvas = isStory916 ? document.createElement('canvas') : canvas
  if (isStory916) {
    stripCanvas.width = stripW
    stripCanvas.height = stripH
  }
  const stripCtx = isStory916 ? stripCanvas.getContext('2d') : ctx
  if (!stripCtx) {
    canvas.remove()
    throw new Error('Strip 2D context unavailable for Live Photo')
  }

  // Pre-render the blurred ambient backdrop ONCE for 9:16 mode (0ms per-frame overhead!)
  let backdropCanvas: HTMLCanvasElement | null = null
  if (isStory916) {
    backdropCanvas = document.createElement('canvas')
    backdropCanvas.width = outW
    backdropCanvas.height = outH
    const bgCtx = backdropCanvas.getContext('2d')
    if (bgCtx) {
      bgCtx.fillStyle = '#141416'
      bgCtx.fillRect(0, 0, outW, outH)

      // Overscan draw (+120px) so Gaussian blur edges never bleed dark margins
      const pad = 120
      bgCtx.save()
      bgCtx.filter = 'blur(48px) brightness(0.58) saturate(1.18)'
      const firstStill = stillImgs.find((im) => im && im.naturalWidth > 0)
      if (firstStill) {
        drawCoverWithPanZoom(
          bgCtx,
          firstStill,
          firstStill.naturalWidth,
          firstStill.naturalHeight,
          -pad,
          -pad,
          outW + pad * 2,
          outH + pad * 2,
          0,
          0,
          1.05
        )
      }
      // Blend the frame overlay colors into the backdrop so themed frames feel cohesive
      bgCtx.globalAlpha = 0.85
      drawCoverWithPanZoom(
        bgCtx,
        overlayImg,
        overlayImg.naturalWidth || frame.canvasWidth,
        overlayImg.naturalHeight || frame.canvasHeight,
        -pad,
        -pad,
        outW + pad * 2,
        outH + pad * 2,
        0,
        0,
        1.02
      )
      bgCtx.restore()

      // Soft studio vignette for clear separation behind the floating photostrip
      const grad = bgCtx.createRadialGradient(
        outW / 2,
        outH / 2,
        outW * 0.18,
        outW / 2,
        outH / 2,
        outH * 0.72
      )
      grad.addColorStop(0, 'rgba(0, 0, 0, 0.08)')
      grad.addColorStop(1, 'rgba(0, 0, 0, 0.42)')
      bgCtx.fillStyle = grad
      bgCtx.fillRect(0, 0, outW, outH)
    }
  }

  const drawStep = (stepIdx: number) => {
    stripCtx.fillStyle = '#FAFAF7'
    stripCtx.fillRect(0, 0, stripW, stripH)

    const tVal = timelineIndices[stepIdx] ?? 0
    // Subtle breathing zoom (1.00 -> 1.055 -> 1.00) per cycle when falling back to stills
    const cyclePos =
      (stepIdx % Math.max(1, singleCycle.length)) /
      Math.max(1, singleCycle.length)
    const breathProgress = Math.sin(cyclePos * Math.PI)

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
      let srcW = 720
      let srcH = 480
      let extraZoom = 1

      if (clip && clip.length > 0) {
        const mappedIdx = Math.min(
          clip.length - 1,
          Math.floor(
            (tVal / Math.max(1, maxRawFrames - 1)) * (clip.length - 1)
          )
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

      stripCtx.save()
      stripCtx.filter = cssFilter || 'none'
      drawCoverWithPanZoom(
        stripCtx,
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
      stripCtx.restore()
    }

    // Composite official frame overlay PNG sharply on top of all moving slots
    stripCtx.filter = 'none'
    stripCtx.drawImage(overlayImg, 0, 0, stripW, stripH)

    // In 9:16 Story/Reels mode, composite the pre-rendered ambient backdrop + floating rounded strip
    if (isStory916 && backdropCanvas) {
      ctx.drawImage(backdropCanvas, 0, 0)

      // Elevated studio drop shadow
      ctx.save()
      ctx.shadowColor = 'rgba(0, 0, 0, 0.48)'
      ctx.shadowBlur = 54
      ctx.shadowOffsetX = 0
      ctx.shadowOffsetY = 22
      traceRoundedRect(ctx, stripX, stripY, stripW, stripH, 24)
      ctx.fillStyle = '#000000'
      ctx.fill()
      ctx.restore()

      // Clipped rounded photostrip
      ctx.save()
      traceRoundedRect(ctx, stripX, stripY, stripW, stripH, 24)
      ctx.clip()
      ctx.drawImage(stripCanvas, stripX, stripY)
      ctx.restore()

      // Subtle hairline highlight border
      ctx.save()
      traceRoundedRect(ctx, stripX + 0.5, stripY + 0.5, stripW - 1, stripH - 1, 24)
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)'
      ctx.lineWidth = 1.5
      ctx.stroke()
      ctx.restore()
    }
  }

  /**
   * Primary encoder: WebCodecs VideoEncoder + mp4-muxer (`fastStart: 'in-memory'`).
   * Produces a standard, non-fragmented ISO BMFF H.264 MP4 with valid `moov/mvhd`
   * duration (~4.8-5.0s) and CFR 24fps so Instagram Stories/Reels, WhatsApp, and
   * iPhone Photos never report "0 detik", and never fails with 0B on strict GPUs.
   */
  const encodeWithWebCodecsMp4 = async (): Promise<RenderedLiveVideo | null> => {
    if (
      typeof VideoEncoder === 'undefined' ||
      typeof VideoFrame === 'undefined'
    ) {
      return null
    }

    const fps = 24
    const totalFrames = 120 // Exact 5.00 seconds @ 24fps
    const frameDurationUs = Math.round(1_000_000 / fps)

    // Level 4.2 (`2A`) comfortably supports 1080x1620 @ 24fps on all H.264 encoders.
    // Try software OpenH264 fallback automatically if hardware Media Foundation fails.
    const encoderAttempts: VideoEncoderConfig[] = [
      {
        codec: 'avc1.42002A',
        width: outW,
        height: outH,
        bitrate: 2_100_000,
        framerate: fps,
        hardwareAcceleration: 'no-preference',
        avc: { format: 'avc' }
      },
      {
        codec: 'avc1.42002A',
        width: outW,
        height: outH,
        bitrate: 2_100_000,
        framerate: fps,
        hardwareAcceleration: 'prefer-software',
        avc: { format: 'avc' }
      },
      {
        codec: 'avc1.4D002A',
        width: outW,
        height: outH,
        bitrate: 2_100_000,
        framerate: fps,
        hardwareAcceleration: 'prefer-software',
        avc: { format: 'avc' }
      },
      {
        codec: 'avc1.64002A',
        width: outW,
        height: outH,
        bitrate: 2_100_000,
        framerate: fps,
        hardwareAcceleration: 'no-preference',
        avc: { format: 'avc' }
      }
    ]

    for (const cfg of encoderAttempts) {
      let supported = false
      try {
        const res = await VideoEncoder.isConfigSupported(cfg)
        supported = Boolean(res.supported)
      } catch {
        supported = false
      }
      if (!supported) continue

      try {
        const target = new ArrayBufferTarget()
        const muxer = new Muxer({
          target,
          video: {
            codec: 'avc',
            width: outW,
            height: outH,
            frameRate: fps
          },
          fastStart: 'in-memory',
          firstTimestampBehavior: 'offset'
        })

        let encoderError: Error | null = null
        let chunkCount = 0

        const encoder = new VideoEncoder({
          output: (chunk, meta) => {
            chunkCount += 1
            muxer.addVideoChunk(chunk, meta)
          },
          error: (err) => {
            encoderError = err instanceof Error ? err : new Error(String(err))
          }
        })

        encoder.configure(cfg)

        for (let f = 0; f < totalFrames; f++) {
          if (encoderError) throw encoderError

          // Map 120 output frames (5.0s @ 24fps) smoothly across the 2x boomerang timeline
          const stepIdx = Math.min(
            timelineIndices.length - 1,
            Math.floor((f / totalFrames) * timelineIndices.length)
          )
          drawStep(stepIdx)

          const timestamp = f * frameDurationUs
          const vf = new VideoFrame(canvas, {
            timestamp,
            duration: frameDurationUs
          })
          try {
            const keyFrame = f % 24 === 0
            encoder.encode(vf, { keyFrame })
          } finally {
            vf.close()
          }

          // Backpressure guard so memory stays flat on slower CPUs
          if (encoder.encodeQueueSize > 8) {
            await new Promise<void>((r) => window.setTimeout(r, 8))
          }
        }

        await encoder.flush()
        encoder.close()

        if (encoderError) throw encoderError
        if (chunkCount < 10) continue

        muxer.finalize()
        const outBuf = target.buffer
        if (outBuf.byteLength >= 8192) {
          return {
            bytes: new Uint8Array(outBuf),
            mimeType: 'video/mp4',
            ext: 'mp4'
          }
        }
      } catch {
        // Try next WebCodecs configuration
      }
    }

    return null
  }

  const encodeWithCodec = async (candidate: {
    mimeType: string | null
    ext: 'mp4' | 'webm'
  }): Promise<RenderedLiveVideo | null> => {
    const stream = canvas.captureStream(24)
    const videoTrack = stream.getVideoTracks()[0] as
      | (MediaStreamTrack & { requestFrame?: () => void })
      | undefined
    const chunks: Blob[] = []

    const optionsObj: MediaRecorderOptions = { videoBitsPerSecond: 3_200_000 }
    if (candidate.mimeType) {
      optionsObj.mimeType = candidate.mimeType
    }

    let recorder: MediaRecorder
    try {
      recorder = new MediaRecorder(stream, optionsObj)
    } catch {
      for (const track of stream.getTracks()) track.stop()
      return null
    }

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunks.push(ev.data)
      }
    }

    const stoppedPromise = new Promise<boolean>((resolve) => {
      let done = false
      const settle = (ok: boolean) => {
        if (done) return
        done = true
        resolve(ok)
      }
      recorder.onstop = () => settle(true)
      recorder.onerror = () => settle(false)
      window.setTimeout(() => settle(false), 15_000)
    })

    try {
      // Draw initial frame before starting recorder so frame 0 is never blank
      drawStep(0)
      videoTrack?.requestFrame?.()
      recorder.start(200)

      // ~95ms per step across 2x boomerang loops (~4.8s total)
      const stepDelayMs = hasRealMotion ? 95 : 100
      for (let i = 0; i < timelineIndices.length; i++) {
        drawStep(i)
        videoTrack?.requestFrame?.()
        await new Promise<void>((r) => window.setTimeout(r, stepDelayMs))
      }

      if (recorder.state === 'recording') {
        try {
          recorder.requestData()
        } catch {
          // ignore
        }
        recorder.stop()
      }

      const ok = await stoppedPromise
      if (!ok) return null

      const actualMime =
        recorder.mimeType || candidate.mimeType || 'video/webm'
      const actualExt: 'mp4' | 'webm' = actualMime.includes('mp4')
        ? 'mp4'
        : candidate.ext

      const blob = new Blob(chunks, { type: actualMime })
      if (blob.size < 4096) {
        return null
      }

      const buffer = await blob.arrayBuffer()
      if (buffer.byteLength < 4096) {
        return null
      }

      return {
        bytes: new Uint8Array(buffer),
        mimeType: actualMime,
        ext: actualExt
      }
    } catch {
      return null
    } finally {
      for (const track of stream.getTracks()) {
        track.stop()
      }
    }
  }

  try {
    // 1. Best path: WebCodecs H.264 + mp4-muxer (fastStart non-fragmented MP4, exact 5.0s duration for IG/WA/iOS)
    const webCodecsMp4 = await encodeWithWebCodecsMp4()
    if (webCodecsMp4) {
      return webCodecsMp4
    }

    // 2. Fallback path: multi-codec MediaRecorder (MP4 Level 4.0/3.1 -> WebM VP8 software)
    const candidates = getSupportedVideoCodecs()
    for (const candidate of candidates) {
      const rendered = await encodeWithCodec(candidate)
      if (rendered) {
        return rendered
      }
    }
    throw new Error('Semua encoder video gagal menghasilkan file Live Photo')
  } finally {
    canvas.remove()
  }
}

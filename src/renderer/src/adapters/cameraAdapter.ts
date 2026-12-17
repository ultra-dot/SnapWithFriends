export interface CameraDevice {
  deviceId: string
  label: string
}

export interface CameraAdapter {
  readonly id: 'webcam' | 'hotfolder'
  listDevices(): Promise<CameraDevice[]>
  startLiveView(videoEl: HTMLVideoElement, deviceId?: string | null): Promise<void>
  captureJpegBytes(videoEl: HTMLVideoElement | null, mirror: boolean): Promise<Uint8Array>
  stopLiveView(): void
  isUsingFallback(): boolean
}

// Global registry so any stray/zombie MediaStream is guaranteed to be released outside CaptureScreen
const activeCameraStreams = new Set<MediaStream>()

export function stopAllActiveCameraStreams(): void {
  for (const stream of Array.from(activeCameraStreams)) {
    for (const track of stream.getTracks()) {
      track.stop()
    }
    activeCameraStreams.delete(stream)
  }
}

/**
 * WebcamAdapter uses browser getUserMedia for live view and Canvas-to-JPEG Blob capture
 * (returning raw Uint8Array bytes so no Base64 strings cross Electron IPC).
 * Includes a graceful studio placeholder fallback if no physical webcam is attached during testing.
 */
export class WebcamAdapter implements CameraAdapter {
  readonly id = 'webcam' as const
  private stream: MediaStream | null = null
  private videoEl: HTMLVideoElement | null = null
  private disposed = false
  private fallbackMode = false
  private fallbackShotCounter = 0

  isUsingFallback(): boolean {
    return this.fallbackMode
  }

  async listDevices(): Promise<CameraDevice[]> {
    if (!navigator.mediaDevices?.enumerateDevices) return []
    try {
      const devices = await navigator.mediaDevices.enumerateDevices()
      return devices
        .filter((d) => d.kind === 'videoinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Kamera ${idx + 1}`
        }))
    } catch {
      return []
    }
  }

  async startLiveView(
    videoEl: HTMLVideoElement,
    deviceId?: string | null
  ): Promise<void> {
    this.releaseCurrentStream()
    this.disposed = false
    this.videoEl = videoEl
    this.fallbackMode = false

    if (!navigator.mediaDevices?.getUserMedia) {
      this.fallbackMode = true
      return
    }

    const constraints: MediaStreamConstraints = {
      audio: false,
      video: deviceId
        ? {
            deviceId: { exact: deviceId },
            width: { ideal: 1920 },
            height: { ideal: 1080 }
          }
        : {
            width: { ideal: 1920 },
            height: { ideal: 1080 },
            facingMode: 'user'
          }
    }

    const attachStream = async (stream: MediaStream): Promise<void> => {
      // Guard against StrictMode / fast-unmount race: if disposed while getUserMedia was pending, kill immediately!
      if (this.disposed) {
        for (const track of stream.getTracks()) track.stop()
        return
      }
      this.stream = stream
      activeCameraStreams.add(stream)
      videoEl.srcObject = stream
      try {
        await videoEl.play()
      } catch {
        // Ignore play() abort if unmounted during playback start
      }
      if (this.disposed) {
        this.releaseCurrentStream()
      }
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints)
      await attachStream(stream)
    } catch {
      if (this.disposed) return
      // Try default camera if exact deviceId failed
      if (deviceId) {
        try {
          const fallbackStream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: true
          })
          await attachStream(fallbackStream)
          return
        } catch {
          // Fall through to studio simulation mode
        }
      }
      if (!this.disposed) {
        this.fallbackMode = true
      }
    }
  }

  async captureJpegBytes(
    videoEl: HTMLVideoElement | null,
    mirror: boolean
  ): Promise<Uint8Array> {
    const canvas = document.createElement('canvas')

    if (
      !this.fallbackMode &&
      videoEl &&
      videoEl.videoWidth > 0 &&
      videoEl.videoHeight > 0
    ) {
      canvas.width = videoEl.videoWidth
      canvas.height = videoEl.videoHeight
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('Canvas 2D context unavailable')

      if (mirror) {
        ctx.translate(canvas.width, 0)
        ctx.scale(-1, 1)
      }
      ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height)
    } else {
      // Graceful studio simulator capture for laptops/desktops without webcam connected
      this.fallbackShotCounter += 1
      canvas.width = 1600
      canvas.height = 1200
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('Canvas 2D context unavailable')

      const palettes = [
        ['#FFE4DC', '#FF5C39'],
        ['#EAE4FF', '#7B61FF'],
        ['#FFF4CC', '#F59E0B'],
        ['#DCFCE7', '#10B981']
      ]
      const [bg, accent] = palettes[(this.fallbackShotCounter - 1) % palettes.length]

      const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height)
      grad.addColorStop(0, bg)
      grad.addColorStop(1, '#FAFAF7')
      ctx.fillStyle = grad
      ctx.fillRect(0, 0, canvas.width, canvas.height)

      ctx.fillStyle = accent
      ctx.globalAlpha = 0.18
      ctx.beginPath()
      ctx.arc(800, 520, 260, 0, Math.PI * 2)
      ctx.fill()
      ctx.globalAlpha = 1

      // Playful smiley silhouette
      ctx.strokeStyle = '#1A1A1A'
      ctx.lineWidth = 18
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.arc(800, 520, 150, 0, Math.PI * 2)
      ctx.stroke()
      ctx.fillStyle = '#1A1A1A'
      ctx.beginPath()
      ctx.arc(745, 485, 16, 0, Math.PI * 2)
      ctx.arc(855, 485, 16, 0, Math.PI * 2)
      ctx.fill()
      ctx.beginPath()
      ctx.arc(800, 535, 62, 0.15 * Math.PI, 0.85 * Math.PI)
      ctx.stroke()

      ctx.font = 'bold 54px sans-serif'
      ctx.textAlign = 'center'
      ctx.fillStyle = '#1A1A1A'
      ctx.fillText(`SWF STUDIO DEMO #${this.fallbackShotCounter}`, 800, 810)
      ctx.font = '600 32px sans-serif'
      ctx.fillStyle = '#6B6B6B'
      ctx.fillText(new Date().toLocaleTimeString('id-ID'), 800, 870)
    }

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => {
          if (result) resolve(result)
          else reject(new Error('Failed to encode capture JPEG'))
        },
        'image/jpeg',
        0.92
      )
    })

    const buffer = await blob.arrayBuffer()
    return new Uint8Array(buffer)
  }

  private releaseCurrentStream(): void {
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop()
      }
      activeCameraStreams.delete(this.stream)
      this.stream = null
    }
    if (this.videoEl) {
      this.videoEl.pause()
      this.videoEl.srcObject = null
    }
  }

  stopLiveView(): void {
    this.disposed = true
    this.releaseCurrentStream()
    this.videoEl = null
  }
}

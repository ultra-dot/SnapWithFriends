import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  Camera,
  Check,
  FlipHorizontal2,
  Timer
} from 'lucide-react'
import type {
  BoothSettings,
  FilterId,
  FrameTemplate,
  SavedCapture
} from '../../../shared/types'
import { WebcamAdapter } from '../adapters/cameraAdapter'
import { SwfLogo } from '../components/SwfLogo'
import { LiveClipRecorder } from '../utils/livePhotoRenderer'
import { playCountdownBeep, playShutterSound } from '../utils/sound'

interface CaptureScreenProps {
  settings: BoothSettings
  sessionId: string
  eventId?: string | null
  frame: FrameTemplate
  initialFilter?: FilterId
  /** When set (0-based), captures ONLY this single replacement photo and returns to Review */
  retakeShotIndex?: number | null
  existingCaptures?: SavedCapture[]
  existingLiveClips?: Array<HTMLCanvasElement[] | null>
  onBack: () => void
  onComplete: (
    captures: SavedCapture[],
    chosenFilter: FilterId,
    liveClips: Array<HTMLCanvasElement[] | null>
  ) => void
}

type CapturePhase = 'ready' | 'countdown' | 'capturing' | 'pause' | 'done'

export const LIVE_FILTERS: Array<{
  id: FilterId
  label: string
  cssFilter: string
}> = [
  {
    id: 'original',
    label: 'Original',
    cssFilter: 'none'
  },
  {
    id: 'bw',
    label: 'B&W',
    cssFilter: 'grayscale(1) contrast(1.12)'
  },
  {
    id: 'vintage',
    label: 'Vintage',
    cssFilter: 'sepia(0.32) contrast(1.04) brightness(1.03) saturate(0.85)'
  },
  {
    id: 'soft-glow',
    label: 'Soft Glow',
    cssFilter: 'brightness(1.08) contrast(0.95) saturate(1.06)'
  },
  {
    id: 'cool-film',
    label: 'Cool Film',
    cssFilter: 'contrast(1.05) brightness(1.02) saturate(0.9) hue-rotate(-8deg)'
  },
  {
    id: 'matte',
    label: 'Matte',
    cssFilter: 'contrast(0.86) brightness(1.08) saturate(0.86)'
  },
  {
    id: 'warm-peach',
    label: 'Peach',
    cssFilter: 'brightness(1.06) saturate(1.12) sepia(0.14) hue-rotate(-6deg)'
  },
  {
    id: 'dramatic',
    label: 'Noir',
    cssFilter: 'grayscale(1) contrast(1.34) brightness(0.95)'
  }
]

export function CaptureScreen({
  settings,
  sessionId,
  eventId,
  frame,
  initialFilter = 'original',
  retakeShotIndex = null,
  existingCaptures,
  existingLiveClips,
  onBack,
  onComplete
}: CaptureScreenProps) {
  const isSingleRetake = retakeShotIndex !== null && retakeShotIndex !== undefined

  const videoRef = useRef<HTMLVideoElement | null>(null)
  const dslrCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const adapterRef = useRef<WebcamAdapter | null>(null)
  const liveRecorderRef = useRef<LiveClipRecorder | null>(null)
  const cancelledRef = useRef(false)
  const dslrCapturingRef = useRef(false)
  const mirrorRef = useRef(settings.mirrorLiveView)
  const capturesRef = useRef<SavedCapture[]>(
    isSingleRetake && existingCaptures ? [...existingCaptures] : []
  )
  const liveClipsRef = useRef<Array<HTMLCanvasElement[] | null>>(
    isSingleRetake && existingLiveClips ? [...existingLiveClips] : []
  )

  const [mirror, setMirror] = useState(settings.mirrorLiveView)
  const [countdownSec, setCountdownSec] = useState<0 | 3 | 5>(
    settings.countdownSeconds
  )
  const [liveFilter, setLiveFilter] = useState<FilterId>(initialFilter)
  const autoAdvance = settings.autoAdvanceShots ?? true
  const [cameraReady, setCameraReady] = useState(false)
  const [usingFallback, setUsingFallback] = useState(false)
  const [dslrStatusMsg, setDslrStatusMsg] = useState<string | null>(null)
  const [dslrHasFrame, setDslrHasFrame] = useState(false)
  const [dslrRetrySeed, setDslrRetrySeed] = useState(0)
  const [captureError, setCaptureError] = useState<string | null>(null)

  const [phase, setPhase] = useState<CapturePhase>('ready')
  const [currentShotIndex, setCurrentShotIndex] = useState(
    isSingleRetake ? retakeShotIndex : 0
  )
  const [countdownValue, setCountdownValue] = useState<number | null>(null)
  const [flashKey, setFlashKey] = useState(0)
  const [captures, setCaptures] = useState<SavedCapture[]>(
    () => (isSingleRetake && existingCaptures ? [...existingCaptures] : [])
  )

  const isDslrBridgeMode = settings.cameraAdapter === 'dslr-bridge'
  const isHotFolderMode =
    settings.cameraAdapter === 'hotfolder' &&
    Boolean(settings.hotFolderPath.trim())

  const totalShots = frame.shotCount
  const activeFilterObj =
    LIVE_FILTERS.find((f) => f.id === liveFilter) ?? LIVE_FILTERS[0]

  useEffect(() => {
    cancelledRef.current = false
    const liveRecorder = new LiveClipRecorder()
    liveRecorderRef.current = liveRecorder

    if (isDslrBridgeMode) {
      let stopped = false
      setUsingFallback(false)
      setDslrHasFrame(false)
      setDslrStatusMsg('Menghubungkan kamera...')
      setCameraReady(false)

      const runDslrLiveLoop = async () => {
        const started = await window.swfApi.startDslrLiveView()
        if (stopped || cancelledRef.current) return

        if (!started.ok) {
          setUsingFallback(true)
          setDslrStatusMsg(started.message)
          setCameraReady(false)
          return
        }

        const status = await window.swfApi.getDslrStatus().catch(() => null)
        if (stopped || cancelledRef.current) return

        if (status && status.cameras.length === 0) {
          setUsingFallback(true)
          setDslrStatusMsg('Kamera belum terhubung')
          setCameraReady(false)
          return
        }

        // Camera bridge is reachable — allow shutter immediately even if LV warms up
        setCameraReady(true)
        setDslrStatusMsg('Menunggu Live View...')

        let lastRingPushAt = 0
        let consecutiveMisses = 0

        while (!stopped && !cancelledRef.current) {
          if (dslrCapturingRef.current) {
            await new Promise((r) => window.setTimeout(r, 120))
            continue
          }

          const frameBytes = await window.swfApi.fetchDslrLiveViewFrame()
          if (stopped || cancelledRef.current) break

          if (frameBytes && frameBytes.byteLength > 200) {
            consecutiveMisses = 0
            try {
              const copy = new Uint8Array(frameBytes.byteLength)
              copy.set(frameBytes)
              const blob = new Blob([copy], { type: 'image/jpeg' })
              const bitmap = await createImageBitmap(blob)
              if (stopped || cancelledRef.current) {
                bitmap.close()
                break
              }

              const canvas = dslrCanvasRef.current
              if (canvas) {
                if (
                  canvas.width !== bitmap.width ||
                  canvas.height !== bitmap.height
                ) {
                  canvas.width = bitmap.width
                  canvas.height = bitmap.height
                }
                const ctx = canvas.getContext('2d')
                ctx?.drawImage(bitmap, 0, 0)
              }

              const now = performance.now()
              if (now - lastRingPushAt >= 70) {
                lastRingPushAt = now
                liveRecorder.pushFrame(
                  bitmap,
                  bitmap.width,
                  bitmap.height,
                  mirrorRef.current
                )
              }

              bitmap.close()
              setDslrHasFrame(true)
              setUsingFallback(false)
            } catch {
              // Ignore transient partial JPEG frames from USB live view
            }
            await new Promise((r) => window.setTimeout(r, 45))
          } else {
            consecutiveMisses += 1
            if (consecutiveMisses === 12) {
              setDslrStatusMsg('Live View belum aktif')
            }
            await new Promise((r) => window.setTimeout(r, 180))
          }
        }
      }

      runDslrLiveLoop().catch(() => {
        if (stopped || cancelledRef.current) return
        setUsingFallback(true)
        setDslrStatusMsg('Gagal menghubungkan ke digiCamControl')
      })

      return () => {
        stopped = true
        cancelledRef.current = true
        liveRecorder.stop()
        window.swfApi.stopDslrLiveView().catch(() => {})
      }
    }

    const adapter = new WebcamAdapter()
    adapterRef.current = adapter

    const videoEl = videoRef.current
    if (videoEl) {
      adapter
        .startLiveView(videoEl, settings.selectedCameraDeviceId)
        .then(() => {
          if (cancelledRef.current) return
          const isFallback = adapter.isUsingFallback()
          setUsingFallback(isFallback)
          setCameraReady(true)
          if (!isFallback) {
            liveRecorder.start(videoEl, mirror)
          }
        })
        .catch(() => {
          if (cancelledRef.current) return
          setUsingFallback(true)
          setCameraReady(true)
        })
    }

    return () => {
      cancelledRef.current = true
      liveRecorder.stop()
      adapter.stopLiveView()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.selectedCameraDeviceId, isDslrBridgeMode, dslrRetrySeed])

  useEffect(() => {
    mirrorRef.current = mirror
    liveRecorderRef.current?.setMirror(mirror)
  }, [mirror])

  const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
      window.setTimeout(resolve, ms)
    })

  const takeSingleShot = useCallback(
    async (shotIdx: number, replaceMode: boolean): Promise<boolean> => {
      if (cancelledRef.current) return false
      if (!isDslrBridgeMode && !adapterRef.current) return false

      setCaptureError(null)
      setCurrentShotIndex(shotIdx)
      setPhase('capturing')

      setFlashKey((k) => k + 1)
      if (settings.shutterSound) {
        playShutterSound()
      }

      // Freeze the last ~1.5 seconds of live camera frames right at shutter time
      const frozenClip = liveRecorderRef.current?.snapshotClip() ?? []
      if (
        frozenClip.length === 0 &&
        isDslrBridgeMode &&
        dslrCanvasRef.current &&
        dslrCanvasRef.current.width > 0 &&
        dslrCanvasRef.current.height > 0
      ) {
        liveRecorderRef.current?.pushFrame(
          dslrCanvasRef.current,
          dslrCanvasRef.current.width,
          dslrCanvasRef.current.height,
          mirrorRef.current
        )
        const single = liveRecorderRef.current?.snapshotClip() ?? []
        frozenClip.push(...single)
      }

      let saved: SavedCapture
      if (isDslrBridgeMode) {
        dslrCapturingRef.current = true
        try {
          saved = await window.swfApi.captureDslrPhoto({
            sessionId,
            shotIndex: shotIdx,
            eventId: eventId ?? null,
            mirror
          })
        } catch (err) {
          dslrCapturingRef.current = false
          if (!cancelledRef.current) {
            setCaptureError(
              err instanceof Error
                ? err.message
                : 'Gagal menjepret kamera DSLR'
            )
            setPhase('ready')
          }
          return false
        } finally {
          dslrCapturingRef.current = false
        }
      } else {
        const bytes = await adapterRef.current!.captureJpegBytes(
          videoRef.current,
          mirror
        )
        if (cancelledRef.current) return false

        saved = await window.swfApi.saveCapture({
          sessionId,
          shotIndex: shotIdx,
          bytes,
          eventId: eventId ?? null
        })
      }

      if (cancelledRef.current) return false

      if (replaceMode) {
        const next = [...capturesRef.current]
        next[shotIdx] = saved
        capturesRef.current = next
        const nextClips = [...liveClipsRef.current]
        nextClips[shotIdx] = frozenClip.length > 0 ? frozenClip : null
        liveClipsRef.current = nextClips
      } else {
        capturesRef.current = [...capturesRef.current, saved]
        liveClipsRef.current = [
          ...liveClipsRef.current,
          frozenClip.length > 0 ? frozenClip : null
        ]
      }
      setCaptures(capturesRef.current)
      return true
    },
    [isDslrBridgeMode, settings.shutterSound, mirror, sessionId, eventId]
  )

  const finishSequence = useCallback(async () => {
    if (cancelledRef.current) return
    liveRecorderRef.current?.stop()
    adapterRef.current?.stopLiveView()
    window.swfApi.stopHotFolderWatch().catch(() => {})
    if (isDslrBridgeMode) {
      window.swfApi.stopDslrLiveView().catch(() => {})
    }
    setPhase('done')
    await sleep(700)
    if (!cancelledRef.current) {
      onComplete(capturesRef.current, liveFilter, liveClipsRef.current)
    }
  }, [onComplete, liveFilter, isDslrBridgeMode])

  // DSLR / Mirrorless Hot-Folder watcher integration
  useEffect(() => {
    if (!isHotFolderMode) return

    window.swfApi
      .startHotFolderWatch({
        folderPath: settings.hotFolderPath,
        sessionId,
        eventId: eventId ?? null
      })
      .catch(() => {})

    const unsubscribe = window.swfApi.onHotFolderPhoto((photo) => {
      if (cancelledRef.current) return

      setFlashKey((k) => k + 1)
      if (settings.shutterSound) {
        playShutterSound()
      }

      if (isSingleRetake && retakeShotIndex !== null) {
        const next = [...capturesRef.current]
        next[retakeShotIndex] = {
          shotIndex: retakeShotIndex,
          filePath: photo.filePath,
          mediaUrl: photo.mediaUrl
        }
        capturesRef.current = next
        const frozenClip = liveRecorderRef.current?.snapshotClip() ?? []
        const nextClips = [...liveClipsRef.current]
        nextClips[retakeShotIndex] = frozenClip.length > 0 ? frozenClip : null
        liveClipsRef.current = nextClips
        setCaptures(next)
        finishSequence()
        return
      }

      const nextIdx = capturesRef.current.length
      if (nextIdx >= totalShots) return

      const frozenClip = liveRecorderRef.current?.snapshotClip() ?? []
      const next = [
        ...capturesRef.current,
        {
          shotIndex: nextIdx,
          filePath: photo.filePath,
          mediaUrl: photo.mediaUrl
        }
      ]
      capturesRef.current = next
      liveClipsRef.current = [
        ...liveClipsRef.current,
        frozenClip.length > 0 ? frozenClip : null
      ]
      setCaptures(next)

      if (next.length >= totalShots) {
        finishSequence()
      } else {
        setCurrentShotIndex(next.length)
        setPhase('ready')
      }
    })

    return () => {
      unsubscribe()
      window.swfApi.stopHotFolderWatch().catch(() => {})
    }
  }, [
    isHotFolderMode,
    settings.hotFolderPath,
    settings.shutterSound,
    sessionId,
    eventId,
    isSingleRetake,
    retakeShotIndex,
    totalShots,
    finishSequence
  ])

  const handleShutterTrigger = useCallback(async () => {
    if (!cameraReady || phase !== 'ready') return
    if (!isDslrBridgeMode && !adapterRef.current) return

    // Selective Single-Shot Retake Mode: take ONLY retakeShotIndex and return to Review
    if (isSingleRetake && retakeShotIndex !== null) {
      if (countdownSec > 0) {
        setPhase('countdown')
        for (let sec: number = countdownSec; sec >= 1; sec--) {
          if (cancelledRef.current) return
          setCountdownValue(sec)
          if (settings.shutterSound) {
            playCountdownBeep(sec === 1)
          }
          await sleep(1000)
        }
        if (cancelledRef.current) return
        setCountdownValue(null)
      }

      const ok = await takeSingleShot(retakeShotIndex, true)
      if (!ok || cancelledRef.current) return
      await finishSequence()
      return
    }

    const startIdx = capturesRef.current.length
    if (startIdx >= totalShots) return

    // Single-shot manual trigger: No-Timer OR "Per Foto" manual advance mode
    if (countdownSec === 0 || !autoAdvance) {
      if (countdownSec > 0) {
        setCurrentShotIndex(startIdx)
        setPhase('countdown')
        for (let sec: number = countdownSec; sec >= 1; sec--) {
          if (cancelledRef.current) return
          setCountdownValue(sec)
          if (settings.shutterSound) {
            playCountdownBeep(sec === 1)
          }
          await sleep(1000)
        }
        if (cancelledRef.current) return
        setCountdownValue(null)
      }

      const ok = await takeSingleShot(startIdx, false)
      if (!ok || cancelledRef.current) return

      if (capturesRef.current.length >= totalShots) {
        await finishSequence()
      } else {
        setCurrentShotIndex(capturesRef.current.length)
        setPhase('ready')
      }
      return
    }

    // Auto Timer Sequence (3s or 5s) for remaining shots
    for (let shotIdx = startIdx; shotIdx < totalShots; shotIdx++) {
      if (cancelledRef.current) return
      setCurrentShotIndex(shotIdx)
      setPhase('countdown')

      for (let sec: number = countdownSec; sec >= 1; sec--) {
        if (cancelledRef.current) return
        setCountdownValue(sec)
        if (settings.shutterSound) {
          playCountdownBeep(sec === 1)
        }
        await sleep(1000)
      }

      if (cancelledRef.current) return
      setCountdownValue(null)

      const ok = await takeSingleShot(shotIdx, false)
      if (!ok || cancelledRef.current) return

      if (shotIdx < totalShots - 1) {
        setPhase('pause')
        await sleep(settings.interShotDelaySeconds * 1000)
      }
    }

    await finishSequence()
  }, [
    cameraReady,
    phase,
    isDslrBridgeMode,
    isSingleRetake,
    retakeShotIndex,
    totalShots,
    countdownSec,
    autoAdvance,
    settings.shutterSound,
    settings.interShotDelaySeconds,
    takeSingleShot,
    finishSequence
  ])

  // Space / Enter keyboard & Bluetooth shutter remote support
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.repeat) return
      if (e.code === 'Space' || e.code === 'Enter') {
        const tag = (e.target as HTMLElement | null)?.tagName
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
        e.preventDefault()
        handleShutterTrigger()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [handleShutterTrigger])

  const isBusy = phase !== 'ready'
  const nextShotNumber = Math.min(captures.length + 1, totalShots)

  const shutterLabel =
    phase === 'done'
      ? 'Memproses...'
      : isSingleRetake && retakeShotIndex !== null
        ? phase !== 'ready'
          ? `Mengambil Foto #${retakeShotIndex + 1}`
          : `Retake Foto #${retakeShotIndex + 1}`
        : phase !== 'ready'
          ? `Foto ${currentShotIndex + 1} / ${totalShots}`
          : countdownSec === 0 || !autoAdvance
            ? captures.length === 0
              ? 'Ambil Foto 1'
              : `Ambil Foto ${nextShotNumber} / ${totalShots}`
            : captures.length === 0
              ? 'Mulai Foto'
              : `Lanjut Foto ${nextShotNumber} / ${totalShots}`

  return (
    <main className="kiosk-shell animate-screen-enter grid grid-cols-[224px_1fr_276px] grid-rows-[auto_1fr] gap-4 px-6 py-5">
      {/* Header */}
      <header className="col-span-3 grid grid-cols-3 items-center">
        <button
          type="button"
          disabled={isBusy && phase !== 'done'}
          onClick={onBack}
          className="justify-self-start inline-flex items-center gap-2 h-12 px-5 rounded-[10px] font-semibold text-sm border cursor-pointer disabled:opacity-40"
          style={{
            background: 'var(--swf-surface)',
            borderColor: 'var(--swf-border)',
            color: 'var(--swf-ink)'
          }}
        >
          <ArrowLeft size={17} />
          {isSingleRetake ? 'Batal Retake' : 'Kembali'}
        </button>

        <div className="justify-self-center">
          <SwfLogo brandName={settings.brandName} compact />
        </div>

        <div />
      </header>

      {/* Left Panel: Timer (0 / 3 / 5) + Mirror + Live Filter Preview */}
      <aside className="swf-card self-center p-4 space-y-4">
        <div>
          <span
            className="flex items-center gap-1.5 text-xs font-semibold mb-2"
            style={{ color: 'var(--swf-muted)' }}
          >
            <Timer size={14} />
            Timer
          </span>
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                { value: 0, label: 'Mati' },
                { value: 3, label: '3 dtk' },
                { value: 5, label: '5 dtk' }
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                disabled={isBusy}
                onClick={() => setCountdownSec(opt.value)}
                className="h-11 rounded-[9px] font-semibold text-xs border-0 cursor-pointer disabled:opacity-50 transition-colors"
                style={{
                  background:
                    countdownSec === opt.value
                      ? 'var(--swf-coral)'
                      : 'var(--swf-surface-subtle)',
                  color:
                    countdownSec === opt.value
                      ? 'var(--swf-on-primary)'
                      : 'var(--swf-ink)'
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          disabled={isBusy}
          onClick={() => setMirror((m) => !m)}
          className="w-full h-12 px-3.5 rounded-[10px] flex items-center justify-between border cursor-pointer disabled:opacity-50"
          style={{
            background: mirror
              ? 'var(--swf-purple-soft)'
              : 'var(--swf-surface-subtle)',
            borderColor: mirror ? 'var(--swf-purple)' : 'transparent',
            color: 'var(--swf-ink)'
          }}
        >
          <span className="inline-flex items-center gap-2 text-xs font-semibold">
            <FlipHorizontal2 size={15} />
            Cermin
          </span>
          <span
            className="text-xs font-bold"
            style={{
              color: mirror ? 'var(--swf-ink)' : 'var(--swf-muted)'
            }}
          >
            {mirror ? 'ON' : 'OFF'}
          </span>
        </button>

        {/* Live Filter Selector */}
        <div
          className="pt-3 border-t"
          style={{ borderColor: 'var(--swf-border)' }}
        >
          <span
            className="block text-xs font-semibold mb-2"
            style={{ color: 'var(--swf-muted)' }}
          >
            Filter
          </span>
          <div className="grid grid-cols-2 gap-1.5">
            {LIVE_FILTERS.map((item) => {
              const active = liveFilter === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={isBusy}
                  onClick={() => setLiveFilter(item.id)}
                  className="flex items-center justify-center px-2 h-9 rounded-[8px] border text-center cursor-pointer transition-all disabled:opacity-50"
                  style={{
                    background: active
                      ? 'var(--swf-coral)'
                      : 'var(--swf-surface-subtle)',
                    borderColor: active ? 'var(--swf-coral)' : 'transparent',
                    color: active ? 'var(--swf-on-primary)' : 'var(--swf-ink)'
                  }}
                >
                  <span className="text-xs font-semibold truncate">
                    {item.label}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      </aside>

      {/* Center Stage: Dominant Live View + Shutter */}
      <section className="flex flex-col items-center justify-center min-h-0 gap-4">
        <div
          className="relative w-full flex-1 min-h-0 rounded-[14px] overflow-hidden shadow-2xl border"
          style={{
            background: '#141416',
            borderColor: 'var(--swf-border)'
          }}
        >
          {isDslrBridgeMode ? (
            <>
              <canvas
                ref={dslrCanvasRef}
                className="w-full h-full object-cover transition-[filter] duration-200"
                style={{
                  transform: mirror ? 'scaleX(-1)' : 'none',
                  filter: activeFilterObj.cssFilter,
                  display: dslrHasFrame && !usingFallback ? 'block' : 'none'
                }}
              />
              {(!dslrHasFrame || usingFallback) && (
                <div className="w-full h-full flex flex-col items-center justify-center text-white/85 bg-zinc-900 p-8 text-center gap-3">
                  <Camera size={42} className="opacity-60" />
                  <strong className="font-display text-lg max-w-md">
                    {dslrStatusMsg || 'Menghubungkan kamera...'}
                  </strong>
                  {usingFallback && (
                    <button
                      type="button"
                      onClick={() => setDslrRetrySeed((s) => s + 1)}
                      className="h-10 px-5 rounded-[9px] text-xs font-semibold bg-white text-zinc-900 border-0 cursor-pointer"
                    >
                      Coba Hubungkan
                    </button>
                  )}
                </div>
              )}
            </>
          ) : (
            <>
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover transition-[filter] duration-200"
                style={{
                  transform: mirror ? 'scaleX(-1)' : 'none',
                  filter: activeFilterObj.cssFilter,
                  display: usingFallback ? 'none' : 'block'
                }}
              />

              {usingFallback && (
                <div className="w-full h-full flex flex-col items-center justify-center text-white/85 bg-zinc-900 p-8 text-center">
                  <Camera size={42} className="mb-3 opacity-60" />
                  <strong className="font-display text-xl">
                    Kamera tidak terdeteksi
                  </strong>
                </div>
              )}
            </>
          )}

          {captureError && (
            <div className="absolute inset-x-6 bottom-6 z-20 flex items-center justify-between gap-3 px-4 py-3 rounded-[10px] bg-red-600/90 text-white text-xs font-semibold backdrop-blur-md shadow-xl">
              <span>{captureError}</span>
              <button
                type="button"
                onClick={() => setCaptureError(null)}
                className="px-2.5 py-1 rounded-[6px] bg-white/20 text-white border-0 cursor-pointer text-[11px] font-semibold shrink-0"
              >
                Tutup
              </button>
            </div>
          )}

          {/* Viewfinder corner brackets */}
          <span className="pointer-events-none absolute top-5 left-5 w-7 h-7 border-t-[3px] border-l-[3px] border-white/60 rounded-tl-lg" />
          <span className="pointer-events-none absolute top-5 right-5 w-7 h-7 border-t-[3px] border-r-[3px] border-white/60 rounded-tr-lg" />
          <span className="pointer-events-none absolute bottom-5 left-5 w-7 h-7 border-b-[3px] border-l-[3px] border-white/60 rounded-bl-lg" />
          <span className="pointer-events-none absolute bottom-5 right-5 w-7 h-7 border-b-[3px] border-r-[3px] border-white/60 rounded-br-lg" />

          {/* Minimal shot progress indicator */}
          <div className="absolute top-5 left-1/2 -translate-x-1/2">
            <span className="px-4 py-1.5 rounded-[8px] text-sm font-display font-semibold bg-black/55 text-white backdrop-blur-md">
              {isSingleRetake && retakeShotIndex !== null
                ? `Ulang Foto #${retakeShotIndex + 1}`
                : `Foto ${Math.min(captures.length + (phase === 'done' ? 0 : 1), totalShots)} / ${totalShots}`}
            </span>
          </div>

          {/* Giant Countdown with Synced Radial Progress Ring */}
          {countdownValue !== null && (
            <div
              key={`${currentShotIndex}-${countdownValue}`}
              className="absolute inset-0 grid place-items-center pointer-events-none"
            >
              <div className="relative w-[220px] h-[220px] grid place-items-center">
                <svg
                  className="absolute inset-0 w-full h-full -rotate-90 drop-shadow-[0_6px_18px_rgba(0,0,0,0.45)]"
                  viewBox="0 0 200 200"
                  aria-hidden="true"
                >
                  <circle
                    cx="100"
                    cy="100"
                    r="90"
                    fill="rgba(0, 0, 0, 0.24)"
                    stroke="rgba(255, 255, 255, 0.22)"
                    strokeWidth="4"
                  />
                  <circle
                    cx="100"
                    cy="100"
                    r="90"
                    fill="none"
                    stroke="#FFFFFF"
                    strokeWidth="5"
                    strokeLinecap="round"
                    strokeDasharray="565.48"
                    className="animate-countdown-ring"
                  />
                </svg>
                <span
                  className="animate-countdown-pop font-display font-bold text-white drop-shadow-[0_10px_28px_rgba(0,0,0,0.55)]"
                  style={{ fontSize: '124px', lineHeight: 1 }}
                >
                  {countdownValue}
                </span>
              </div>
            </div>
          )}

          {/* Inter-shot Pause */}
          {phase === 'pause' && (
            <div className="absolute inset-x-0 bottom-8 flex justify-center pointer-events-none">
              <div
                className="px-6 py-3 rounded-[10px] font-display text-lg font-semibold shadow-xl"
                style={{
                  background: 'var(--swf-coral)',
                  color: 'var(--swf-on-primary)'
                }}
              >
                Siap foto berikutnya...
              </div>
            </div>
          )}

          {/* Done Overlay */}
          {phase === 'done' && (
            <div className="animate-backdrop-in absolute inset-0 bg-black/45 backdrop-blur-sm grid place-items-center">
              <div className="flex flex-col items-center gap-3 text-white">
                <span
                  className="animate-check-pop w-20 h-20 rounded-full grid place-items-center shadow-xl"
                  style={{ background: 'var(--swf-success)' }}
                >
                  <Check size={42} strokeWidth={3} />
                </span>
                <strong className="font-display text-3xl">Selesai!</strong>
              </div>
            </div>
          )}

          {/* White Flash + Analog Shutter Iris Blink */}
          {flashKey > 0 && (
            <div
              key={flashKey}
              className="pointer-events-none absolute inset-0 z-20"
            >
              <div className="animate-shutter-flash absolute inset-0 bg-white" />
              <div className="animate-shutter-top absolute inset-x-0 top-0 h-[16%] bg-black" />
              <div className="animate-shutter-bottom absolute inset-x-0 bottom-0 h-[16%] bg-black" />
            </div>
          )}
        </div>

        {/* Shutter CTA */}
        <button
          type="button"
          disabled={!cameraReady || isBusy}
          onClick={handleShutterTrigger}
          className="swf-btn-primary inline-flex items-center justify-center gap-3 px-12 h-[72px] text-2xl border-0 shrink-0"
        >
          <Camera size={26} />
          <span>{shutterLabel}</span>
        </button>
      </section>

      {/* Right Panel: Live Frame Preview (photos stick directly into the selected frame slots) */}
      <aside className="swf-card p-4 flex flex-col min-h-0">
        <div className="flex items-center justify-between mb-3 shrink-0">
          <span
            className="text-xs font-semibold truncate pr-2"
            style={{ color: 'var(--swf-muted)' }}
          >
            {frame.name}
          </span>
          <strong className="font-display text-base shrink-0">
            {captures.length}/{totalShots}
          </strong>
        </div>

        <div className="flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden">
          <div
            className="relative rounded-[4px] overflow-hidden shadow-xl select-none shrink-0"
            style={{
              width: `min(100%, calc(68vh * ${frame.canvasWidth} / ${frame.canvasHeight}))`,
              aspectRatio: `${frame.canvasWidth} / ${frame.canvasHeight}`,
              background: '#FAFAF7'
            }}
          >
            {/* Layer 1: Captured photos slotted directly into each frame opening */}
            {frame.slots.map((slot, slotIdx) => {
              const shot = captures[slot.shotIndex]
              const isRetakeTarget =
                isSingleRetake && retakeShotIndex === slot.shotIndex
              const activeTargetShot = isSingleRetake
                ? retakeShotIndex
                : captures.length
              const isNextTarget =
                !shot && slot.shotIndex === activeTargetShot

              return (
                <div
                  key={`live-slot-${slotIdx}`}
                  className="absolute overflow-hidden grid place-items-center transition-colors"
                  style={{
                    left: `${(slot.x / frame.canvasWidth) * 100}%`,
                    top: `${(slot.y / frame.canvasHeight) * 100}%`,
                    width: `${(slot.width / frame.canvasWidth) * 100}%`,
                    height: `${(slot.height / frame.canvasHeight) * 100}%`,
                    background: isNextTarget
                      ? 'rgba(20, 20, 22, 0.14)'
                      : 'rgba(20, 20, 22, 0.06)',
                    opacity: isSingleRetake && !isRetakeTarget ? 0.55 : 1
                  }}
                >
                  {shot ? (
                    <img
                      key={shot.mediaUrl}
                      src={shot.mediaUrl}
                      alt={`Foto ${slot.shotIndex + 1}`}
                      draggable={false}
                      className="animate-slot-drop w-full h-full object-cover block"
                      style={{ filter: activeFilterObj.cssFilter }}
                    />
                  ) : (
                    <span
                      className="font-display text-sm font-bold"
                      style={{
                        color: isNextTarget ? '#141416' : 'rgba(20, 20, 22, 0.42)'
                      }}
                    >
                      #{slot.shotIndex + 1}
                    </span>
                  )}
                </div>
              )
            })}

            {/* Layer 2: Official Frame Overlay PNG on top */}
            <img
              src={frame.overlayUrl}
              alt={frame.name}
              draggable={false}
              className="pointer-events-none absolute inset-0 w-full h-full object-fill block z-10"
            />
          </div>
        </div>
      </aside>
    </main>
  )
}

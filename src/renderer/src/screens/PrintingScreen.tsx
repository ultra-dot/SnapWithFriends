import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Check, Loader2, Printer } from 'lucide-react'
import type {
  BoothSettings,
  CompositeResult,
  FilterId,
  FrameTemplate,
  GuestInfoData,
  PrintJobPaymentInfo
} from '../../../shared/types'
import { QrCodeBox } from '../components/QrCodeBox'
import { SwfLogo } from '../components/SwfLogo'

interface PrintingScreenProps {
  settings: BoothSettings
  sessionId: string
  eventId?: string | null
  eventName?: string | null
  guestInfo?: GuestInfoData | null
  paymentInfo?: PrintJobPaymentInfo | null
  qrUrl: string
  frame: FrameTemplate
  compositeResult: CompositeResult
  liveVideoPath?: string | null
  liveVideoUrl?: string | null
  filter: FilterId
  copies: number
  onDone: () => void
}

export function PrintingScreen({
  settings,
  sessionId,
  eventId,
  eventName,
  guestInfo,
  paymentInfo,
  qrUrl,
  frame,
  compositeResult,
  liveVideoPath,
  liveVideoUrl,
  filter,
  copies,
  onDone
}: PrintingScreenProps) {
  const [qrSvg, setQrSvg] = useState('')
  const [printStatus, setPrintStatus] = useState<'printing' | 'done' | 'error'>(
    'printing'
  )
  const [secondsLeft, setSecondsLeft] = useState(settings.autoResetSeconds)
  const printTriggeredRef = useRef(false)

  useEffect(() => {
    window.swfApi
      .generateQrSvg(qrUrl)
      .then((svg) => setQrSvg(svg))
      .catch(() => {})
  }, [qrUrl])

  useEffect(() => {
    if (printTriggeredRef.current) return
    printTriggeredRef.current = true

    window.swfApi
      .printPhoto({
        sessionId,
        filePath: compositeResult.printPath,
        webStripPath: compositeResult.webPath,
        webRawPaths: compositeResult.webRawPaths,
        liveVideoPath: liveVideoPath ?? null,
        copies,
        frameName: frame.name,
        frameFormat: frame.format,
        mode: settings.mode,
        filter,
        eventId: eventId ?? null,
        eventName: eventName ?? null,
        guestName: guestInfo?.name || null,
        guestEmail: guestInfo?.email || null,
        guestWhatsapp: guestInfo?.whatsapp || null,
        payment: paymentInfo ?? null
      })
      .then((res) => {
        window.setTimeout(() => {
          setPrintStatus(res.success ? 'done' : 'error')
        }, 900)
      })
      .catch(() => {
        setPrintStatus('error')
      })
  }, [
    sessionId,
    eventId,
    eventName,
    compositeResult.printPath,
    compositeResult.webPath,
    compositeResult.webRawPaths,
    liveVideoPath,
    copies,
    frame.name,
    frame.format,
    settings.mode,
    filter
  ])

  useEffect(() => {
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer)
          onDone()
          return 0
        }
        return prev - 1
      })
    }, 1000)

    return () => window.clearInterval(timer)
  }, [onDone])

  const progressPct = Math.max(
    0,
    Math.min(100, (secondsLeft / Math.max(1, settings.autoResetSeconds)) * 100)
  )

  return (
    <main className="kiosk-shell animate-screen-enter grid grid-cols-[0.85fr_1.15fr] grid-rows-[auto_1fr_auto] gap-8 px-12 py-8">
      {/* Header */}
      <header className="col-span-2 flex items-center justify-between">
        <SwfLogo brandName={settings.brandName} compact />
        <strong
          className="font-display text-xl"
          style={{
            color: secondsLeft <= 10 ? 'var(--swf-coral)' : 'var(--swf-muted)'
          }}
        >
          {secondsLeft} dtk
        </strong>
      </header>

      {/* Left: Final Photo sliding out of Printer Slot + Print Status */}
      <section className="flex flex-col items-center justify-center gap-5 min-h-0 h-full overflow-hidden">
        <div className="flex-1 min-h-0 w-full flex flex-col items-center justify-start overflow-hidden pt-1">
          {/* Minimal matte printer paper-slot lip */}
          <div
            className="w-[310px] h-2.5 rounded-full shrink-0 mb-[-4px] z-10 shadow-inner"
            style={{
              background: 'rgba(18, 18, 18, 0.78)',
              boxShadow: 'inset 0 2px 6px rgba(0,0,0,0.65), 0 1px 0 rgba(255,255,255,0.35)'
            }}
            aria-hidden="true"
          />
          <div className="flex-1 min-h-0 w-full flex items-start justify-center overflow-hidden pt-2 pb-3 px-4">
            {liveVideoUrl ? (
              <video
                src={liveVideoUrl}
                poster={compositeResult.webUrl}
                autoPlay
                loop
                muted
                playsInline
                className="animate-printer-eject h-full max-h-full max-w-full w-auto object-contain rounded-[4px] shadow-2xl block"
              />
            ) : (
              <img
                src={compositeResult.webUrl}
                alt="Hasil akhir"
                draggable={false}
                className="animate-printer-eject h-full max-h-full max-w-full w-auto object-contain rounded-[4px] shadow-2xl block"
              />
            )}
          </div>
        </div>

        <div className="swf-card w-full max-w-[360px] px-5 py-4 flex items-center gap-4">
          <span
            key={printStatus}
            className={`w-10 h-10 rounded-[10px] grid place-items-center shrink-0 text-white ${
              printStatus === 'done' ? 'animate-check-pop' : ''
            }`}
            style={{
              background:
                printStatus === 'done'
                  ? 'var(--swf-success)'
                  : printStatus === 'error'
                    ? '#DC2626'
                    : 'var(--swf-purple)'
            }}
          >
            {printStatus === 'printing' ? (
              <Loader2 size={22} className="animate-spin" />
            ) : printStatus === 'done' ? (
              <Check size={22} strokeWidth={3} />
            ) : (
              <Printer size={20} />
            )}
          </span>
          <strong className="font-display text-lg">
            {printStatus === 'printing'
              ? `Sedang mencetak (${copies})...`
              : printStatus === 'done'
                ? 'Cetakan siap diambil'
                : 'Gagal mencetak'}
          </strong>
        </div>
      </section>

      {/* Right: QR Code + Selesai */}
      <section
        className="swf-card animate-stagger-in p-9 flex flex-col items-center justify-center text-center"
        style={{ '--delay': '180ms' } as CSSProperties}
      >
        <h1
          className="font-display font-semibold m-0 mb-7 leading-tight tracking-[-0.03em]"
          style={{ fontSize: 'clamp(32px, 3.4vw, 46px)' }}
        >
          Scan untuk ambil softcopy
        </h1>

        <QrCodeBox
          svg={qrSvg}
          size={268}
          badgeText="SWF"
          label={`QR Softcopy ${qrUrl}`}
        />

        <p
          className="mt-5 mb-0 text-sm font-mono font-medium"
          style={{ color: 'var(--swf-muted)' }}
        >
          {qrUrl.replace(/^https?:\/\//, '')}
        </p>

        <button
          type="button"
          onClick={onDone}
          className="swf-btn-primary mt-8 w-full max-w-[340px] h-[72px] text-2xl border-0"
        >
          Selesai
        </button>
      </section>

      {/* Bottom Auto-reset Bar */}
      <div
        className="col-span-2 h-1.5 rounded-[4px] overflow-hidden"
        style={{ background: 'var(--swf-surface-subtle)' }}
        aria-hidden="true"
      >
        <div
          className="h-full rounded-[4px] transition-all duration-1000 ease-linear"
          style={{
            width: `${progressPct}%`,
            background: 'var(--swf-coral)'
          }}
        />
      </div>
    </main>
  )
}

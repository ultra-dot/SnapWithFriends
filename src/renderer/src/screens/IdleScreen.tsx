import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Camera } from 'lucide-react'
import type { BoothSettings, FrameTemplate } from '../../../shared/types'
import { SwfLogo } from '../components/SwfLogo'
import stripOne from '../assets/showcase/strip-1.webp'
import stripTwo from '../assets/showcase/strip-2.webp'
import stripThree from '../assets/showcase/strip-3.webp'

const SHOWCASE_PAIRS: Array<[string, string]> = [
  [stripOne, stripTwo],
  [stripThree, stripTwo],
  [stripThree, stripOne],
  [stripTwo, stripOne]
]

interface IdleScreenProps {
  settings: BoothSettings
  frames: FrameTemplate[]
  eventTitle?: string | null
  onStart: () => void
  onOpenOperatorPin: () => void
}

function CrossfadeStrip({
  src,
  alt,
  floatClass
}: {
  src: string
  alt: string
  floatClass: string
}) {
  const [layers, setLayers] = useState<{ current: string; previous: string | null }>({
    current: src,
    previous: null
  })
  const [fadingIn, setFadingIn] = useState(false)

  useEffect(() => {
    if (src === layers.current) return
    setLayers((prev) => ({ current: src, previous: prev.current }))
    setFadingIn(false)
    const raf = window.requestAnimationFrame(() => {
      setFadingIn(true)
    })
    const clearPrev = window.setTimeout(() => {
      setLayers((prev) => ({ current: prev.current, previous: null }))
    }, 1050)

    return () => {
      window.cancelAnimationFrame(raf)
      window.clearTimeout(clearPrev)
    }
  }, [src, layers.current])

  return (
    <div
      className={`relative rounded-[4px] overflow-hidden ${floatClass}`}
      style={{
        height: 'min(66vh, 540px)',
        aspectRatio: '2 / 3',
        boxShadow: '0 28px 64px rgba(0, 0, 0, 0.28)'
      }}
    >
      {layers.previous && (
        <img
          src={layers.previous}
          alt={alt}
          draggable={false}
          className="absolute inset-0 w-full h-full object-cover block"
        />
      )}
      <img
        src={layers.current}
        alt={alt}
        draggable={false}
        className="relative w-full h-full object-cover block transition-opacity duration-1000 ease-in-out"
        style={{ opacity: layers.previous ? (fadingIn ? 1 : 0) : 1 }}
      />
    </div>
  )
}

export function IdleScreen({
  settings,
  eventTitle,
  onStart,
  onOpenOperatorPin
}: IdleScreenProps) {
  const tapCountRef = useRef(0)
  const tapTimerRef = useRef<number | null>(null)
  const [pairIdx, setPairIdx] = useState(0)

  // Gently rotate photostrip showcase every 8 seconds
  useEffect(() => {
    const timer = window.setInterval(() => {
      setPairIdx((idx) => (idx + 1) % SHOWCASE_PAIRS.length)
    }, 8000)
    return () => window.clearInterval(timer)
  }, [])

  // Hidden operator trigger: 5 consecutive taps on the logo
  function handleSecretLogoTap() {
    tapCountRef.current += 1
    if (tapTimerRef.current) {
      window.clearTimeout(tapTimerRef.current)
    }

    tapTimerRef.current = window.setTimeout(() => {
      tapCountRef.current = 0
    }, 1800)

    if (tapCountRef.current >= 5) {
      tapCountRef.current = 0
      if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current)
      onOpenOperatorPin()
    }
  }

  const [leftSrc, rightSrc] = SHOWCASE_PAIRS[pairIdx]
  const customTheme = settings.customTheme
  const headline = customTheme.idleHeadline.trim() || 'Yuk, foto!'
  const ctaText = customTheme.idleCtaText.trim() || 'Mulai Foto'
  const showShowcase = customTheme.showIdleShowcase

  const heroBlock = (
    <div className="flex flex-col items-center justify-center text-center px-6">
      <h1
        className="animate-stagger-in font-display font-bold m-0 mb-8 leading-[0.98] tracking-[-0.04em]"
        style={{
          fontSize: showShowcase
            ? 'clamp(52px, 5.6vw, 84px)'
            : 'clamp(60px, 6.8vw, 102px)',
          '--delay': '120ms'
        } as CSSProperties}
      >
        {headline}
      </h1>

      <button
        type="button"
        onClick={onStart}
        className="animate-stagger-in swf-btn-primary swf-btn-sheen inline-flex items-center justify-center gap-4 px-10 h-[78px] text-[24px] border-0"
        style={{ '--delay': '200ms' } as CSSProperties}
      >
        <Camera size={26} strokeWidth={2.2} />
        <span>{ctaText}</span>
      </button>
    </div>
  )

  return (
    <main className="kiosk-shell animate-screen-enter grid grid-rows-[auto_1fr] px-12 py-8">
      {/* Top-centered Logo (5x tap hidden operator trigger) */}
      <header
        className="animate-stagger-in flex flex-col items-center justify-center gap-1.5"
        style={{ '--delay': '0ms' } as CSSProperties}
      >
        <SwfLogo
          brandName={settings.brandName}
          onClick={handleSecretLogoTap}
          ariaLabel={settings.brandName}
        />
        {eventTitle && (
          <p
            className="text-sm font-medium tracking-wide m-0"
            style={{ color: 'var(--swf-muted)' }}
          >
            {eventTitle}
          </p>
        )}
      </header>

      {showShowcase ? (
        /* 3-column editorial stage */
        <section className="grid grid-cols-[1fr_auto_1fr] items-center gap-10 min-h-0">
          {/* Left Real Finished Photostrip */}
          <div
            className="animate-stagger-in flex items-center justify-end pr-2 min-h-0 h-full"
            style={{ '--delay': '80ms' } as CSSProperties}
          >
            <CrossfadeStrip
              src={leftSrc}
              alt="Hasil photostrip Snap With Friends"
              floatClass="animate-strip-float"
            />
          </div>

          {/* Center Hero */}
          {heroBlock}

          {/* Right Real Finished Photostrip */}
          <div
            className="animate-stagger-in flex items-center justify-start pl-2 min-h-0 h-full"
            style={{ '--delay': '140ms' } as CSSProperties}
          >
            <CrossfadeStrip
              src={rightSrc}
              alt="Hasil photostrip Snap With Friends"
              floatClass="animate-strip-float-alt"
            />
          </div>
        </section>
      ) : (
        /* Full-bleed centered hero (ideal for custom event photo / looping video) */
        <section className="flex items-center justify-center min-h-0">
          {heroBlock}
        </section>
      )}
    </main>
  )
}

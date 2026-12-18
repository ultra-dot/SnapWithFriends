import { useMemo, useState, type CSSProperties } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight
} from 'lucide-react'
import type { BoothSettings, FrameTemplate } from '../../../shared/types'
import { SwfLogo } from '../components/SwfLogo'

interface FrameSelectionScreenProps {
  settings: BoothSettings
  frames: FrameTemplate[]
  selectedFrameId: string | null
  copies: number
  onBack: () => void
  onSelectFrame: (frame: FrameTemplate) => void
}

const PAGE_SIZE = 6

export function FrameSelectionScreen({
  settings,
  frames,
  selectedFrameId,
  onBack,
  onSelectFrame
}: FrameSelectionScreenProps) {
  const activeFrames = useMemo(
    () => frames.filter((f) => f.enabled),
    [frames]
  )

  const [selectedId, setSelectedId] = useState<string>(
    selectedFrameId && activeFrames.some((f) => f.id === selectedFrameId)
      ? selectedFrameId
      : activeFrames[0]?.id ?? ''
  )
  const [page, setPage] = useState(0)

  const totalPages = Math.max(1, Math.ceil(activeFrames.length / PAGE_SIZE))
  const pageFrames = activeFrames.slice(
    page * PAGE_SIZE,
    page * PAGE_SIZE + PAGE_SIZE
  )

  const selectedFrame =
    activeFrames.find((f) => f.id === selectedId) ?? activeFrames[0] ?? null

  return (
    <main className="kiosk-shell animate-screen-enter grid grid-rows-[auto_1fr_auto] px-11 py-6 gap-5">
      {/* Header */}
      <header className="grid grid-cols-3 items-center">
        <button
          type="button"
          onClick={onBack}
          className="justify-self-start inline-flex items-center gap-2.5 h-13 px-5 rounded-[10px] font-semibold text-sm border cursor-pointer"
          style={{
            background: 'var(--swf-surface)',
            borderColor: 'var(--swf-border)',
            color: 'var(--swf-ink)'
          }}
        >
          <ArrowLeft size={18} />
          Kembali
        </button>

        <div className="justify-self-center">
          <SwfLogo brandName={settings.brandName} compact />
        </div>

        <div />
      </header>

      {/* Main Content — frameless template showcase, strictly bounded inside viewport */}
      <section className="flex flex-col min-h-0">
        <div className="flex items-end justify-between mb-5 shrink-0">
          <h1
            className="font-display font-semibold m-0 leading-none tracking-[-0.03em]"
            style={{ fontSize: 'clamp(28px, 3vw, 42px)' }}
          >
            Pilih frame
          </h1>

          {totalPages > 1 && (
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                className="w-12 h-12 rounded-[10px] grid place-items-center border cursor-pointer disabled:opacity-35"
                style={{
                  background: 'var(--swf-surface)',
                  borderColor: 'var(--swf-border)',
                  color: 'var(--swf-ink)'
                }}
                aria-label="Halaman sebelumnya"
              >
                <ChevronLeft size={22} />
              </button>
              <span
                className="text-sm font-semibold px-2"
                style={{ color: 'var(--swf-muted)' }}
              >
                {page + 1} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages - 1}
                onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                className="w-12 h-12 rounded-[10px] grid place-items-center border cursor-pointer disabled:opacity-35"
                style={{
                  background: 'var(--swf-surface)',
                  borderColor: 'var(--swf-border)',
                  color: 'var(--swf-ink)'
                }}
                aria-label="Halaman selanjutnya"
              >
                <ChevronRight size={22} />
              </button>
            </div>
          )}
        </div>

        <div
          className={`flex-1 min-h-0 grid gap-7 items-center justify-items-center ${
            pageFrames.length <= 4 ? 'grid-cols-4' : 'grid-cols-3'
          }`}
          role="radiogroup"
          aria-label="Daftar template frame"
        >
          {pageFrames.map((frame, index) => {
            const isSelected = selectedFrame?.id === frame.id

            return (
              <button
                key={frame.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => setSelectedId(frame.id)}
                className="animate-stagger-in group flex flex-col items-center h-full max-h-full min-h-0 w-full bg-transparent border-0 p-0 cursor-pointer"
                style={{ '--delay': `${index * 60}ms` } as CSSProperties}
              >
                {/* Direct frameless template image — mathematically locked to 2:3 inside both column width & 52vh */}
                <div
                  className="flex-1 min-h-0 w-full flex items-center justify-center p-2 transition-transform duration-200 ease-out group-hover:-translate-y-1"
                  style={{
                    transform: isSelected ? 'translateY(-6px)' : undefined
                  }}
                >
                  <div
                    className="relative rounded-[4px] transition-all duration-150"
                    style={{
                      width: 'min(100%, calc(52vh * 2 / 3))',
                      aspectRatio: '2 / 3',
                      outline: isSelected
                        ? '3px solid var(--swf-coral)'
                        : '0px solid transparent',
                      outlineOffset: isSelected ? '4px' : '0px',
                      boxShadow: isSelected
                        ? '0 22px 46px rgba(0, 0, 0, 0.3)'
                        : '0 14px 32px rgba(0, 0, 0, 0.16)'
                    }}
                  >
                    <img
                      src={frame.previewUrl}
                      alt={frame.name}
                      draggable={false}
                      className="w-full h-full object-cover rounded-[4px] block"
                    />

                    {isSelected && (
                      <span
                        className="animate-check-pop absolute -top-3 -right-3 w-8 h-8 rounded-[8px] grid place-items-center shadow-lg border-2 border-white z-10"
                        style={{
                          background: 'var(--swf-coral)',
                          color: 'var(--swf-on-primary)'
                        }}
                      >
                        <Check size={17} strokeWidth={3} />
                      </span>
                    )}
                  </div>
                </div>

                {/* Clean caption neatly below template (price shown ONLY when frame.price > 0) */}
                <div className="mt-3.5 shrink-0 flex flex-col items-center gap-0.5">
                  <div className="flex items-baseline gap-2.5">
                    <strong
                      className="font-display text-lg leading-tight"
                      style={{
                        color: isSelected ? 'var(--swf-coral)' : 'var(--swf-ink)'
                      }}
                    >
                      {frame.name}
                    </strong>
                    <span
                      className="text-xs font-medium"
                      style={{ color: 'var(--swf-muted)' }}
                    >
                      {frame.shotCount} Foto
                    </span>
                  </div>
                  {typeof frame.price === 'number' && frame.price > 0 && (
                    <span
                      className="font-display text-sm font-semibold tracking-tight"
                      style={{
                        color: isSelected ? 'var(--swf-coral)' : 'var(--swf-ink)'
                      }}
                    >
                      Rp{frame.price.toLocaleString('id-ID')}
                    </span>
                  )}
                </div>
              </button>
            )
          })}
        </div>
      </section>

      {/* Bottom Action Bar */}
      <footer className="flex items-center justify-end shrink-0 pt-1">
        <button
          type="button"
          disabled={!selectedFrame}
          onClick={() => selectedFrame && onSelectFrame(selectedFrame)}
          className="swf-btn-primary inline-flex items-center gap-3 px-10 text-xl border-0"
        >
          <span>Lanjut</span>
          <ArrowRight size={22} />
        </button>
      </footer>
    </main>
  )
}

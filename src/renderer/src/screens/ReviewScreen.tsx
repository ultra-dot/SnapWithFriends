import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  Check,
  Loader2,
  Minus,
  Move,
  Plus,
  Printer,
  RotateCcw,
  X,
  ZoomIn
} from 'lucide-react'
import type {
  BoothSettings,
  CompositeResult,
  FilterId,
  FrameTemplate,
  ReviewAddOnInfo,
  SavedCapture,
  SlotEditConfig
} from '../../../shared/types'
import { QrisImage } from '../components/QrisImage'
import { SwfLogo } from '../components/SwfLogo'
import { renderLivePhotoVideo } from '../utils/livePhotoRenderer'
import { LIVE_FILTERS } from './CaptureScreen'

interface ReviewScreenProps {
  settings: BoothSettings
  sessionId: string
  eventId?: string | null
  frame: FrameTemplate
  captures: SavedCapture[]
  liveClips: Array<HTMLCanvasElement[] | null>
  initialFilter?: FilterId
  initialSlotEdits?: SlotEditConfig[] | null
  copies: number
  onChangeCopies: (nextCopies: number) => void
  retakesUsed: number
  onRetakeShot: (
    photoIndex: number,
    currentEdits: SlotEditConfig[],
    currentFilter: FilterId
  ) => void
  onConfirmPrint: (
    result: CompositeResult,
    filter: FilterId,
    slotEdits: SlotEditConfig[],
    liveVideo?: { filePath: string; mediaUrl: string } | null,
    addOn?: ReviewAddOnInfo | null
  ) => void
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v))
}

function defaultEditsForFrame(
  frame: FrameTemplate,
  captureCount: number
): SlotEditConfig[] {
  return frame.slots.map((slot) => ({
    photoIndex: Math.min(Math.max(0, captureCount - 1), slot.shotIndex),
    panX: 0,
    panY: 0,
    zoom: 1
  }))
}

export function ReviewScreen({
  settings,
  sessionId,
  eventId,
  frame,
  captures,
  liveClips,
  initialFilter = 'original',
  initialSlotEdits,
  copies,
  onChangeCopies,
  retakesUsed,
  onRetakeShot,
  onConfirmPrint
}: ReviewScreenProps) {
  const frameBoxRef = useRef<HTMLDivElement | null>(null)

  const [filter, setFilter] = useState<FilterId>(initialFilter)
  const [slotEdits, setSlotEdits] = useState<SlotEditConfig[]>(() =>
    initialSlotEdits && initialSlotEdits.length === frame.slots.length
      ? initialSlotEdits
      : defaultEditsForFrame(frame, captures.length)
  )
  const [selectedSlotIdx, setSelectedSlotIdx] = useState(0)
  const [photoDims, setPhotoDims] = useState<
    Record<number, { width: number; height: number }>
  >({})
  const [finalizing, setFinalizing] = useState(false)
  const [error, setError] = useState('')
  const [printModalOpen, setPrintModalOpen] = useState(false)
  const [pendingCopies, setPendingCopies] = useState(copies)
  const baseCopiesRef = useRef(copies)

  const dragRef = useRef<{
    slotIdx: number
    startX: number
    startY: number
    originPanX: number
    originPanY: number
    maxOffsetPxX: number
    maxOffsetPxY: number
  } | null>(null)

  const isDuplicatedStrip = frame.slots.length > frame.shotCount
  const activeFilterObj =
    LIVE_FILTERS.find((f) => f.id === filter) ?? LIVE_FILTERS[0]

  const retakesLeft = Math.max(0, settings.maxRetakes - retakesUsed)
  const canRetake = retakesLeft > 0 && !finalizing

  const activeSlotEdit = slotEdits[selectedSlotIdx] ?? {
    photoIndex: 0,
    panX: 0,
    panY: 0,
    zoom: 1
  }

  // Helper: indices of slots that should stay synced (twin strip slots for duplicated 2x6 strips)
  const getSyncedSlotIndices = useMemo(() => {
    return (slotIdx: number): number[] => {
      if (!isDuplicatedStrip) return [slotIdx]
      const groupId = frame.slots[slotIdx]?.shotIndex
      const matches: number[] = []
      frame.slots.forEach((s, i) => {
        if (s.shotIndex === groupId) matches.push(i)
      })
      return matches.length > 0 ? matches : [slotIdx]
    }
  }, [frame.slots, isDuplicatedStrip])

  const updateSelectedSlot = (
    slotIdx: number,
    updater: (prev: SlotEditConfig) => SlotEditConfig
  ) => {
    const targets = new Set(getSyncedSlotIndices(slotIdx))
    setSlotEdits((prev) =>
      prev.map((item, i) => (targets.has(i) ? updater(item) : item))
    )
  }

  function handleSelectPhotoFromSidebar(photoIndex: number) {
    if (finalizing) return
    updateSelectedSlot(selectedSlotIdx, () => ({
      photoIndex,
      panX: 0,
      panY: 0,
      zoom: 1
    }))
  }

  function startSlotDrag(
    e: React.PointerEvent,
    slotIdx: number,
    wRatio: number,
    hRatio: number
  ) {
    if (finalizing) return
    e.preventDefault()
    e.stopPropagation()
    setSelectedSlotIdx(slotIdx)

    const frameRect = frameBoxRef.current?.getBoundingClientRect()
    const slot = frame.slots[slotIdx]
    if (!frameRect || !slot) return

    const renderedSlotW = (slot.width / frame.canvasWidth) * frameRect.width
    const renderedSlotH = (slot.height / frame.canvasHeight) * frameRect.height

    // Total half-travel in screen pixels corresponds to pan in [-1, 1]
    const maxOffsetPxX = Math.max(0, ((wRatio - 1) * renderedSlotW) / 2)
    const maxOffsetPxY = Math.max(0, ((hRatio - 1) * renderedSlotH) / 2)

    const edit = slotEdits[slotIdx]
    if (!edit) return

    dragRef.current = {
      slotIdx,
      startX: e.clientX,
      startY: e.clientY,
      originPanX: edit.panX,
      originPanY: edit.panY,
      maxOffsetPxX,
      maxOffsetPxY
    }
  }

  useEffect(() => {
    function onPointerMove(e: PointerEvent) {
      const drag = dragRef.current
      if (!drag) return

      const dx = e.clientX - drag.startX
      const dy = e.clientY - drag.startY

      const nextPanX =
        drag.maxOffsetPxX > 0.5
          ? clamp(drag.originPanX + dx / drag.maxOffsetPxX, -1, 1)
          : drag.originPanX
      const nextPanY =
        drag.maxOffsetPxY > 0.5
          ? clamp(drag.originPanY + dy / drag.maxOffsetPxY, -1, 1)
          : drag.originPanY

      const targets = new Set(getSyncedSlotIndices(drag.slotIdx))
      setSlotEdits((prev) =>
        prev.map((item, i) =>
          targets.has(i) ? { ...item, panX: nextPanX, panY: nextPanY } : item
        )
      )
    }

    function onPointerUp() {
      dragRef.current = null
    }

    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
    }
  }, [getSyncedSlotIndices])

  function openPrintModal() {
    if (finalizing) return
    setPendingCopies(copies)
    setPrintModalOpen(true)
  }

  const isSelfService =
    settings.mode === 'self-service' ||
    (typeof frame.price === 'number' && frame.price > 0)
  const baseCopies = Math.max(1, baseCopiesRef.current)
  const minAllowedCopies = isSelfService ? baseCopies : 1
  const maxAddOn = Math.max(0, settings.maxAddOnCopies ?? 10)
  const maxAllowedCopies = isSelfService
    ? baseCopies + maxAddOn
    : Math.max(1, settings.maxEventCopies ?? 4)
  const extraCopiesCount = isSelfService
    ? Math.max(0, pendingCopies - baseCopies)
    : 0
  const addOnAmount = extraCopiesCount * settings.extraCopyPrice

  async function handleConfirmFinalPrint() {
    if (finalizing) return
    setPrintModalOpen(false)
    onChangeCopies(pendingCopies)
    setFinalizing(true)
    setError('')
    try {
      const [fullResult, savedLiveVideo] = await Promise.all([
        window.swfApi.compositeSession({
          sessionId,
          frameId: frame.id,
          photoPaths: captures.map((c) => c.filePath),
          filter,
          previewOnly: false,
          eventId: eventId ?? null,
          slotEdits
        }),
        renderLivePhotoVideo({
          frame,
          slotEdits,
          liveClips,
          stillMediaUrls: captures.map((c) => c.mediaUrl),
          cssFilter: activeFilterObj.cssFilter,
          aspect: settings.livePhotoAspect ?? '9:16'
        })
          .then((rendered) =>
            window.swfApi.saveLiveVideo({
              sessionId,
              bytes: rendered.bytes,
              ext: rendered.ext,
              eventId: eventId ?? null
            })
          )
          .catch(() => null)
      ])
      onConfirmPrint(
        fullResult,
        filter,
        slotEdits,
        savedLiveVideo,
        extraCopiesCount > 0 && addOnAmount > 0
          ? {
              extraCopiesCount,
              extraCopyPrice: settings.extraCopyPrice,
              addOnAmount
            }
          : null
      )
    } catch (err) {
      setError(`Gagal memproses file cetak: ${(err as Error).message}`)
      setFinalizing(false)
    }
  }

  return (
    <>
      <main className="kiosk-shell animate-screen-enter grid grid-cols-[224px_1fr_310px] grid-rows-[auto_1fr] gap-5 px-7 py-5">
      {/* Header */}
      <header className="col-span-3 flex items-center justify-center">
        <SwfLogo brandName={settings.brandName} compact />
      </header>

      {/* Left Panel: Captured Shots — Tap to assign into selected frame slot */}
      <aside className="swf-card p-4 flex flex-col min-h-0">
        <div className="flex items-center justify-between mb-1">
          <span
            className="text-xs font-semibold"
            style={{ color: 'var(--swf-muted)' }}
          >
            Pilih foto untuk kotak
          </span>
          <strong className="font-display text-sm">{captures.length}</strong>
        </div>
        <p
          className="text-[11px] m-0 mb-3"
          style={{ color: 'var(--swf-muted)' }}
        >
          Tap foto untuk taruh di kotak aktif
        </p>

        <div
          className={`flex-1 min-h-0 gap-2.5 ${
            captures.length > 4
              ? 'grid grid-cols-2 grid-rows-3'
              : 'flex flex-col'
          }`}
        >
          {captures.map((shot, idx) => {
            const isAssignedToSelected = activeSlotEdit.photoIndex === idx
            return (
              <button
                key={`${idx}-${shot.mediaUrl}`}
                type="button"
                disabled={finalizing}
                onClick={() => handleSelectPhotoFromSidebar(idx)}
                className="relative flex-1 min-h-0 rounded-[8px] overflow-hidden border-2 p-0 cursor-pointer transition-all"
                style={{
                  borderColor: isAssignedToSelected
                    ? 'var(--swf-coral)'
                    : 'var(--swf-border)',
                  transform: isAssignedToSelected ? 'scale(0.98)' : 'none'
                }}
              >
                <img
                  src={shot.mediaUrl}
                  alt={`Foto ${idx + 1}`}
                  draggable={false}
                  onLoad={(e) => {
                    const img = e.currentTarget
                    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                      setPhotoDims((prev) => {
                        const curr = prev[idx]
                        if (
                          curr &&
                          curr.width === img.naturalWidth &&
                          curr.height === img.naturalHeight
                        ) {
                          return prev
                        }
                        return {
                          ...prev,
                          [idx]: {
                            width: img.naturalWidth,
                            height: img.naturalHeight
                          }
                        }
                      })
                    }
                  }}
                  className="w-full h-full object-cover block"
                  style={{ filter: activeFilterObj.cssFilter }}
                />

                <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-[5px] bg-black/65 text-white text-[11px] font-bold">
                  #{idx + 1}
                </span>

                {isAssignedToSelected && (
                  <span
                    className="animate-check-pop absolute top-1.5 right-1.5 w-6 h-6 rounded-[6px] grid place-items-center shadow"
                    style={{
                      background: 'var(--swf-coral)',
                      color: 'var(--swf-on-primary)'
                    }}
                  >
                    <Check size={13} strokeWidth={3} />
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </aside>

      {/* Center Workspace: 60fps Interactive WYSIWYG Frame Canvas + Compact Slot Bar */}
      <section className="flex flex-col items-center justify-center min-h-0 h-full gap-3 overflow-hidden">
        <div className="flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden py-1">
          <div
            ref={frameBoxRef}
            className="relative h-full max-h-full aspect-[2/3] rounded-[4px] overflow-hidden shadow-2xl select-none"
            style={{ background: '#FAFAF7' }}
          >
            {/* Layer 1: Live Interactive Photo Slots (exact same math as Sharp compositor) */}
            {frame.slots.map((slot, slotIdx) => {
              const edit = slotEdits[slotIdx] ?? {
                photoIndex: slot.shotIndex,
                panX: 0,
                panY: 0,
                zoom: 1
              }
              const photo = captures[edit.photoIndex] ?? captures[0]
              const dims = photoDims[edit.photoIndex] ?? {
                width: 1600,
                height: 1200
              }

              const coverScale = Math.max(
                slot.width / dims.width,
                slot.height / dims.height
              )
              const wRatio = (dims.width * coverScale * edit.zoom) / slot.width
              const hRatio = (dims.height * coverScale * edit.zoom) / slot.height
              const leftFrac = -((wRatio - 1) * (1 - edit.panX)) / 2
              const topFrac = -((hRatio - 1) * (1 - edit.panY)) / 2

              return (
                <div
                  key={`photo-${slotIdx}`}
                  className="absolute overflow-hidden"
                  style={{
                    left: `${(slot.x / frame.canvasWidth) * 100}%`,
                    top: `${(slot.y / frame.canvasHeight) * 100}%`,
                    width: `${(slot.width / frame.canvasWidth) * 100}%`,
                    height: `${(slot.height / frame.canvasHeight) * 100}%`
                  }}
                >
                  {photo && (
                    <img
                      src={photo.mediaUrl}
                      alt={`Slot ${slotIdx + 1}`}
                      draggable={false}
                      className="pointer-events-none block transition-[filter] duration-200"
                      style={{
                        position: 'absolute',
                        width: `${wRatio * 100}%`,
                        height: `${hRatio * 100}%`,
                        left: `${leftFrac * 100}%`,
                        top: `${topFrac * 100}%`,
                        maxWidth: 'none',
                        maxHeight: 'none',
                        filter: activeFilterObj.cssFilter
                      }}
                    />
                  )}
                </div>
              )
            })}

            {/* Layer 2: Official 300 DPI Frame Overlay PNG on top */}
            <img
              src={frame.overlayUrl}
              alt={frame.name}
              draggable={false}
              className="pointer-events-none absolute inset-0 w-full h-full object-fill block z-10"
            />

            {/* Layer 3: Invisible Interactive Drag Hitboxes + Subtle Selection Outline */}
            {frame.slots.map((slot, slotIdx) => {
              const edit = slotEdits[slotIdx] ?? {
                photoIndex: slot.shotIndex,
                panX: 0,
                panY: 0,
                zoom: 1
              }
              const dims = photoDims[edit.photoIndex] ?? {
                width: 1600,
                height: 1200
              }
              const coverScale = Math.max(
                slot.width / dims.width,
                slot.height / dims.height
              )
              const wRatio = (dims.width * coverScale * edit.zoom) / slot.width
              const hRatio = (dims.height * coverScale * edit.zoom) / slot.height

              const isSyncedSelected =
                getSyncedSlotIndices(selectedSlotIdx).includes(slotIdx)

              return (
                <div
                  key={`hit-${slotIdx}`}
                  onPointerDown={(e) => startSlotDrag(e, slotIdx, wRatio, hRatio)}
                  className="absolute z-20 cursor-grab active:cursor-grabbing touch-none transition-shadow"
                  style={{
                    left: `${(slot.x / frame.canvasWidth) * 100}%`,
                    top: `${(slot.y / frame.canvasHeight) * 100}%`,
                    width: `${(slot.width / frame.canvasWidth) * 100}%`,
                    height: `${(slot.height / frame.canvasHeight) * 100}%`,
                    boxShadow: isSyncedSelected
                      ? 'inset 0 0 0 2.5px #FFFFFF, inset 0 0 0 4.5px rgba(18, 18, 18, 0.78)'
                      : 'none'
                  }}
                >
                  {slotIdx === selectedSlotIdx && (
                    <span className="pointer-events-none absolute top-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] bg-black/70 text-white text-[10px] font-semibold backdrop-blur-sm">
                      <Move size={10} />
                      Geser
                    </span>
                  )}
                </div>
              )
            })}

            {/* Finalizing Render Overlay */}
            {finalizing && (
              <div className="animate-backdrop-in absolute inset-0 z-30 bg-black/45 backdrop-blur-xs grid place-items-center">
                <div className="inline-flex items-center gap-2.5 px-5 py-3 rounded-[10px] bg-black/80 text-white text-sm font-semibold">
                  <Loader2 size={18} className="animate-spin" />
                  Menyiapkan Live Photo &amp; cetakan...
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Compact Slot Controls Bar (Zoom, Reset, Selective Single-Shot Retake) */}
        <div className="swf-card shrink-0 px-4 py-2.5 flex items-center gap-4">
          <span className="text-xs font-semibold shrink-0">
            Foto #{activeSlotEdit.photoIndex + 1}
          </span>

          <div className="flex items-center gap-2">
            <ZoomIn size={15} style={{ color: 'var(--swf-muted)' }} />
            <input
              type="range"
              min={1}
              max={1.8}
              step={0.02}
              value={activeSlotEdit.zoom}
              disabled={finalizing}
              onChange={(e) => {
                const nextZoom = Number(e.target.value)
                updateSelectedSlot(selectedSlotIdx, (prev) => ({
                  ...prev,
                  zoom: nextZoom
                }))
              }}
              className="w-28 accent-black cursor-pointer"
              aria-label="Zoom foto"
            />
            <span
              className="text-xs font-mono w-9 text-right"
              style={{ color: 'var(--swf-muted)' }}
            >
              {activeSlotEdit.zoom.toFixed(1)}×
            </span>
          </div>

          <button
            type="button"
            disabled={
              finalizing ||
              (activeSlotEdit.panX === 0 &&
                activeSlotEdit.panY === 0 &&
                activeSlotEdit.zoom === 1)
            }
            onClick={() =>
              updateSelectedSlot(selectedSlotIdx, (prev) => ({
                ...prev,
                panX: 0,
                panY: 0,
                zoom: 1
              }))
            }
            className="h-8 px-3 rounded-[7px] text-xs font-semibold border cursor-pointer disabled:opacity-35"
            style={{
              background: 'transparent',
              borderColor: 'var(--swf-border)',
              color: 'var(--swf-ink)'
            }}
          >
            Reset
          </button>

          <div
            className="w-px h-5"
            style={{ background: 'var(--swf-border)' }}
          />

          <button
            type="button"
            disabled={!canRetake}
            onClick={() =>
              onRetakeShot(activeSlotEdit.photoIndex, slotEdits, filter)
            }
            className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[7px] text-xs font-semibold border-0 cursor-pointer disabled:opacity-35"
            style={{
              background: canRetake
                ? 'var(--swf-coral)'
                : 'var(--swf-surface-subtle)',
              color: canRetake ? 'var(--swf-on-primary)' : 'var(--swf-muted)'
            }}
          >
            <RotateCcw size={13} />
            {canRetake
              ? `Retake #${activeSlotEdit.photoIndex + 1}`
              : 'Retake habis'}
          </button>
        </div>

        {error && (
          <p className="text-xs font-semibold m-0" style={{ color: '#DC2626' }}>
            {error}
          </p>
        )}
      </section>

      {/* Right Panel: Live Guest-Photo Filter Thumbnails (2x4, zero scroll) + Primary Print CTA */}
      <aside className="swf-card p-4 flex flex-col gap-3.5 min-h-0">
        <strong className="font-display text-lg shrink-0">Filter</strong>

        <div className="flex-1 min-h-0 grid grid-cols-2 grid-rows-4 gap-2.5">
          {LIVE_FILTERS.map((item) => {
            const active = filter === item.id
            const samplePhoto =
              captures[activeSlotEdit.photoIndex] ?? captures[0]
            return (
              <button
                key={item.id}
                type="button"
                disabled={finalizing}
                onClick={() => setFilter(item.id)}
                className="group relative flex flex-col min-h-0 overflow-hidden rounded-[9px] border-2 text-left p-0 cursor-pointer transition-all"
                style={{
                  background: 'var(--swf-surface)',
                  borderColor: active
                    ? 'var(--swf-coral)'
                    : 'var(--swf-border)',
                  color: 'var(--swf-ink)',
                  boxShadow: active
                    ? '0 8px 20px rgba(0, 0, 0, 0.16)'
                    : 'none'
                }}
              >
                <div
                  className="relative flex-1 min-h-0 w-full overflow-hidden"
                  style={{ background: 'var(--swf-surface-subtle)' }}
                >
                  {samplePhoto && (
                    <img
                      src={samplePhoto.mediaUrl}
                      alt={item.label}
                      draggable={false}
                      className="w-full h-full object-cover block transition-transform duration-200 group-hover:scale-105"
                      style={{ filter: item.cssFilter }}
                    />
                  )}
                  {active && (
                    <span
                      className="animate-check-pop absolute top-1 right-1 w-5 h-5 rounded-[5px] grid place-items-center shadow"
                      style={{
                        background: 'var(--swf-coral)',
                        color: 'var(--swf-on-primary)'
                      }}
                    >
                      <Check size={12} strokeWidth={3} />
                    </span>
                  )}
                </div>
                <div className="px-2 py-1.5 shrink-0 flex items-center justify-between">
                  <strong className="font-display text-[11px] font-semibold leading-tight truncate">
                    {item.label}
                  </strong>
                </div>
              </button>
            )
          })}
        </div>

        <div
          className="pt-3 border-t shrink-0"
          style={{ borderColor: 'var(--swf-border)' }}
        >
          <button
            type="button"
            disabled={finalizing}
            onClick={openPrintModal}
            className="swf-btn-primary w-full inline-flex items-center justify-center gap-2.5 h-[68px] text-xl border-0"
          >
            {finalizing ? (
              <>
                <Loader2 size={22} className="animate-spin" />
                <span>Memproses...</span>
              </>
            ) : (
              <>
                <Printer size={22} />
                <span>Cetak</span>
                <ArrowRight size={20} />
              </>
            )}
          </button>
        </div>
      </aside>
    </main>

    {/* Print Copies Confirmation + Self-Service Add-On QRIS Modal */}
    {printModalOpen && (
      <div
        className="animate-backdrop-in fixed inset-0 z-50 grid place-items-center p-6"
        style={{
          background: 'rgba(12, 12, 14, 0.62)',
          backdropFilter: 'blur(6px)'
        }}
        onClick={() => setPrintModalOpen(false)}
      >
        <div
          className="animate-modal-pop swf-card w-full max-w-[440px] p-7 space-y-6"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-display text-2xl font-bold m-0 tracking-[-0.02em]">
              Jumlah Cetak
            </h2>
            <button
              type="button"
              onClick={() => setPrintModalOpen(false)}
              aria-label="Tutup"
              className="w-9 h-9 rounded-[8px] grid place-items-center border cursor-pointer shrink-0"
              style={{
                background: 'transparent',
                borderColor: 'var(--swf-border)',
                color: 'var(--swf-ink)'
              }}
            >
              <X size={16} />
            </button>
          </div>

          {/* Touch Stepper: - X + */}
          <div className="flex items-center justify-center gap-6 py-1">
            <button
              type="button"
              disabled={pendingCopies <= minAllowedCopies}
              onClick={() =>
                setPendingCopies((c) => Math.max(minAllowedCopies, c - 1))
              }
              aria-label="Kurangi jumlah cetak"
              className="w-16 h-16 rounded-[12px] grid place-items-center border cursor-pointer disabled:opacity-30 transition-colors"
              style={{
                background: 'var(--swf-surface-subtle)',
                borderColor: 'var(--swf-border)',
                color: 'var(--swf-ink)'
              }}
            >
              <Minus size={24} />
            </button>

            <div className="text-center min-w-[96px]">
              <div className="font-display text-5xl font-bold leading-none">
                {pendingCopies}
              </div>
              <div
                className="text-xs font-medium mt-1.5"
                style={{ color: 'var(--swf-muted)' }}
              >
                Lembar
              </div>
            </div>

            <button
              type="button"
              disabled={pendingCopies >= maxAllowedCopies}
              onClick={() =>
                setPendingCopies((c) => Math.min(maxAllowedCopies, c + 1))
              }
              aria-label="Tambah jumlah cetak"
              className="w-16 h-16 rounded-[12px] grid place-items-center border cursor-pointer disabled:opacity-30 transition-colors"
              style={{
                background: 'var(--swf-surface-subtle)',
                borderColor: 'var(--swf-border)',
                color: 'var(--swf-ink)'
              }}
            >
              <Plus size={24} />
            </button>
          </div>

          {/* Add-On QRIS appears automatically when Self-Service guest adds extra copies */}
          {addOnAmount > 0 && (
            <div
              className="rounded-[12px] border p-4 flex flex-col items-center text-center space-y-3"
              style={{
                background: 'var(--swf-surface-subtle)',
                borderColor: 'var(--swf-border)'
              }}
            >
              <div className="w-full flex items-center justify-between text-xs">
                <span style={{ color: 'var(--swf-muted)' }}>
                  Tambahan {extraCopiesCount} lembar
                </span>
                <strong className="font-display text-lg font-bold">
                  +Rp{addOnAmount.toLocaleString('id-ID')}
                </strong>
              </div>
              <div className="bg-white p-2.5 rounded-[10px] shadow-sm w-[200px] h-[200px]">
                <QrisImage
                  src={settings.customQrisUrl}
                  crop={settings.customQrisCrop}
                  alt="QRIS Tambahan Cetak"
                  className="w-full h-full rounded-[6px]"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-[1fr_1.6fr] gap-2.5">
            <button
              type="button"
              onClick={() => setPrintModalOpen(false)}
              className="h-14 rounded-[10px] text-sm font-semibold border cursor-pointer"
              style={{
                background: 'transparent',
                borderColor: 'var(--swf-border)',
                color: 'var(--swf-ink)'
              }}
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleConfirmFinalPrint}
              className="swf-btn-primary h-14 text-base border-0 inline-flex items-center justify-center gap-2"
            >
              <Printer size={18} />
              <span>
                {addOnAmount > 0
                  ? `Sudah Bayar & Cetak (${pendingCopies})`
                  : `Cetak (${pendingCopies} Lembar)`}
              </span>
            </button>
          </div>
        </div>
      </div>
    )}
    </>
  )
}

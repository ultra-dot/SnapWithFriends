import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  Check,
  FlipHorizontal2,
  Grid2x2,
  Plus,
  Scissors,
  Trash2,
  Upload
} from 'lucide-react'
import type { FrameSlot, FrameTemplate } from '../../../shared/types'

const CANVAS_W = 1200
const CANVAS_H = 1800
const MIN_SLOT_SIZE = 120

const SLOT_COLORS = [
  'rgba(255, 182, 160, 0.72)',
  'rgba(196, 181, 253, 0.72)',
  'rgba(253, 224, 71, 0.72)',
  'rgba(147, 197, 253, 0.72)',
  'rgba(134, 239, 172, 0.72)',
  'rgba(249, 168, 212, 0.72)'
]

type StripMode = 'mirror' | 'unique'

interface BuilderSlot extends FrameSlot {
  uid: string
}

interface FrameBuilderModalProps {
  initialFrame?: FrameTemplate | null
  eventId?: string | null
  eventName?: string | null
  isDark: boolean
  onClose: () => void
  onSaved: (saved: FrameTemplate) => void
}

function makeUid(): string {
  return Math.random().toString(36).slice(2, 10)
}

function isLeftSlot(s: FrameSlot): boolean {
  return s.x + s.width / 2 < CANVAS_W / 2
}

function detectInitialStripMode(slots: FrameSlot[]): StripMode {
  if (slots.length < 2) return 'unique'
  const uniqueShots = new Set(slots.map((s) => s.shotIndex)).size
  return uniqueShots < slots.length ? 'mirror' : 'unique'
}

function createPresetSlots(
  preset: 'strip-3-mirror' | 'strip-2-mirror' | 'strip-6-unique' | 'grid-4'
): { slots: BuilderSlot[]; mode: StripMode; format: 'strip-2x6' | 'grid-4r' } {
  if (preset === 'strip-3-mirror' || preset === 'strip-6-unique') {
    const isMirror = preset === 'strip-3-mirror'
    const ys = [219, 649, 1079]
    const slots: BuilderSlot[] = [
      ...ys.map((y, i) => ({
        uid: makeUid(),
        shotIndex: i,
        x: 45,
        y,
        width: 502,
        height: 410
      })),
      ...ys.map((y, i) => ({
        uid: makeUid(),
        shotIndex: isMirror ? i : i + 3,
        x: 653,
        y,
        width: 502,
        height: 410
      }))
    ]
    return {
      slots,
      mode: isMirror ? 'mirror' : 'unique',
      format: 'strip-2x6'
    }
  }

  if (preset === 'strip-2-mirror') {
    const ys = [172, 974]
    const slots: BuilderSlot[] = [
      ...ys.map((y, i) => ({
        uid: makeUid(),
        shotIndex: i,
        x: 55,
        y,
        width: 520,
        height: 790
      })),
      ...ys.map((y, i) => ({
        uid: makeUid(),
        shotIndex: i,
        x: 625,
        y,
        width: 520,
        height: 790
      }))
    ]
    return { slots, mode: 'mirror', format: 'strip-2x6' }
  }

  return {
    slots: [
      { uid: makeUid(), shotIndex: 0, x: 68, y: 120, width: 512, height: 670 },
      { uid: makeUid(), shotIndex: 1, x: 620, y: 120, width: 512, height: 670 },
      { uid: makeUid(), shotIndex: 2, x: 68, y: 830, width: 512, height: 670 },
      { uid: makeUid(), shotIndex: 3, x: 620, y: 830, width: 512, height: 670 }
    ],
    mode: 'unique',
    format: 'grid-4r'
  }
}

export function FrameBuilderModal({
  initialFrame,
  eventId,
  eventName,
  isDark,
  onClose,
  onSaved
}: FrameBuilderModalProps) {
  const canvasRef = useRef<HTMLDivElement | null>(null)

  const [name, setName] = useState(initialFrame?.name ?? '')
  const [priceInput, setPriceInput] = useState(
    initialFrame?.price && initialFrame.price > 0
      ? String(initialFrame.price)
      : ''
  )
  const [format, setFormat] = useState<'strip-2x6' | 'grid-4r'>(
    initialFrame?.format ?? 'strip-2x6'
  )
  const [overlayUrl, setOverlayUrl] = useState(initialFrame?.overlayUrl ?? '')
  const [sourceOverlayPath, setSourceOverlayPath] = useState<
    string | undefined
  >(undefined)
  const [uploadNotice, setUploadNotice] = useState('')

  const [slots, setSlots] = useState<BuilderSlot[]>(() => {
    if (initialFrame?.slots?.length) {
      return initialFrame.slots.map((s) => ({ ...s, uid: makeUid() }))
    }
    return createPresetSlots('strip-3-mirror').slots
  })

  const [stripMode, setStripMode] = useState<StripMode>(() =>
    initialFrame?.slots?.length
      ? detectInitialStripMode(initialFrame.slots)
      : 'mirror'
  )

  const [selectedUid, setSelectedUid] = useState<string | null>(
    () => slots[0]?.uid ?? null
  )
  const [showTearLine, setShowTearLine] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const dragStateRef = useRef<{
    uid: string
    kind: 'move' | 'nw' | 'ne' | 'sw' | 'se'
    startClientX: number
    startClientY: number
    scaleX: number
    scaleY: number
    originSlot: BuilderSlot
    mirrorPairUid: string | null
    originMirrorSlot: BuilderSlot | null
  } | null>(null)

  const selectedSlot = useMemo(
    () => slots.find((s) => s.uid === selectedUid) ?? null,
    [slots, selectedUid]
  )

  const uniqueShotCount = useMemo(
    () => new Set(slots.map((s) => s.shotIndex)).size,
    [slots]
  )

  // Convert between Duplikat Kiri-Kanan and Semua Foto Unik cleanly
  function handleSwitchStripMode(nextMode: StripMode) {
    setStripMode(nextMode)

    setSlots((prev) => {
      if (nextMode === 'unique') {
        const left = prev.filter(isLeftSlot).sort((a, b) => a.y - b.y)
        const right = prev.filter((s) => !isLeftSlot(s)).sort((a, b) => a.y - b.y)
        return [...left, ...right].map((s, idx) => ({ ...s, shotIndex: idx }))
      }

      // Mirror mode: pair each left slot with a matching right slot sharing shotIndex
      const left = prev.filter(isLeftSlot).sort((a, b) => a.y - b.y)
      const existingRight = prev
        .filter((s) => !isLeftSlot(s))
        .sort((a, b) => a.y - b.y)

      if (left.length === 0) return prev

      const nextLeft = left.map((s, idx) => ({ ...s, shotIndex: idx }))
      const nextRight = nextLeft.map((ls, idx) => {
        const match = existingRight[idx]
        if (match) {
          return { ...match, shotIndex: idx }
        }
        return {
          uid: makeUid(),
          shotIndex: idx,
          x: Math.max(CANVAS_W / 2 + 10, CANVAS_W - ls.x - ls.width),
          y: ls.y,
          width: ls.width,
          height: ls.height
        }
      })

      return [...nextLeft, ...nextRight]
    })
  }

  async function handleUploadImage() {
    setError('')
    try {
      const res = await window.swfApi.pickAndAnalyzeFrame()
      if (res.canceled || !res.draftUrl || !res.draftPath) return

      setOverlayUrl(res.draftUrl)
      setSourceOverlayPath(res.draftPath)

      if (!name.trim() && res.suggestedName) {
        setName(res.suggestedName)
      }

      if (res.chromaKeyed && res.detectedSlots && res.detectedSlots.length > 0) {
        const detected = res.detectedSlots.map((s) => ({ ...s, uid: makeUid() }))
        // If current mode is mirror and detected has even left+right pairs, apply mirror shotIndex immediately!
        const leftCount = detected.filter(isLeftSlot).length
        const rightCount = detected.length - leftCount
        if (stripMode === 'mirror' && leftCount > 0 && leftCount === rightCount) {
          const left = detected.filter(isLeftSlot).sort((a, b) => a.y - b.y)
          const right = detected
            .filter((s) => !isLeftSlot(s))
            .sort((a, b) => a.y - b.y)
          const paired = [
            ...left.map((s, i) => ({ ...s, shotIndex: i })),
            ...right.map((s, i) => ({ ...s, shotIndex: i }))
          ]
          setSlots(paired)
          setSelectedUid(paired[0]?.uid ?? null)
          setUploadNotice(
            `Greenscreen otomatis dihapus • ${paired.length} kotak (${leftCount} foto × 2 strip)`
          )
        } else {
          setSlots(detected)
          setSelectedUid(detected[0]?.uid ?? null)
          setStripMode('unique')
          setUploadNotice(
            `Greenscreen otomatis dihapus • ${detected.length} kotak terdeteksi`
          )
        }
      } else {
        setUploadNotice('PNG transparan dimuat — atur kotak foto di kanvas')
      }
    } catch (err) {
      setError(`Gagal memuat gambar: ${(err as Error).message}`)
    }
  }

  function applyPreset(
    preset: 'strip-3-mirror' | 'strip-2-mirror' | 'strip-6-unique' | 'grid-4'
  ) {
    const built = createPresetSlots(preset)
    setSlots(built.slots)
    setStripMode(built.mode)
    setFormat(built.format)
    setSelectedUid(built.slots[0]?.uid ?? null)
  }

  function addSlot() {
    setSlots((prev) => {
      if (stripMode === 'mirror') {
        const lefts = prev.filter(isLeftSlot)
        const nextShot = lefts.length
        const y = Math.min(1300, 180 + lefts.length * 430)
        const newLeft: BuilderSlot = {
          uid: makeUid(),
          shotIndex: nextShot,
          x: 50,
          y,
          width: 500,
          height: 400
        }
        const newRight: BuilderSlot = {
          uid: makeUid(),
          shotIndex: nextShot,
          x: CANVAS_W - 50 - 500,
          y,
          width: 500,
          height: 400
        }
        setSelectedUid(newLeft.uid)
        return [...prev, newLeft, newRight]
      }

      const nextShot = prev.length
      const newSlot: BuilderSlot = {
        uid: makeUid(),
        shotIndex: nextShot,
        x: 120 + (prev.length % 2) * 520,
        y: 180 + Math.floor(prev.length / 2) * 430,
        width: 480,
        height: 400
      }
      setSelectedUid(newSlot.uid)
      return [...prev, newSlot]
    })
  }

  function deleteSlot(uid: string) {
    setSlots((prev) => {
      const target = prev.find((s) => s.uid === uid)
      if (!target || prev.length <= 1) return prev

      let remaining: BuilderSlot[]
      if (stripMode === 'mirror') {
        // Delete both paired left & right slots sharing shotIndex
        remaining = prev.filter((s) => s.shotIndex !== target.shotIndex)
        if (remaining.length === 0) return prev
      } else {
        remaining = prev.filter((s) => s.uid !== uid)
      }

      // Compact shotIndex cleanly
      const uniqueIds = Array.from(
        new Set(remaining.map((s) => s.shotIndex))
      ).sort((a, b) => a - b)
      const map = new Map(uniqueIds.map((v, i) => [v, i]))
      const compacted = remaining.map((s) => ({
        ...s,
        shotIndex: map.get(s.shotIndex) ?? 0
      }))
      setSelectedUid(compacted[0]?.uid ?? null)
      return compacted
    })
  }

  function updateSlotNumeric(
    uid: string,
    field: 'x' | 'y' | 'width' | 'height' | 'shotIndex',
    value: number
  ) {
    if (Number.isNaN(value)) return
    setSlots((prev) => {
      const target = prev.find((s) => s.uid === uid)
      if (!target) return prev

      const nextTarget = { ...target }
      if (field === 'shotIndex') {
        nextTarget.shotIndex = Math.max(0, Math.min(11, Math.round(value)))
      } else if (field === 'x') {
        nextTarget.x = Math.max(0, Math.min(CANVAS_W - target.width, Math.round(value)))
      } else if (field === 'y') {
        nextTarget.y = Math.max(0, Math.min(CANVAS_H - target.height, Math.round(value)))
      } else if (field === 'width') {
        nextTarget.width = Math.max(MIN_SLOT_SIZE, Math.min(CANVAS_W - target.x, Math.round(value)))
      } else if (field === 'height') {
        nextTarget.height = Math.max(MIN_SLOT_SIZE, Math.min(CANVAS_H - target.y, Math.round(value)))
      }

      // If mirror mode & editing a left slot's geometry, sync right mirror partner
      const pair =
        stripMode === 'mirror' && field !== 'shotIndex' && isLeftSlot(target)
          ? prev.find(
              (s) =>
                s.uid !== uid &&
                !isLeftSlot(s) &&
                s.shotIndex === target.shotIndex
            )
          : null

      return prev.map((s) => {
        if (s.uid === uid) return nextTarget
        if (pair && s.uid === pair.uid) {
          const dx = nextTarget.x - target.x
          const dy = nextTarget.y - target.y
          const dw = nextTarget.width - target.width
          const dh = nextTarget.height - target.height
          const nextW = Math.max(MIN_SLOT_SIZE, s.width + dw)
          const nextH = Math.max(MIN_SLOT_SIZE, s.height + dh)
          const nextX = Math.max(
            0,
            Math.min(CANVAS_W - nextW, s.x - dx - dw)
          )
          const nextY = Math.max(0, Math.min(CANVAS_H - nextH, s.y + dy))
          return { ...s, x: nextX, y: nextY, width: nextW, height: nextH }
        }
        return s
      })
    })
  }

  function startPointerInteraction(
    e: React.PointerEvent,
    slot: BuilderSlot,
    kind: 'move' | 'nw' | 'ne' | 'sw' | 'se'
  ) {
    e.preventDefault()
    e.stopPropagation()
    const rect = canvasRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0 || rect.height === 0) return

    setSelectedUid(slot.uid)

    // In mirror mode, dragging/resizing a LEFT slot smoothly syncs its paired RIGHT slot
    const mirrorPair =
      stripMode === 'mirror' && isLeftSlot(slot)
        ? slots.find(
            (s) =>
              s.uid !== slot.uid &&
              !isLeftSlot(s) &&
              s.shotIndex === slot.shotIndex
          ) ?? null
        : null

    dragStateRef.current = {
      uid: slot.uid,
      kind,
      startClientX: e.clientX,
      startClientY: e.clientY,
      scaleX: CANVAS_W / rect.width,
      scaleY: CANVAS_H / rect.height,
      originSlot: { ...slot },
      mirrorPairUid: mirrorPair?.uid ?? null,
      originMirrorSlot: mirrorPair ? { ...mirrorPair } : null
    }
  }

  useEffect(() => {
    function handlePointerMove(e: PointerEvent) {
      const drag = dragStateRef.current
      if (!drag) return

      const rawDx = Math.round((e.clientX - drag.startClientX) * drag.scaleX)
      const rawDy = Math.round((e.clientY - drag.startClientY) * drag.scaleY)
      const orig = drag.originSlot

      let nextX = orig.x
      let nextY = orig.y
      let nextW = orig.width
      let nextH = orig.height

      if (drag.kind === 'move') {
        nextX = Math.max(0, Math.min(CANVAS_W - orig.width, orig.x + rawDx))
        nextY = Math.max(0, Math.min(CANVAS_H - orig.height, orig.y + rawDy))
      } else {
        if (drag.kind === 'se' || drag.kind === 'ne') {
          nextW = Math.max(
            MIN_SLOT_SIZE,
            Math.min(CANVAS_W - orig.x, orig.width + rawDx)
          )
        }
        if (drag.kind === 'sw' || drag.kind === 'nw') {
          const clampedDx = Math.max(
            -orig.x,
            Math.min(orig.width - MIN_SLOT_SIZE, rawDx)
          )
          nextX = orig.x + clampedDx
          nextW = orig.width - clampedDx
        }
        if (drag.kind === 'se' || drag.kind === 'sw') {
          nextH = Math.max(
            MIN_SLOT_SIZE,
            Math.min(CANVAS_H - orig.y, orig.height + rawDy)
          )
        }
        if (drag.kind === 'ne' || drag.kind === 'nw') {
          const clampedDy = Math.max(
            -orig.y,
            Math.min(orig.height - MIN_SLOT_SIZE, rawDy)
          )
          nextY = orig.y + clampedDy
          nextH = orig.height - clampedDy
        }
      }

      setSlots((prev) => {
        // Gentle 8px magnetic snap to sibling slot edges
        const siblings = prev.filter(
          (s) => s.uid !== drag.uid && s.uid !== drag.mirrorPairUid
        )
        const SNAP = 8
        if (drag.kind === 'move') {
          for (const sib of siblings) {
            if (Math.abs(nextX - sib.x) <= SNAP) nextX = sib.x
            if (Math.abs(nextY - sib.y) <= SNAP) nextY = sib.y
          }
        }

        const dx = nextX - orig.x
        const dy = nextY - orig.y
        const dw = nextW - orig.width
        const dh = nextH - orig.height

        return prev.map((s) => {
          if (s.uid === drag.uid) {
            return { ...s, x: nextX, y: nextY, width: nextW, height: nextH }
          }
          if (
            drag.mirrorPairUid &&
            drag.originMirrorSlot &&
            s.uid === drag.mirrorPairUid
          ) {
            const mOrig = drag.originMirrorSlot
            const mW = Math.max(MIN_SLOT_SIZE, mOrig.width + dw)
            const mH = Math.max(MIN_SLOT_SIZE, mOrig.height + dh)
            const mX = Math.max(
              0,
              Math.min(CANVAS_W - mW, mOrig.x - dx - dw)
            )
            const mY = Math.max(0, Math.min(CANVAS_H - mH, mOrig.y + dy))
            return { ...s, x: mX, y: mY, width: mW, height: mH }
          }
          return s
        })
      })
    }

    function handlePointerUp() {
      dragStateRef.current = null
    }

    window.addEventListener('pointermove', handlePointerMove)
    window.addEventListener('pointerup', handlePointerUp)
    return () => {
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('pointerup', handlePointerUp)
    }
  }, [])

  async function handleSave() {
    if (!name.trim()) {
      setError('Isi nama frame terlebih dahulu')
      return
    }
    if (!overlayUrl) {
      setError('Upload gambar PNG template terlebih dahulu')
      return
    }
    if (slots.length === 0) {
      setError('Minimal tambahkan 1 kotak foto')
      return
    }

    setSaving(true)
    setError('')
    try {
      const parsedPrice = Number.parseInt(priceInput.replace(/\D/g, ''), 10)
      const saved = await window.swfApi.saveFrame({
        id: initialFrame?.id,
        name: name.trim(),
        format,
        slots: slots.map(({ uid: _uid, ...rest }) => rest),
        sourceOverlayPath,
        eventId: eventId ?? null,
        price: Number.isFinite(parsedPrice) && parsedPrice > 0 ? parsedPrice : null
      })
      onSaved(saved)
    } catch (err) {
      setError(`Gagal menyimpan: ${(err as Error).message}`)
      setSaving(false)
    }
  }

  const surfaceBg = isDark ? '#1E1E21' : '#FFFFFF'
  const pageBg = isDark ? '#141415' : '#EFEFED'

  return (
    <div
      className="animate-backdrop-in fixed inset-0 z-[60] grid grid-cols-[1fr_370px] grid-rows-[62px_1fr] overflow-hidden"
      style={{ background: pageBg, color: 'var(--swf-ink)' }}
    >
      {/* Top Bar */}
      <header
        className="col-span-2 flex items-center justify-between px-6 border-b"
        style={{
          background: isDark ? '#1B1B1D' : '#F8F8F6',
          borderColor: 'var(--swf-border)'
        }}
      >
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-2 h-9 px-3.5 rounded-[8px] text-xs font-semibold border cursor-pointer"
            style={{
              background: 'transparent',
              borderColor: 'var(--swf-border)',
              color: 'var(--swf-ink)'
            }}
          >
            <ArrowLeft size={15} />
            Batal
          </button>
          <strong className="font-display text-base font-semibold">
            {initialFrame
              ? `Edit Frame — ${initialFrame.name}`
              : eventName
                ? `Tambah Frame Event — ${eventName}`
                : 'Tambah Frame Baru'}
          </strong>
        </div>

        <div className="flex items-center gap-3">
          {error && (
            <span className="text-xs font-semibold" style={{ color: '#DC2626' }}>
              {error}
            </span>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-2 h-9 px-5 rounded-[8px] text-xs font-semibold border-0 cursor-pointer disabled:opacity-40"
            style={{
              background: 'var(--swf-coral)',
              color: 'var(--swf-on-primary)'
            }}
          >
            <Check size={15} strokeWidth={2.6} />
            {saving ? 'Menyimpan...' : 'Simpan Frame'}
          </button>
        </div>
      </header>

      {/* Left Stage: Interactive 2:3 Visual Drag & Resize Canvas */}
      <section className="flex flex-col items-center justify-center p-6 min-h-0 overflow-hidden relative">
        {/* Top subtle canvas toolbar */}
        <div className="mb-3 flex items-center gap-3">
          <button
            type="button"
            onClick={() => setShowTearLine((v) => !v)}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[7px] text-xs font-medium border cursor-pointer"
            style={{
              background: showTearLine ? 'var(--swf-coral)' : surfaceBg,
              color: showTearLine ? 'var(--swf-on-primary)' : 'var(--swf-muted)',
              borderColor: 'var(--swf-border)'
            }}
          >
            <Scissors size={13} />
            Garis Sobek Tengah
          </button>
          <span className="text-xs" style={{ color: 'var(--swf-muted)' }}>
            Drag kotak untuk geser • tarik sudut untuk ubah ukuran
          </span>
        </div>

        {/* 2:3 Interactive Canvas */}
        <div
          ref={canvasRef}
          onPointerDown={() => setSelectedUid(null)}
          className="relative select-none rounded-[6px] shadow-2xl border overflow-hidden"
          style={{
            height: 'min(76vh, 660px)',
            aspectRatio: '2 / 3',
            borderColor: 'var(--swf-border)',
            backgroundImage:
              'linear-gradient(45deg, #d4d4d2 25%, transparent 25%), linear-gradient(-45deg, #d4d4d2 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #d4d4d2 75%), linear-gradient(-45deg, transparent 75%, #d4d4d2 75%)',
            backgroundSize: '18px 18px',
            backgroundPosition: '0 0, 0 9px, 9px -9px, -9px 0px',
            backgroundColor: '#ececea'
          }}
        >
          {/* Layer 1: Colored slot fills BEHIND overlay.png so operator sees real framing */}
          {slots.map((slot) => (
            <div
              key={`fill-${slot.uid}`}
              className="pointer-events-none absolute"
              style={{
                left: `${(slot.x / CANVAS_W) * 100}%`,
                top: `${(slot.y / CANVAS_H) * 100}%`,
                width: `${(slot.width / CANVAS_W) * 100}%`,
                height: `${(slot.height / CANVAS_H) * 100}%`,
                background: SLOT_COLORS[slot.shotIndex % SLOT_COLORS.length]
              }}
            />
          ))}

          {/* Layer 2: Frame PNG Overlay */}
          {overlayUrl ? (
            <img
              src={overlayUrl}
              alt="Preview template"
              draggable={false}
              className="pointer-events-none absolute inset-0 w-full h-full object-fill block"
            />
          ) : (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-6 text-center text-zinc-600">
              <Upload size={32} className="mb-2 opacity-60" />
              <strong className="text-sm font-semibold">
                Upload gambar PNG frame di panel kanan
              </strong>
              <span className="text-xs opacity-75 mt-1">
                Mendukung PNG transparan maupun greenscreen
              </span>
            </div>
          )}

          {/* Layer 3: Center Tear Line (x = 600) */}
          {showTearLine && (
            <div
              className="pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 border-l-2 border-dashed"
              style={{ borderColor: 'rgba(18, 18, 18, 0.55)' }}
            />
          )}

          {/* Layer 4: Interactive Slot Wireframes, Shot Labels & Corner Resize Handles */}
          {slots.map((slot) => {
            const selected = slot.uid === selectedUid
            const isRightMirror = stripMode === 'mirror' && !isLeftSlot(slot)
            return (
              <div
                key={slot.uid}
                onPointerDown={(e) => startPointerInteraction(e, slot, 'move')}
                className="absolute cursor-move touch-none"
                style={{
                  left: `${(slot.x / CANVAS_W) * 100}%`,
                  top: `${(slot.y / CANVAS_H) * 100}%`,
                  width: `${(slot.width / CANVAS_W) * 100}%`,
                  height: `${(slot.height / CANVAS_H) * 100}%`,
                  border: selected
                    ? '2.5px solid #121212'
                    : isRightMirror
                      ? '1.5px dashed rgba(18, 18, 18, 0.65)'
                      : '1.5px solid rgba(18, 18, 18, 0.6)',
                  boxShadow: selected
                    ? '0 0 0 2px rgba(255, 255, 255, 0.85)'
                    : 'none'
                }}
              >
                {/* Centered Shot Badge */}
                <span
                  className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 px-2.5 py-1 rounded-[6px] text-xs font-bold shadow"
                  style={{
                    background: selected
                      ? '#121212'
                      : 'rgba(18, 18, 18, 0.72)',
                    color: '#FFFFFF'
                  }}
                >
                  #{slot.shotIndex + 1}
                </span>

                {/* 4 Corner Resize Handles when selected */}
                {selected &&
                  (['nw', 'ne', 'sw', 'se'] as const).map((corner) => {
                    const posClass =
                      corner === 'nw'
                        ? '-top-2 -left-2 cursor-nwse-resize'
                        : corner === 'ne'
                          ? '-top-2 -right-2 cursor-nesw-resize'
                          : corner === 'sw'
                            ? '-bottom-2 -left-2 cursor-nesw-resize'
                            : '-bottom-2 -right-2 cursor-nwse-resize'
                    return (
                      <span
                        key={corner}
                        onPointerDown={(e) =>
                          startPointerInteraction(e, slot, corner)
                        }
                        className={`absolute w-4 h-4 rounded-[4px] bg-white border-2 border-black shadow ${posClass}`}
                      />
                    )
                  })}
              </div>
            )
          })}
        </div>
      </section>

      {/* Right Control Sidebar */}
      <aside
        className="overflow-y-auto p-5 border-l space-y-5"
        style={{
          background: surfaceBg,
          borderColor: 'var(--swf-border)'
        }}
      >
        {/* 1. Upload PNG */}
        <div className="space-y-2">
          <label className="text-xs font-semibold block">Gambar Frame PNG</label>
          <button
            type="button"
            onClick={handleUploadImage}
            className="w-full h-11 px-4 rounded-[8px] border border-dashed inline-flex items-center justify-center gap-2 text-xs font-semibold cursor-pointer"
            style={{
              background: 'var(--swf-surface-subtle)',
              borderColor: 'var(--swf-border)',
              color: 'var(--swf-ink)'
            }}
          >
            <Upload size={15} />
            {overlayUrl ? 'Ganti File PNG' : 'Pilih File PNG (Transparan / Greenscreen)'}
          </button>
          {uploadNotice && (
            <p className="text-[11px] m-0" style={{ color: 'var(--swf-muted)' }}>
              {uploadNotice}
            </p>
          )}
        </div>

        {/* 2. Frame Name & Optional Price */}
        <div className="space-y-3">
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold block">Nama Frame</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Misal: Wedding Classic"
              className="w-full h-10 px-3 rounded-[8px] border text-sm font-medium outline-none"
              style={{
                background: 'transparent',
                borderColor: 'var(--swf-border)',
                color: 'var(--swf-ink)'
              }}
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold block">
              Harga Frame (Rp · Opsional)
            </span>
            <input
              type="text"
              inputMode="numeric"
              value={priceInput}
              onChange={(e) =>
                setPriceInput(e.target.value.replace(/\D/g, '').slice(0, 7))
              }
              placeholder="Kosongkan jika gratis"
              className="w-full h-10 px-3 rounded-[8px] border text-sm font-medium outline-none"
              style={{
                background: 'transparent',
                borderColor: 'var(--swf-border)',
                color: 'var(--swf-ink)'
              }}
            />
          </label>
        </div>

        {/* 3. Strip Mode Toggle (Duplikat Kiri-Kanan vs Semua Unik) */}
        <div className="space-y-2">
          <span className="text-xs font-semibold block">Mode Foto Strip</span>
          <div
            className="grid grid-cols-2 p-1 rounded-[9px] gap-1"
            style={{ background: 'var(--swf-surface-subtle)' }}
          >
            <button
              type="button"
              onClick={() => handleSwitchStripMode('mirror')}
              className="inline-flex items-center justify-center gap-1.5 h-9 rounded-[7px] text-xs font-semibold border-0 cursor-pointer transition-all"
              style={{
                background:
                  stripMode === 'mirror' ? 'var(--swf-coral)' : 'transparent',
                color:
                  stripMode === 'mirror'
                    ? 'var(--swf-on-primary)'
                    : 'var(--swf-muted)'
              }}
            >
              <FlipHorizontal2 size={14} />
              Duplikat Kiri-Kanan
            </button>
            <button
              type="button"
              onClick={() => handleSwitchStripMode('unique')}
              className="inline-flex items-center justify-center gap-1.5 h-9 rounded-[7px] text-xs font-semibold border-0 cursor-pointer transition-all"
              style={{
                background:
                  stripMode === 'unique' ? 'var(--swf-coral)' : 'transparent',
                color:
                  stripMode === 'unique'
                    ? 'var(--swf-on-primary)'
                    : 'var(--swf-muted)'
              }}
            >
              <Grid2x2 size={14} />
              Semua Unik
            </button>
          </div>
          <p className="text-[11px] m-0" style={{ color: 'var(--swf-muted)' }}>
            {stripMode === 'mirror'
              ? `Tamu jepret ${uniqueShotCount}× → cetak ${slots.length} kotak (2 strip identik siap sobek).`
              : `Tamu jepret ${uniqueShotCount}× → ${slots.length} kotak foto.`}
          </p>
        </div>

        {/* 4. Quick Presets */}
        <div className="space-y-2">
          <span className="text-xs font-semibold block">Preset Cepat</span>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: 'strip-3-mirror', label: '2×6 • 3 Foto (×2)' },
                { id: 'strip-2-mirror', label: '2×6 • 2 Foto (×2)' },
                { id: 'strip-6-unique', label: '2×6 • 6 Foto Unik' },
                { id: 'grid-4', label: '4R • 4 Grid' }
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p.id)}
                className="h-9 px-2.5 rounded-[7px] text-[11px] font-semibold border cursor-pointer"
                style={{
                  background: 'transparent',
                  borderColor: 'var(--swf-border)',
                  color: 'var(--swf-ink)'
                }}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* 5. Slot List & Fine-Tune Inspector */}
        <div
          className="pt-4 border-t space-y-3"
          style={{ borderColor: 'var(--swf-border)' }}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold">
              Kotak Foto ({slots.length})
            </span>
            <button
              type="button"
              onClick={addSlot}
              className="inline-flex items-center gap-1 h-8 px-3 rounded-[7px] text-xs font-semibold border-0 cursor-pointer"
              style={{
                background: 'var(--swf-coral)',
                color: 'var(--swf-on-primary)'
              }}
            >
              <Plus size={13} />
              Tambah Kotak
            </button>
          </div>

          {selectedSlot ? (
            <div
              className="rounded-[8px] border p-3.5 space-y-3"
              style={{
                borderColor: 'var(--swf-border)',
                background: 'var(--swf-surface-subtle)'
              }}
            >
              <div className="flex items-center justify-between">
                <strong className="text-xs font-semibold">
                  Kotak Terpilih ({isLeftSlot(selectedSlot) ? 'Strip Kiri' : 'Strip Kanan'})
                </strong>
                <button
                  type="button"
                  disabled={slots.length <= 1}
                  onClick={() => deleteSlot(selectedSlot.uid)}
                  className="inline-flex items-center gap-1 h-7 px-2 rounded-[6px] text-[11px] font-semibold border-0 cursor-pointer bg-transparent disabled:opacity-35"
                  style={{ color: '#DC2626' }}
                >
                  <Trash2 size={13} />
                  Hapus
                </button>
              </div>

              <label className="flex items-center justify-between gap-2 text-xs">
                <span style={{ color: 'var(--swf-muted)' }}>Nomor Foto</span>
                <select
                  value={selectedSlot.shotIndex}
                  onChange={(e) =>
                    updateSlotNumeric(
                      selectedSlot.uid,
                      'shotIndex',
                      Number(e.target.value)
                    )
                  }
                  className="h-8 px-2.5 rounded-[6px] border text-xs font-semibold"
                  style={{
                    background: surfaceBg,
                    borderColor: 'var(--swf-border)',
                    color: 'var(--swf-ink)'
                  }}
                >
                  {[0, 1, 2, 3, 4, 5].map((i) => (
                    <option key={i} value={i}>
                      Foto #{i + 1}
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid grid-cols-4 gap-2">
                {(
                  [
                    ['x', 'X'],
                    ['y', 'Y'],
                    ['width', 'W'],
                    ['height', 'H']
                  ] as const
                ).map(([field, lbl]) => (
                  <label key={field} className="block">
                    <span
                      className="block text-[10px] font-semibold mb-1"
                      style={{ color: 'var(--swf-muted)' }}
                    >
                      {lbl}
                    </span>
                    <input
                      type="number"
                      value={selectedSlot[field]}
                      onChange={(e) =>
                        updateSlotNumeric(
                          selectedSlot.uid,
                          field,
                          Number(e.target.value)
                        )
                      }
                      className="w-full h-8 px-2 rounded-[6px] border text-xs font-mono"
                      style={{
                        background: surfaceBg,
                        borderColor: 'var(--swf-border)',
                        color: 'var(--swf-ink)'
                      }}
                    />
                  </label>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-xs m-0" style={{ color: 'var(--swf-muted)' }}>
              Klik kotak di kanvas untuk ubah nomor foto atau ukuran presisi.
            </p>
          )}
        </div>
      </aside>
    </div>
  )
}

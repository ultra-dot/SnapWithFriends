import { useEffect, useRef, useState } from 'react'
import { Copy, Move, Plus, RotateCcw, Shuffle, Trash2, Upload, ZoomIn } from 'lucide-react'
import type {
  BoothSettings,
  QrisCropConfig,
  VoucherItem,
  VoucherType
} from '../../../shared/types'
import { QrisImage } from './QrisImage'

interface VoucherManagerSectionProps {
  settings: BoothSettings
  cardBg: string
  isDark: boolean
  onUpdateSettings: (patch: Partial<BoothSettings>) => Promise<void>
  onNotify: (msg: string) => void
}

const CODE_CHARS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'

function generateReadableCode(prefix: string): string {
  const cleanPrefix = prefix
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6)
  let suffix = ''
  for (let i = 0; i < 4; i++) {
    suffix += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]
  }
  return cleanPrefix ? `${cleanPrefix}-${suffix}` : suffix
}

function getLocalToday(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function formatBenefit(v: VoucherItem): string {
  if (v.type === 'free') return 'Gratis 100%'
  if (v.type === 'percent') return `Diskon ${v.value}%`
  return `Potongan Rp${v.value.toLocaleString('id-ID')}`
}

export function VoucherManagerSection({
  settings,
  cardBg,
  isDark,
  onUpdateSettings,
  onNotify
}: VoucherManagerSectionProps) {
  const [basePriceInput, setBasePriceInput] = useState(
    String(settings.baseSessionPrice)
  )
  const [extraPriceInput, setExtraPriceInput] = useState(
    String(settings.extraCopyPrice)
  )
  const [uploadingQris, setUploadingQris] = useState(false)
  const [qrisCrop, setQrisCrop] = useState<QrisCropConfig>(
    () => settings.customQrisCrop ?? { panX: 0, panY: 0, zoom: 1 }
  )
  const qrisBoxRef = useRef<HTMLDivElement | null>(null)
  const qrisDragRef = useRef<{
    startX: number
    startY: number
    originPanX: number
    originPanY: number
    boxSize: number
  } | null>(null)

  useEffect(() => {
    setQrisCrop(settings.customQrisCrop ?? { panX: 0, panY: 0, zoom: 1 })
  }, [settings.customQrisCrop])

  function clampQrisCrop(next: QrisCropConfig): QrisCropConfig {
    const zoom = Math.max(1, Math.min(3.5, Math.round(next.zoom * 100) / 100))
    const maxPan = 0.5 * zoom
    const panX = Math.max(-maxPan, Math.min(maxPan, next.panX))
    const panY = Math.max(-maxPan, Math.min(maxPan, next.panY))
    return {
      panX: Math.round(panX * 1000) / 1000,
      panY: Math.round(panY * 1000) / 1000,
      zoom
    }
  }

  function handleQrisPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    e.preventDefault()
    const rect = qrisBoxRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    qrisDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      originPanX: qrisCrop.panX,
      originPanY: qrisCrop.panY,
      boxSize: rect.width
    }
  }

  function handleQrisPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const drag = qrisDragRef.current
    if (!drag) return
    const dx = (e.clientX - drag.startX) / drag.boxSize
    const dy = (e.clientY - drag.startY) / drag.boxSize
    setQrisCrop((prev) =>
      clampQrisCrop({
        ...prev,
        panX: drag.originPanX + dx,
        panY: drag.originPanY + dy
      })
    )
  }

  function handleQrisPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (!qrisDragRef.current) return
    qrisDragRef.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    onUpdateSettings({ customQrisCrop: qrisCrop }).catch(() => {})
  }

  const [createMode, setCreateMode] = useState<'manual' | 'batch'>('manual')

  // Shared creator fields
  const [codeInput, setCodeInput] = useState('')
  const [prefixInput, setPrefixInput] = useState('SWF')
  const [batchCount, setBatchCount] = useState<3 | 5 | 10>(5)
  const [type, setType] = useState<VoucherType>('free')
  const [valueInput, setValueInput] = useState('20')
  const [quotaMode, setQuotaMode] = useState<'single' | 'limited' | 'unlimited'>(
    'single'
  )
  const [quotaNumber, setQuotaNumber] = useState('10')
  const [maxCopies, setMaxCopies] = useState<number | null>(1)
  const [expiresAt, setExpiresAt] = useState('')
  const [lastBatchCodes, setLastBatchCodes] = useState<string[]>([])

  const today = getLocalToday()
  const selectBg = isDark ? '#141415' : '#F8F8F6'

  async function savePricing(e: React.FormEvent) {
    e.preventDefault()
    const base = Math.max(
      0,
      Number.parseInt(basePriceInput.replace(/\D/g, ''), 10) || 0
    )
    const extra = Math.max(
      0,
      Number.parseInt(extraPriceInput.replace(/\D/g, ''), 10) || 0
    )
    await onUpdateSettings({ baseSessionPrice: base, extraCopyPrice: extra })
    setBasePriceInput(String(base))
    setExtraPriceInput(String(extra))
    onNotify('Harga tersimpan')
  }

  async function handlePickQris() {
    setUploadingQris(true)
    try {
      const picked = await window.swfApi.pickBrandingQris()
      if (picked.canceled || !picked.file || !picked.url) return
      const resetCrop = { panX: 0, panY: 0, zoom: 1 }
      setQrisCrop(resetCrop)
      await onUpdateSettings({
        customQrisFile: picked.file,
        customQrisUrl: picked.url,
        customQrisCrop: resetCrop
      })
      onNotify('Gambar QRIS diperbarui')
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal memuat QRIS')
    } finally {
      setUploadingQris(false)
    }
  }

  function resolveValue(): number {
    if (type === 'free') return 100
    const parsed = Number.parseInt(valueInput.replace(/\D/g, ''), 10) || 0
    if (type === 'percent') return Math.max(1, Math.min(100, parsed))
    return Math.max(500, parsed)
  }

  function resolveMaxUses(): number | null {
    if (quotaMode === 'unlimited') return null
    if (quotaMode === 'single') return 1
    return Math.max(1, Number.parseInt(quotaNumber.replace(/\D/g, ''), 10) || 1)
  }

  async function handleCreateManual(e: React.FormEvent) {
    e.preventDefault()
    const cleanCode = codeInput.trim().toUpperCase().replace(/\s+/g, '')
    if (!cleanCode) return
    if (settings.vouchers.some((v) => v.code.toUpperCase() === cleanCode)) {
      onNotify('Kode voucher sudah ada')
      return
    }

    const nextItem: VoucherItem = {
      id: `v-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      code: cleanCode,
      type,
      value: resolveValue(),
      maxUses: resolveMaxUses(),
      usedCount: 0,
      maxCopies,
      expiresAt: expiresAt || null,
      enabled: true,
      createdAt: new Date().toISOString()
    }

    await onUpdateSettings({
      vouchers: [nextItem, ...settings.vouchers]
    })
    setCodeInput('')
    setLastBatchCodes([])
    onNotify(`Voucher ${cleanCode} dibuat`)
  }

  async function handleGenerateBatch(e: React.FormEvent) {
    e.preventDefault()
    const existingSet = new Set(
      settings.vouchers.map((v) => v.code.toUpperCase())
    )
    const createdItems: VoucherItem[] = []
    const createdCodes: string[] = []

    let guard = 0
    while (createdItems.length < batchCount && guard < 200) {
      guard++
      const candidate = generateReadableCode(prefixInput)
      if (existingSet.has(candidate)) continue
      existingSet.add(candidate)
      createdCodes.push(candidate)
      createdItems.push({
        id: `v-${Date.now().toString(36)}-${guard}`,
        code: candidate,
        type,
        value: resolveValue(),
        maxUses: resolveMaxUses(),
        usedCount: 0,
        maxCopies,
        expiresAt: expiresAt || null,
        enabled: true,
        createdAt: new Date().toISOString()
      })
    }

    await onUpdateSettings({
      vouchers: [...createdItems, ...settings.vouchers]
    })
    setLastBatchCodes(createdCodes)
    onNotify(`${createdCodes.length} kode voucher dibuat`)
  }

  async function toggleVoucherEnabled(id: string) {
    const next = settings.vouchers.map((v) =>
      v.id === id ? { ...v, enabled: !v.enabled } : v
    )
    await onUpdateSettings({ vouchers: next })
  }

  async function removeVoucher(id: string, code: string) {
    await onUpdateSettings({
      vouchers: settings.vouchers.filter((v) => v.id !== id)
    })
    onNotify(`Voucher ${code} dihapus`)
  }

  return (
    <div className="max-w-[820px] space-y-6">
      <h1 className="font-display text-2xl font-semibold m-0 tracking-tight">
        Harga & Voucher
      </h1>

      {/* 1. Pricing Card */}
      <form
        onSubmit={savePricing}
        className="rounded-[10px] border p-5 space-y-4"
        style={{ background: cardBg, borderColor: 'var(--swf-border)' }}
      >
        <div className="grid grid-cols-2 gap-4">
          <label className="block">
            <span
              className="block text-xs font-semibold mb-1.5"
              style={{ color: 'var(--swf-muted)' }}
            >
              Harga 1 Lembar (Rp)
            </span>
            <input
              type="text"
              inputMode="numeric"
              value={basePriceInput}
              onChange={(e) => setBasePriceInput(e.target.value)}
              className="w-full h-10 px-3.5 rounded-[8px] border text-sm font-semibold outline-none"
              style={{
                background: 'transparent',
                borderColor: 'var(--swf-border)',
                color: 'var(--swf-ink)'
              }}
            />
          </label>

          <label className="block">
            <span
              className="block text-xs font-semibold mb-1.5"
              style={{ color: 'var(--swf-muted)' }}
            >
              Tambahan per Lembar (Rp)
            </span>
            <input
              type="text"
              inputMode="numeric"
              value={extraPriceInput}
              onChange={(e) => setExtraPriceInput(e.target.value)}
              className="w-full h-10 px-3.5 rounded-[8px] border text-sm font-semibold outline-none"
              style={{
                background: 'transparent',
                borderColor: 'var(--swf-border)',
                color: 'var(--swf-ink)'
              }}
            />
          </label>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            className="h-9 px-5 rounded-[8px] text-xs font-semibold border-0 cursor-pointer"
            style={{
              background: 'var(--swf-coral)',
              color: 'var(--swf-on-primary)'
            }}
          >
            Simpan Harga
          </button>
        </div>
      </form>

      {/* 1B. Gambar QRIS Statis + Drag & Zoom Crop */}
      <div
        className="rounded-[10px] border p-5 flex items-center gap-5"
        style={{ background: cardBg, borderColor: 'var(--swf-border)' }}
      >
        {/* Interactive 1:1 QRIS Drag & Wheel Zoom Stage */}
        <div
          ref={qrisBoxRef}
          onPointerDown={handleQrisPointerDown}
          onPointerMove={handleQrisPointerMove}
          onPointerUp={handleQrisPointerUp}
          onPointerCancel={handleQrisPointerUp}
          onWheel={(e) => {
            e.preventDefault()
            const delta = e.deltaY < 0 ? 0.12 : -0.12
            const next = clampQrisCrop({
              ...qrisCrop,
              zoom: qrisCrop.zoom + delta
            })
            setQrisCrop(next)
            onUpdateSettings({ customQrisCrop: next }).catch(() => {})
          }}
          className="relative w-[156px] h-[156px] rounded-[10px] border bg-white p-1.5 shrink-0 overflow-hidden cursor-grab active:cursor-grabbing touch-none"
          style={{ borderColor: 'var(--swf-border)' }}
          title="Drag untuk geser posisi QRIS, scroll untuk zoom"
        >
          <QrisImage
            src={settings.customQrisUrl}
            crop={qrisCrop}
            className="w-full h-full rounded-[6px]"
          />
          <span
            className="pointer-events-none absolute bottom-1.5 right-1.5 w-6 h-6 rounded-[6px] grid place-items-center bg-black/60 text-white"
            aria-hidden="true"
          >
            <Move size={12} />
          </span>
        </div>

        {/* Right Controls */}
        <div className="flex-1 min-w-0 space-y-3.5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-semibold">Gambar QRIS</div>
              <div
                className="text-xs mt-0.5 truncate"
                style={{ color: 'var(--swf-muted)' }}
              >
                {settings.customQrisFile ? settings.customQrisFile : 'QRIS Default'}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={uploadingQris}
                onClick={handlePickQris}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-xs font-semibold border-0 cursor-pointer disabled:opacity-50"
                style={{
                  background: 'var(--swf-coral)',
                  color: 'var(--swf-on-primary)'
                }}
              >
                <Upload size={13} />
                {uploadingQris ? 'Memuat...' : 'Ganti QRIS'}
              </button>

              {settings.customQrisFile && (
                <button
                  type="button"
                  onClick={async () => {
                    const resetCrop = { panX: 0, panY: 0, zoom: 1 }
                    setQrisCrop(resetCrop)
                    await onUpdateSettings({
                      customQrisFile: null,
                      customQrisUrl: null,
                      customQrisCrop: resetCrop
                    })
                    onNotify('QRIS dikembalikan ke default')
                  }}
                  className="w-8 h-8 rounded-[8px] border grid place-items-center cursor-pointer bg-transparent"
                  style={{
                    borderColor: 'var(--swf-border)',
                    color: '#DC2626'
                  }}
                  title="Reset ke QRIS default"
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          </div>

          {/* Zoom Slider & Reset Position */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span
                className="inline-flex items-center gap-1.5 font-medium"
                style={{ color: 'var(--swf-muted)' }}
              >
                <ZoomIn size={13} />
                Zoom ({qrisCrop.zoom.toFixed(2)}×)
              </span>
              <button
                type="button"
                disabled={
                  qrisCrop.zoom === 1 &&
                  qrisCrop.panX === 0 &&
                  qrisCrop.panY === 0
                }
                onClick={async () => {
                  const resetCrop = { panX: 0, panY: 0, zoom: 1 }
                  setQrisCrop(resetCrop)
                  await onUpdateSettings({ customQrisCrop: resetCrop })
                  onNotify('Posisi QRIS direset')
                }}
                className="inline-flex items-center gap-1 text-[11px] font-semibold bg-transparent border-0 cursor-pointer disabled:opacity-35 p-0"
                style={{ color: 'var(--swf-ink)' }}
              >
                <RotateCcw size={11} />
                Reset Posisi
              </button>
            </div>
            <input
              type="range"
              min={1}
              max={3.5}
              step={0.05}
              value={qrisCrop.zoom}
              onChange={(e) => {
                const next = clampQrisCrop({
                  ...qrisCrop,
                  zoom: Number(e.target.value)
                })
                setQrisCrop(next)
              }}
              onPointerUp={() => {
                onUpdateSettings({ customQrisCrop: qrisCrop }).catch(() => {})
              }}
              onKeyUp={() => {
                onUpdateSettings({ customQrisCrop: qrisCrop }).catch(() => {})
              }}
              className="w-full accent-[var(--swf-coral)] cursor-pointer"
            />
          </div>
        </div>
      </div>

      {/* 2. Voucher Creator (Manual vs Batch Generator) */}
      <div
        className="rounded-[10px] border p-5 space-y-4"
        style={{ background: cardBg, borderColor: 'var(--swf-border)' }}
      >
        <div className="flex items-center justify-between gap-3">
          <strong className="text-sm font-semibold">Buat Voucher</strong>
          <div
            className="inline-flex p-1 rounded-[9px] gap-1"
            style={{ background: 'var(--swf-surface-subtle)' }}
          >
            <button
              type="button"
              onClick={() => setCreateMode('manual')}
              className="h-7 px-3 rounded-[7px] text-xs font-semibold border-0 cursor-pointer"
              style={{
                background:
                  createMode === 'manual' ? 'var(--swf-coral)' : 'transparent',
                color:
                  createMode === 'manual'
                    ? 'var(--swf-on-primary)'
                    : 'var(--swf-muted)'
              }}
            >
              Manual
            </button>
            <button
              type="button"
              onClick={() => setCreateMode('batch')}
              className="inline-flex items-center gap-1 h-7 px-3 rounded-[7px] text-xs font-semibold border-0 cursor-pointer"
              style={{
                background:
                  createMode === 'batch' ? 'var(--swf-coral)' : 'transparent',
                color:
                  createMode === 'batch'
                    ? 'var(--swf-on-primary)'
                    : 'var(--swf-muted)'
              }}
            >
              <Shuffle size={12} />
              Generate Acak
            </button>
          </div>
        </div>

        <form
          onSubmit={
            createMode === 'manual' ? handleCreateManual : handleGenerateBatch
          }
          className="space-y-4"
        >
          {/* Row 1: Code/Prefix + Type + Value */}
          <div className="grid grid-cols-12 gap-3">
            {createMode === 'manual' ? (
              <label className="col-span-4 block">
                <span
                  className="block text-[11px] font-semibold mb-1"
                  style={{ color: 'var(--swf-muted)' }}
                >
                  Kode Voucher
                </span>
                <input
                  type="text"
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                  placeholder="PROMO20"
                  className="w-full h-10 px-3 rounded-[8px] border text-sm font-mono uppercase outline-none"
                  style={{
                    background: 'transparent',
                    borderColor: 'var(--swf-border)',
                    color: 'var(--swf-ink)'
                  }}
                />
              </label>
            ) : (
              <>
                <label className="col-span-2 block">
                  <span
                    className="block text-[11px] font-semibold mb-1"
                    style={{ color: 'var(--swf-muted)' }}
                  >
                    Prefix
                  </span>
                  <input
                    type="text"
                    value={prefixInput}
                    onChange={(e) =>
                      setPrefixInput(e.target.value.toUpperCase())
                    }
                    placeholder="SWF"
                    className="w-full h-10 px-3 rounded-[8px] border text-sm font-mono uppercase outline-none"
                    style={{
                      background: 'transparent',
                      borderColor: 'var(--swf-border)',
                      color: 'var(--swf-ink)'
                    }}
                  />
                </label>
                <label className="col-span-2 block">
                  <span
                    className="block text-[11px] font-semibold mb-1"
                    style={{ color: 'var(--swf-muted)' }}
                  >
                    Jumlah
                  </span>
                  <select
                    value={batchCount}
                    onChange={(e) =>
                      setBatchCount(Number(e.target.value) as 3 | 5 | 10)
                    }
                    className="w-full h-10 px-2.5 rounded-[8px] border text-xs font-semibold outline-none"
                    style={{
                      background: selectBg,
                      borderColor: 'var(--swf-border)',
                      color: 'var(--swf-ink)'
                    }}
                  >
                    <option value={3}>3 kode</option>
                    <option value={5}>5 kode</option>
                    <option value={10}>10 kode</option>
                  </select>
                </label>
              </>
            )}

            <label className={type === 'free' ? 'col-span-8 block' : 'col-span-5 block'}>
              <span
                className="block text-[11px] font-semibold mb-1"
                style={{ color: 'var(--swf-muted)' }}
              >
                Jenis Potongan
              </span>
              <select
                value={type}
                onChange={(e) => {
                  const next = e.target.value as VoucherType
                  setType(next)
                  if (next === 'percent') setValueInput('20')
                  if (next === 'fixed') setValueInput('5000')
                }}
                className="w-full h-10 px-3 rounded-[8px] border text-xs font-semibold outline-none"
                style={{
                  background: selectBg,
                  borderColor: 'var(--swf-border)',
                  color: 'var(--swf-ink)'
                }}
              >
                <option value="free">Gratis 100% (Lewati QRIS)</option>
                <option value="percent">Diskon Persen (%)</option>
                <option value="fixed">Potongan Nominal (Rp)</option>
              </select>
            </label>

            {type !== 'free' && (
              <label className="col-span-3 block">
                <span
                  className="block text-[11px] font-semibold mb-1"
                  style={{ color: 'var(--swf-muted)' }}
                >
                  {type === 'percent' ? 'Persen (%)' : 'Nominal (Rp)'}
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={valueInput}
                  onChange={(e) => setValueInput(e.target.value)}
                  className="w-full h-10 px-3 rounded-[8px] border text-sm font-semibold outline-none"
                  style={{
                    background: 'transparent',
                    borderColor: 'var(--swf-border)',
                    color: 'var(--swf-ink)'
                  }}
                />
              </label>
            )}
          </div>

          {/* Row 2: Quota + Max Copies + Expiry */}
          <div className="grid grid-cols-12 gap-3 items-end">
            <div className="col-span-5">
              <span
                className="block text-[11px] font-semibold mb-1"
                style={{ color: 'var(--swf-muted)' }}
              >
                Kuota Pakai
              </span>
              <div className="flex gap-1.5">
                <select
                  value={quotaMode}
                  onChange={(e) =>
                    setQuotaMode(
                      e.target.value as 'single' | 'limited' | 'unlimited'
                    )
                  }
                  className="flex-1 h-10 px-2.5 rounded-[8px] border text-xs font-semibold outline-none"
                  style={{
                    background: selectBg,
                    borderColor: 'var(--swf-border)',
                    color: 'var(--swf-ink)'
                  }}
                >
                  <option value="single">1× Pakai</option>
                  <option value="limited">Terbatas</option>
                  <option value="unlimited">Unlimited</option>
                </select>
                {quotaMode === 'limited' && (
                  <input
                    type="number"
                    min={1}
                    value={quotaNumber}
                    onChange={(e) => setQuotaNumber(e.target.value)}
                    className="w-20 h-10 px-2.5 rounded-[8px] border text-xs font-semibold outline-none"
                    style={{
                      background: 'transparent',
                      borderColor: 'var(--swf-border)',
                      color: 'var(--swf-ink)'
                    }}
                  />
                )}
              </div>
            </div>

            <label className="col-span-3 block">
              <span
                className="block text-[11px] font-semibold mb-1"
                style={{ color: 'var(--swf-muted)' }}
              >
                Maks. Lembar
              </span>
              <select
                value={maxCopies === null ? 'all' : String(maxCopies)}
                onChange={(e) =>
                  setMaxCopies(
                    e.target.value === 'all' ? null : Number(e.target.value)
                  )
                }
                className="w-full h-10 px-2.5 rounded-[8px] border text-xs font-semibold outline-none"
                style={{
                  background: selectBg,
                  borderColor: 'var(--swf-border)',
                  color: 'var(--swf-ink)'
                }}
              >
                <option value="all">Semua (1–4)</option>
                <option value="1">Maks. 1 lembar</option>
                <option value="2">Maks. 2 lembar</option>
                <option value="3">Maks. 3 lembar</option>
              </select>
            </label>

            <label className="col-span-4 block">
              <span
                className="block text-[11px] font-semibold mb-1"
                style={{ color: 'var(--swf-muted)' }}
              >
                Kadaluarsa (Opsional)
              </span>
              <input
                type="date"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="w-full h-10 px-2.5 rounded-[8px] border text-xs font-medium outline-none"
                style={{
                  background: 'transparent',
                  borderColor: 'var(--swf-border)',
                  color: 'var(--swf-ink)'
                }}
              />
            </label>
          </div>

          <div className="flex items-center justify-end">
            <button
              type="submit"
              disabled={createMode === 'manual' && !codeInput.trim()}
              className="inline-flex items-center gap-1.5 h-9 px-5 rounded-[8px] text-xs font-semibold border-0 cursor-pointer disabled:opacity-40"
              style={{
                background: 'var(--swf-coral)',
                color: 'var(--swf-on-primary)'
              }}
            >
              {createMode === 'manual' ? (
                <>
                  <Plus size={14} />
                  Simpan Voucher
                </>
              ) : (
                <>
                  <Shuffle size={14} />
                  Generate & Simpan
                </>
              )}
            </button>
          </div>
        </form>

        {/* Last generated batch strip for 1-click copy */}
        {lastBatchCodes.length > 0 && (
          <div
            className="rounded-[8px] border p-3 flex items-center justify-between gap-3"
            style={{
              background: 'var(--swf-surface-subtle)',
              borderColor: 'var(--swf-border)'
            }}
          >
            <div className="text-xs font-mono truncate select-text">
              {lastBatchCodes.join(', ')}
            </div>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard
                  ?.writeText(lastBatchCodes.join('\n'))
                  .catch(() => {})
                onNotify('Semua kode disalin')
              }}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[7px] text-xs font-semibold border cursor-pointer shrink-0"
              style={{
                background: cardBg,
                borderColor: 'var(--swf-border)',
                color: 'var(--swf-ink)'
              }}
            >
              <Copy size={12} />
              Salin Semua
            </button>
          </div>
        )}
      </div>

      {/* 3. Flat Voucher Table */}
      <div
        className="rounded-[10px] border overflow-hidden"
        style={{ background: cardBg, borderColor: 'var(--swf-border)' }}
      >
        {settings.vouchers.length === 0 ? (
          <div
            className="p-8 text-center text-xs"
            style={{ color: 'var(--swf-muted)' }}
          >
            Belum ada voucher. Buat voucher baru di atas.
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr
                className="border-b"
                style={{
                  borderColor: 'var(--swf-border)',
                  color: 'var(--swf-muted)'
                }}
              >
                <th className="py-3 px-4 font-semibold">Kode</th>
                <th className="py-3 px-4 font-semibold">Benefit</th>
                <th className="py-3 px-4 font-semibold">Kuota</th>
                <th className="py-3 px-4 font-semibold">Aturan</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {settings.vouchers.map((v) => {
                const isExhausted =
                  v.maxUses !== null && v.usedCount >= v.maxUses
                const isExpired = v.expiresAt !== null && today > v.expiresAt

                const rules: string[] = []
                if (v.maxCopies !== null) rules.push(`Maks. ${v.maxCopies} lbr`)
                if (v.expiresAt) rules.push(`s/d ${v.expiresAt}`)

                return (
                  <tr
                    key={v.id}
                    className="border-b last:border-b-0"
                    style={{
                      borderColor: 'var(--swf-border)',
                      opacity: v.enabled && !isExhausted && !isExpired ? 1 : 0.55
                    }}
                  >
                    <td className="py-3 px-4 font-mono font-bold tracking-wider">
                      {v.code}
                    </td>
                    <td className="py-3 px-4 font-medium">
                      {formatBenefit(v)}
                    </td>
                    <td
                      className="py-3 px-4 font-mono"
                      style={{ color: 'var(--swf-muted)' }}
                    >
                      {v.maxUses === null
                        ? `${v.usedCount} / ∞`
                        : `${v.usedCount} / ${v.maxUses}`}
                    </td>
                    <td
                      className="py-3 px-4"
                      style={{ color: 'var(--swf-muted)' }}
                    >
                      {rules.length > 0 ? rules.join(' • ') : 'Bebas'}
                    </td>
                    <td className="py-3 px-4">
                      {isExhausted ? (
                        <span
                          className="text-[11px] font-semibold"
                          style={{ color: '#DC2626' }}
                        >
                          Habis
                        </span>
                      ) : isExpired ? (
                        <span
                          className="text-[11px] font-semibold"
                          style={{ color: '#DC2626' }}
                        >
                          Kadaluarsa
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => toggleVoucherEnabled(v.id)}
                          className="h-6 px-2.5 rounded-[5px] text-[11px] font-semibold border-0 cursor-pointer"
                          style={{
                            background: v.enabled
                              ? 'var(--swf-coral)'
                              : 'var(--swf-surface-subtle)',
                            color: v.enabled
                              ? 'var(--swf-on-primary)'
                              : 'var(--swf-muted)'
                          }}
                        >
                          {v.enabled ? 'Aktif' : 'Mati'}
                        </button>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(v.code).catch(() => {})
                            onNotify(`Kode ${v.code} disalin`)
                          }}
                          aria-label={`Salin ${v.code}`}
                          className="w-7 h-7 rounded-[6px] grid place-items-center border-0 bg-transparent cursor-pointer"
                          style={{ color: 'var(--swf-muted)' }}
                        >
                          <Copy size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeVoucher(v.id, v.code)}
                          aria-label={`Hapus ${v.code}`}
                          className="w-7 h-7 rounded-[6px] grid place-items-center border-0 bg-transparent cursor-pointer"
                          style={{ color: 'var(--swf-muted)' }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Check,
  Copy,
  Download,
  Eye,
  FolderOpen,
  MessageCircle,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  UploadCloud,
  X
} from 'lucide-react'
import type {
  EventProfile,
  LocalGalleryOverview,
  LocalGallerySession
} from '../../../shared/types'
import { QrCodeBox } from './QrCodeBox'

interface LocalGallerySectionProps {
  events: EventProfile[]
  cardBg: string
  isDark: boolean
  onNotify: (msg: string) => void
}

type SyncFilter = 'all' | 'uploaded' | 'pending'

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB'
  const mb = bytes / (1024 * 1024)
  if (mb < 0.1) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${mb.toFixed(1)} MB`
}

function buildWhatsappUrl(session: LocalGallerySession): string | null {
  const raw = (session.guestWhatsapp || '').replace(/[^\d]/g, '')
  if (raw.length < 9) return null
  const normalized = raw.startsWith('0')
    ? `62${raw.slice(1)}`
    : raw.startsWith('8')
      ? `62${raw}`
      : raw
  const greeting = session.guestName
    ? `Halo ${session.guestName}, `
    : 'Halo, '
  const text = `${greeting}berikut link foto sesi ${session.sessionId} kamu: ${session.qrUrl}`
  return `https://wa.me/${normalized}?text=${encodeURIComponent(text)}`
}

function formatStatusLabel(status: LocalGallerySession['uploadStatus']): string {
  if (status === 'uploaded') return 'Terkirim'
  if (status === 'uploading') return 'Mengunggah...'
  if (status === 'failed') return 'Gagal'
  if (status === 'deleted') return 'Dihapus Cloud'
  return 'Lokal'
}

function formatStatusColor(status: LocalGallerySession['uploadStatus']): string {
  if (status === 'uploaded') return '#15803D'
  if (status === 'failed') return '#DC2626'
  if (status === 'deleted') return '#B45309'
  return 'var(--swf-muted)'
}

export function LocalGallerySection({
  events,
  cardBg,
  isDark,
  onNotify
}: LocalGallerySectionProps) {
  const [overview, setOverview] = useState<LocalGalleryOverview | null>(null)
  const [loading, setLoading] = useState(false)
  const [search, setSearch] = useState('')
  const [eventFilter, setEventFilter] = useState('all')
  const [syncFilter, setSyncFilter] = useState<SyncFilter>('all')

  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [cleaningTemp, setCleaningTemp] = useState(false)
  const [exportingCsv, setExportingCsv] = useState(false)
  const [previewSession, setPreviewSession] =
    useState<LocalGallerySession | null>(null)
  const [qrModalSession, setQrModalSession] =
    useState<LocalGallerySession | null>(null)
  const [qrModalSvg, setQrModalSvg] = useState('')

  const inputBg = isDark ? '#141415' : '#F8F8F6'

  const loadGallery = useCallback(async () => {
    setLoading(true)
    try {
      const data = await window.swfApi.listLocalGallery()
      setOverview(data)
      setSelectedIds((prev) =>
        prev.filter((id) => data.sessions.some((s) => s.sessionId === id))
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadGallery().catch(() => {})
  }, [loadGallery])

  const eventOptions = useMemo(() => {
    const map = new Map<string, string>()
    for (const ev of events) map.set(ev.id, ev.name)
    for (const s of overview?.sessions ?? []) {
      if (s.eventId && !map.has(s.eventId)) {
        map.set(s.eventId, s.eventName || s.eventId)
      }
    }
    return Array.from(map.entries())
  }, [events, overview])

  const filteredSessions = useMemo(() => {
    const list = overview?.sessions ?? []
    const q = search.trim().toLowerCase()
    return list.filter((s) => {
      if (eventFilter === 'regular' && s.eventId) return false
      if (
        eventFilter !== 'all' &&
        eventFilter !== 'regular' &&
        s.eventId !== eventFilter
      ) {
        return false
      }
      if (syncFilter === 'uploaded' && s.uploadStatus !== 'uploaded') {
        return false
      }
      if (syncFilter === 'pending' && s.uploadStatus === 'uploaded') {
        return false
      }
      if (!q) return true
      return (
        s.sessionId.toLowerCase().includes(q) ||
        s.eventName.toLowerCase().includes(q) ||
        s.frameName.toLowerCase().includes(q) ||
        (s.guestName?.toLowerCase().includes(q) ?? false) ||
        (s.guestEmail?.toLowerCase().includes(q) ?? false) ||
        (s.guestWhatsapp?.toLowerCase().includes(q) ?? false)
      )
    })
  }, [overview, search, eventFilter, syncFilter])

  const filteredCopies = useMemo(
    () => filteredSessions.reduce((acc, s) => acc + s.copies, 0),
    [filteredSessions]
  )
  const filteredBytes = useMemo(
    () => filteredSessions.reduce((acc, s) => acc + s.totalBytes, 0),
    [filteredSessions]
  )

  const allFilteredSelected =
    filteredSessions.length > 0 &&
    filteredSessions.every((s) => selectedIds.includes(s.sessionId))

  function toggleSelectAll() {
    if (allFilteredSelected) {
      setSelectedIds((prev) =>
        prev.filter((id) => !filteredSessions.some((s) => s.sessionId === id))
      )
    } else {
      const merged = new Set([
        ...selectedIds,
        ...filteredSessions.map((s) => s.sessionId)
      ])
      setSelectedIds(Array.from(merged))
    }
    setConfirmBulkDelete(false)
  }

  function toggleSelectOne(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    )
    setConfirmBulkDelete(false)
  }

  async function handleReprint(sessionId: string, copies = 1) {
    setBusyId(sessionId)
    try {
      const res = await window.swfApi.reprintLocalSession({ sessionId, copies })
      onNotify(res.message)
    } catch (err) {
      onNotify(`Gagal cetak ulang: ${(err as Error).message}`)
    } finally {
      setBusyId(null)
    }
  }

  async function handleReupload(sessionId: string) {
    setBusyId(sessionId)
    try {
      const res = await window.swfApi.reuploadLocalSession(sessionId)
      onNotify(res.message)
      await loadGallery()
      if (previewSession?.sessionId === sessionId) {
        setPreviewSession((prev) =>
          prev ? { ...prev, uploadStatus: res.status } : null
        )
      }
    } catch (err) {
      onNotify(`Gagal upload ulang: ${(err as Error).message}`)
    } finally {
      setBusyId(null)
    }
  }

  async function handleDeleteOne(sessionId: string) {
    setBusyId(sessionId)
    setConfirmDeleteId(null)
    try {
      await window.swfApi.deleteLocalSessions([sessionId])
      if (previewSession?.sessionId === sessionId) {
        setPreviewSession(null)
      }
      onNotify(`Sesi ${sessionId} dihapus dari laptop`)
      await loadGallery()
    } finally {
      setBusyId(null)
    }
  }

  async function handleBulkDelete() {
    if (selectedIds.length === 0) return
    setConfirmBulkDelete(false)
    setLoading(true)
    try {
      const res = await window.swfApi.deleteLocalSessions(selectedIds)
      setSelectedIds([])
      onNotify(`${res.deletedCount} sesi dihapus dari laptop`)
      await loadGallery()
    } finally {
      setLoading(false)
    }
  }

  async function handleOpenFolder(sessionId: string) {
    const ok = await window.swfApi.openLocalSessionFolder(sessionId)
    if (!ok) {
      onNotify('Folder sesi tidak ditemukan di disk')
    }
  }

  function handleCopyQr(session: LocalGallerySession) {
    void window.swfApi.copyText(session.qrUrl)
    setCopiedId(session.sessionId)
    onNotify(`Link ${session.sessionId} disalin`)
    window.setTimeout(() => {
      setCopiedId((prev) => (prev === session.sessionId ? null : prev))
    }, 1800)
  }

  async function handleOpenQrModal(session: LocalGallerySession) {
    setQrModalSession(session)
    setQrModalSvg('')
    try {
      const svg = await window.swfApi.generateQrSvg(session.qrUrl)
      setQrModalSvg(svg)
    } catch {
      onNotify('Gagal membuat QR Code')
    }
  }

  async function handleCleanupTemp() {
    setCleaningTemp(true)
    try {
      const res = await window.swfApi.cleanupLocalTemp()
      onNotify(
        res.cleaned > 0
          ? `${res.cleaned} folder temp (> 7 hari) dibersihkan`
          : 'Tidak ada file temp > 7 hari'
      )
      await loadGallery()
    } finally {
      setCleaningTemp(false)
    }
  }

  async function handleExportCsv() {
    setExportingCsv(true)
    try {
      const res = await window.swfApi.exportLocalGalleryCsv(eventFilter)
      if (!res.canceled) {
        onNotify(`Laporan CSV tersimpan (${res.rowCount ?? 0} sesi)`)
      }
    } finally {
      setExportingCsv(false)
    }
  }

  return (
    <div className="max-w-[860px] space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-semibold m-0 tracking-tight">
          Galeri Lokal
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exportingCsv || filteredSessions.length === 0}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[8px] text-xs font-semibold border cursor-pointer disabled:opacity-40"
            style={{
              background: 'transparent',
              borderColor: 'var(--swf-border)',
              color: 'var(--swf-ink)'
            }}
          >
            <Download size={13} />
            Export CSV
          </button>
          <button
            type="button"
            disabled={cleaningTemp}
            onClick={handleCleanupTemp}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[8px] text-xs font-semibold border cursor-pointer disabled:opacity-40"
            style={{
              background: 'transparent',
              borderColor: 'var(--swf-border)',
              color: 'var(--swf-ink)'
            }}
          >
            <Sparkles size={13} />
            {cleaningTemp ? 'Membersihkan...' : 'Bersihkan > 7 Hari'}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={loadGallery}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[8px] text-xs font-semibold border-0 cursor-pointer disabled:opacity-50"
            style={{
              background: 'var(--swf-coral)',
              color: 'var(--swf-on-primary)'
            }}
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            Muat Ulang
          </button>
        </div>
      </div>

      {/* 3-stat strip */}
      <div
        className="grid grid-cols-3 rounded-[10px] border divide-x"
        style={{
          background: cardBg,
          borderColor: 'var(--swf-border)'
        }}
      >
        <div className="p-4" style={{ borderColor: 'var(--swf-border)' }}>
          <span
            className="text-xs block"
            style={{ color: 'var(--swf-muted)' }}
          >
            Total Sesi
          </span>
          <strong className="font-display text-2xl font-semibold">
            {filteredSessions.length}
          </strong>
        </div>
        <div className="p-4" style={{ borderColor: 'var(--swf-border)' }}>
          <span
            className="text-xs block"
            style={{ color: 'var(--swf-muted)' }}
          >
            Total Cetak
          </span>
          <strong className="font-display text-2xl font-semibold">
            {filteredCopies} lembar
          </strong>
        </div>
        <div className="p-4" style={{ borderColor: 'var(--swf-border)' }}>
          <span
            className="text-xs block"
            style={{ color: 'var(--swf-muted)' }}
          >
            Penyimpanan Lokal
          </span>
          <strong className="font-display text-2xl font-semibold">
            {formatBytes(filteredBytes)}
          </strong>
        </div>
      </div>

      {/* Search, Event Filter, Sync Filter & Bulk Delete */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          <div className="relative flex-1 min-w-[180px] max-w-[260px]">
            <Search
              size={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
              style={{ color: 'var(--swf-muted)' }}
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari SWF-XXXXX atau event..."
              className="w-full h-9 pl-8 pr-3 rounded-[8px] border text-xs outline-none"
              style={{
                background: inputBg,
                borderColor: 'var(--swf-border)',
                color: 'var(--swf-ink)'
              }}
            />
          </div>

          <select
            value={eventFilter}
            onChange={(e) => setEventFilter(e.target.value)}
            className="h-9 px-2.5 rounded-[8px] border text-xs font-medium outline-none"
            style={{
              background: inputBg,
              borderColor: 'var(--swf-border)',
              color: 'var(--swf-ink)'
            }}
          >
            <option value="all">Semua Event</option>
            <option value="regular">Sesi Reguler</option>
            {eventOptions.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>

          <div
            className="inline-flex p-0.5 rounded-[8px] gap-0.5"
            style={{ background: 'var(--swf-surface-subtle)' }}
          >
            {(
              [
                { id: 'all', label: 'Semua' },
                { id: 'uploaded', label: 'Terkirim' },
                { id: 'pending', label: 'Belum Sync' }
              ] as const
            ).map((opt) => {
              const active = syncFilter === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSyncFilter(opt.id)}
                  className="h-8 px-2.5 rounded-[6px] text-[11px] font-semibold border-0 cursor-pointer"
                  style={{
                    background: active ? 'var(--swf-coral)' : 'transparent',
                    color: active ? 'var(--swf-on-primary)' : 'var(--swf-muted)'
                  }}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {filteredSessions.length > 0 && (
            <button
              type="button"
              onClick={toggleSelectAll}
              className="h-9 px-3 rounded-[8px] text-xs font-medium border cursor-pointer"
              style={{
                background: 'transparent',
                borderColor: 'var(--swf-border)',
                color: 'var(--swf-ink)'
              }}
            >
              {allFilteredSelected ? 'Batal Pilih' : 'Pilih Semua'}
            </button>
          )}

          {selectedIds.length > 0 &&
            (confirmBulkDelete ? (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleBulkDelete}
                  className="h-9 px-3 rounded-[8px] text-xs font-semibold border-0 cursor-pointer text-white"
                  style={{ background: '#DC2626' }}
                >
                  Yakin Hapus ({selectedIds.length})
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmBulkDelete(false)}
                  className="h-9 px-2.5 rounded-[8px] text-xs border cursor-pointer"
                  style={{
                    background: 'transparent',
                    borderColor: 'var(--swf-border)',
                    color: 'var(--swf-ink)'
                  }}
                >
                  Batal
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmBulkDelete(true)}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[8px] text-xs font-semibold border cursor-pointer"
                style={{
                  background: 'transparent',
                  borderColor: '#DC2626',
                  color: '#DC2626'
                }}
              >
                <Trash2 size={13} />
                Hapus ({selectedIds.length})
              </button>
            ))}
        </div>
      </div>

      {/* Session List */}
      {loading && !overview ? (
        <div
          className="rounded-[10px] border p-12 text-center text-xs"
          style={{
            background: cardBg,
            borderColor: 'var(--swf-border)',
            color: 'var(--swf-muted)'
          }}
        >
          Memuat galeri lokal...
        </div>
      ) : filteredSessions.length === 0 ? (
        <div
          className="rounded-[10px] border p-12 text-center text-xs"
          style={{
            background: cardBg,
            borderColor: 'var(--swf-border)',
            color: 'var(--swf-muted)'
          }}
        >
          {(overview?.sessions.length ?? 0) === 0
            ? 'Belum ada sesi foto tersimpan di laptop ini.'
            : 'Tidak ada sesi yang cocok dengan filter pencarian.'}
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredSessions.map((session) => {
            const isSelected = selectedIds.includes(session.sessionId)
            const isBusy = busyId === session.sessionId
            const isConfirming = confirmDeleteId === session.sessionId

            return (
              <div
                key={session.sessionId}
                className="flex items-center justify-between gap-4 rounded-[10px] border px-4 py-3 transition-colors"
                style={{
                  background: cardBg,
                  borderColor: isSelected
                    ? 'var(--swf-coral)'
                    : 'var(--swf-border)'
                }}
              >
                {/* Left: Checkbox + Strip Thumbnail + Meta */}
                <div className="flex items-center gap-3.5 min-w-0">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggleSelectOne(session.sessionId)}
                    aria-label={`Pilih ${session.sessionId}`}
                    className="w-4 h-4 shrink-0 cursor-pointer accent-black"
                  />

                  <button
                    type="button"
                    onClick={() => setPreviewSession(session)}
                    disabled={!session.stripUrl}
                    className="w-[48px] h-[72px] shrink-0 rounded-[4px] overflow-hidden border p-0 cursor-pointer disabled:cursor-default"
                    style={{
                      background: isDark ? '#101012' : '#E5E5E1',
                      borderColor: 'var(--swf-border)'
                    }}
                    title="Lihat Preview"
                  >
                    {session.stripUrl ? (
                      <img
                        src={session.stripUrl}
                        alt={session.sessionId}
                        loading="lazy"
                        className="w-full h-full object-cover block"
                      />
                    ) : (
                      <span
                        className="text-[10px]"
                        style={{ color: 'var(--swf-muted)' }}
                      >
                        —
                      </span>
                    )}
                  </button>

                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs font-bold">
                        {session.sessionId}
                      </span>
                      <span
                        className="text-[11px] font-semibold"
                        style={{
                          color: formatStatusColor(session.uploadStatus)
                        }}
                      >
                        {formatStatusLabel(session.uploadStatus)}
                      </span>
                      <span
                        className="text-[11px]"
                        style={{ color: 'var(--swf-muted)' }}
                      >
                        · {session.copies}× cetak ·{' '}
                        {session.rawPhotoUrls.length} pose ·{' '}
                        {formatBytes(session.totalBytes)}
                      </span>
                    </div>

                    <div className="text-sm font-semibold truncate">
                      {session.eventName}
                      <span
                        className="font-normal text-xs ml-1.5"
                        style={{ color: 'var(--swf-muted)' }}
                      >
                        · {session.frameName}
                      </span>
                    </div>

                    {(session.guestName ||
                      session.guestWhatsapp ||
                      session.guestEmail) && (
                      <div
                        className="text-[11px] truncate"
                        style={{ color: 'var(--swf-ink)' }}
                      >
                        {[
                          session.guestName,
                          session.guestWhatsapp,
                          session.guestEmail
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    )}

                    <div
                      className="text-[11px]"
                      style={{ color: 'var(--swf-muted)' }}
                    >
                      {new Date(session.printedAt).toLocaleString('id-ID', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit'
                      })}
                    </div>
                  </div>
                </div>

                {/* Right: 5 Actions */}
                <div className="flex items-center gap-1.5 shrink-0">
                  {session.stripUrl && (
                    <button
                      type="button"
                      onClick={() => setPreviewSession(session)}
                      title="Preview Foto"
                      className="inline-flex items-center justify-center w-8 h-8 rounded-[7px] border cursor-pointer"
                      style={{
                        background: 'transparent',
                        borderColor: 'var(--swf-border)',
                        color: 'var(--swf-ink)'
                      }}
                    >
                      <Eye size={13} />
                    </button>
                  )}

                  {session.hasLocalFiles && session.uploadStatus !== 'uploaded' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleReupload(session.sessionId)}
                      title="Upload Ulang ke Cloud"
                      className="inline-flex items-center gap-1 h-8 px-2.5 rounded-[7px] text-[11px] font-semibold border cursor-pointer disabled:opacity-35"
                      style={{
                        background: 'transparent',
                        borderColor: 'var(--swf-border)',
                        color: 'var(--swf-ink)'
                      }}
                    >
                      <UploadCloud size={12} />
                      {isBusy ? '...' : 'Upload'}
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isBusy || !session.printPath}
                    onClick={() => handleReprint(session.sessionId, 1)}
                    title="Cetak Ulang (1 Lembar)"
                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded-[7px] text-[11px] font-semibold border cursor-pointer disabled:opacity-35"
                    style={{
                      background: 'transparent',
                      borderColor: 'var(--swf-border)',
                      color: 'var(--swf-ink)'
                    }}
                  >
                    <Printer size={12} />
                    {isBusy ? '...' : 'Cetak'}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleOpenQrModal(session)}
                    title="Tampilkan QR Sesi"
                    className="inline-flex items-center justify-center w-8 h-8 rounded-[7px] border cursor-pointer"
                    style={{
                      background: 'transparent',
                      borderColor: 'var(--swf-border)',
                      color: 'var(--swf-ink)'
                    }}
                  >
                    <QrCode size={13} />
                  </button>

                  {buildWhatsappUrl(session) && (
                    <button
                      type="button"
                      onClick={() => {
                        const url = buildWhatsappUrl(session)
                        if (url) {
                          void window.swfApi.openExternalUrl(url)
                        }
                      }}
                      title={`Kirim Link via WhatsApp (${session.guestWhatsapp})`}
                      className="inline-flex items-center gap-1 h-8 px-2.5 rounded-[7px] text-[11px] font-semibold border cursor-pointer"
                      style={{
                        background: 'transparent',
                        borderColor: 'var(--swf-border)',
                        color: '#16A34A'
                      }}
                    >
                      <MessageCircle size={12} />
                      WA
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleCopyQr(session)}
                    title="Salin Link QR"
                    className="inline-flex items-center justify-center w-8 h-8 rounded-[7px] border cursor-pointer"
                    style={{
                      background: 'transparent',
                      borderColor: 'var(--swf-border)',
                      color: 'var(--swf-ink)'
                    }}
                  >
                    {copiedId === session.sessionId ? (
                      <Check size={13} />
                    ) : (
                      <Copy size={13} />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleOpenFolder(session.sessionId)}
                    title="Buka Folder Lokal"
                    className="inline-flex items-center justify-center w-8 h-8 rounded-[7px] border cursor-pointer"
                    style={{
                      background: 'transparent',
                      borderColor: 'var(--swf-border)',
                      color: 'var(--swf-ink)'
                    }}
                  >
                    <FolderOpen size={13} />
                  </button>

                  {isConfirming ? (
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDeleteOne(session.sessionId)}
                        className="h-8 px-2.5 rounded-[7px] text-[11px] font-semibold border-0 cursor-pointer text-white"
                        style={{ background: '#DC2626' }}
                      >
                        Yakin?
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="h-8 px-2 rounded-[7px] text-[11px] border cursor-pointer"
                        style={{
                          background: 'transparent',
                          borderColor: 'var(--swf-border)',
                          color: 'var(--swf-muted)'
                        }}
                      >
                        Batal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setConfirmDeleteId(session.sessionId)}
                      title="Hapus Sesi Lokal"
                      className="inline-flex items-center justify-center w-8 h-8 rounded-[7px] border cursor-pointer"
                      style={{
                        background: 'transparent',
                        borderColor: 'var(--swf-border)',
                        color: '#DC2626'
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Preview Modal (Strip + Individual Poses + Quick Reprint) */}
      {previewSession && (
        <div
          className="fixed inset-0 z-[60] grid place-items-center p-6"
          style={{ background: 'rgba(0,0,0,0.68)' }}
          onClick={() => setPreviewSession(null)}
        >
          <div
            className="w-full max-w-[820px] max-h-[86vh] rounded-[12px] border flex flex-col overflow-hidden"
            style={{
              background: isDark ? '#18181A' : '#FAFAF8',
              borderColor: 'var(--swf-border)',
              color: 'var(--swf-ink)'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="flex items-center justify-between px-5 py-3.5 border-b"
              style={{ borderColor: 'var(--swf-border)' }}
            >
              <div>
                <div className="font-mono text-sm font-bold">
                  {previewSession.sessionId} · {previewSession.eventName}
                </div>
                <div
                  className="text-xs"
                  style={{ color: 'var(--swf-muted)' }}
                >
                  {previewSession.frameName} · {previewSession.copies}× cetak ·{' '}
                  {formatBytes(previewSession.totalBytes)}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {previewSession.hasLocalFiles &&
                  previewSession.uploadStatus !== 'uploaded' && (
                    <button
                      type="button"
                      disabled={busyId === previewSession.sessionId}
                      onClick={() => handleReupload(previewSession.sessionId)}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[7px] text-xs font-semibold border cursor-pointer disabled:opacity-40"
                      style={{
                        background: 'transparent',
                        borderColor: 'var(--swf-border)',
                        color: 'var(--swf-ink)'
                      }}
                    >
                      <UploadCloud size={13} />
                      {busyId === previewSession.sessionId
                        ? 'Mengunggah...'
                        : 'Upload Ulang'}
                    </button>
                  )}
                <button
                  type="button"
                  disabled={!previewSession.printPath || busyId === previewSession.sessionId}
                  onClick={() => handleReprint(previewSession.sessionId, 1)}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[7px] text-xs font-semibold border-0 cursor-pointer disabled:opacity-40"
                  style={{
                    background: 'var(--swf-coral)',
                    color: 'var(--swf-on-primary)'
                  }}
                >
                  <Printer size={13} />
                  Cetak Ulang
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenQrModal(previewSession)}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[7px] text-xs font-semibold border cursor-pointer"
                  style={{
                    background: 'transparent',
                    borderColor: 'var(--swf-border)',
                    color: 'var(--swf-ink)'
                  }}
                >
                  <QrCode size={13} />
                  QR Sesi
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenFolder(previewSession.sessionId)}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[7px] text-xs font-semibold border cursor-pointer"
                  style={{
                    background: 'transparent',
                    borderColor: 'var(--swf-border)',
                    color: 'var(--swf-ink)'
                  }}
                >
                  <FolderOpen size={13} />
                  Folder
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewSession(null)}
                  aria-label="Tutup Preview"
                  className="w-8 h-8 rounded-[7px] grid place-items-center border cursor-pointer"
                  style={{
                    background: 'transparent',
                    borderColor: 'var(--swf-border)',
                    color: 'var(--swf-ink)'
                  }}
                >
                  <X size={15} />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-[260px_1fr] gap-5 p-5 overflow-y-auto">
              {/* Left: Photo Strip (or looping Live Photo Video if available) */}
              <div className="flex flex-col items-center">
                {previewSession.liveVideoUrl ? (
                  <video
                    src={previewSession.liveVideoUrl}
                    poster={previewSession.stripUrl ?? undefined}
                    autoPlay
                    loop
                    muted
                    playsInline
                    className="w-full max-h-[420px] object-contain rounded-[4px] shadow-xl"
                  />
                ) : previewSession.stripUrl ? (
                  <img
                    src={previewSession.stripUrl}
                    alt={previewSession.sessionId}
                    className="w-full max-h-[420px] object-contain rounded-[4px] shadow-xl"
                  />
                ) : (
                  <div
                    className="w-full aspect-[2/3] grid place-items-center rounded-[6px] border text-xs"
                    style={{
                      borderColor: 'var(--swf-border)',
                      color: 'var(--swf-muted)'
                    }}
                  >
                    Strip tidak tersedia
                  </div>
                )}
              </div>

              {/* Right: Individual Poses */}
              <div className="space-y-3">
                <div className="text-xs font-semibold">
                  Foto Individual ({previewSession.rawPhotoUrls.length} Pose)
                </div>
                {previewSession.rawPhotoUrls.length === 0 ? (
                  <div
                    className="rounded-[8px] border p-6 text-center text-xs"
                    style={{
                      borderColor: 'var(--swf-border)',
                      color: 'var(--swf-muted)'
                    }}
                  >
                    Tidak ada file pose mentah tersimpan di folder sesi ini.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    {previewSession.rawPhotoUrls.map((url, idx) => (
                      <div
                        key={url}
                        className="rounded-[8px] overflow-hidden border"
                        style={{ borderColor: 'var(--swf-border)' }}
                      >
                        <img
                          src={url}
                          alt={`Pose ${idx + 1}`}
                          className="w-full aspect-[4/3] object-cover block"
                        />
                        <div
                          className="px-2.5 py-1.5 text-[11px] font-medium"
                          style={{ color: 'var(--swf-muted)' }}
                        >
                          Pose {String(idx + 1).padStart(2, '0')}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Session QR Modal (for guests returning to re-scan) */}
      {qrModalSession && (
        <div
          className="fixed inset-0 z-[70] grid place-items-center p-6"
          style={{ background: 'rgba(0,0,0,0.72)' }}
          onClick={() => setQrModalSession(null)}
        >
          <div
            className="w-full max-w-[390px] rounded-[14px] border p-6 flex flex-col items-center text-center"
            style={{
              background: isDark ? '#18181A' : '#FFFFFF',
              borderColor: 'var(--swf-border)',
              color: 'var(--swf-ink)'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-full flex items-center justify-between mb-4">
              <div className="text-left">
                <div className="font-mono text-sm font-bold">
                  {qrModalSession.sessionId}
                </div>
                <div
                  className="text-xs truncate max-w-[260px]"
                  style={{ color: 'var(--swf-muted)' }}
                >
                  {qrModalSession.eventName} · {qrModalSession.frameName}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setQrModalSession(null)}
                aria-label="Tutup QR"
                className="w-8 h-8 rounded-[7px] grid place-items-center border cursor-pointer"
                style={{
                  background: 'transparent',
                  borderColor: 'var(--swf-border)',
                  color: 'var(--swf-ink)'
                }}
              >
                <X size={15} />
              </button>
            </div>

            <QrCodeBox
              svg={qrModalSvg}
              size={250}
              badgeText="SWF"
              label={`QR Sesi ${qrModalSession.sessionId}`}
            />

            <p
              className="mt-4 mb-0 text-xs font-mono break-all"
              style={{ color: 'var(--swf-muted)' }}
            >
              {qrModalSession.qrUrl.replace(/^https?:\/\//, '')}
            </p>

            {qrModalSession.uploadStatus !== 'uploaded' && (
              <p
                className="mt-2 mb-0 text-[11px] font-medium"
                style={{ color: '#B45309' }}
              >
                Status cloud: {formatStatusLabel(qrModalSession.uploadStatus)} — pastikan sesi sudah terunggah agar bisa dibuka dari HP tamu.
              </p>
            )}

            <div className="mt-5 w-full grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleCopyQr(qrModalSession)}
                className="inline-flex items-center justify-center gap-1.5 h-10 rounded-[8px] text-xs font-semibold border cursor-pointer"
                style={{
                  background: 'transparent',
                  borderColor: 'var(--swf-border)',
                  color: 'var(--swf-ink)'
                }}
              >
                <Copy size={13} />
                Salin Link
              </button>
              <button
                type="button"
                onClick={() => setQrModalSession(null)}
                className="h-10 rounded-[8px] text-xs font-semibold border-0 cursor-pointer"
                style={{
                  background: 'var(--swf-coral)',
                  color: 'var(--swf-on-primary)'
                }}
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

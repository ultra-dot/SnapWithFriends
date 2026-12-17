import { useCallback, useEffect, useState } from 'react'
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  PlugZap,
  RefreshCw,
  RotateCcw,
  Server,
  Trash2
} from 'lucide-react'
import type {
  BoothSettings,
  CloudSyncProtocol,
  CloudSyncStatus,
  UploadJobRecord
} from '../../../shared/types'

interface CloudSyncSectionProps {
  settings: BoothSettings
  cardBg: string
  isDark: boolean
  onUpdateSettings: (patch: Partial<BoothSettings>) => Promise<void>
  onNotify: (msg: string) => void
}

function formatStatusLabel(status: UploadJobRecord['status']): string {
  if (status === 'uploaded') return 'Terkirim'
  if (status === 'uploading') return 'Mengunggah...'
  if (status === 'failed') return 'Gagal'
  if (status === 'deleted') return 'Dihapus'
  return 'Menunggu'
}

function formatStatusColor(status: UploadJobRecord['status']): string {
  if (status === 'uploaded') return '#15803D'
  if (status === 'failed') return '#DC2626'
  if (status === 'deleted') return '#B45309'
  return 'var(--swf-muted)'
}

export function CloudSyncSection({
  settings,
  cardBg,
  isDark,
  onUpdateSettings,
  onNotify
}: CloudSyncSectionProps) {
  const cfg = settings.cloudSync

  const [galleryBaseUrl, setGalleryBaseUrl] = useState(cfg.galleryBaseUrl)
  const [apiBaseUrl, setApiBaseUrl] = useState(cfg.apiBaseUrl)
  const [apiKey, setApiKey] = useState(cfg.apiKey)
  const [showKey, setShowKey] = useState(false)
  const [syncProtocol, setSyncProtocol] = useState<CloudSyncProtocol>(
    cfg.syncProtocol
  )
  const [cloudEnabled, setCloudEnabled] = useState(cfg.enabled)
  const [includeRawPhotos, setIncludeRawPhotos] = useState(cfg.includeRawPhotos)
  const [defaultVenue, setDefaultVenue] = useState(cfg.defaultVenue)
  const [localServerEnabled, setLocalServerEnabled] = useState(
    cfg.localServerEnabled
  )
  const [localServerPort, setLocalServerPort] = useState(
    String(cfg.localServerPort)
  )

  const [status, setStatus] = useState<CloudSyncStatus | null>(null)
  const [jobs, setJobs] = useState<UploadJobRecord[]>([])
  const [syncing, setSyncing] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{
    ok: boolean
    message: string
  } | null>(null)
  const [copiedEnv, setCopiedEnv] = useState(false)

  const inputBg = isDark ? '#141415' : '#F8F8F6'

  const refreshQueue = useCallback(async () => {
    const [nextStatus, nextJobs] = await Promise.all([
      window.swfApi.getSyncStatus(),
      window.swfApi.listUploadJobs()
    ])
    setStatus(nextStatus)
    setJobs(nextJobs)
  }, [])

  useEffect(() => {
    refreshQueue().catch(() => {})
    const timer = window.setInterval(() => {
      refreshQueue().catch(() => {})
    }, 5000)
    return () => window.clearInterval(timer)
  }, [refreshQueue])

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault()
    const cleanPort = Math.max(
      1024,
      Math.min(65535, Number.parseInt(localServerPort.replace(/\D/g, ''), 10) || 4000)
    )
    const cleanGallery =
      galleryBaseUrl.trim().replace(/\/+$/, '') || 'https://swfriends.my.id'
    const cleanApi = apiBaseUrl.trim().replace(/\/+$/, '')

    await onUpdateSettings({
      cloudSync: {
        enabled: cloudEnabled,
        galleryBaseUrl: cleanGallery,
        apiBaseUrl: cleanApi,
        apiKey: apiKey.trim(),
        syncProtocol,
        includeRawPhotos,
        localServerEnabled,
        localServerPort: cleanPort,
        defaultVenue: defaultVenue.trim()
      }
    })
    setGalleryBaseUrl(cleanGallery)
    setApiBaseUrl(cleanApi)
    setLocalServerPort(String(cleanPort))
    await refreshQueue()
    onNotify('Konfigurasi cloud & galeri tersimpan')
  }

  async function handleToggleLocalServer(nextEnabled: boolean) {
    setLocalServerEnabled(nextEnabled)
    const cleanPort = Math.max(
      1024,
      Math.min(65535, Number.parseInt(localServerPort.replace(/\D/g, ''), 10) || 4000)
    )
    await onUpdateSettings({
      cloudSync: {
        ...settings.cloudSync,
        localServerEnabled: nextEnabled,
        localServerPort: cleanPort
      }
    })
    await refreshQueue()
    onNotify(nextEnabled ? 'Server galeri lokal aktif' : 'Server galeri lokal dimatikan')
  }

  async function handleTriggerSync() {
    setSyncing(true)
    try {
      const next = await window.swfApi.triggerSyncNow()
      setStatus(next)
      const list = await window.swfApi.listUploadJobs()
      setJobs(list)
      onNotify('Sinkronisasi dijalankan')
    } finally {
      setSyncing(false)
    }
  }

  async function handleRetryJob(sessionId: string) {
    await window.swfApi.retryUploadJob(sessionId)
    await refreshQueue()
    onNotify(`Ulangi upload ${sessionId}`)
  }

  async function handleRetryAll() {
    const res = await window.swfApi.retryAllFailedUploads()
    await refreshQueue()
    onNotify(`${res.retried} sesi dijadwalkan ulang`)
  }

  async function handleClearCompleted() {
    const res = await window.swfApi.clearCompletedUploads()
    setStatus(res.status)
    const list = await window.swfApi.listUploadJobs()
    setJobs(list)
    onNotify(
      res.cleared > 0
        ? `${res.cleared} riwayat selesai dibersihkan dari antrean`
        : 'Tidak ada riwayat selesai di antrean'
    )
  }

  async function handleTestConnection() {
    setTesting(true)
    setTestResult(null)
    try {
      const targetUrl =
        apiBaseUrl.trim() || status?.localServerUrl || 'http://localhost:4000'
      const res = await window.swfApi.testCloudConnection({
        apiBaseUrl: targetUrl,
        apiKey: apiKey.trim()
      })
      setTestResult({ ok: res.ok, message: res.message })
    } finally {
      setTesting(false)
    }
  }

  function handleCopyEnv() {
    const port =
      Number.parseInt(localServerPort.replace(/\D/g, ''), 10) || 4000
    const snippet = `GALLERY_API_BASE_URL=http://localhost:${port}`
    navigator.clipboard?.writeText(snippet).catch(() => {})
    setCopiedEnv(true)
    onNotify('Snippet .env.local disalin')
    window.setTimeout(() => setCopiedEnv(false), 1800)
  }

  const pendingCount =
    (status?.counts.pending ?? 0) + (status?.counts.uploading ?? 0)
  const uploadedCount = status?.counts.uploaded ?? 0
  const deletedCount = status?.counts.deleted ?? 0
  const failedCount = status?.counts.failed ?? 0
  const completedCount = uploadedCount + deletedCount
  const previewQrUrl = `${(galleryBaseUrl.trim() || 'https://www.swfriends.my.id').replace(/\/+$/, '')}/g/SWF-7K9P2`

  return (
    <div className="max-w-[780px] space-y-6">
      <div className="flex items-center justify-between gap-4">
        <h2 className="font-display text-2xl font-bold m-0 tracking-[-0.02em]">
          Cloud & Galeri
        </h2>
        <div className="flex items-center gap-2">
          {completedCount > 0 && (
            <button
              type="button"
              onClick={handleClearCompleted}
              title="Kosongkan baris Terkirim & Dihapus dari antrean SQLite (foto lokal tetap aman)"
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[8px] text-xs font-semibold border cursor-pointer"
              style={{
                background: 'transparent',
                borderColor: 'var(--swf-border)',
                color: 'var(--swf-ink)'
              }}
            >
              <Trash2 size={13} />
              Bersihkan Selesai ({completedCount})
            </button>
          )}
          {failedCount > 0 && (
            <button
              type="button"
              onClick={handleRetryAll}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[8px] text-xs font-semibold border cursor-pointer"
              style={{
                background: 'transparent',
                borderColor: 'var(--swf-border)',
                color: 'var(--swf-ink)'
              }}
            >
              <RotateCcw size={13} />
              Retry Gagal ({failedCount})
            </button>
          )}
          <button
            type="button"
            onClick={handleTriggerSync}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[8px] text-xs font-semibold border-0 cursor-pointer disabled:opacity-50"
            style={{
              background: 'var(--swf-coral)',
              color: 'var(--swf-on-primary)'
            }}
          >
            <RefreshCw size={13} className={syncing ? 'animate-spin' : ''} />
            Sync Sekarang
          </button>
        </div>
      </div>

      {/* Queue Stats */}
      <div className="grid grid-cols-3 gap-3">
        <div
          className="rounded-[10px] border px-4 py-3.5"
          style={{ background: cardBg, borderColor: 'var(--swf-border)' }}
        >
          <div className="text-xs font-medium" style={{ color: 'var(--swf-muted)' }}>
            Menunggu Upload
          </div>
          <div className="font-display text-2xl font-bold mt-1">{pendingCount}</div>
        </div>
        <div
          className="rounded-[10px] border px-4 py-3.5"
          style={{ background: cardBg, borderColor: 'var(--swf-border)' }}
        >
          <div className="text-xs font-medium" style={{ color: 'var(--swf-muted)' }}>
            Terkirim ke Cloud
          </div>
          <div className="font-display text-2xl font-bold mt-1">
            {uploadedCount}
            {deletedCount > 0 && (
              <span
                className="text-xs font-medium ml-1.5"
                style={{ color: 'var(--swf-muted)' }}
              >
                ({deletedCount} dihapus)
              </span>
            )}
          </div>
        </div>
        <div
          className="rounded-[10px] border px-4 py-3.5"
          style={{ background: cardBg, borderColor: 'var(--swf-border)' }}
        >
          <div className="text-xs font-medium" style={{ color: 'var(--swf-muted)' }}>
            Perlu Retry
          </div>
          <div
            className="font-display text-2xl font-bold mt-1"
            style={{ color: failedCount > 0 ? '#DC2626' : 'var(--swf-ink)' }}
          >
            {failedCount}
          </div>
        </div>
      </div>

      {/* Built-in Local Gallery Server for Next.js Dev / LAN */}
      <div
        className="rounded-[12px] border p-5 space-y-4"
        style={{ background: cardBg, borderColor: 'var(--swf-border)' }}
      >
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Server size={16} />
            <div>
              <div className="text-sm font-semibold">
                Server Galeri Lokal (Dev / LAN)
              </div>
              <div className="text-xs mt-0.5" style={{ color: 'var(--swf-muted)' }}>
                {status?.localServerRunning && status.localServerUrl
                  ? `Aktif di ${status.localServerUrl} — langsung melayani GET /sessions/:kode`
                  : 'Nonaktif'}
              </div>
            </div>
          </div>
          <div
            className="inline-flex p-1 rounded-[9px] gap-1"
            style={{ background: 'var(--swf-surface-subtle)' }}
          >
            {[
              { value: true, label: 'Aktif' },
              { value: false, label: 'Mati' }
            ].map((opt) => {
              const active = localServerEnabled === opt.value
              return (
                <button
                  key={String(opt.value)}
                  type="button"
                  onClick={() => handleToggleLocalServer(opt.value)}
                  className="h-8 px-3 rounded-[7px] text-xs font-semibold border-0 cursor-pointer"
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

        <div
          className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-[8px] border"
          style={{
            background: inputBg,
            borderColor: 'var(--swf-border)'
          }}
        >
          <code className="text-xs font-mono truncate">
            GALLERY_API_BASE_URL=http://localhost:
            {Number.parseInt(localServerPort.replace(/\D/g, ''), 10) || 4000}
          </code>
          <button
            type="button"
            onClick={handleCopyEnv}
            className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[6px] text-[11px] font-semibold border cursor-pointer shrink-0"
            style={{
              background: 'transparent',
              borderColor: 'var(--swf-border)',
              color: 'var(--swf-ink)'
            }}
          >
            {copiedEnv ? <Check size={12} /> : <Copy size={12} />}
            {copiedEnv ? 'Tersalin' : 'Salin .env'}
          </button>
        </div>
      </div>

      {/* Cloud Configuration Form */}
      <form
        onSubmit={handleSaveConfig}
        className="rounded-[12px] border p-5 space-y-4"
        style={{ background: cardBg, borderColor: 'var(--swf-border)' }}
      >
        <div className="flex items-center justify-between gap-4">
          <div className="text-sm font-semibold">Konfigurasi Galeri & Cloud</div>
          <div
            className="inline-flex p-1 rounded-[9px] gap-1"
            style={{ background: 'var(--swf-surface-subtle)' }}
          >
            {[
              { value: true, label: 'Auto Upload On' },
              { value: false, label: 'Offline Only' }
            ].map((opt) => {
              const active = cloudEnabled === opt.value
              return (
                <button
                  key={String(opt.value)}
                  type="button"
                  onClick={() => setCloudEnabled(opt.value)}
                  className="h-8 px-3 rounded-[7px] text-xs font-semibold border-0 cursor-pointer"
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

        <div className="grid grid-cols-2 gap-4">
          <label className="block">
            <span
              className="block text-xs font-medium mb-1.5"
              style={{ color: 'var(--swf-muted)' }}
            >
              Domain Galeri QR
            </span>
            <input
              type="url"
              value={galleryBaseUrl}
              onChange={(e) => setGalleryBaseUrl(e.target.value)}
              placeholder="https://swfriends.my.id"
              className="w-full h-10 px-3 rounded-[8px] border text-xs font-mono outline-none"
              style={{
                background: inputBg,
                borderColor: 'var(--swf-border)',
                color: 'var(--swf-ink)'
              }}
            />
            <span
              className="block text-[11px] font-mono mt-1 truncate"
              style={{ color: 'var(--swf-muted)' }}
            >
              QR: {previewQrUrl}
            </span>
          </label>

          <label className="block">
            <span
              className="block text-xs font-medium mb-1.5"
              style={{ color: 'var(--swf-muted)' }}
            >
              Backend API Base URL
            </span>
            <input
              type="url"
              value={apiBaseUrl}
              onChange={(e) => setApiBaseUrl(e.target.value)}
              placeholder="https://api.swfriends.my.id"
              className="w-full h-10 px-3 rounded-[8px] border text-xs font-mono outline-none"
              style={{
                background: inputBg,
                borderColor: 'var(--swf-border)',
                color: 'var(--swf-ink)'
              }}
            />
          </label>
        </div>

        <div className="grid grid-cols-[1fr_140px] gap-4">
          <label className="block">
            <span
              className="block text-xs font-medium mb-1.5"
              style={{ color: 'var(--swf-muted)' }}
            >
              API Key / Bearer Token
            </span>
            <div className="relative">
              <input
                type={showKey ? 'text' : 'password'}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="Opsional (GALLERY_API_KEY)"
                className="w-full h-10 pl-3 pr-9 rounded-[8px] border text-xs font-mono outline-none"
                style={{
                  background: inputBg,
                  borderColor: 'var(--swf-border)',
                  color: 'var(--swf-ink)'
                }}
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 grid place-items-center border-0 bg-transparent cursor-pointer"
                style={{ color: 'var(--swf-muted)' }}
                aria-label="Tampilkan API Key"
              >
                {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
          </label>

          <label className="block">
            <span
              className="block text-xs font-medium mb-1.5"
              style={{ color: 'var(--swf-muted)' }}
            >
              Port Lokal
            </span>
            <input
              type="text"
              inputMode="numeric"
              value={localServerPort}
              onChange={(e) =>
                setLocalServerPort(e.target.value.replace(/\D/g, '').slice(0, 5))
              }
              className="w-full h-10 px-3 rounded-[8px] border text-xs font-mono outline-none"
              style={{
                background: inputBg,
                borderColor: 'var(--swf-border)',
                color: 'var(--swf-ink)'
              }}
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <label className="block">
            <span
              className="block text-xs font-medium mb-1.5"
              style={{ color: 'var(--swf-muted)' }}
            >
              Venue Default (tampil di galeri)
            </span>
            <input
              type="text"
              value={defaultVenue}
              onChange={(e) => setDefaultVenue(e.target.value)}
              placeholder="Contoh: Jakarta"
              className="w-full h-10 px-3 rounded-[8px] border text-xs outline-none"
              style={{
                background: inputBg,
                borderColor: 'var(--swf-border)',
                color: 'var(--swf-ink)'
              }}
            />
          </label>

          <div>
            <span
              className="block text-xs font-medium mb-1.5"
              style={{ color: 'var(--swf-muted)' }}
            >
              Protokol Upload Cloud
            </span>
            <div
              className="inline-flex p-1 rounded-[9px] gap-1 h-10 items-center"
              style={{ background: 'var(--swf-surface-subtle)' }}
            >
              {(
                [
                  { value: 'presigned-api', label: 'Presigned R2/S3' },
                  { value: 'rest-sessions', label: 'REST /sessions' }
                ] as const
              ).map((opt) => {
                const active = syncProtocol === opt.value
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setSyncProtocol(opt.value)}
                    className="h-8 px-3 rounded-[7px] text-xs font-semibold border-0 cursor-pointer"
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
        </div>

        <div
          className="flex items-center justify-between pt-2 border-t"
          style={{ borderColor: 'var(--swf-border)' }}
        >
          <div>
            <div className="text-xs font-semibold">
              Sertakan Foto Individual (Pose 01..N)
            </div>
            <div className="text-[11px]" style={{ color: 'var(--swf-muted)' }}>
              Tamu bisa mengunduh photo strip sekaligus setiap pose mentah
            </div>
          </div>
          <div
            className="inline-flex p-1 rounded-[9px] gap-1"
            style={{ background: 'var(--swf-surface-subtle)' }}
          >
            {[
              { value: true, label: 'Strip + Pose' },
              { value: false, label: 'Strip Saja' }
            ].map((opt) => {
              const active = includeRawPhotos === opt.value
              return (
                <button
                  key={String(opt.value)}
                  type="button"
                  onClick={() => setIncludeRawPhotos(opt.value)}
                  className="h-8 px-3 rounded-[7px] text-xs font-semibold border-0 cursor-pointer"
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

        {testResult && (
          <div
            className="text-xs font-medium px-3 py-2 rounded-[8px] border"
            style={{
              borderColor: testResult.ok ? '#15803D' : '#DC2626',
              color: testResult.ok ? '#15803D' : '#DC2626'
            }}
          >
            {testResult.message}
          </div>
        )}

        <div className="flex items-center gap-2.5 pt-1">
          <button
            type="submit"
            className="h-9 px-4 rounded-[8px] text-xs font-semibold border-0 cursor-pointer"
            style={{
              background: 'var(--swf-coral)',
              color: 'var(--swf-on-primary)'
            }}
          >
            Simpan Konfigurasi
          </button>
          <button
            type="button"
            onClick={handleTestConnection}
            disabled={testing}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[8px] text-xs font-semibold border cursor-pointer disabled:opacity-50"
            style={{
              background: 'transparent',
              borderColor: 'var(--swf-border)',
              color: 'var(--swf-ink)'
            }}
          >
            <PlugZap size={13} />
            {testing ? 'Menguji...' : 'Tes Koneksi'}
          </button>
        </div>
      </form>

      {/* SQLite Queue Table */}
      <div
        className="rounded-[12px] border overflow-hidden"
        style={{ background: cardBg, borderColor: 'var(--swf-border)' }}
      >
        <div
          className="flex items-center justify-between px-4 py-3 border-b"
          style={{ borderColor: 'var(--swf-border)' }}
        >
          <div className="text-sm font-semibold">
            Antrean Upload SQLite ({jobs.length})
          </div>
          <div className="text-[11px]" style={{ color: 'var(--swf-muted)' }}>
            Auto-prune antrean &gt; 30 hari · temp foto &gt; 7 hari
          </div>
        </div>

        {jobs.length === 0 ? (
          <div
            className="px-4 py-10 text-center text-xs"
            style={{ color: 'var(--swf-muted)' }}
          >
            Belum ada sesi di antrean. Setiap sesi cetak otomatis masuk ke sini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr
                  className="border-b"
                  style={{
                    borderColor: 'var(--swf-border)',
                    color: 'var(--swf-muted)'
                  }}
                >
                  <th className="py-2.5 px-4 font-semibold">Kode Sesi</th>
                  <th className="py-2.5 px-3 font-semibold">Event / Frame</th>
                  <th className="py-2.5 px-3 font-semibold">Berkas</th>
                  <th className="py-2.5 px-3 font-semibold">Status</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((job) => (
                  <tr
                    key={job.sessionId}
                    className="border-b last:border-b-0"
                    style={{ borderColor: 'var(--swf-border)' }}
                  >
                    <td className="py-2.5 px-4 font-mono font-semibold">
                      {job.sessionId}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium truncate max-w-[200px]">
                        {job.eventName}
                      </div>
                      <div
                        className="text-[11px] truncate max-w-[200px]"
                        style={{ color: 'var(--swf-muted)' }}
                      >
                        {job.frameName} · {job.eventDate}
                      </div>
                    </td>
                    <td
                      className="py-2.5 px-3 font-mono text-[11px]"
                      style={{ color: 'var(--swf-muted)' }}
                    >
                      1 strip + {job.rawPhotoPaths.length} pose
                    </td>
                    <td className="py-2.5 px-3">
                      <div
                        className="font-semibold"
                        style={{ color: formatStatusColor(job.status) }}
                      >
                        {formatStatusLabel(job.status)}
                      </div>
                      {job.lastError && (
                        <div
                          className="text-[11px] truncate max-w-[180px]"
                          style={{
                            color:
                              job.status === 'deleted'
                                ? 'var(--swf-muted)'
                                : '#DC2626'
                          }}
                          title={job.lastError}
                        >
                          {job.lastError}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(job.qrUrl).catch(() => {})
                            onNotify(`Link ${job.sessionId} disalin`)
                          }}
                          className="h-7 px-2 rounded-[6px] text-[11px] font-medium border cursor-pointer"
                          style={{
                            background: 'transparent',
                            borderColor: 'var(--swf-border)',
                            color: 'var(--swf-ink)'
                          }}
                        >
                          Salin URL
                        </button>
                        {job.status !== 'uploaded' && (
                          <button
                            type="button"
                            onClick={() => handleRetryJob(job.sessionId)}
                            className="h-7 px-2 rounded-[6px] text-[11px] font-semibold border cursor-pointer"
                            style={{
                              background: 'transparent',
                              borderColor: 'var(--swf-border)',
                              color: 'var(--swf-ink)'
                            }}
                          >
                            {job.status === 'deleted' ? 'Upload Ulang' : 'Retry'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}

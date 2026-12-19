import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Calendar,
  Camera,
  Check,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Images,
  Lock,
  LogOut,
  Maximize2,
  Minus,
  Palette,
  Pencil,
  Play,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Sliders,
  Ticket,
  Trash2,
  X
} from 'lucide-react'
import type {
  BoothSettings,
  DslrBridgeStatus,
  EventProfile,
  FrameTemplate,
  PrintQualityPreset,
  PrinterCalibrationConfig,
  PrinterCapabilitiesInfo,
  PrinterPreset,
  SystemPathsInfo
} from '../../../shared/types'
import { WebcamAdapter, type CameraDevice } from '../adapters/cameraAdapter'
import { AppearanceSection } from './AppearanceSection'
import { CloudSyncSection } from './CloudSyncSection'
import { FrameBuilderModal } from './FrameBuilderModal'
import { LocalGallerySection } from './LocalGallerySection'
import { SwfLogo } from './SwfLogo'
import { VoucherManagerSection } from './VoucherManagerSection'

type TabId =
  | 'booth'
  | 'appearance'
  | 'events'
  | 'pricing'
  | 'devices'
  | 'frames'
  | 'cloud'
  | 'logs'
  | 'security'

interface OperatorModalProps {
  settings: BoothSettings
  frames: FrameTemplate[]
  events: EventProfile[]
  onUpdateSettings: (patch: Partial<BoothSettings>) => Promise<void>
  onRefreshAll: () => Promise<void>
  onClose: () => void
}

function SettingRow({
  label,
  hint,
  children
}: {
  label: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <div
      className="flex items-center justify-between gap-6 py-4 border-b last:border-b-0"
      style={{ borderColor: 'var(--swf-border)' }}
    >
      <div className="min-w-0">
        <div className="text-sm font-semibold">{label}</div>
        {hint && (
          <div
            className="text-xs mt-0.5"
            style={{ color: 'var(--swf-muted)' }}
          >
            {hint}
          </div>
        )}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

function SegmentedControl<T extends string | number>({
  options,
  value,
  onChange
}: {
  options: Array<{ value: T; label: string }>
  value: T
  onChange: (next: T) => void
}) {
  return (
    <div
      className="inline-flex p-1 rounded-[9px] gap-1"
      style={{ background: 'var(--swf-surface-subtle)' }}
    >
      {options.map((opt) => {
        const active = opt.value === value
        return (
          <button
            key={String(opt.value)}
            type="button"
            onClick={() => onChange(opt.value)}
            className="h-8 px-3.5 rounded-[7px] text-xs font-semibold border-0 cursor-pointer transition-all"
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
  )
}

function QuickFramePriceInput({
  price,
  onSave
}: {
  price?: number | null
  onSave: (nextPrice: number | null) => Promise<void>
}) {
  const initialNum = typeof price === 'number' && price > 0 ? price : null
  const [focused, setFocused] = useState(false)
  const [draft, setDraft] = useState(initialNum ? String(initialNum) : '')

  useEffect(() => {
    if (!focused) {
      setDraft(initialNum ? String(initialNum) : '')
    }
  }, [initialNum, focused])

  async function commit() {
    const parsed = Number.parseInt(draft.replace(/\D/g, ''), 10)
    const nextPrice = Number.isFinite(parsed) && parsed > 0 ? parsed : null
    if (nextPrice !== initialNum) {
      await onSave(nextPrice)
    }
  }

  const displayValue = focused
    ? draft
    : draft
      ? Number.parseInt(draft, 10).toLocaleString('id-ID')
      : ''

  return (
    <label
      className="mt-2 flex items-center gap-1 h-7 px-2 rounded-[6px] border transition-colors"
      style={{
        background: 'var(--swf-surface-subtle)',
        borderColor: focused ? 'var(--swf-coral)' : 'var(--swf-border)'
      }}
    >
      <span
        className="text-[10px] font-semibold shrink-0"
        style={{ color: 'var(--swf-muted)' }}
      >
        Rp
      </span>
      <input
        type="text"
        inputMode="numeric"
        value={displayValue}
        placeholder="Gratis"
        onFocus={() => setFocused(true)}
        onChange={(e) =>
          setDraft(e.target.value.replace(/\D/g, '').slice(0, 7))
        }
        onBlur={() => {
          setFocused(false)
          commit()
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            ;(e.currentTarget as HTMLInputElement).blur()
          } else if (e.key === 'Escape') {
            setDraft(initialNum ? String(initialNum) : '')
            ;(e.currentTarget as HTMLInputElement).blur()
          }
        }}
        className="w-full min-w-0 bg-transparent border-0 outline-none text-[11px] font-semibold"
        style={{ color: 'var(--swf-ink)' }}
      />
    </label>
  )
}

export function OperatorModal({
  settings,
  frames,
  events,
  onUpdateSettings,
  onRefreshAll,
  onClose
}: OperatorModalProps) {
  const [activeTab, setActiveTab] = useState<TabId>('booth')
  const [cameras, setCameras] = useState<CameraDevice[]>([])
  const [printers, setPrinters] = useState<
    Array<{
      name: string
      displayName: string
      isDefault: boolean
      adapter: 'mock' | 'windows-silent'
    }>
  >([])
  const [paths, setPaths] = useState<SystemPathsInfo | null>(null)
  const [dslrStatus, setDslrStatus] = useState<DslrBridgeStatus | null>(null)
  const [dslrUrlDraft, setDslrUrlDraft] = useState(
    settings.dslrBridge?.baseUrl ?? 'http://127.0.0.1:5513'
  )
  const [startingDslr, setStartingDslr] = useState(false)
  const [testingDslr, setTestingDslr] = useState(false)
  const [dslrDiagOpen, setDslrDiagOpen] = useState(false)
  const [loadingDslrDiag, setLoadingDslrDiag] = useState(false)
  const [dslrDiag, setDslrDiag] = useState<{
    generatedAt: string
    summary: string
    reportText: string
    appLogPath: string
  } | null>(null)
  const [printerCaps, setPrinterCaps] =
    useState<PrinterCapabilitiesInfo | null>(null)
  const [loadingPrinterCaps, setLoadingPrinterCaps] = useState(false)
  const [addingPreset, setAddingPreset] = useState(false)
  const [presetNameDraft, setPresetNameDraft] = useState('')
  const [toast, setToast] = useState('')
  const [testingPrint, setTestingPrint] = useState(false)

  // PIN state
  const [newPin, setNewPin] = useState('')
  const [confirmPin, setConfirmPin] = useState('')
  const [pinMsg, setPinMsg] = useState('')

  // Frame Builder state (supports both regular frames and event-scoped custom frames)
  const [builderOpen, setBuilderOpen] = useState(false)
  const [editingFrame, setEditingFrame] = useState<FrameTemplate | null>(null)
  const [builderEventId, setBuilderEventId] = useState<string | null>(null)
  const [builderEventName, setBuilderEventName] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  // Special Events state
  const [newEventName, setNewEventName] = useState('')
  const [selectedEventId, setSelectedEventId] = useState<string | null>(
    () => settings.activeEventId ?? events[0]?.id ?? null
  )
  const [eventCustomFrames, setEventCustomFrames] = useState<FrameTemplate[]>(
    []
  )
  const [confirmDeleteEventId, setConfirmDeleteEventId] = useState<
    string | null
  >(null)
  const [aboutOpen, setAboutOpen] = useState(false)

  const isDark = settings.themePreset === 'dark'
  const cardBg = isDark ? '#1E1E21' : '#FFFFFF'

  const activeEvent = useMemo(
    () => events.find((e) => e.id === settings.activeEventId) ?? null,
    [events, settings.activeEventId]
  )

  const selectedEvent = useMemo(
    () =>
      events.find((e) => e.id === selectedEventId) ??
      activeEvent ??
      events[0] ??
      null,
    [events, selectedEventId, activeEvent]
  )

  const refreshSelectedEventFrames = useCallback(async (eventId: string | null) => {
    if (!eventId) {
      setEventCustomFrames([])
      return
    }
    const list = await window.swfApi.listEventFrames(eventId)
    setEventCustomFrames(list)
  }, [])

  useEffect(() => {
    refreshSelectedEventFrames(selectedEvent?.id ?? null)
  }, [selectedEvent?.id, refreshSelectedEventFrames])

  const refreshPrinterCapabilities = useCallback(async (printerName: string, adapter: 'mock' | 'windows-silent') => {
    if (adapter !== 'windows-silent' || !printerName || printerName === 'Mock Local Printer') {
      setPrinterCaps(null)
      return
    }
    setLoadingPrinterCaps(true)
    try {
      const caps = await window.swfApi.getPrinterCapabilities(printerName)
      setPrinterCaps(caps)
    } catch {
      setPrinterCaps(null)
    } finally {
      setLoadingPrinterCaps(false)
    }
  }, [])

  useEffect(() => {
    refreshPrinterCapabilities(
      settings.selectedPrinterName,
      settings.printerAdapter
    )
  }, [
    settings.selectedPrinterName,
    settings.printerAdapter,
    refreshPrinterCapabilities
  ])

  async function scanDevices(overrideDslrUrl?: string) {
    const camAdapter = new WebcamAdapter()
    const [camList, printerList, sysPaths, dslr] = await Promise.all([
      camAdapter.listDevices(),
      window.swfApi.listPrinters(),
      window.swfApi.getPaths(),
      window.swfApi.getDslrStatus(overrideDslrUrl)
    ])
    setCameras(camList)
    setPrinters(printerList)
    setPaths(sysPaths)
    setDslrStatus(dslr)
    refreshPrinterCapabilities(
      settings.selectedPrinterName,
      settings.printerAdapter
    )
  }

  useEffect(() => {
    setDslrUrlDraft(settings.dslrBridge?.baseUrl ?? 'http://127.0.0.1:5513')
  }, [settings.dslrBridge?.baseUrl])

  async function handleTestDslrCapture() {
    setTestingDslr(true)
    try {
      const res = await window.swfApi.testDslrCapture()
      notify(res.message)
      if (res.ok) {
        const fresh = await window.swfApi.getDslrStatus()
        setDslrStatus(fresh)
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal tes jepret')
    } finally {
      setTestingDslr(false)
    }
  }

  useEffect(() => {
    scanDevices()
  }, [])

  function notify(msg: string) {
    setToast(msg)
    window.setTimeout(() => setToast(''), 2600)
  }

  async function handleTestPrint() {
    setTestingPrint(true)
    try {
      const res = await window.swfApi.testPrint()
      notify(res.message)
    } catch (err) {
      notify(`Gagal: ${(err as Error).message}`)
    } finally {
      setTestingPrint(false)
    }
  }

  async function toggleFrameEnabled(frameId: string) {
    const disabled = new Set(settings.disabledFrameIds)
    if (disabled.has(frameId)) {
      disabled.delete(frameId)
    } else {
      const enabledCount = frames.filter((f) => !disabled.has(f.id)).length
      if (enabledCount <= 1) {
        notify('Minimal 1 frame harus aktif')
        return
      }
      disabled.add(frameId)
    }
    await onUpdateSettings({ disabledFrameIds: Array.from(disabled) })
    await onRefreshAll()
  }

  async function handleDeleteFrame(frameId: string, eventId?: string | null) {
    try {
      await window.swfApi.deleteFrame({ frameId, eventId: eventId ?? null })
      setConfirmDeleteId(null)
      await onRefreshAll()
      if (eventId) {
        await refreshSelectedEventFrames(eventId)
      }
      notify('Frame dihapus')
    } catch (err) {
      notify((err as Error).message)
    }
  }

  async function handleCreateEvent(e: React.FormEvent) {
    e.preventDefault()
    if (!newEventName.trim()) return
    try {
      const created = await window.swfApi.createEvent({
        name: newEventName.trim(),
        defaultCopies: 1,
        autoSkipSingleFrame: true,
        showTitleOnIdle: false
      })
      setNewEventName('')
      setSelectedEventId(created.id)
      await onUpdateSettings({
        mode: 'special-event',
        activeEventId: created.id
      })
      await onRefreshAll()
      await refreshSelectedEventFrames(created.id)
      notify(`Event "${created.name}" aktif`)
    } catch (err) {
      notify((err as Error).message)
    }
  }

  async function handleActivateEvent(ev: EventProfile) {
    setSelectedEventId(ev.id)
    await onUpdateSettings({
      mode: 'special-event',
      activeEventId: ev.id
    })
    await onRefreshAll()
    notify(`Mode Event Khusus: ${ev.name}`)
  }

  async function handleUpdateSelectedEvent(
    patch: Partial<
      Pick<
        EventProfile,
        | 'name'
        | 'defaultCopies'
        | 'autoSkipSingleFrame'
        | 'showTitleOnIdle'
        | 'includedRegularFrameIds'
      >
    >
  ) {
    if (!selectedEvent) return
    await window.swfApi.updateEvent({ id: selectedEvent.id, ...patch })
    await onRefreshAll()
  }

  async function toggleRegularFrameInEvent(frameId: string) {
    if (!selectedEvent) return
    const set = new Set(selectedEvent.includedRegularFrameIds)
    if (set.has(frameId)) set.delete(frameId)
    else set.add(frameId)
    await handleUpdateSelectedEvent({
      includedRegularFrameIds: Array.from(set)
    })
  }

  async function handleDeleteEvent(eventId: string) {
    try {
      await window.swfApi.deleteEvent(eventId)
      setConfirmDeleteEventId(null)
      await onRefreshAll()
      notify('Profil event dihapus')
    } catch (err) {
      notify((err as Error).message)
    }
  }

  async function handleChangePin(e: React.FormEvent) {
    e.preventDefault()
    const clean = newPin.replace(/\D/g, '')
    if (clean.length < 4 || clean.length > 6) {
      setPinMsg('PIN harus 4 sampai 6 angka')
      return
    }
    if (clean !== confirmPin.replace(/\D/g, '')) {
      setPinMsg('Konfirmasi PIN tidak cocok')
      return
    }
    await onUpdateSettings({ operatorPin: clean })
    setNewPin('')
    setConfirmPin('')
    setPinMsg('')
    notify('PIN berhasil diperbarui')
  }

  const navItems: Array<{ id: TabId; label: string; icon: typeof Sliders }> = [
    { id: 'booth', label: 'Booth', icon: Sliders },
    { id: 'appearance', label: 'Tampilan', icon: Palette },
    { id: 'events', label: 'Event Khusus', icon: Calendar },
    { id: 'pricing', label: 'Harga & Voucher', icon: Ticket },
    { id: 'devices', label: 'Perangkat', icon: Camera },
    { id: 'frames', label: 'Frame', icon: ImageIcon },
    { id: 'cloud', label: 'Cloud & Galeri', icon: Cloud },
    { id: 'logs', label: 'Galeri Lokal', icon: Images },
    { id: 'security', label: 'Keamanan', icon: Lock }
  ]

  return (
    <div
      className="animate-backdrop-in fixed inset-0 z-50 grid grid-cols-[232px_1fr] grid-rows-[62px_1fr] overflow-hidden"
      style={{
        background: isDark ? '#141415' : '#EFEFED',
        color: 'var(--swf-ink)'
      }}
    >
      {/* Top Bar */}
      <header
        className="col-span-2 grid grid-cols-3 items-center px-6 border-b"
        style={{
          background: isDark ? '#1B1B1D' : '#F8F8F6',
          borderColor: 'var(--swf-border)'
        }}
      >
        <button
          type="button"
          onClick={onClose}
          className="justify-self-start inline-flex items-center gap-2 h-9 px-3.5 rounded-[8px] text-xs font-semibold border cursor-pointer transition-colors"
          style={{
            background: 'transparent',
            borderColor: 'var(--swf-border)',
            color: 'var(--swf-ink)'
          }}
        >
          <ArrowLeft size={15} />
          Kembali ke Kiosk
        </button>

        <div className="justify-self-center">
          <SwfLogo brandName={settings.brandName} compact ignoreCustomLogo />
        </div>

        <div className="justify-self-end flex items-center gap-2">
          {toast && (
            <span
              className="animate-check-pop inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-xs font-semibold"
              style={{
                background: 'var(--swf-coral)',
                color: 'var(--swf-on-primary)'
              }}
            >
              <Check size={13} strokeWidth={3} />
              {toast}
            </span>
          )}
        </div>
      </header>

      {/* Clean Minimal Sidebar */}
      <aside
        className="flex flex-col justify-between p-4 border-r"
        style={{
          background: isDark ? '#18181A' : '#F5F5F3',
          borderColor: 'var(--swf-border)'
        }}
      >
        <nav className="flex flex-col gap-1">
          {navItems.map((item) => {
            const Icon = item.icon
            const active = activeTab === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className="flex items-center gap-3 w-full h-10 px-3 rounded-[8px] text-sm font-medium border-0 cursor-pointer transition-colors"
                style={{
                  background: active ? 'var(--swf-coral)' : 'transparent',
                  color: active ? 'var(--swf-on-primary)' : 'var(--swf-muted)'
                }}
              >
                <Icon size={16} strokeWidth={active ? 2.2 : 1.9} />
                <span>{item.label}</span>
              </button>
            )
          })}
        </nav>

        <div
          className="pt-4 border-t space-y-1.5"
          style={{ borderColor: 'var(--swf-border)' }}
        >
          <button
            type="button"
            onClick={() => window.swfApi.toggleFullscreen()}
            className="flex items-center gap-2.5 w-full h-9 px-3 rounded-[8px] text-xs font-medium border-0 cursor-pointer bg-transparent"
            style={{ color: 'var(--swf-muted)' }}
          >
            <Maximize2 size={14} />
            Toggle Fullscreen
          </button>
          <button
            type="button"
            onClick={() => window.swfApi.exitToDesktop()}
            className="flex items-center gap-2.5 w-full h-9 px-3 rounded-[8px] text-xs font-semibold border-0 cursor-pointer bg-transparent"
            style={{ color: '#DC2626' }}
          >
            <LogOut size={14} />
            Keluar ke Desktop
          </button>

          <button
            type="button"
            onClick={() => setAboutOpen(true)}
            className="w-full text-left px-3 pt-2 pb-0.5 text-[11px] border-0 bg-transparent cursor-pointer opacity-55 hover:opacity-100 transition-opacity"
            style={{ color: 'var(--swf-muted)' }}
          >
            v{paths?.appVersion || '1.1.4'} · Built by ultra-dot
          </button>
        </div>
      </aside>

      {/* Spacious Main Panel */}
      <main className="overflow-y-auto px-10 py-8">
        {/* 1. BOOTH */}
        {activeTab === 'booth' && (
          <div className="max-w-[740px] space-y-6">
            <h1 className="font-display text-2xl font-semibold m-0 tracking-tight">
              Pengaturan Booth
            </h1>

            {/* 3 Operational Modes */}
            <div className="grid grid-cols-3 gap-3">
              {(
                [
                  {
                    id: 'self-service',
                    title: 'Self-Service',
                    desc: 'QRIS & voucher sebelum foto'
                  },
                  {
                    id: 'event',
                    title: 'Event Reguler',
                    desc: 'Gratis, pakai frame & folder reguler'
                  },
                  {
                    id: 'special-event',
                    title: 'Event Khusus',
                    desc: 'Folder & frame terpisah per acara'
                  }
                ] as const
              ).map((item) => {
                const active = settings.mode === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={async () => {
                      if (item.id === 'special-event' && !settings.activeEventId) {
                        if (events.length > 0) {
                          await onUpdateSettings({
                            mode: 'special-event',
                            activeEventId: events[0].id
                          })
                          await onRefreshAll()
                          notify(`Event Khusus aktif: ${events[0].name}`)
                        } else {
                          setActiveTab('events')
                          notify('Buat profil event dulu')
                        }
                        return
                      }
                      await onUpdateSettings({ mode: item.id })
                      await onRefreshAll()
                      notify(`Mode ${item.title} aktif`)
                    }}
                    className="text-left p-4 rounded-[10px] border-2 cursor-pointer transition-all"
                    style={{
                      background: cardBg,
                      borderColor: active
                        ? 'var(--swf-coral)'
                        : 'var(--swf-border)',
                      color: 'var(--swf-ink)'
                    }}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <strong className="text-sm font-semibold">
                        {item.title}
                      </strong>
                      {active && (
                        <span
                          className="w-5 h-5 rounded-[6px] grid place-items-center shrink-0"
                          style={{
                            background: 'var(--swf-coral)',
                            color: 'var(--swf-on-primary)'
                          }}
                        >
                          <Check size={12} strokeWidth={3} />
                        </span>
                      )}
                    </div>
                    <p
                      className="text-xs m-0 leading-snug"
                      style={{ color: 'var(--swf-muted)' }}
                    >
                      {item.desc}
                    </p>
                  </button>
                )
              })}
            </div>

            {settings.mode === 'special-event' && activeEvent && (
              <div
                className="rounded-[10px] border px-5 py-3.5 flex items-center justify-between gap-4"
                style={{
                  background: cardBg,
                  borderColor: 'var(--swf-coral)'
                }}
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium" style={{ color: 'var(--swf-muted)' }}>
                    Event Khusus Aktif
                  </div>
                  <strong className="text-sm font-semibold block truncate">
                    {activeEvent.name}
                  </strong>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedEventId(activeEvent.id)
                    setActiveTab('events')
                  }}
                  className="h-8 px-3.5 rounded-[7px] text-xs font-semibold border cursor-pointer shrink-0"
                  style={{
                    background: 'transparent',
                    borderColor: 'var(--swf-border)',
                    color: 'var(--swf-ink)'
                  }}
                >
                  Atur Event →
                </button>
              </div>
            )}

            {/* Clean grouped rows */}
            <div
              className="rounded-[10px] border px-5"
              style={{
                background: cardBg,
                borderColor: 'var(--swf-border)'
              }}
            >
              <SettingRow label="Hitung mundur" hint="Durasi sebelum jepret">
                <SegmentedControl
                  value={settings.countdownSeconds}
                  options={[
                    { value: 0, label: 'Mati' },
                    { value: 3, label: '3 dtk' },
                    { value: 5, label: '5 dtk' }
                  ]}
                  onChange={(v) => onUpdateSettings({ countdownSeconds: v })}
                />
              </SettingRow>

              <SettingRow
                label="Lanjut foto otomatis"
                hint="Otomatis beruntun atau tamu tekan tombol tiap foto"
              >
                <SegmentedControl
                  value={settings.autoAdvanceShots ?? true ? 'auto' : 'manual'}
                  options={[
                    { value: 'auto', label: 'Otomatis' },
                    { value: 'manual', label: 'Per Foto' }
                  ]}
                  onChange={(v) =>
                    onUpdateSettings({ autoAdvanceShots: v === 'auto' })
                  }
                />
              </SettingRow>

              <SettingRow label="Jeda antar foto" hint="Waktu ganti pose">
                <SegmentedControl
                  value={settings.interShotDelaySeconds}
                  options={[
                    { value: 2, label: '2 dtk' },
                    { value: 3, label: '3 dtk' }
                  ]}
                  onChange={(v) =>
                    onUpdateSettings({ interShotDelaySeconds: v })
                  }
                />
              </SettingRow>

              <SettingRow
                label="Maks. add-on cetak (Self-Service)"
                hint="Batas lembar tambahan saat popup cetak (0 = matikan add-on)"
              >
                <div className="inline-flex items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    max={20}
                    value={settings.maxAddOnCopies ?? 10}
                    onChange={(e) => {
                      const val = Math.max(
                        0,
                        Math.min(20, Number.parseInt(e.target.value, 10) || 0)
                      )
                      onUpdateSettings({ maxAddOnCopies: val })
                    }}
                    className="w-20 h-9 px-3 rounded-[8px] border text-xs font-semibold text-center outline-none"
                    style={{
                      background: isDark ? '#141415' : '#F8F8F6',
                      borderColor: 'var(--swf-border)',
                      color: 'var(--swf-ink)'
                    }}
                  />
                  <span
                    className="text-xs font-medium"
                    style={{ color: 'var(--swf-muted)' }}
                  >
                    lembar
                  </span>
                </div>
              </SettingRow>

              <SettingRow
                label="Maks. cetak (Mode Event)"
                hint="Batas jumlah lembar yang bisa dipilih tamu sebelum print"
              >
                <SegmentedControl
                  value={settings.maxEventCopies ?? 4}
                  options={[
                    { value: 1, label: '1' },
                    { value: 2, label: '2' },
                    { value: 3, label: '3' },
                    { value: 4, label: '4' }
                  ]}
                  onChange={(v) => onUpdateSettings({ maxEventCopies: v })}
                />
              </SettingRow>

              <SettingRow label="Batas retake" hint="Maksimal ulangi per sesi">
                <SegmentedControl
                  value={settings.maxRetakes}
                  options={[
                    { value: 0, label: 'Mati' },
                    { value: 1, label: '1×' },
                    { value: 2, label: '2×' }
                  ]}
                  onChange={(v) => onUpdateSettings({ maxRetakes: v })}
                />
              </SettingRow>

              <SettingRow label="Suara shutter">
                <SegmentedControl
                  value={settings.shutterSound ? 'on' : 'off'}
                  options={[
                    { value: 'on', label: 'Aktif' },
                    { value: 'off', label: 'Mati' }
                  ]}
                  onChange={(v) =>
                    onUpdateSettings({ shutterSound: v === 'on' })
                  }
                />
              </SettingRow>

              <SettingRow label="Format Live Photo">
                <SegmentedControl
                  value={settings.livePhotoAspect ?? '9:16'}
                  options={[
                    { value: '9:16', label: '9:16 Story & Reels' },
                    { value: '2:3', label: '2:3 Strip Asli' }
                  ]}
                  onChange={(v) => onUpdateSettings({ livePhotoAspect: v })}
                />
              </SettingRow>

              <SettingRow label="Tema layar">
                <SegmentedControl
                  value={settings.themePreset}
                  options={[
                    { value: 'light', label: 'Silver Light' },
                    { value: 'dark', label: 'Darkroom' }
                  ]}
                  onChange={(v) => onUpdateSettings({ themePreset: v })}
                />
              </SettingRow>
            </div>

            {/* Guest Info / Lead Capture Card */}
            <div
              className="rounded-[10px] border px-5"
              style={{ background: cardBg, borderColor: 'var(--swf-border)' }}
            >
              <SettingRow
                label="Form Data Tamu"
                hint="Tampilkan form input setelah tombol Mulai Foto"
              >
                <SegmentedControl
                  value={settings.guestInfo?.enabled ? 'on' : 'off'}
                  options={[
                    { value: 'off', label: 'Mati' },
                    { value: 'on', label: 'Aktif' }
                  ]}
                  onChange={(v) =>
                    onUpdateSettings({
                      guestInfo: {
                        ...(settings.guestInfo ?? {
                          enabled: false,
                          nameField: 'required',
                          emailField: 'optional',
                          whatsappField: 'required'
                        }),
                        enabled: v === 'on'
                      }
                    })
                  }
                />
              </SettingRow>

              {settings.guestInfo?.enabled && (
                <>
                  <SettingRow label="Kolom Nama">
                    <SegmentedControl
                      value={settings.guestInfo.nameField ?? 'required'}
                      options={[
                        { value: 'hidden', label: 'Sembunyikan' },
                        { value: 'optional', label: 'Opsional' },
                        { value: 'required', label: 'Wajib' }
                      ]}
                      onChange={(v) =>
                        onUpdateSettings({
                          guestInfo: {
                            ...settings.guestInfo,
                            nameField: v
                          }
                        })
                      }
                    />
                  </SettingRow>

                  <SettingRow label="Kolom No. WhatsApp">
                    <SegmentedControl
                      value={settings.guestInfo.whatsappField ?? 'required'}
                      options={[
                        { value: 'hidden', label: 'Sembunyikan' },
                        { value: 'optional', label: 'Opsional' },
                        { value: 'required', label: 'Wajib' }
                      ]}
                      onChange={(v) =>
                        onUpdateSettings({
                          guestInfo: {
                            ...settings.guestInfo,
                            whatsappField: v
                          }
                        })
                      }
                    />
                  </SettingRow>

                  <SettingRow label="Kolom Email">
                    <SegmentedControl
                      value={settings.guestInfo.emailField ?? 'optional'}
                      options={[
                        { value: 'hidden', label: 'Sembunyikan' },
                        { value: 'optional', label: 'Opsional' },
                        { value: 'required', label: 'Wajib' }
                      ]}
                      onChange={(v) =>
                        onUpdateSettings({
                          guestInfo: {
                            ...settings.guestInfo,
                            emailField: v
                          }
                        })
                      }
                    />
                  </SettingRow>
                </>
              )}
            </div>
          </div>
        )}

        {/* 1B. TAMPILAN & BRANDING */}
        {activeTab === 'appearance' && (
          <AppearanceSection
            settings={settings}
            cardBg={cardBg}
            onUpdateSettings={onUpdateSettings}
            notify={notify}
          />
        )}

        {/* 2. EVENT KHUSUS */}
        {activeTab === 'events' && (
          <div className="max-w-[820px] space-y-6">
            <h1 className="font-display text-2xl font-semibold m-0 tracking-tight">
              Event Khusus
            </h1>

            {/* Create new Event */}
            <form
              onSubmit={handleCreateEvent}
              className="rounded-[10px] border p-4 flex items-center gap-2.5"
              style={{ background: cardBg, borderColor: 'var(--swf-border)' }}
            >
              <input
                type="text"
                value={newEventName}
                onChange={(e) => setNewEventName(e.target.value)}
                placeholder="Nama event baru (mis. Wedding Raka & Dina / Pelantikan HIPMI)"
                className="flex-1 h-10 px-3.5 rounded-[8px] border text-sm outline-none"
                style={{
                  background: 'transparent',
                  borderColor: 'var(--swf-border)',
                  color: 'var(--swf-ink)'
                }}
              />
              <button
                type="submit"
                disabled={!newEventName.trim()}
                className="inline-flex items-center gap-1.5 h-10 px-4 rounded-[8px] text-xs font-semibold border-0 cursor-pointer disabled:opacity-40 shrink-0"
                style={{
                  background: 'var(--swf-coral)',
                  color: 'var(--swf-on-primary)'
                }}
              >
                <Plus size={15} />
                Buat & Aktifkan
              </button>
            </form>

            {events.length === 0 ? (
              <div
                className="rounded-[10px] border p-8 text-center text-xs"
                style={{
                  background: cardBg,
                  borderColor: 'var(--swf-border)',
                  color: 'var(--swf-muted)'
                }}
              >
                Belum ada profil Event Khusus. Buat event di atas untuk otomatis
                membuat folder & frame terpisah.
              </div>
            ) : (
              <div className="grid grid-cols-[240px_1fr] gap-5 items-start">
                {/* Left: Event Profile List */}
                <div
                  className="rounded-[10px] border divide-y overflow-hidden"
                  style={{
                    background: cardBg,
                    borderColor: 'var(--swf-border)'
                  }}
                >
                  {events.map((ev) => {
                    const isSelected = selectedEvent?.id === ev.id
                    const isLiveActive =
                      settings.mode === 'special-event' &&
                      settings.activeEventId === ev.id
                    return (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => setSelectedEventId(ev.id)}
                        className="w-full text-left px-4 py-3.5 border-0 cursor-pointer transition-colors block"
                        style={{
                          background: isSelected
                            ? 'var(--swf-surface-subtle)'
                            : 'transparent',
                          borderColor: 'var(--swf-border)',
                          color: 'var(--swf-ink)'
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <strong className="text-xs font-semibold truncate">
                            {ev.name}
                          </strong>
                          {isLiveActive && (
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ background: '#16A34A' }}
                              title="Event sedang aktif"
                            />
                          )}
                        </div>
                        <div
                          className="text-[11px] mt-1"
                          style={{ color: 'var(--swf-muted)' }}
                        >
                          {ev.customFrameCount + ev.includedRegularFrameIds.length}{' '}
                          frame • {ev.printCount} cetak
                        </div>
                      </button>
                    )
                  })}
                </div>

                {/* Right: Selected Event Workspace */}
                {selectedEvent && (
                  <div className="space-y-5 min-w-0">
                    {/* Event Header + Activate / Delete */}
                    <div
                      className="rounded-[10px] border p-5 space-y-4"
                      style={{
                        background: cardBg,
                        borderColor: 'var(--swf-border)'
                      }}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <strong className="font-display text-lg font-semibold block truncate">
                            {selectedEvent.name}
                          </strong>
                          <div
                            className="text-xs font-mono truncate mt-0.5 select-text"
                            title={selectedEvent.folderPath}
                            style={{ color: 'var(--swf-muted)' }}
                          >
                            {selectedEvent.folderPath}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {settings.mode === 'special-event' &&
                          settings.activeEventId === selectedEvent.id ? (
                            <span
                              className="inline-flex items-center gap-1 h-8 px-3 rounded-[7px] text-xs font-semibold"
                              style={{
                                background: '#16A34A',
                                color: '#FFFFFF'
                              }}
                            >
                              <Check size={13} strokeWidth={3} />
                              Aktif
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleActivateEvent(selectedEvent)}
                              className="h-8 px-3.5 rounded-[7px] text-xs font-semibold border-0 cursor-pointer"
                              style={{
                                background: 'var(--swf-coral)',
                                color: 'var(--swf-on-primary)'
                              }}
                            >
                              Aktifkan
                            </button>
                          )}

                          {confirmDeleteEventId === selectedEvent.id ? (
                            <button
                              type="button"
                              onClick={() => handleDeleteEvent(selectedEvent.id)}
                              className="h-8 px-3 rounded-[7px] text-xs font-semibold border-0 cursor-pointer text-white"
                              style={{ background: '#DC2626' }}
                            >
                              Yakin?
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDeleteEventId(selectedEvent.id)
                              }
                              aria-label="Hapus event"
                              className="w-8 h-8 rounded-[7px] grid place-items-center border cursor-pointer"
                              style={{
                                background: 'transparent',
                                borderColor: 'var(--swf-border)',
                                color: 'var(--swf-muted)'
                              }}
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Folder Quick Actions */}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            void window.swfApi.copyText(selectedEvent.folderPath)
                            notify('Path event disalin')
                          }}
                          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[7px] text-xs font-medium border cursor-pointer"
                          style={{
                            background: 'transparent',
                            borderColor: 'var(--swf-border)',
                            color: 'var(--swf-ink)'
                          }}
                        >
                          <Copy size={13} />
                          Salin Path
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            window.swfApi.openEventFolder({
                              eventId: selectedEvent.id,
                              sub: 'root'
                            })
                          }
                          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[7px] text-xs font-semibold border cursor-pointer"
                          style={{
                            background: 'transparent',
                            borderColor: 'var(--swf-border)',
                            color: 'var(--swf-ink)'
                          }}
                        >
                          <FolderOpen size={13} />
                          Buka Folder Event
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            window.swfApi.openEventFolder({
                              eventId: selectedEvent.id,
                              sub: 'prints'
                            })
                          }
                          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[7px] text-xs font-medium border cursor-pointer"
                          style={{
                            background: 'transparent',
                            borderColor: 'var(--swf-border)',
                            color: 'var(--swf-muted)'
                          }}
                        >
                          prints/
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            window.swfApi.openEventFolder({
                              eventId: selectedEvent.id,
                              sub: 'sessions'
                            })
                          }
                          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[7px] text-xs font-medium border cursor-pointer"
                          style={{
                            background: 'transparent',
                            borderColor: 'var(--swf-border)',
                            color: 'var(--swf-muted)'
                          }}
                        >
                          sessions/
                        </button>
                      </div>
                    </div>

                    {/* Event Settings */}
                    <div
                      className="rounded-[10px] border px-5"
                      style={{
                        background: cardBg,
                        borderColor: 'var(--swf-border)'
                      }}
                    >
                      <SettingRow
                        label="Cetak otomatis per sesi"
                        hint="Jumlah lembar saat tamu selesai foto"
                      >
                        <SegmentedControl
                          value={selectedEvent.defaultCopies}
                          options={[
                            { value: 1, label: '1×' },
                            { value: 2, label: '2×' },
                            { value: 3, label: '3×' },
                            { value: 4, label: '4×' }
                          ]}
                          onChange={(v) =>
                            handleUpdateSelectedEvent({ defaultCopies: v })
                          }
                        />
                      </SettingRow>

                      <SettingRow
                        label="Langsung kamera jika 1 frame"
                        hint="Lewati layar pilih frame otomatis"
                      >
                        <SegmentedControl
                          value={selectedEvent.autoSkipSingleFrame ? 'on' : 'off'}
                          options={[
                            { value: 'on', label: 'Aktif' },
                            { value: 'off', label: 'Mati' }
                          ]}
                          onChange={(v) =>
                            handleUpdateSelectedEvent({
                              autoSkipSingleFrame: v === 'on'
                            })
                          }
                        />
                      </SettingRow>

                      <SettingRow
                        label="Tampilkan nama event di layar depan"
                        hint="Muncul halus di bawah logo"
                      >
                        <SegmentedControl
                          value={selectedEvent.showTitleOnIdle ? 'on' : 'off'}
                          options={[
                            { value: 'on', label: 'Aktif' },
                            { value: 'off', label: 'Mati' }
                          ]}
                          onChange={(v) =>
                            handleUpdateSelectedEvent({
                              showTitleOnIdle: v === 'on'
                            })
                          }
                        />
                      </SettingRow>
                    </div>

                    {/* Event Custom Frames */}
                    <div
                      className="rounded-[10px] border p-5 space-y-4"
                      style={{
                        background: cardBg,
                        borderColor: 'var(--swf-border)'
                      }}
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="text-sm font-semibold">
                            Frame Khusus Event
                          </div>
                          <div
                            className="text-xs"
                            style={{ color: 'var(--swf-muted)' }}
                          >
                            Tersimpan khusus di folder event ini
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingFrame(null)
                            setBuilderEventId(selectedEvent.id)
                            setBuilderEventName(selectedEvent.name)
                            setBuilderOpen(true)
                          }}
                          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[8px] text-xs font-semibold border-0 cursor-pointer"
                          style={{
                            background: 'var(--swf-coral)',
                            color: 'var(--swf-on-primary)'
                          }}
                        >
                          <Plus size={14} />
                          Tambah Frame Event
                        </button>
                      </div>

                      {eventCustomFrames.length > 0 ? (
                        <div className="grid grid-cols-3 gap-4">
                          {eventCustomFrames.map((frame) => {
                            const isDup = frame.slots.length > frame.shotCount
                            return (
                              <div
                                key={frame.id}
                                className="flex flex-col gap-2"
                              >
                                <div
                                  className="w-full aspect-[2/3] rounded-[4px] overflow-hidden"
                                  style={{
                                    boxShadow: '0 8px 20px rgba(0, 0, 0, 0.14)'
                                  }}
                                >
                                  <img
                                    src={frame.previewUrl}
                                    alt={frame.name}
                                    draggable={false}
                                    className="w-full h-full object-cover block"
                                  />
                                </div>
                                <div>
                                  <strong className="text-xs font-semibold block truncate">
                                    {frame.name}
                                  </strong>
                                  <span
                                    className="text-[11px]"
                                    style={{ color: 'var(--swf-muted)' }}
                                  >
                                    {frame.shotCount} Foto
                                    {isDup ? ' (×2 strip)' : ''}
                                  </span>
                                  <QuickFramePriceInput
                                    price={frame.price}
                                    onSave={async (nextPrice) => {
                                      await window.swfApi.setFramePrice({
                                        frameId: frame.id,
                                        price: nextPrice,
                                        eventId: selectedEvent.id
                                      })
                                      await refreshSelectedEventFrames(
                                        selectedEvent.id
                                      )
                                      await onRefreshAll()
                                      notify(
                                        nextPrice
                                          ? `Harga ${frame.name}: Rp${nextPrice.toLocaleString('id-ID')}`
                                          : `${frame.name}: Gratis`
                                      )
                                    }}
                                  />
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingFrame(frame)
                                      setBuilderEventId(selectedEvent.id)
                                      setBuilderEventName(selectedEvent.name)
                                      setBuilderOpen(true)
                                    }}
                                    className="flex-1 inline-flex items-center justify-center gap-1 h-7 rounded-[6px] text-[11px] font-semibold border cursor-pointer"
                                    style={{
                                      background: 'transparent',
                                      borderColor: 'var(--swf-border)',
                                      color: 'var(--swf-ink)'
                                    }}
                                  >
                                    <Pencil size={11} />
                                    Edit
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleDeleteFrame(
                                        frame.id,
                                        selectedEvent.id
                                      )
                                    }
                                    aria-label={`Hapus ${frame.name}`}
                                    className="w-7 h-7 rounded-[6px] grid place-items-center border cursor-pointer"
                                    style={{
                                      background: 'transparent',
                                      borderColor: 'var(--swf-border)',
                                      color: 'var(--swf-muted)'
                                    }}
                                  >
                                    <Trash2 size={12} />
                                  </button>
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      ) : (
                        <p
                          className="text-xs m-0"
                          style={{ color: 'var(--swf-muted)' }}
                        >
                          Belum ada frame khusus. Klik{' '}
                          <strong>Tambah Frame Event</strong> atau pilih dari
                          frame reguler di bawah.
                        </p>
                      )}

                      {/* Optional: include regular frames */}
                      <div
                        className="pt-4 border-t space-y-2.5"
                        style={{ borderColor: 'var(--swf-border)' }}
                      >
                        <div
                          className="text-xs font-semibold"
                          style={{ color: 'var(--swf-muted)' }}
                        >
                          Ikutkan frame reguler (opsional)
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {frames.map((rf) => {
                            const included =
                              selectedEvent.includedRegularFrameIds.includes(
                                rf.id
                              )
                            return (
                              <button
                                key={rf.id}
                                type="button"
                                onClick={() => toggleRegularFrameInEvent(rf.id)}
                                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[7px] text-xs font-medium border cursor-pointer transition-colors"
                                style={{
                                  background: included
                                    ? 'var(--swf-coral)'
                                    : 'transparent',
                                  borderColor: included
                                    ? 'var(--swf-coral)'
                                    : 'var(--swf-border)',
                                  color: included
                                    ? 'var(--swf-on-primary)'
                                    : 'var(--swf-ink)'
                                }}
                              >
                                {included && <Check size={12} strokeWidth={3} />}
                                {rf.name}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* 3. PRICING & VOUCHER */}
        {activeTab === 'pricing' && (
          <VoucherManagerSection
            settings={settings}
            cardBg={cardBg}
            isDark={isDark}
            onUpdateSettings={onUpdateSettings}
            onNotify={notify}
          />
        )}

        {/* 4. DEVICES */}
        {activeTab === 'devices' && (
          <div className="max-w-[680px] space-y-6">
            <div className="flex items-center justify-between">
              <h1 className="font-display text-2xl font-semibold m-0 tracking-tight">
                Perangkat
              </h1>
              <button
                type="button"
                onClick={() => {
                  scanDevices()
                  notify('Perangkat diperbarui')
                }}
                className="inline-flex items-center gap-2 h-9 px-3.5 rounded-[8px] text-xs font-semibold border cursor-pointer"
                style={{
                  background: 'transparent',
                  borderColor: 'var(--swf-border)',
                  color: 'var(--swf-ink)'
                }}
              >
                <RefreshCw size={14} />
                Pindai Ulang
              </button>
            </div>

            {/* CARD 1: KAMERA */}
            <div
              className="rounded-[10px] border px-5"
              style={{
                background: cardBg,
                borderColor: 'var(--swf-border)'
              }}
            >
              <div
                className="flex items-center gap-2 py-3.5 border-b text-xs font-semibold uppercase tracking-[0.08em]"
                style={{
                  borderColor: 'var(--swf-border)',
                  color: 'var(--swf-muted)'
                }}
              >
                <Camera size={13} />
                <span>Kamera</span>
              </div>

              <SettingRow label="Mode Kamera">
                <SegmentedControl
                  value={settings.cameraAdapter}
                  onChange={async (val) => {
                    await onUpdateSettings({ cameraAdapter: val })
                    if (val === 'dslr-bridge') {
                      const status = await window.swfApi.getDslrStatus()
                      setDslrStatus(status)
                      if (status.installed && !status.webserverReachable) {
                        setStartingDslr(true)
                        window.swfApi
                          .launchDslrBridge()
                          .then(() => window.swfApi.getDslrStatus())
                          .then(setDslrStatus)
                          .catch(() => {})
                          .finally(() => setStartingDslr(false))
                      }
                    }
                    notify(
                      val === 'dslr-bridge'
                        ? 'Mode DSLR USB aktif'
                        : val === 'hotfolder'
                          ? 'Mode Hot-Folder aktif'
                          : 'Mode Webcam aktif'
                    )
                  }}
                  options={[
                    { value: 'webcam', label: 'Webcam / Capture' },
                    { value: 'dslr-bridge', label: 'DSLR USB' },
                    { value: 'hotfolder', label: 'Hot-Folder' }
                  ]}
                />
              </SettingRow>

              {settings.cameraAdapter === 'dslr-bridge' && (
                <>
                  <SettingRow
                    label="Status DSLR USB"
                    hint={
                      startingDslr
                        ? 'Menyalakan DSLR Engine...'
                        : (dslrStatus?.message ?? 'Memeriksa koneksi...')
                    }
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{
                          background:
                            dslrStatus && dslrStatus.cameras.length > 0
                              ? '#16A34A'
                              : dslrStatus?.webserverReachable
                                ? '#D97706'
                                : '#DC2626'
                        }}
                      />
                      {!dslrStatus?.installed && (
                        <button
                          type="button"
                          onClick={() => window.swfApi.openDslrDownload()}
                          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[8px] text-xs font-semibold border cursor-pointer"
                          style={{
                            background: 'transparent',
                            borderColor: 'var(--swf-border)',
                            color: 'var(--swf-ink)'
                          }}
                        >
                          <Download size={13} />
                          Download
                        </button>
                      )}
                      {dslrStatus?.installed && !dslrStatus.webserverReachable && (
                        <button
                          type="button"
                          disabled={startingDslr}
                          onClick={async () => {
                            setStartingDslr(true)
                            try {
                              const res = await window.swfApi.launchDslrBridge()
                              notify(res.message)
                              await scanDevices()
                            } finally {
                              setStartingDslr(false)
                            }
                          }}
                          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[8px] text-xs font-semibold border cursor-pointer disabled:opacity-50"
                          style={{
                            background: 'transparent',
                            borderColor: 'var(--swf-border)',
                            color: 'var(--swf-ink)'
                          }}
                        >
                          <Play size={13} />
                          {startingDslr ? 'Menyalakan...' : 'Aktifkan'}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={testingDslr || !dslrStatus?.webserverReachable}
                        onClick={handleTestDslrCapture}
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[8px] text-xs font-semibold border-0 cursor-pointer disabled:opacity-40"
                        style={{
                          background: 'var(--swf-coral)',
                          color: 'var(--swf-on-primary)'
                        }}
                      >
                        <Camera size={13} />
                        {testingDslr ? 'Menjepret...' : 'Tes Jepret'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const next = !dslrDiagOpen
                          setDslrDiagOpen(next)
                          if (next && !dslrDiag) {
                            setLoadingDslrDiag(true)
                            try {
                              const report =
                                await window.swfApi.getDslrDiagnostics(
                                  dslrUrlDraft
                                )
                              setDslrDiag(report)
                            } finally {
                              setLoadingDslrDiag(false)
                            }
                          }
                        }}
                        className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[8px] text-xs font-semibold border cursor-pointer"
                        style={{
                          background: dslrDiagOpen
                            ? 'var(--swf-surface-subtle)'
                            : 'transparent',
                          borderColor: 'var(--swf-border)',
                          color: 'var(--swf-ink)'
                        }}
                      >
                        <FileText size={13} />
                        Log
                      </button>
                    </div>
                  </SettingRow>

                  {dslrDiagOpen && (
                    <div
                      className="py-4 border-b space-y-2.5"
                      style={{ borderColor: 'var(--swf-border)' }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <strong className="text-xs font-semibold">
                          Log Diagnostik DSLR USB
                        </strong>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={loadingDslrDiag}
                            onClick={async () => {
                              setLoadingDslrDiag(true)
                              try {
                                const report =
                                  await window.swfApi.getDslrDiagnostics(
                                    dslrUrlDraft
                                  )
                                setDslrDiag(report)
                                notify('Log diagnostik diperbarui')
                              } finally {
                                setLoadingDslrDiag(false)
                              }
                            }}
                            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-[6px] text-[11px] font-semibold border cursor-pointer disabled:opacity-50"
                            style={{
                              background: 'transparent',
                              borderColor: 'var(--swf-border)',
                              color: 'var(--swf-ink)'
                            }}
                          >
                            <RefreshCw size={11} />
                            {loadingDslrDiag ? 'Memuat...' : 'Muat Ulang'}
                          </button>
                          <button
                            type="button"
                            disabled={!dslrDiag}
                            onClick={() => {
                              if (!dslrDiag) return
                              void window.swfApi.copyText(dslrDiag.reportText)
                              notify('Log disalin')
                            }}
                            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-[6px] text-[11px] font-semibold border-0 cursor-pointer disabled:opacity-40"
                            style={{
                              background: 'var(--swf-coral)',
                              color: 'var(--swf-on-primary)'
                            }}
                          >
                            <Copy size={11} />
                            Salin Log
                          </button>
                        </div>
                      </div>

                      {dslrDiag && (
                        <div
                          className="rounded-[7px] border px-3 py-2 text-xs leading-relaxed"
                          style={{
                            background: isDark ? '#141415' : '#F8F8F6',
                            borderColor: 'var(--swf-border)',
                            color: 'var(--swf-ink)'
                          }}
                        >
                          {dslrDiag.summary}
                        </div>
                      )}

                      <pre
                        className="m-0 rounded-[7px] border p-3 text-[11px] font-mono leading-relaxed overflow-auto max-h-[240px] whitespace-pre-wrap break-all select-text"
                        style={{
                          background: isDark ? '#111112' : '#F4F4F2',
                          borderColor: 'var(--swf-border)',
                          color: 'var(--swf-muted)'
                        }}
                      >
                        {loadingDslrDiag
                          ? 'Mengumpulkan status USB, proses kamera, API engine, dan app.log...'
                          : (dslrDiag?.reportText ?? 'Belum ada data log.')}
                      </pre>
                    </div>
                  )}

                  <SettingRow label="Shutter Fokus">
                    <SegmentedControl
                      value={settings.dslrBridge?.captureNoAf ? 'noaf' : 'af'}
                      onChange={(val) =>
                        onUpdateSettings({
                          dslrBridge: {
                            ...(settings.dslrBridge ?? {
                              baseUrl: 'http://127.0.0.1:5513',
                              captureNoAf: false,
                              autoLaunchApp: true
                            }),
                            captureNoAf: val === 'noaf'
                          }
                        })
                      }
                      options={[
                        { value: 'af', label: 'Autofokus' },
                        { value: 'noaf', label: 'Tanpa AF' }
                      ]}
                    />
                  </SettingRow>

                  <SettingRow label="Port Engine">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={dslrUrlDraft}
                        onChange={(e) => setDslrUrlDraft(e.target.value)}
                        onBlur={async () => {
                          const clean =
                            dslrUrlDraft.trim() || 'http://127.0.0.1:5513'
                          setDslrUrlDraft(clean)
                          await onUpdateSettings({
                            dslrBridge: {
                              ...(settings.dslrBridge ?? {
                                baseUrl: 'http://127.0.0.1:5513',
                                captureNoAf: false,
                                autoLaunchApp: true
                              }),
                              baseUrl: clean
                            }
                          })
                          scanDevices(clean)
                        }}
                        className="w-[210px] h-9 px-3 rounded-[8px] border text-xs font-mono outline-none"
                        style={{
                          background: isDark ? '#141415' : '#F8F8F6',
                          borderColor: 'var(--swf-border)',
                          color: 'var(--swf-ink)'
                        }}
                      />
                    </div>
                  </SettingRow>

                  {dslrStatus && dslrStatus.cameras.length === 0 && (
                    <div
                      className="py-3 border-b text-xs"
                      style={{
                        borderColor: 'var(--swf-border)',
                        color: 'var(--swf-muted)'
                      }}
                    >
                      Colok kamera Canon / Nikon / Sony via USB (tutup Canon EOS
                      Utility jika sedang terbuka), lalu klik{' '}
                      <strong>Pindai Ulang</strong>.
                    </div>
                  )}
                </>
              )}

              {settings.cameraAdapter === 'hotfolder' && (
                <SettingRow
                  label="Folder Tether DSLR"
                  hint={
                    settings.hotFolderPath ||
                    'Pilih folder tujuan simpan foto dari software tether DSLR'
                  }
                >
                  <button
                    type="button"
                    onClick={async () => {
                      const picked = await window.swfApi.pickHotFolder()
                      if (!picked.canceled && picked.folderPath) {
                        await onUpdateSettings({
                          hotFolderPath: picked.folderPath
                        })
                        notify('Hot-Folder DSLR tersimpan')
                      }
                    }}
                    className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-[8px] text-xs font-semibold border cursor-pointer"
                    style={{
                      background: 'transparent',
                      borderColor: 'var(--swf-border)',
                      color: 'var(--swf-ink)'
                    }}
                  >
                    <FolderOpen size={14} />
                    Pilih Folder
                  </button>
                </SettingRow>
              )}

              {settings.cameraAdapter !== 'dslr-bridge' && (
                <SettingRow
                  label={
                    settings.cameraAdapter === 'hotfolder'
                      ? 'Kamera Live View (Opsional)'
                      : 'Kamera'
                  }
                >
                  <select
                    value={settings.selectedCameraDeviceId ?? ''}
                    onChange={(e) => {
                      onUpdateSettings({
                        selectedCameraDeviceId: e.target.value || null
                      })
                      notify('Kamera dipilih')
                    }}
                    className="w-[260px] h-10 px-3 rounded-[8px] border text-xs font-medium outline-none"
                    style={{
                      background: isDark ? '#141415' : '#F8F8F6',
                      borderColor: 'var(--swf-border)',
                      color: 'var(--swf-ink)'
                    }}
                  >
                    <option value="">Otomatis (Default)</option>
                    {cameras.map((cam) => (
                      <option key={cam.deviceId} value={cam.deviceId}>
                        {cam.label}
                      </option>
                    ))}
                  </select>
                </SettingRow>
              )}
            </div>

            {/* CARD 2: PRINTER & PRESET CEPAT */}
            <div
              className="rounded-[10px] border px-5"
              style={{
                background: cardBg,
                borderColor: 'var(--swf-border)'
              }}
            >
              <div
                className="flex items-center justify-between gap-2 py-3.5 border-b"
                style={{ borderColor: 'var(--swf-border)' }}
              >
                <div
                  className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em]"
                  style={{ color: 'var(--swf-muted)' }}
                >
                  <Printer size={13} />
                  <span>Printer</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {settings.activePrinterPresetId &&
                    (settings.printerPresets ?? []).some(
                      (p) => p.id === settings.activePrinterPresetId
                    ) && (
                      <button
                        type="button"
                        onClick={async () => {
                          const cal: PrinterCalibrationConfig = {
                            zoomPercent:
                              settings.printerCalibration?.zoomPercent ?? 100,
                            offsetXMm:
                              settings.printerCalibration?.offsetXMm ?? 0,
                            offsetYMm:
                              settings.printerCalibration?.offsetYMm ?? 0
                          }
                          const updated = (settings.printerPresets ?? []).map(
                            (p) =>
                              p.id === settings.activePrinterPresetId
                                ? {
                                    ...p,
                                    printerName: settings.selectedPrinterName,
                                    adapter: settings.printerAdapter,
                                    tray: settings.printerTray ?? '',
                                    paperSize: settings.printerPaperSize ?? '',
                                    quality:
                                      settings.printerQuality ?? 'default',
                                    calibration: cal
                                  }
                                : p
                          )
                          await onUpdateSettings({ printerPresets: updated })
                          notify('Preset printer diperbarui')
                        }}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded-[6px] text-[11px] font-semibold border cursor-pointer"
                        style={{
                          background: 'transparent',
                          borderColor: 'var(--swf-border)',
                          color: 'var(--swf-ink)'
                        }}
                      >
                        <Check size={11} />
                        Update Preset
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={() => {
                      const base =
                        settings.selectedPrinterName === 'Mock Local Printer'
                          ? 'Mock Printer'
                          : settings.selectedPrinterName
                      const trayPart = settings.printerTray
                        ? ` · ${settings.printerTray}`
                        : ''
                      setPresetNameDraft(`${base}${trayPart}`.slice(0, 36))
                      setAddingPreset((v) => !v)
                    }}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded-[6px] text-[11px] font-semibold border cursor-pointer"
                    style={{
                      background: 'transparent',
                      borderColor: 'var(--swf-border)',
                      color: 'var(--swf-ink)'
                    }}
                  >
                    <Plus size={11} />
                    Simpan Preset
                  </button>
                </div>
              </div>

              {/* Saved Fast-Switch Presets */}
              {((settings.printerPresets ?? []).length > 0 || addingPreset) && (
                <div
                  className="py-3.5 border-b space-y-2.5"
                  style={{ borderColor: 'var(--swf-border)' }}
                >
                  {(settings.printerPresets ?? []).length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(settings.printerPresets ?? []).map((preset) => {
                        const isActive =
                          settings.activePrinterPresetId === preset.id
                        return (
                          <div
                            key={preset.id}
                            className="inline-flex items-center rounded-[7px] border overflow-hidden"
                            style={{
                              background: isActive
                                ? 'var(--swf-coral)'
                                : isDark
                                  ? '#141415'
                                  : '#F8F8F6',
                              borderColor: isActive
                                ? 'var(--swf-coral)'
                                : 'var(--swf-border)',
                              color: isActive
                                ? 'var(--swf-on-primary)'
                                : 'var(--swf-ink)'
                            }}
                          >
                            <button
                              type="button"
                              onClick={async () => {
                                await onUpdateSettings({
                                  selectedPrinterName: preset.printerName,
                                  printerAdapter: preset.adapter,
                                  printerTray: preset.tray,
                                  printerPaperSize: preset.paperSize,
                                  printerQuality: preset.quality,
                                  printerCalibration: { ...preset.calibration },
                                  activePrinterPresetId: preset.id
                                })
                                notify(`Preset "${preset.name}" aktif`)
                              }}
                              className="h-8 pl-3 pr-2 text-xs font-semibold border-0 bg-transparent cursor-pointer"
                              style={{ color: 'inherit' }}
                            >
                              {preset.name}
                            </button>
                            <button
                              type="button"
                              aria-label={`Hapus preset ${preset.name}`}
                              onClick={async () => {
                                const next = (
                                  settings.printerPresets ?? []
                                ).filter((p) => p.id !== preset.id)
                                await onUpdateSettings({
                                  printerPresets: next,
                                  activePrinterPresetId:
                                    settings.activePrinterPresetId === preset.id
                                      ? null
                                      : settings.activePrinterPresetId
                                })
                                notify(`Preset "${preset.name}" dihapus`)
                              }}
                              className="h-8 w-7 grid place-items-center border-0 bg-transparent cursor-pointer opacity-60 hover:opacity-100"
                              style={{ color: 'inherit' }}
                            >
                              <X size={11} />
                            </button>
                          </div>
                        )
                      })}
                    </div>
                  )}

                  {addingPreset && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault()
                        const cleanName = presetNameDraft.trim()
                        if (!cleanName) return
                        const newPreset: PrinterPreset = {
                          id: `pr-${Date.now().toString(36)}`,
                          name: cleanName,
                          printerName: settings.selectedPrinterName,
                          adapter: settings.printerAdapter,
                          tray: settings.printerTray ?? '',
                          paperSize: settings.printerPaperSize ?? '',
                          quality: settings.printerQuality ?? 'default',
                          calibration: {
                            zoomPercent:
                              settings.printerCalibration?.zoomPercent ?? 100,
                            offsetXMm:
                              settings.printerCalibration?.offsetXMm ?? 0,
                            offsetYMm:
                              settings.printerCalibration?.offsetYMm ?? 0
                          }
                        }
                        await onUpdateSettings({
                          printerPresets: [
                            ...(settings.printerPresets ?? []),
                            newPreset
                          ],
                          activePrinterPresetId: newPreset.id
                        })
                        setAddingPreset(false)
                        setPresetNameDraft('')
                        notify(`Preset "${cleanName}" tersimpan`)
                      }}
                      className="flex items-center gap-2"
                    >
                      <input
                        type="text"
                        autoFocus
                        value={presetNameDraft}
                        onChange={(e) => setPresetNameDraft(e.target.value)}
                        placeholder="Nama preset (mis. Canon G6070 Glossy)"
                        className="flex-1 h-9 px-3 rounded-[7px] border text-xs outline-none"
                        style={{
                          background: isDark ? '#141415' : '#F8F8F6',
                          borderColor: 'var(--swf-border)',
                          color: 'var(--swf-ink)'
                        }}
                      />
                      <button
                        type="submit"
                        disabled={!presetNameDraft.trim()}
                        className="h-9 px-3.5 rounded-[7px] text-xs font-semibold border-0 cursor-pointer disabled:opacity-40"
                        style={{
                          background: 'var(--swf-coral)',
                          color: 'var(--swf-on-primary)'
                        }}
                      >
                        Simpan
                      </button>
                      <button
                        type="button"
                        onClick={() => setAddingPreset(false)}
                        className="h-9 px-2.5 rounded-[7px] text-xs font-medium border cursor-pointer"
                        style={{
                          background: 'transparent',
                          borderColor: 'var(--swf-border)',
                          color: 'var(--swf-muted)'
                        }}
                      >
                        Batal
                      </button>
                    </form>
                  )}
                </div>
              )}

              <SettingRow label="Printer">
                <div className="flex items-center gap-2">
                  <select
                    value={settings.selectedPrinterName}
                    onChange={(e) => {
                      const chosen = printers.find(
                        (p) => p.name === e.target.value
                      )
                      onUpdateSettings({
                        selectedPrinterName: e.target.value,
                        printerAdapter: chosen?.adapter ?? 'mock',
                        printerTray: '',
                        printerPaperSize: '',
                        activePrinterPresetId: null
                      })
                      notify('Printer dipilih')
                    }}
                    className="w-[210px] h-10 px-3 rounded-[8px] border text-xs font-medium outline-none"
                    style={{
                      background: isDark ? '#141415' : '#F8F8F6',
                      borderColor: 'var(--swf-border)',
                      color: 'var(--swf-ink)'
                    }}
                  >
                    {printers.map((p) => (
                      <option key={p.name} value={p.name}>
                        {p.displayName}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={testingPrint}
                    onClick={handleTestPrint}
                    className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-[8px] text-xs font-semibold border-0 cursor-pointer"
                    style={{
                      background: 'var(--swf-coral)',
                      color: 'var(--swf-on-primary)'
                    }}
                  >
                    <Printer size={14} />
                    {testingPrint ? '...' : 'Test'}
                  </button>
                </div>
              </SettingRow>

              {settings.printerAdapter === 'windows-silent' && (
                <>
                  <SettingRow label="Tray Kertas">
                    <select
                      value={settings.printerTray ?? ''}
                      onChange={(e) => {
                        onUpdateSettings({ printerTray: e.target.value })
                        notify(
                          e.target.value
                            ? `Tray: ${e.target.value}`
                            : 'Tray: Default Driver'
                        )
                      }}
                      className="w-[260px] h-10 px-3 rounded-[8px] border text-xs font-medium outline-none"
                      style={{
                        background: isDark ? '#141415' : '#F8F8F6',
                        borderColor: 'var(--swf-border)',
                        color: 'var(--swf-ink)'
                      }}
                    >
                      <option value="">
                        {loadingPrinterCaps
                          ? 'Memuat tray...'
                          : 'Default Driver'}
                      </option>
                      {(printerCaps?.trays ?? []).map((tray) => (
                        <option key={tray} value={tray}>
                          {tray}
                        </option>
                      ))}
                    </select>
                  </SettingRow>

                  <SettingRow label="Ukuran Kertas">
                    <select
                      value={settings.printerPaperSize ?? ''}
                      onChange={(e) => {
                        onUpdateSettings({ printerPaperSize: e.target.value })
                        notify(
                          e.target.value
                            ? `Kertas: ${e.target.value}`
                            : 'Kertas: Otomatis 4R'
                        )
                      }}
                      className="w-[260px] h-10 px-3 rounded-[8px] border text-xs font-medium outline-none"
                      style={{
                        background: isDark ? '#141415' : '#F8F8F6',
                        borderColor: 'var(--swf-border)',
                        color: 'var(--swf-ink)'
                      }}
                    >
                      <option value="">Otomatis 4R (4&quot;×6&quot;)</option>
                      {(printerCaps?.paperSizes ?? []).map((sz) => (
                        <option key={sz} value={sz}>
                          {sz}
                        </option>
                      ))}
                    </select>
                  </SettingRow>

                  <SettingRow label="Kualitas Cetak">
                    <SegmentedControl<PrintQualityPreset>
                      value={settings.printerQuality ?? 'default'}
                      onChange={(val) => {
                        onUpdateSettings({ printerQuality: val })
                        notify(
                          val === 'high'
                            ? 'Kualitas: High (Foto)'
                            : val === 'normal'
                              ? 'Kualitas: Normal'
                              : 'Kualitas: Default Driver'
                        )
                      }}
                      options={[
                        { value: 'default', label: 'Default' },
                        { value: 'normal', label: 'Normal' },
                        { value: 'high', label: 'High (Foto)' }
                      ]}
                    />
                  </SettingRow>

                  <SettingRow
                    label="Jenis Kertas & Borderless"
                    hint="Photo Paper Plus Glossy II / Semi-gloss / Glossy"
                  >
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await window.swfApi.openPrinterPreferences(
                          settings.selectedPrinterName
                        )
                        notify(res.message)
                      }}
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[8px] text-xs font-semibold border cursor-pointer"
                      style={{
                        background: 'transparent',
                        borderColor: 'var(--swf-border)',
                        color: 'var(--swf-ink)'
                      }}
                    >
                      <Sliders size={13} />
                      Setting Driver
                    </button>
                  </SettingRow>
                </>
              )}
            </div>

            {/* CARD 3: KALIBRASI CETAK (ZOOM & OFFSET MM) */}
            {(() => {
              const cal: PrinterCalibrationConfig = {
                zoomPercent: settings.printerCalibration?.zoomPercent ?? 100,
                offsetXMm: settings.printerCalibration?.offsetXMm ?? 0,
                offsetYMm: settings.printerCalibration?.offsetYMm ?? 0
              }
              const updateCal = (patch: Partial<PrinterCalibrationConfig>) => {
                onUpdateSettings({
                  printerCalibration: {
                    zoomPercent: Math.max(
                      80,
                      Math.min(
                        120,
                        Math.round(patch.zoomPercent ?? cal.zoomPercent)
                      )
                    ),
                    offsetXMm: Math.max(
                      -15,
                      Math.min(
                        15,
                        Math.round((patch.offsetXMm ?? cal.offsetXMm) * 10) / 10
                      )
                    ),
                    offsetYMm: Math.max(
                      -15,
                      Math.min(
                        15,
                        Math.round((patch.offsetYMm ?? cal.offsetYMm) * 10) / 10
                      )
                    )
                  }
                })
              }
              const pillBg = isDark ? '#141415' : '#F4F4F2'

              return (
                <div
                  className="rounded-[10px] border px-5"
                  style={{
                    background: cardBg,
                    borderColor: 'var(--swf-border)'
                  }}
                >
                  <div
                    className="py-3.5 border-b text-sm font-semibold"
                    style={{ borderColor: 'var(--swf-border)' }}
                  >
                    Kalibrasi cetak
                  </div>

                  {/* Zoom */}
                  <SettingRow label="Zoom">
                    <div className="flex items-center gap-2">
                      <div
                        className="inline-flex items-center h-9 rounded-full border overflow-hidden"
                        style={{
                          background: pillBg,
                          borderColor: 'var(--swf-border)'
                        }}
                      >
                        <button
                          type="button"
                          aria-label="Kurangi zoom"
                          onClick={() =>
                            updateCal({ zoomPercent: cal.zoomPercent - 1 })
                          }
                          className="w-9 h-full grid place-items-center border-0 bg-transparent cursor-pointer"
                          style={{ color: 'var(--swf-ink)' }}
                        >
                          <Minus size={14} />
                        </button>
                        <span className="w-[74px] text-center text-xs font-semibold tabular-nums">
                          {cal.zoomPercent}%
                        </span>
                        <button
                          type="button"
                          aria-label="Tambah zoom"
                          onClick={() =>
                            updateCal({ zoomPercent: cal.zoomPercent + 1 })
                          }
                          className="w-9 h-full grid place-items-center border-0 bg-transparent cursor-pointer"
                          style={{ color: 'var(--swf-ink)' }}
                        >
                          <Plus size={14} />
                        </button>
                      </div>
                      <button
                        type="button"
                        aria-label="Reset zoom"
                        disabled={cal.zoomPercent === 100}
                        onClick={() => updateCal({ zoomPercent: 100 })}
                        className="w-8 h-8 rounded-full grid place-items-center border-0 bg-transparent cursor-pointer disabled:opacity-30"
                        style={{ color: 'var(--swf-ink)' }}
                      >
                        <RotateCcw size={14} />
                      </button>
                    </div>
                  </SettingRow>

                  {/* Geser horizontal */}
                  <SettingRow label="Geser horizontal">
                    <div className="flex items-center gap-2">
                      <div
                        className="inline-flex items-center h-9 rounded-full border overflow-hidden"
                        style={{
                          background: pillBg,
                          borderColor: 'var(--swf-border)'
                        }}
                      >
                        <button
                          type="button"
                          aria-label="Geser kiri"
                          onClick={() =>
                            updateCal({ offsetXMm: cal.offsetXMm - 0.5 })
                          }
                          className="w-9 h-full grid place-items-center border-0 bg-transparent cursor-pointer"
                          style={{ color: 'var(--swf-ink)' }}
                        >
                          <ArrowLeft size={14} />
                        </button>
                        <span className="w-[74px] text-center text-xs font-semibold tabular-nums">
                          {cal.offsetXMm > 0 ? '+' : ''}
                          {cal.offsetXMm.toFixed(1)} mm
                        </span>
                        <button
                          type="button"
                          aria-label="Geser kanan"
                          onClick={() =>
                            updateCal({ offsetXMm: cal.offsetXMm + 0.5 })
                          }
                          className="w-9 h-full grid place-items-center border-0 bg-transparent cursor-pointer"
                          style={{ color: 'var(--swf-ink)' }}
                        >
                          <ArrowRight size={14} />
                        </button>
                      </div>
                      <button
                        type="button"
                        aria-label="Reset geser horizontal"
                        disabled={cal.offsetXMm === 0}
                        onClick={() => updateCal({ offsetXMm: 0 })}
                        className="w-8 h-8 rounded-full grid place-items-center border-0 bg-transparent cursor-pointer disabled:opacity-30"
                        style={{ color: 'var(--swf-ink)' }}
                      >
                        <RotateCcw size={14} />
                      </button>
                    </div>
                  </SettingRow>

                  {/* Geser vertikal */}
                  <SettingRow label="Geser vertikal">
                    <div className="flex items-center gap-2">
                      <div
                        className="inline-flex items-center h-9 rounded-full border overflow-hidden"
                        style={{
                          background: pillBg,
                          borderColor: 'var(--swf-border)'
                        }}
                      >
                        <button
                          type="button"
                          aria-label="Geser atas"
                          onClick={() =>
                            updateCal({ offsetYMm: cal.offsetYMm - 0.5 })
                          }
                          className="w-9 h-full grid place-items-center border-0 bg-transparent cursor-pointer"
                          style={{ color: 'var(--swf-ink)' }}
                        >
                          <ArrowUp size={14} />
                        </button>
                        <span className="w-[74px] text-center text-xs font-semibold tabular-nums">
                          {cal.offsetYMm > 0 ? '+' : ''}
                          {cal.offsetYMm.toFixed(1)} mm
                        </span>
                        <button
                          type="button"
                          aria-label="Geser bawah"
                          onClick={() =>
                            updateCal({ offsetYMm: cal.offsetYMm + 0.5 })
                          }
                          className="w-9 h-full grid place-items-center border-0 bg-transparent cursor-pointer"
                          style={{ color: 'var(--swf-ink)' }}
                        >
                          <ArrowDown size={14} />
                        </button>
                      </div>
                      <button
                        type="button"
                        aria-label="Reset geser vertikal"
                        disabled={cal.offsetYMm === 0}
                        onClick={() => updateCal({ offsetYMm: 0 })}
                        className="w-8 h-8 rounded-full grid place-items-center border-0 bg-transparent cursor-pointer disabled:opacity-30"
                        style={{ color: 'var(--swf-ink)' }}
                      >
                        <RotateCcw size={14} />
                      </button>
                    </div>
                  </SettingRow>
                </div>
              )
            })()}

            {paths && (
              <div
                className="rounded-[10px] border px-5"
                style={{
                  background: cardBg,
                  borderColor: 'var(--swf-border)'
                }}
              >
                {(
                  [
                    ...(settings.mode === 'special-event' && activeEvent
                      ? [
                          {
                            key: 'active-event' as const,
                            label: `Folder Event Aktif (${activeEvent.name})`,
                            path: activeEvent.folderPath
                          }
                        ]
                      : []),
                    {
                      key: 'events' as const,
                      label: 'Folder Semua Event',
                      path: paths.eventsDir
                    },
                    {
                      key: 'mock-prints' as const,
                      label: 'Folder Hasil Cetak Reguler',
                      path: paths.mockPrintsDir
                    },
                    {
                      key: 'sessions' as const,
                      label: 'Folder Sesi Reguler',
                      path: paths.sessionsDir
                    },
                    {
                      key: 'frames' as const,
                      label: 'Folder Frame Reguler',
                      path: paths.framesDir
                    }
                  ]
                ).map((item) => (
                  <div
                    key={item.key}
                    className="flex items-center justify-between gap-4 py-3.5 border-b last:border-b-0"
                    style={{ borderColor: 'var(--swf-border)' }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold">{item.label}</div>
                      <div
                        className="text-xs font-mono truncate mt-0.5 select-text"
                        title={item.path}
                        style={{ color: 'var(--swf-muted)' }}
                      >
                        {item.path}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          void window.swfApi.copyText(item.path)
                          notify('Path disalin')
                        }}
                        aria-label={`Salin path ${item.label}`}
                        title="Salin path"
                        className="w-8 h-8 rounded-[7px] grid place-items-center border cursor-pointer"
                        style={{
                          background: 'transparent',
                          borderColor: 'var(--swf-border)',
                          color: 'var(--swf-muted)'
                        }}
                      >
                        <Copy size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (item.key === 'active-event' && activeEvent) {
                            window.swfApi.openEventFolder({
                              eventId: activeEvent.id,
                              sub: 'root'
                            })
                          } else if (item.key !== 'active-event') {
                            window.swfApi.openFolder(item.key)
                          }
                        }}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[7px] text-xs font-semibold border cursor-pointer"
                        style={{
                          background: 'transparent',
                          borderColor: 'var(--swf-border)',
                          color: 'var(--swf-ink)'
                        }}
                      >
                        <FolderOpen size={13} />
                        Buka
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 5. FRAMES */}
        {activeTab === 'frames' && (
          <div className="max-w-[820px] space-y-6">
            <div className="flex items-center justify-between">
              <h1 className="font-display text-2xl font-semibold m-0 tracking-tight">
                Frame
              </h1>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.swfApi.openFolder('frames')}
                  className="inline-flex items-center gap-2 h-9 px-3.5 rounded-[8px] text-xs font-semibold border cursor-pointer"
                  style={{
                    background: 'transparent',
                    borderColor: 'var(--swf-border)',
                    color: 'var(--swf-ink)'
                  }}
                >
                  <FolderOpen size={14} />
                  Folder
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingFrame(null)
                    setBuilderEventId(null)
                    setBuilderEventName(null)
                    setBuilderOpen(true)
                  }}
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-[8px] text-xs font-semibold border-0 cursor-pointer"
                  style={{
                    background: 'var(--swf-coral)',
                    color: 'var(--swf-on-primary)'
                  }}
                >
                  <Plus size={15} />
                  Tambah Frame
                </button>
              </div>
            </div>

            <div className="grid grid-cols-4 gap-5">
              {frames.map((frame) => {
                const isDuplicated = frame.slots.length > frame.shotCount
                return (
                  <div
                    key={frame.id}
                    className="flex flex-col items-start gap-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => toggleFrameEnabled(frame.id)}
                      className="relative w-full aspect-[2/3] rounded-[4px] overflow-hidden border-0 p-0 cursor-pointer transition-opacity"
                      style={{
                        opacity: frame.enabled ? 1 : 0.35,
                        boxShadow: '0 10px 24px rgba(0, 0, 0, 0.14)'
                      }}
                    >
                      <img
                        src={frame.previewUrl}
                        alt={frame.name}
                        draggable={false}
                        className="w-full h-full object-cover block"
                      />
                    </button>

                    <div className="w-full">
                      <div className="flex items-center justify-between gap-2">
                        <strong className="text-xs font-semibold block truncate">
                          {frame.name}
                        </strong>
                        <button
                          type="button"
                          onClick={() => toggleFrameEnabled(frame.id)}
                          className="h-6 px-2 rounded-[5px] text-[10px] font-semibold border-0 cursor-pointer shrink-0"
                          style={{
                            background: frame.enabled
                              ? 'var(--swf-coral)'
                              : 'var(--swf-surface-subtle)',
                            color: frame.enabled
                              ? 'var(--swf-on-primary)'
                              : 'var(--swf-muted)'
                          }}
                        >
                          {frame.enabled ? 'Aktif' : 'Mati'}
                        </button>
                      </div>

                      <span
                        className="text-[11px] block mt-0.5"
                        style={{ color: 'var(--swf-muted)' }}
                      >
                        {frame.shotCount} Foto{isDuplicated ? ' (×2 strip)' : ''}
                      </span>

                      <QuickFramePriceInput
                        price={frame.price}
                        onSave={async (nextPrice) => {
                          await window.swfApi.setFramePrice({
                            frameId: frame.id,
                            price: nextPrice,
                            eventId: null
                          })
                          await onRefreshAll()
                          notify(
                            nextPrice
                              ? `Harga ${frame.name}: Rp${nextPrice.toLocaleString('id-ID')}`
                              : `${frame.name}: Gratis`
                          )
                        }}
                      />

                      <div className="mt-2 flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingFrame(frame)
                            setBuilderEventId(null)
                            setBuilderEventName(null)
                            setBuilderOpen(true)
                          }}
                          className="flex-1 inline-flex items-center justify-center gap-1 h-7 rounded-[6px] text-[11px] font-semibold border cursor-pointer"
                          style={{
                            background: 'transparent',
                            borderColor: 'var(--swf-border)',
                            color: 'var(--swf-ink)'
                          }}
                        >
                          <Pencil size={11} />
                          Edit
                        </button>

                        {confirmDeleteId === frame.id ? (
                          <button
                            type="button"
                            onClick={() => handleDeleteFrame(frame.id)}
                            className="h-7 px-2.5 rounded-[6px] text-[11px] font-semibold border-0 cursor-pointer text-white"
                            style={{ background: '#DC2626' }}
                          >
                            Yakin?
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={frames.length <= 1}
                            onClick={() => setConfirmDeleteId(frame.id)}
                            aria-label={`Hapus ${frame.name}`}
                            className="w-7 h-7 rounded-[6px] grid place-items-center border cursor-pointer disabled:opacity-30"
                            style={{
                              background: 'transparent',
                              borderColor: 'var(--swf-border)',
                              color: 'var(--swf-muted)'
                            }}
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* 6. LOCAL GALLERY MANAGER */}
        {activeTab === 'logs' && (
          <LocalGallerySection
            events={events}
            cardBg={cardBg}
            isDark={isDark}
            onNotify={notify}
          />
        )}

        {/* CLOUD & GALERI */}
        {activeTab === 'cloud' && (
          <CloudSyncSection
            settings={settings}
            cardBg={cardBg}
            isDark={isDark}
            onUpdateSettings={onUpdateSettings}
            onNotify={notify}
          />
        )}

        {/* 7. SECURITY */}
        {activeTab === 'security' && (
          <div className="max-w-[520px] space-y-6">
            <h1 className="font-display text-2xl font-semibold m-0 tracking-tight">
              Keamanan
            </h1>

            <form
              onSubmit={handleChangePin}
              className="rounded-[10px] border p-5 space-y-4"
              style={{
                background: cardBg,
                borderColor: 'var(--swf-border)'
              }}
            >
              <div className="text-sm font-semibold">Ubah PIN Operator</div>

              <label className="block">
                <span
                  className="block text-xs font-medium mb-1.5"
                  style={{ color: 'var(--swf-muted)' }}
                >
                  PIN Baru (4–6 angka)
                </span>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={newPin}
                  onChange={(e) => {
                    setNewPin(e.target.value.replace(/\D/g, ''))
                    setPinMsg('')
                  }}
                  placeholder="••••"
                  className="w-full h-11 px-3.5 rounded-[8px] border text-base tracking-widest outline-none"
                  style={{
                    background: 'transparent',
                    borderColor: 'var(--swf-border)',
                    color: 'var(--swf-ink)'
                  }}
                />
              </label>

              <label className="block">
                <span
                  className="block text-xs font-medium mb-1.5"
                  style={{ color: 'var(--swf-muted)' }}
                >
                  Ulangi PIN Baru
                </span>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={confirmPin}
                  onChange={(e) => {
                    setConfirmPin(e.target.value.replace(/\D/g, ''))
                    setPinMsg('')
                  }}
                  placeholder="••••"
                  className="w-full h-11 px-3.5 rounded-[8px] border text-base tracking-widest outline-none"
                  style={{
                    background: 'transparent',
                    borderColor: 'var(--swf-border)',
                    color: 'var(--swf-ink)'
                  }}
                />
              </label>

              {pinMsg && (
                <p
                  className="text-xs font-medium m-0"
                  style={{ color: '#DC2626' }}
                >
                  {pinMsg}
                </p>
              )}

              <button
                type="submit"
                disabled={newPin.length < 4}
                className="h-10 px-5 rounded-[8px] text-xs font-semibold border-0 cursor-pointer disabled:opacity-40"
                style={{
                  background: 'var(--swf-coral)',
                  color: 'var(--swf-on-primary)'
                }}
              >
                Simpan PIN
              </button>
            </form>
          </div>
        )}
      </main>

      {aboutOpen && (
        <div
          className="fixed inset-0 z-50 grid place-items-center p-6"
          style={{
            background: 'rgba(10, 10, 12, 0.62)',
            backdropFilter: 'blur(6px)'
          }}
          onClick={() => setAboutOpen(false)}
        >
          <div
            className="w-full max-w-[360px] rounded-[12px] border p-6 space-y-5 relative"
            style={{
              background: cardBg,
              borderColor: 'var(--swf-border)',
              color: 'var(--swf-ink)'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setAboutOpen(false)}
              aria-label="Tutup"
              className="absolute top-4 right-4 w-7 h-7 rounded-[7px] grid place-items-center border-0 bg-transparent cursor-pointer"
              style={{ color: 'var(--swf-muted)' }}
            >
              <X size={15} />
            </button>

            <div className="space-y-3">
              <SwfLogo brandName="Snap With Friends" compact />
              <div>
                <div className="text-sm font-semibold">
                  Snap With Friends
                </div>
                <div
                  className="text-xs mt-0.5"
                  style={{ color: 'var(--swf-muted)' }}
                >
                  Versi {paths?.appVersion || '1.1.4'} · Developed by ultra-dot
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() =>
                void window.swfApi.openExternalUrl(
                  'https://github.com/ultra-dot/SnapWithFriends'
                )
              }
              className="w-full inline-flex items-center justify-between h-10 px-3.5 rounded-[8px] border text-xs font-medium cursor-pointer"
              style={{
                background: 'transparent',
                borderColor: 'var(--swf-border)',
                color: 'var(--swf-ink)'
              }}
            >
              <span className="font-mono truncate">
                github.com/ultra-dot/SnapWithFriends
              </span>
              <ExternalLink size={13} className="shrink-0 ml-2 opacity-60" />
            </button>
          </div>
        </div>
      )}

      {builderOpen && (
        <FrameBuilderModal
          initialFrame={editingFrame}
          eventId={builderEventId}
          eventName={builderEventName}
          isDark={isDark}
          onClose={() => {
            setBuilderOpen(false)
            setEditingFrame(null)
            setBuilderEventId(null)
            setBuilderEventName(null)
          }}
          onSaved={async (saved) => {
            const savedEventId = builderEventId
            setBuilderOpen(false)
            setEditingFrame(null)
            setBuilderEventId(null)
            setBuilderEventName(null)
            await onRefreshAll()
            if (savedEventId) {
              await refreshSelectedEventFrames(savedEventId)
            }
            notify(`Frame "${saved.name}" tersimpan`)
          }}
        />
      )}
    </div>
  )
}

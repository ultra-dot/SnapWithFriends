import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Camera,
  Check,
  Film,
  Image as ImageIcon,
  RotateCcw,
  Trash2,
  Upload
} from 'lucide-react'
import {
  DEFAULT_BOOTH_SETTINGS,
  type BackgroundMode,
  type BoothSettings,
  type CustomThemeConfig,
  type FontPresetId
} from '../../../shared/types'
import {
  FONT_PRESETS,
  buildKioskThemeVars,
  getFontPreset,
  hasCustomBackgroundMedia
} from '../utils/customTheme'
import { BrandingProvider, SwfLogo } from './SwfLogo'

interface AppearanceSectionProps {
  settings: BoothSettings
  cardBg: string
  onUpdateSettings: (patch: Partial<BoothSettings>) => Promise<void>
  notify: (msg: string) => void
}

const SOLID_BG_SWATCHES = [
  { hex: '#141414', label: 'Obsidian' },
  { hex: '#F5F2EB', label: 'Warm Cream' },
  { hex: '#1E293B', label: 'Midnight Slate' },
  { hex: '#2E1A22', label: 'Burgundy' },
  { hex: '#18281F', label: 'Forest' },
  { hex: '#FFFFFF', label: 'Pure White' }
]

const ACCENT_SWATCHES = [
  { hex: '#141414', label: 'Hitam' },
  { hex: '#FFFFFF', label: 'Putih' },
  { hex: '#E11D48', label: 'Rose' },
  { hex: '#2563EB', label: 'Cobalt' },
  { hex: '#D97706', label: 'Amber' },
  { hex: '#059669', label: 'Emerald' }
]

export function AppearanceSection({
  settings,
  cardBg,
  onUpdateSettings,
  notify
}: AppearanceSectionProps) {
  const theme = settings.customTheme ?? DEFAULT_BOOTH_SETTINGS.customTheme
  const isDark = settings.themePreset === 'dark'

  const [headlineDraft, setHeadlineDraft] = useState(theme.idleHeadline)
  const [ctaDraft, setCtaDraft] = useState(theme.idleCtaText)
  const [uploadingBg, setUploadingBg] = useState(false)
  const [uploadingLogo, setUploadingLogo] = useState(false)
  const saveTimerRef = useRef<number | null>(null)

  useEffect(() => {
    setHeadlineDraft(theme.idleHeadline)
  }, [theme.idleHeadline])

  useEffect(() => {
    setCtaDraft(theme.idleCtaText)
  }, [theme.idleCtaText])

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current)
    }
  }, [])

  async function patchTheme(
    patch: Partial<CustomThemeConfig>,
    toastMsg?: string
  ) {
    await onUpdateSettings({
      customTheme: {
        ...theme,
        ...patch
      }
    })
    if (toastMsg) notify(toastMsg)
  }

  function scheduleTextSave(nextHeadline: string, nextCta: string) {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current)
    saveTimerRef.current = window.setTimeout(() => {
      onUpdateSettings({
        customTheme: {
          ...theme,
          idleHeadline: nextHeadline,
          idleCtaText: nextCta
        }
      }).catch(() => {})
    }, 350)
  }

  async function handlePickBackground() {
    setUploadingBg(true)
    try {
      const res = await window.swfApi.pickBrandingBackground()
      if (res.canceled || !res.file || !res.url || !res.mode) return
      await patchTheme(
        {
          backgroundMode: res.mode,
          backgroundFile: res.file,
          backgroundUrl: res.url,
          ...(theme.backgroundMode === 'default'
            ? { backgroundScope: 'idle-only' as const }
            : {})
        },
        res.mode === 'video'
          ? 'Video loop terpasang'
          : 'Gambar background terpasang'
      )
    } catch (err) {
      notify((err as Error).message || 'Gagal memuat background')
    } finally {
      setUploadingBg(false)
    }
  }

  async function handlePickLogo() {
    setUploadingLogo(true)
    try {
      const res = await window.swfApi.pickBrandingLogo()
      if (res.canceled || !res.file || !res.url) return
      await patchTheme(
        {
          customLogoFile: res.file,
          customLogoUrl: res.url
        },
        'Logo kustom terpasang'
      )
    } catch (err) {
      notify((err as Error).message || 'Gagal memuat logo')
    } finally {
      setUploadingLogo(false)
    }
  }

  async function handleResetDefault() {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current)
    await onUpdateSettings({
      customTheme: { ...DEFAULT_BOOTH_SETTINGS.customTheme }
    })
    notify('Tampilan dikembalikan ke default SWF')
  }

  // Live preview computed values (includes unsaved text drafts for instant feedback)
  const previewTheme: CustomThemeConfig = useMemo(
    () => ({
      ...theme,
      idleHeadline: headlineDraft,
      idleCtaText: ctaDraft
    }),
    [theme, headlineDraft, ctaDraft]
  )

  const previewHasCustomBg = hasCustomBackgroundMedia(previewTheme)
  const { style: previewVars, preferWhiteLogo } = useMemo(
    () =>
      buildKioskThemeVars(
        previewTheme,
        settings.themePreset,
        previewHasCustomBg
      ),
    [previewTheme, settings.themePreset, previewHasCustomBg]
  )
  const activeFont = getFontPreset(previewTheme.fontPreset)

  const bgTabValue: 'default' | 'color' | 'media' =
    theme.backgroundMode === 'image' || theme.backgroundMode === 'video'
      ? 'media'
      : theme.backgroundMode

  async function handleSelectBgTab(next: 'default' | 'color' | 'media') {
    if (next === 'default') {
      await patchTheme({ backgroundMode: 'default' }, 'Background bawaan aktif')
    } else if (next === 'color') {
      await patchTheme(
        {
          backgroundMode: 'color',
          backgroundColor: theme.backgroundColor || '#141414',
          ...(theme.backgroundMode === 'default'
            ? { backgroundScope: 'idle-only' as const }
            : {})
        },
        'Background warna solid aktif'
      )
    } else {
      // Switch to existing media if already uploaded, otherwise open picker immediately
      if (theme.backgroundFile && theme.backgroundUrl) {
        const inferredMode: BackgroundMode = /\.(mp4|webm|mov)$/i.test(
          theme.backgroundFile
        )
          ? 'video'
          : 'image'
        await patchTheme({
          backgroundMode: inferredMode,
          ...(theme.backgroundMode === 'default'
            ? { backgroundScope: 'idle-only' as const }
            : {})
        })
      } else {
        await handlePickBackground()
      }
    }
  }

  const isModified =
    theme.backgroundMode !== 'default' ||
    theme.accentColor !== null ||
    theme.textColor !== null ||
    theme.fontPreset !== 'modern' ||
    theme.idleHeadline !== DEFAULT_BOOTH_SETTINGS.customTheme.idleHeadline ||
    theme.idleCtaText !== DEFAULT_BOOTH_SETTINGS.customTheme.idleCtaText ||
    theme.customLogoFile !== null ||
    !theme.showIdleShowcase

  return (
    <div className="max-w-[760px] space-y-6 pb-8">
      {/* Header */}
      <div className="flex items-center justify-between gap-4">
        <h1 className="font-display text-2xl font-semibold m-0 tracking-tight">
          Tampilan
        </h1>

        <button
          type="button"
          onClick={handleResetDefault}
          disabled={!isModified}
          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[8px] text-xs font-semibold border cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-opacity"
          style={{
            background: cardBg,
            borderColor: 'var(--swf-border)',
            color: 'var(--swf-ink)'
          }}
        >
          <RotateCcw size={13} />
          Reset Default
        </button>
      </div>

      {/* Live 16:9 Kiosk Mini Preview */}
      <div
        className="rounded-[12px] border overflow-hidden"
        style={{ background: cardBg, borderColor: 'var(--swf-border)' }}
      >
        <div
          className="flex items-center justify-between px-4 py-2.5 border-b text-xs"
          style={{ borderColor: 'var(--swf-border)' }}
        >
          <span className="font-semibold">Pratinjau</span>
          <span style={{ color: 'var(--swf-muted)' }}>{activeFont.label}</span>
        </div>

        <div
          className={`relative w-full aspect-[16/9] overflow-hidden select-none ${
            isDark ? 'swf-theme-dark' : ''
          }`}
          style={{
            ...previewVars,
            background:
              previewTheme.backgroundMode === 'color'
                ? previewTheme.backgroundColor
                : isDark
                  ? 'linear-gradient(145deg, #303133 0%, #181819 52%, #0c0c0d 100%)'
                  : 'linear-gradient(145deg, #efefec 0%, #d4d5d2 52%, #9b9c99 100%)',
            color: 'var(--swf-ink)'
          }}
        >
          {previewTheme.backgroundMode === 'image' &&
            previewTheme.backgroundUrl && (
              <img
                src={previewTheme.backgroundUrl}
                alt=""
                draggable={false}
                className="absolute inset-0 w-full h-full object-cover"
              />
            )}

          {previewTheme.backgroundMode === 'video' &&
            previewTheme.backgroundUrl && (
              <video
                key={previewTheme.backgroundUrl}
                src={previewTheme.backgroundUrl}
                autoPlay
                loop
                muted
                playsInline
                className="absolute inset-0 w-full h-full object-cover"
              />
            )}

          {(previewTheme.backgroundMode === 'image' ||
            previewTheme.backgroundMode === 'video') &&
            previewTheme.overlayOpacity > 0 && (
              <div
                className="absolute inset-0"
                style={{
                  background: `rgba(0, 0, 0, ${previewTheme.overlayOpacity})`
                }}
              />
            )}

          {/* Simulated Idle Stage */}
          <BrandingProvider
            value={{
              customLogoUrl: previewTheme.customLogoUrl,
              preferWhiteLogo
            }}
          >
            <div className="relative z-10 h-full grid grid-rows-[auto_1fr] px-6 py-4">
              <div className="flex justify-center scale-[0.72] origin-top">
                <SwfLogo brandName={settings.brandName} compact />
              </div>

              <div
                className={
                  previewTheme.showIdleShowcase
                    ? 'grid grid-cols-[1fr_auto_1fr] items-center gap-4'
                    : 'flex items-center justify-center'
                }
              >
                {previewTheme.showIdleShowcase && (
                  <div className="flex justify-end">
                    <div
                      className="w-[74px] aspect-[2/3] rounded-[3px] -rotate-3 opacity-85 border"
                      style={{
                        background: isDark
                          ? 'rgba(255,255,255,0.14)'
                          : 'rgba(255,255,255,0.72)',
                        borderColor: 'rgba(128,128,128,0.28)'
                      }}
                    />
                  </div>
                )}

                <div className="flex flex-col items-center text-center">
                  <div
                    className="font-bold leading-tight mb-3 tracking-[-0.03em]"
                    style={{
                      fontFamily: 'var(--font-display)',
                      fontSize: previewTheme.showIdleShowcase ? '28px' : '34px',
                      color: 'var(--swf-ink)'
                    }}
                  >
                    {headlineDraft.trim() || 'Yuk, foto!'}
                  </div>

                  <div
                    className="inline-flex items-center gap-2 px-5 h-10 rounded-[8px] text-xs font-semibold shadow-md"
                    style={{
                      background: 'var(--swf-coral)',
                      color: 'var(--swf-on-primary)',
                      fontFamily: 'var(--font-display)'
                    }}
                  >
                    <Camera size={13} strokeWidth={2.3} />
                    <span>{ctaDraft.trim() || 'Mulai Foto'}</span>
                  </div>
                </div>

                {previewTheme.showIdleShowcase && (
                  <div className="flex justify-start">
                    <div
                      className="w-[74px] aspect-[2/3] rounded-[3px] rotate-3 opacity-85 border"
                      style={{
                        background: isDark
                          ? 'rgba(255,255,255,0.14)'
                          : 'rgba(255,255,255,0.72)',
                        borderColor: 'rgba(128,128,128,0.28)'
                      }}
                    />
                  </div>
                )}
              </div>
            </div>
          </BrandingProvider>
        </div>
      </div>

      {/* Card 1: Latar Belakang */}
      <div
        className="rounded-[10px] border px-5"
        style={{ background: cardBg, borderColor: 'var(--swf-border)' }}
      >
        <div
          className="flex items-center justify-between gap-6 py-4 border-b"
          style={{ borderColor: 'var(--swf-border)' }}
        >
          <div className="text-sm font-semibold">Latar Belakang</div>

          <div
            className="inline-flex p-1 rounded-[9px] gap-1 shrink-0"
            style={{ background: 'var(--swf-surface-subtle)' }}
          >
            {(
              [
                { value: 'default', label: 'Bawaan' },
                { value: 'color', label: 'Warna' },
                { value: 'media', label: 'Foto / Video' }
              ] as const
            ).map((opt) => {
              const active = bgTabValue === opt.value
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => handleSelectBgTab(opt.value)}
                  className="h-8 px-3 rounded-[7px] text-xs font-semibold border-0 cursor-pointer transition-all"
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

        {/* Solid Color Picker */}
        {theme.backgroundMode === 'color' && (
          <div
            className="flex items-center justify-between gap-4 py-4 border-b"
            style={{ borderColor: 'var(--swf-border)' }}
          >
            <div className="text-sm font-semibold">Warna Latar</div>
            <div className="flex items-center gap-2">
              {SOLID_BG_SWATCHES.map((sw) => {
                const active =
                  theme.backgroundColor.toLowerCase() === sw.hex.toLowerCase()
                return (
                  <button
                    key={sw.hex}
                    type="button"
                    title={sw.label}
                    onClick={() => patchTheme({ backgroundColor: sw.hex })}
                    className="w-7 h-7 rounded-[7px] border cursor-pointer grid place-items-center"
                    style={{
                      background: sw.hex,
                      borderColor: active
                        ? 'var(--swf-coral)'
                        : 'var(--swf-border)',
                      boxShadow: active ? '0 0 0 2px var(--swf-coral)' : 'none'
                    }}
                  >
                    {active && (
                      <Check
                        size={13}
                        strokeWidth={3}
                        color={
                          sw.hex === '#FFFFFF' || sw.hex === '#F5F2EB'
                            ? '#141414'
                            : '#FFFFFF'
                        }
                      />
                    )}
                  </button>
                )
              })}
              <label
                className="inline-flex items-center gap-1.5 h-7 px-2 rounded-[7px] border text-[11px] font-mono cursor-pointer"
                style={{ borderColor: 'var(--swf-border)' }}
              >
                <input
                  type="color"
                  value={theme.backgroundColor}
                  onChange={(e) =>
                    patchTheme({ backgroundColor: e.target.value })
                  }
                  className="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer"
                />
                {theme.backgroundColor.toUpperCase()}
              </label>
            </div>
          </div>
        )}

        {/* Image / Video Loop Uploader */}
        {(theme.backgroundMode === 'image' ||
          theme.backgroundMode === 'video') && (
          <>
            <div
              className="flex items-center justify-between gap-4 py-4 border-b"
              style={{ borderColor: 'var(--swf-border)' }}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="w-9 h-9 rounded-[8px] border grid place-items-center shrink-0"
                  style={{
                    background: 'var(--swf-surface-subtle)',
                    borderColor: 'var(--swf-border)'
                  }}
                >
                  {theme.backgroundMode === 'video' ? (
                    <Film size={16} />
                  ) : (
                    <ImageIcon size={16} />
                  )}
                </div>
                <div className="text-sm font-medium truncate">
                  {theme.backgroundFile ?? 'Belum ada file'}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={uploadingBg}
                  onClick={handlePickBackground}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-xs font-semibold border cursor-pointer"
                  style={{
                    background: 'var(--swf-coral)',
                    color: 'var(--swf-on-primary)',
                    borderColor: 'transparent'
                  }}
                >
                  <Upload size={13} />
                  {uploadingBg ? 'Memuat...' : 'Ganti'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    patchTheme(
                      {
                        backgroundMode: 'default',
                        backgroundFile: null,
                        backgroundUrl: null
                      },
                      'Background kustom dihapus'
                    )
                  }
                  className="w-8 h-8 rounded-[8px] border grid place-items-center cursor-pointer bg-transparent"
                  style={{
                    borderColor: 'var(--swf-border)',
                    color: '#DC2626'
                  }}
                  title="Hapus background"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>

            {/* Overlay Dim Slider */}
            <div
              className="flex items-center justify-between gap-6 py-4 border-b"
              style={{ borderColor: 'var(--swf-border)' }}
            >
              <div className="text-sm font-semibold">Gelapkan Latar</div>
              <div className="flex items-center gap-3 shrink-0">
                <input
                  type="range"
                  min={0}
                  max={75}
                  step={5}
                  value={Math.round(theme.overlayOpacity * 100)}
                  onChange={(e) =>
                    patchTheme({
                      overlayOpacity: Number(e.target.value) / 100
                    })
                  }
                  className="w-36 accent-[var(--swf-coral)] cursor-pointer"
                />
                <span className="text-xs font-mono font-semibold w-9 text-right">
                  {Math.round(theme.overlayOpacity * 100)}%
                </span>
              </div>
            </div>
          </>
        )}

        {/* Background Scope */}
        {theme.backgroundMode !== 'default' && (
          <div
            className="flex items-center justify-between gap-6 py-4 border-b"
            style={{ borderColor: 'var(--swf-border)' }}
          >
            <div className="text-sm font-semibold">Cakupan</div>
            <div
              className="inline-flex p-1 rounded-[9px] gap-1 shrink-0"
              style={{ background: 'var(--swf-surface-subtle)' }}
            >
              {(
                [
                  { value: 'idle-only', label: 'Layar Depan' },
                  { value: 'all-screens', label: 'Semua Layar' }
                ] as const
              ).map((opt) => {
                const active = theme.backgroundScope === opt.value
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => patchTheme({ backgroundScope: opt.value })}
                    className="h-8 px-3 rounded-[7px] text-xs font-semibold border-0 cursor-pointer"
                    style={{
                      background: active ? 'var(--swf-coral)' : 'transparent',
                      color: active
                        ? 'var(--swf-on-primary)'
                        : 'var(--swf-muted)'
                    }}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {/* Idle Photostrip Showcase Toggle */}
        <div className="flex items-center justify-between gap-6 py-4">
          <div className="text-sm font-semibold">Photostrip Layar Depan</div>
          <div
            className="inline-flex p-1 rounded-[9px] gap-1 shrink-0"
            style={{ background: 'var(--swf-surface-subtle)' }}
          >
            {(
              [
                { value: true, label: 'Tampil' },
                { value: false, label: 'Sembunyikan' }
              ] as const
            ).map((opt) => {
              const active = theme.showIdleShowcase === opt.value
              return (
                <button
                  key={String(opt.value)}
                  type="button"
                  onClick={() => patchTheme({ showIdleShowcase: opt.value })}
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

      {/* Card 2: Warna & Tipografi */}
      <div
        className="rounded-[10px] border px-5"
        style={{ background: cardBg, borderColor: 'var(--swf-border)' }}
      >
        {/* Primary Button / Accent Color */}
        <div
          className="flex items-center justify-between gap-4 py-4 border-b"
          style={{ borderColor: 'var(--swf-border)' }}
        >
          <div className="text-sm font-semibold">Warna Tombol</div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => patchTheme({ accentColor: null })}
              className="h-7 px-2.5 rounded-[7px] text-xs font-semibold border cursor-pointer"
              style={{
                background:
                  theme.accentColor === null
                    ? 'var(--swf-coral)'
                    : 'transparent',
                color:
                  theme.accentColor === null
                    ? 'var(--swf-on-primary)'
                    : 'var(--swf-muted)',
                borderColor: 'var(--swf-border)'
              }}
            >
              Auto
            </button>
            {ACCENT_SWATCHES.map((sw) => {
              const active =
                theme.accentColor?.toLowerCase() === sw.hex.toLowerCase()
              return (
                <button
                  key={sw.hex}
                  type="button"
                  title={sw.label}
                  onClick={() => patchTheme({ accentColor: sw.hex })}
                  className="w-7 h-7 rounded-[7px] border cursor-pointer grid place-items-center"
                  style={{
                    background: sw.hex,
                    borderColor: active
                      ? 'var(--swf-ink)'
                      : 'var(--swf-border)',
                    boxShadow: active ? '0 0 0 2px var(--swf-ink)' : 'none'
                  }}
                >
                  {active && (
                    <Check
                      size={13}
                      strokeWidth={3}
                      color={sw.hex === '#FFFFFF' ? '#141414' : '#FFFFFF'}
                    />
                  )}
                </button>
              )
            })}
            <label
              className="inline-flex items-center justify-center w-7 h-7 rounded-[7px] border cursor-pointer"
              style={{ borderColor: 'var(--swf-border)' }}
              title="Warna bebas"
            >
              <input
                type="color"
                value={theme.accentColor ?? '#141414'}
                onChange={(e) => patchTheme({ accentColor: e.target.value })}
                className="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer"
              />
            </label>
          </div>
        </div>

        {/* Text Color */}
        <div
          className="flex items-center justify-between gap-4 py-4 border-b"
          style={{ borderColor: 'var(--swf-border)' }}
        >
          <div className="text-sm font-semibold">Warna Teks</div>

          <div className="flex items-center gap-1.5 shrink-0">
            {(
              [
                { value: null, label: 'Auto' },
                { value: '#FFFFFF', label: 'Putih' },
                { value: '#141414', label: 'Hitam' }
              ] as const
            ).map((opt) => {
              const active =
                (theme.textColor?.toUpperCase() ?? null) === opt.value
              return (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => patchTheme({ textColor: opt.value })}
                  className="h-7 px-2.5 rounded-[7px] text-xs font-semibold border cursor-pointer"
                  style={{
                    background: active ? 'var(--swf-coral)' : 'transparent',
                    color: active
                      ? 'var(--swf-on-primary)'
                      : 'var(--swf-muted)',
                    borderColor: 'var(--swf-border)'
                  }}
                >
                  {opt.label}
                </button>
              )
            })}
            <label
              className="inline-flex items-center justify-center w-7 h-7 rounded-[7px] border cursor-pointer"
              style={{ borderColor: 'var(--swf-border)' }}
              title="Warna teks bebas"
            >
              <input
                type="color"
                value={theme.textColor ?? (isDark ? '#F4F4F1' : '#121212')}
                onChange={(e) => patchTheme({ textColor: e.target.value })}
                className="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer"
              />
            </label>
          </div>
        </div>

        {/* Font Presets */}
        <div className="py-4">
          <div className="text-sm font-semibold mb-3">Font</div>

          <div className="grid grid-cols-2 gap-2.5">
            {FONT_PRESETS.map((preset) => {
              const active = theme.fontPreset === preset.id
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() =>
                    patchTheme({ fontPreset: preset.id as FontPresetId })
                  }
                  className="flex items-center justify-between px-3.5 py-3 rounded-[9px] border-2 cursor-pointer transition-all"
                  style={{
                    background: active
                      ? 'var(--swf-surface-subtle)'
                      : 'transparent',
                    borderColor: active
                      ? 'var(--swf-coral)'
                      : 'var(--swf-border)',
                    color: 'var(--swf-ink)'
                  }}
                >
                  <span
                    className="text-sm font-bold leading-none"
                    style={{ fontFamily: preset.displayFamily }}
                  >
                    {preset.label}
                  </span>
                  {active && (
                    <span
                      className="w-4 h-4 rounded-[5px] grid place-items-center shrink-0"
                      style={{
                        background: 'var(--swf-coral)',
                        color: 'var(--swf-on-primary)'
                      }}
                    >
                      <Check size={10} strokeWidth={3} />
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </div>
      </div>

      {/* Card 3: Teks & Logo */}
      <div
        className="rounded-[10px] border px-5"
        style={{ background: cardBg, borderColor: 'var(--swf-border)' }}
      >
        <div
          className="grid grid-cols-2 gap-4 py-4 border-b"
          style={{ borderColor: 'var(--swf-border)' }}
        >
          <div>
            <label className="block text-xs font-semibold mb-1.5">
              Judul Layar Depan
            </label>
            <input
              type="text"
              value={headlineDraft}
              maxLength={48}
              placeholder="Yuk, foto!"
              onChange={(e) => {
                setHeadlineDraft(e.target.value)
                scheduleTextSave(e.target.value, ctaDraft)
              }}
              onBlur={() => {
                if (headlineDraft !== theme.idleHeadline) {
                  patchTheme({ idleHeadline: headlineDraft })
                }
              }}
              className="w-full h-9 px-3 rounded-[8px] border text-sm outline-none"
              style={{
                background: 'var(--swf-surface-subtle)',
                borderColor: 'var(--swf-border)',
                color: 'var(--swf-ink)'
              }}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1.5">
              Teks Tombol
            </label>
            <input
              type="text"
              value={ctaDraft}
              maxLength={28}
              placeholder="Mulai Foto"
              onChange={(e) => {
                setCtaDraft(e.target.value)
                scheduleTextSave(headlineDraft, e.target.value)
              }}
              onBlur={() => {
                if (ctaDraft !== theme.idleCtaText) {
                  patchTheme({ idleCtaText: ctaDraft })
                }
              }}
              className="w-full h-9 px-3 rounded-[8px] border text-sm outline-none"
              style={{
                background: 'var(--swf-surface-subtle)',
                borderColor: 'var(--swf-border)',
                color: 'var(--swf-ink)'
              }}
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-12 h-10 rounded-[8px] border grid place-items-center overflow-hidden shrink-0 px-1.5"
              style={{
                background: 'var(--swf-surface-subtle)',
                borderColor: 'var(--swf-border)'
              }}
            >
              {theme.customLogoUrl ? (
                <img
                  src={theme.customLogoUrl}
                  alt="Logo kustom"
                  className="max-h-7 max-w-full object-contain"
                />
              ) : (
                <SwfLogo
                  brandName={settings.brandName}
                  compact
                  markOnly
                  ignoreCustomLogo
                />
              )}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold">Logo</div>
              {theme.customLogoFile && (
                <div
                  className="text-xs mt-0.5 truncate"
                  style={{ color: 'var(--swf-muted)' }}
                >
                  {theme.customLogoFile}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={uploadingLogo}
              onClick={handlePickLogo}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-xs font-semibold border cursor-pointer"
              style={{
                background: 'var(--swf-coral)',
                color: 'var(--swf-on-primary)',
                borderColor: 'transparent'
              }}
            >
              <Upload size={13} />
              {uploadingLogo
                ? 'Memuat...'
                : theme.customLogoUrl
                  ? 'Ganti'
                  : 'Upload'}
            </button>

            {theme.customLogoUrl && (
              <button
                type="button"
                onClick={() =>
                  patchTheme(
                    { customLogoFile: null, customLogoUrl: null },
                    'Logo dikembalikan ke bawaan'
                  )
                }
                className="w-8 h-8 rounded-[8px] border grid place-items-center cursor-pointer bg-transparent"
                style={{
                  borderColor: 'var(--swf-border)',
                  color: '#DC2626'
                }}
                title="Hapus logo"
              >
                <Trash2 size={14} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

import { useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import type {
  BoothSettings,
  GuestInfoConfig,
  GuestInfoData
} from '../../../shared/types'
import { SwfLogo } from '../components/SwfLogo'
import { hasCustomBackgroundMedia } from '../utils/customTheme'

interface GuestInfoScreenProps {
  settings: BoothSettings
  config: GuestInfoConfig
  initialData?: GuestInfoData | null
  onBack: () => void
  onContinue: (data: GuestInfoData) => void
}

function normalizePhoneDigits(raw: string): string {
  return raw.replace(/[^\d]/g, '')
}

function extractFirstName(raw: string): string {
  const first = raw.trim().split(/\s+/)[0] || ''
  if (!first) return ''
  return first.charAt(0).toUpperCase() + first.slice(1)
}

export function GuestInfoScreen({
  settings,
  config,
  initialData,
  onBack,
  onContinue
}: GuestInfoScreenProps) {
  const [name, setName] = useState(initialData?.name ?? '')
  const [email, setEmail] = useState(initialData?.email ?? '')
  const [whatsapp, setWhatsapp] = useState(initialData?.whatsapp ?? '')
  const [focusedField, setFocusedField] = useState<
    'name' | 'email' | 'whatsapp' | null
  >(null)
  const [error, setError] = useState('')

  const isDark = settings.themePreset === 'dark'
  const usesCustomBg =
    hasCustomBackgroundMedia(settings.customTheme) &&
    settings.customTheme.backgroundScope === 'all-screens'

  const showName = config.nameField !== 'hidden'
  const showEmail = config.emailField !== 'hidden'
  const showWhatsapp = config.whatsappField !== 'hidden'
  const anyRequired =
    config.nameField === 'required' ||
    config.emailField === 'required' ||
    config.whatsappField === 'required'

  const firstName = showName ? extractFirstName(name) : ''
  const headline = firstName
    ? `Hai, ${firstName}!`
    : showName
      ? 'Hai! Siapa namamu?'
      : 'Kenalan dulu yuk!'

  const showTwoColContact = showEmail && showWhatsapp

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const cleanName = showName ? name.trim() : ''
    const cleanEmail = showEmail ? email.trim() : ''
    const cleanWa = showWhatsapp ? whatsapp.trim() : ''

    if (config.nameField === 'required' && !cleanName) {
      setError('Tulis namamu dulu ya')
      return
    }
    if (config.whatsappField === 'required' && !cleanWa) {
      setError('Tulis nomor WhatsApp kamu dulu ya')
      return
    }
    if (config.emailField === 'required' && !cleanEmail) {
      setError('Tulis alamat email kamu dulu ya')
      return
    }

    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Format email belum pas nih, coba cek lagi')
      return
    }

    if (cleanWa) {
      const digits = normalizePhoneDigits(cleanWa)
      if (digits.length < 9 || digits.length > 15) {
        setError('Nomor WhatsApp minimal 9 digit ya')
        return
      }
    }

    setError('')
    onContinue({
      name: cleanName,
      email: cleanEmail,
      whatsapp: cleanWa
    })
  }

  const underlineStyle = (field: 'name' | 'email' | 'whatsapp') => ({
    background: 'transparent',
    borderColor:
      focusedField === field ? 'var(--swf-ink)' : 'var(--swf-border)',
    color: 'var(--swf-ink)'
  })

  return (
    <main className="kiosk-shell animate-screen-enter grid grid-rows-[auto_1fr] px-10 py-7">
      {/* Header */}
      <header className="grid grid-cols-[1fr_auto_1fr] items-center">
        <div>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 h-11 px-4 rounded-[10px] border text-sm font-semibold cursor-pointer transition-colors"
            style={{
              background: 'var(--swf-card)',
              borderColor: 'var(--swf-border)',
              color: 'var(--swf-ink)'
            }}
          >
            <ArrowLeft size={17} />
            Kembali
          </button>
        </div>

        <SwfLogo brandName={settings.brandName} compact />
        <div />
      </header>

      {/* Open Editorial Greeting Form */}
      <section className="grid place-items-center py-6">
        <form
          onSubmit={handleSubmit}
          className="w-full max-w-[680px] space-y-10"
          style={
            usesCustomBg
              ? {
                  background: isDark
                    ? 'rgba(18, 18, 20, 0.72)'
                    : 'rgba(255, 255, 255, 0.82)',
                  backdropFilter: 'blur(14px)',
                  borderRadius: '20px',
                  padding: '44px 48px',
                  border: '1px solid var(--swf-border)'
                }
              : { padding: '8px 16px' }
          }
        >
          {/* Dynamic Greeting Headline */}
          <div className="space-y-2">
            <h1 className="font-display text-4xl md:text-5xl font-semibold m-0 tracking-tight leading-tight">
              {headline}
            </h1>
          </div>

          {/* Wide Underline Editorial Inputs */}
          <div className="space-y-8">
            {showName && (
              <label className="block space-y-2">
                <span
                  className="text-xs font-semibold uppercase tracking-[0.12em] block"
                  style={{ color: 'var(--swf-muted)' }}
                >
                  Nama panggilan
                  {config.nameField === 'optional' && (
                    <span className="font-normal normal-case tracking-normal opacity-70 ml-1.5">
                      (opsional)
                    </span>
                  )}
                </span>
                <input
                  type="text"
                  autoFocus
                  value={name}
                  onFocus={() => setFocusedField('name')}
                  onBlur={() => setFocusedField(null)}
                  onChange={(e) => {
                    setName(e.target.value)
                    if (error) setError('')
                  }}
                  placeholder="Tulis namamu di sini..."
                  className="w-full h-14 px-0 border-0 border-b-2 text-2xl font-medium outline-none transition-colors"
                  style={underlineStyle('name')}
                />
              </label>
            )}

            {(showWhatsapp || showEmail) && (
              <div
                className={
                  showTwoColContact
                    ? 'grid grid-cols-1 md:grid-cols-2 gap-8'
                    : 'space-y-8'
                }
              >
                {showWhatsapp && (
                  <label className="block space-y-2">
                    <span
                      className="text-xs font-semibold uppercase tracking-[0.12em] block"
                      style={{ color: 'var(--swf-muted)' }}
                    >
                      Nomor WhatsApp
                      {config.whatsappField === 'optional' && (
                        <span className="font-normal normal-case tracking-normal opacity-70 ml-1.5">
                          (opsional)
                        </span>
                      )}
                    </span>
                    <input
                      type="tel"
                      inputMode="tel"
                      autoFocus={!showName}
                      value={whatsapp}
                      onFocus={() => setFocusedField('whatsapp')}
                      onBlur={() => setFocusedField(null)}
                      onChange={(e) => {
                        setWhatsapp(e.target.value)
                        if (error) setError('')
                      }}
                      placeholder="0812 3456 7890"
                      className="w-full h-13 px-0 border-0 border-b-2 text-xl font-medium outline-none transition-colors"
                      style={underlineStyle('whatsapp')}
                    />
                  </label>
                )}

                {showEmail && (
                  <label className="block space-y-2">
                    <span
                      className="text-xs font-semibold uppercase tracking-[0.12em] block"
                      style={{ color: 'var(--swf-muted)' }}
                    >
                      Email
                      {config.emailField === 'optional' && (
                        <span className="font-normal normal-case tracking-normal opacity-70 ml-1.5">
                          (opsional)
                        </span>
                      )}
                    </span>
                    <input
                      type="email"
                      autoFocus={!showName && !showWhatsapp}
                      value={email}
                      onFocus={() => setFocusedField('email')}
                      onBlur={() => setFocusedField(null)}
                      onChange={(e) => {
                        setEmail(e.target.value)
                        if (error) setError('')
                      }}
                      placeholder="kamu@email.com"
                      className="w-full h-13 px-0 border-0 border-b-2 text-xl font-medium outline-none transition-colors"
                      style={underlineStyle('email')}
                    />
                  </label>
                )}
              </div>
            )}
          </div>

          {error && (
            <div
              className="text-sm font-medium"
              style={{ color: '#EF4444' }}
            >
              {error}
            </div>
          )}

          {/* Action Row */}
          <div className="pt-2 flex items-center gap-3">
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-2.5 h-13 px-8 rounded-[10px] border-0 text-base font-semibold cursor-pointer transition-transform active:scale-[0.98]"
              style={{
                background: 'var(--swf-coral)',
                color: 'var(--swf-on-primary)'
              }}
            >
              Ayo Foto!
              <ArrowRight size={18} />
            </button>

            {!anyRequired && (
              <button
                type="button"
                onClick={() =>
                  onContinue({ name: '', email: '', whatsapp: '' })
                }
                className="h-13 px-6 rounded-[10px] border text-sm font-semibold cursor-pointer"
                style={{
                  background: 'transparent',
                  borderColor: 'var(--swf-border)',
                  color: 'var(--swf-muted)'
                }}
              >
                Lewati
              </button>
            )}
          </div>
        </form>
      </section>
    </main>
  )
}

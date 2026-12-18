import { useState } from 'react'
import { Delete, Lock, X } from 'lucide-react'

interface PinModalProps {
  onClose: () => void
  onVerified: () => void
}

export function PinModal({ onClose, onVerified }: PinModalProps) {
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(false)

  function appendDigit(digit: string) {
    if (pin.length >= 6 || checking) return
    setPin((prev) => prev + digit)
    setError('')
  }

  function removeDigit() {
    if (checking) return
    setPin((prev) => prev.slice(0, -1))
    setError('')
  }

  async function handleSubmit() {
    if (pin.length < 4 || checking) return
    setChecking(true)
    try {
      const ok = await window.swfApi.verifyOperatorPin(pin)
      if (ok) {
        onVerified()
      } else {
        setPin('')
        setError('PIN salah')
      }
    } finally {
      setChecking(false)
    }
  }

  return (
    <div
      className="animate-backdrop-in fixed inset-0 z-50 grid place-items-center p-6"
      style={{
        background: 'rgba(17, 17, 17, 0.45)',
        backdropFilter: 'blur(12px)'
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label="PIN Operator"
        className="animate-modal-in relative w-full max-w-[380px] rounded-[16px] p-7 flex flex-col items-center shadow-2xl border"
        style={{
          background: 'var(--swf-bg)',
          borderColor: 'var(--swf-border)',
          color: 'var(--swf-ink)'
        }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup"
          className="absolute top-4 right-4 w-9 h-9 rounded-[8px] grid place-items-center border-0 cursor-pointer"
          style={{
            background: 'var(--swf-surface-subtle)',
            color: 'var(--swf-muted)'
          }}
        >
          <X size={20} />
        </button>

        <div
          className="w-12 h-12 rounded-[10px] grid place-items-center mb-3"
          style={{
            background: 'var(--swf-purple-soft)',
            color: 'var(--swf-purple)'
          }}
        >
          <Lock size={22} />
        </div>

        <h2 className="font-display text-2xl font-semibold m-0">
          Masukkan PIN
        </h2>

        <div className="flex items-center gap-3 my-5">
          {[0, 1, 2, 3, 4, 5].map((i) => {
            const filled = i < pin.length
            const hiddenExtra = i >= 4 && pin.length <= 4
            if (hiddenExtra) return null
            return (
              <span
                key={i}
                className="w-4 h-4 rounded-full transition-all"
                style={{
                  background: filled
                    ? 'var(--swf-coral)'
                    : 'var(--swf-surface-subtle)',
                  border: filled ? 'none' : '1.5px solid var(--swf-border)',
                  transform: filled ? 'scale(1.12)' : 'scale(1)'
                }}
              />
            )
          })}
        </div>

        <p
          className="text-xs font-medium min-h-[18px] m-0 mb-3"
          style={{ color: error ? 'var(--swf-coral)' : 'transparent' }}
        >
          {error || '.'}
        </p>

        <div className="grid grid-cols-3 gap-2.5 w-full mb-4">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => appendDigit(digit)}
              className="h-14 rounded-[10px] font-display text-xl font-semibold border cursor-pointer transition-transform active:scale-95"
              style={{
                background: 'var(--swf-surface)',
                borderColor: 'var(--swf-border)',
                color: 'var(--swf-ink)'
              }}
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setPin('')
              setError('')
            }}
            className="h-14 rounded-[10px] text-xs font-semibold border-0 cursor-pointer"
            style={{
              background: 'var(--swf-surface-subtle)',
              color: 'var(--swf-muted)'
            }}
          >
            Reset
          </button>
          <button
            type="button"
            onClick={() => appendDigit('0')}
            className="h-14 rounded-[10px] font-display text-xl font-semibold border cursor-pointer transition-transform active:scale-95"
            style={{
              background: 'var(--swf-surface)',
              borderColor: 'var(--swf-border)',
              color: 'var(--swf-ink)'
            }}
          >
            0
          </button>
          <button
            type="button"
            onClick={removeDigit}
            aria-label="Hapus digit"
            className="h-14 rounded-[10px] grid place-items-center border-0 cursor-pointer transition-transform active:scale-95"
            style={{
              background: 'var(--swf-surface-subtle)',
              color: 'var(--swf-ink)'
            }}
          >
            <Delete size={20} />
          </button>
        </div>

        <button
          type="button"
          disabled={pin.length < 4 || checking}
          onClick={handleSubmit}
          className="swf-btn-primary w-full text-lg border-0"
        >
          {checking ? 'Memverifikasi...' : 'Masuk'}
        </button>
      </section>
    </div>
  )
}

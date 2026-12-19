import { useState, type CSSProperties } from 'react'
import { ArrowLeft, ArrowRight, Check, Ticket, X } from 'lucide-react'
import type {
  BoothSettings,
  PaymentReceiptInfo,
  VoucherValidationResult
} from '../../../shared/types'
import { QrisImage } from '../components/QrisImage'
import { SwfLogo } from '../components/SwfLogo'

interface PaymentScreenProps {
  settings: BoothSettings
  initialCopies: number
  overrideBasePrice?: number | null
  selectedFrameName?: string | null
  onBack: () => void
  onApproved: (copies: number, receipt: PaymentReceiptInfo) => void
}

export function PaymentScreen({
  settings,
  initialCopies,
  overrideBasePrice,
  selectedFrameName,
  onBack,
  onApproved
}: PaymentScreenProps) {
  const [copies, setCopies] = useState(
    Math.min(4, Math.max(1, initialCopies || 1))
  )
  const [paymentState, setPaymentState] = useState<
    'waiting' | 'checking' | 'paid'
  >('waiting')

  const [appliedVoucher, setAppliedVoucher] =
    useState<VoucherValidationResult | null>(null)
  const [voucherNotice, setVoucherNotice] = useState('')

  const [showVoucherModal, setShowVoucherModal] = useState(false)
  const [voucherCode, setVoucherCode] = useState('')
  const [voucherError, setVoucherError] = useState('')
  const [voucherChecking, setVoucherChecking] = useState(false)

  const effectiveBasePrice =
    typeof overrideBasePrice === 'number' && overrideBasePrice > 0
      ? overrideBasePrice
      : settings.baseSessionPrice

  const subtotal =
    effectiveBasePrice + Math.max(0, copies - 1) * settings.extraCopyPrice
  const discountAmount = appliedVoucher?.discountAmount ?? 0
  const finalTotal = Math.max(0, subtotal - discountAmount)

  async function handleSelectCopies(count: number) {
    setCopies(count)
    setPaymentState('waiting')
    setVoucherNotice('')

    if (appliedVoucher?.valid) {
      const nextSubtotal =
        effectiveBasePrice +
        Math.max(0, count - 1) * settings.extraCopyPrice
      const recheck = await window.swfApi.validateVoucher({
        code: appliedVoucher.code,
        copies: count,
        subtotal: nextSubtotal
      })
      if (recheck.valid) {
        setAppliedVoucher(recheck)
      } else {
        setAppliedVoucher(null)
        setVoucherNotice(recheck.message)
      }
    }
  }

  async function confirmPayment() {
    if (paymentState !== 'waiting') return
    setPaymentState('checking')
    if (appliedVoucher?.valid) {
      await window.swfApi.redeemVoucher(appliedVoucher.code).catch(() => {})
    }
    const receipt: PaymentReceiptInfo = {
      paidVia:
        appliedVoucher?.valid && finalTotal === 0 ? 'voucher' : 'qris',
      baseCopies: copies,
      unitPrice: effectiveBasePrice,
      subtotal,
      voucherCode: appliedVoucher?.valid ? appliedVoucher.code : null,
      discountAmount,
      finalAmount: finalTotal
    }
    window.setTimeout(() => {
      setPaymentState('paid')
      window.setTimeout(() => {
        onApproved(copies, receipt)
      }, 850)
    }, 550)
  }

  async function handleValidateVoucher(e: React.FormEvent) {
    e.preventDefault()
    if (!voucherCode.trim() || voucherChecking) return
    setVoucherChecking(true)
    setVoucherError('')
    setVoucherNotice('')
    try {
      const res = await window.swfApi.validateVoucher({
        code: voucherCode,
        copies,
        subtotal
      })
      if (!res.valid) {
        setVoucherError(res.message)
        return
      }

      setShowVoucherModal(false)

      if (res.isFullyFree) {
        // 100% free voucher: redeem immediately and proceed to Frame Selection
        await window.swfApi.redeemVoucher(res.code).catch(() => {})
        setAppliedVoucher(res)
        setPaymentState('paid')
        const receipt: PaymentReceiptInfo = {
          paidVia: 'voucher',
          baseCopies: copies,
          unitPrice: effectiveBasePrice,
          subtotal,
          voucherCode: res.code,
          discountAmount: res.discountAmount ?? subtotal,
          finalAmount: 0
        }
        window.setTimeout(() => {
          onApproved(copies, receipt)
        }, 700)
      } else {
        // Partial discount (% or Rp): update price on QRIS card
        setAppliedVoucher(res)
      }
    } finally {
      setVoucherChecking(false)
    }
  }

  return (
    <>
      <main className="kiosk-shell animate-screen-enter grid grid-cols-[1.2fr_0.9fr] grid-rows-[auto_1fr] gap-8 px-11 py-8">
        {/* Header */}
        <header className="col-span-2 grid grid-cols-3 items-center">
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

        {/* Left: Copy Count & Price Selector + Voucher CTA */}
        <section className="flex flex-col justify-center">
          <div className="mb-8">
            <h1
              className="font-display font-semibold m-0 leading-[1.02] tracking-[-0.03em]"
              style={{ fontSize: 'clamp(34px, 3.8vw, 52px)' }}
            >
              Pilih jumlah cetak
            </h1>
            {selectedFrameName && (
              <p
                className="text-sm font-medium m-0 mt-2"
                style={{ color: 'var(--swf-muted)' }}
              >
                {selectedFrameName}
              </p>
            )}
          </div>

          <div
            className="grid grid-cols-2 gap-4 mb-7"
            role="radiogroup"
            aria-label="Pilih jumlah cetak"
          >
            {[1, 2, 3, 4].map((count) => {
              const selected = copies === count
              const itemPrice =
                effectiveBasePrice +
                Math.max(0, count - 1) * settings.extraCopyPrice
              return (
                <button
                  key={count}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => handleSelectCopies(count)}
                  className="animate-stagger-in flex items-center justify-between px-6 py-5 min-h-[92px] rounded-[12px] border-2 text-left cursor-pointer transition-all"
                  style={
                    {
                      '--delay': `${count * 50}ms`,
                      background: selected
                        ? 'var(--swf-coral-soft)'
                        : 'var(--swf-surface)',
                      borderColor: selected
                        ? 'var(--swf-coral)'
                        : 'var(--swf-border)',
                      color: 'var(--swf-ink)'
                    } as CSSProperties
                  }
                >
                  <div>
                    <strong className="font-display text-2xl block">
                      {count} Lembar
                    </strong>
                    <span
                      className="text-sm font-medium"
                      style={{ color: 'var(--swf-muted)' }}
                    >
                      Rp{itemPrice.toLocaleString('id-ID')}
                    </span>
                  </div>
                  <span
                    className="w-7 h-7 rounded-[7px] grid place-items-center font-bold"
                    style={{
                      background: selected
                        ? 'var(--swf-coral)'
                        : 'var(--swf-surface-subtle)',
                      color: selected ? 'var(--swf-on-primary)' : 'transparent'
                    }}
                  >
                    <Check size={16} strokeWidth={3} />
                  </span>
                </button>
              )
            })}
          </div>

          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => {
                setVoucherCode('')
                setVoucherError('')
                setShowVoucherModal(true)
              }}
              className="swf-btn-secondary inline-flex items-center justify-center gap-3 px-7 self-start text-base"
            >
              <Ticket size={20} style={{ color: 'var(--swf-purple)' }} />
              {appliedVoucher ? 'Ganti Voucher' : 'Punya Voucher?'}
            </button>

            {voucherNotice && (
              <span
                className="text-xs font-medium"
                style={{ color: '#DC2626' }}
              >
                {voucherNotice}
              </span>
            )}
          </div>
        </section>

        {/* Right: Official Static QRIS Card */}
        <aside
          className="swf-card animate-stagger-in p-7 flex flex-col items-center justify-between gap-4 text-center h-full min-h-0"
          style={{ '--delay': '140ms' } as CSSProperties}
        >
          {paymentState === 'paid' ? (
            <div className="my-auto flex flex-col items-center gap-3">
              <span
                className="animate-check-pop w-20 h-20 rounded-full grid place-items-center text-white shadow-lg"
                style={{ background: 'var(--swf-success)' }}
              >
                <Check size={40} strokeWidth={3} />
              </span>
              <h2 className="font-display text-3xl font-semibold m-0 mt-2">
                {appliedVoucher?.isFullyFree
                  ? 'Voucher diterapkan'
                  : 'Pembayaran berhasil'}
              </h2>
            </div>
          ) : (
            <>
              <div className="w-full shrink-0">
                <div className="w-full flex items-baseline justify-between gap-3">
                  <span
                    className="text-sm font-medium"
                    style={{ color: 'var(--swf-muted)' }}
                  >
                    Total bayar
                  </span>
                  <div className="flex items-baseline gap-2.5">
                    {discountAmount > 0 && (
                      <span
                        className="text-base line-through font-medium"
                        style={{ color: 'var(--swf-muted)' }}
                      >
                        Rp{subtotal.toLocaleString('id-ID')}
                      </span>
                    )}
                    <strong className="font-display text-3xl">
                      Rp{finalTotal.toLocaleString('id-ID')}
                    </strong>
                  </div>
                </div>

                {appliedVoucher && discountAmount > 0 && (
                  <div
                    className="mt-2 flex items-center justify-between px-3 py-1.5 rounded-[8px] text-xs"
                    style={{
                      background: 'var(--swf-surface-subtle)',
                      color: 'var(--swf-ink)'
                    }}
                  >
                    <span className="font-medium">
                      Voucher <strong className="font-mono">{appliedVoucher.code}</strong>{' '}
                      (-Rp{discountAmount.toLocaleString('id-ID')})
                    </span>
                    <button
                      type="button"
                      onClick={() => setAppliedVoucher(null)}
                      aria-label="Hapus voucher"
                      className="w-5 h-5 rounded grid place-items-center border-0 bg-transparent cursor-pointer"
                      style={{ color: 'var(--swf-muted)' }}
                    >
                      <X size={13} />
                    </button>
                  </div>
                )}
              </div>

              <div className="flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden">
                <div
                  className="p-3 bg-white rounded-[10px] border shadow-sm flex items-center justify-center"
                  style={{
                    height: 'min(100%, 42vh)',
                    aspectRatio: '1 / 1',
                    borderColor: 'rgba(18, 18, 18, 0.08)'
                  }}
                >
                  <QrisImage
                    src={settings.customQrisUrl}
                    crop={settings.customQrisCrop}
                    alt="QRIS Pembayaran Snap With Friends"
                    className="w-full h-full rounded-[6px]"
                  />
                </div>
              </div>

              <button
                type="button"
                disabled={paymentState === 'checking'}
                onClick={confirmPayment}
                className="swf-btn-primary w-full shrink-0 inline-flex items-center justify-center gap-2.5 text-lg border-0"
              >
                <span>
                  {paymentState === 'checking' ? 'Mengecek...' : 'Sudah Bayar'}
                </span>
                {paymentState !== 'checking' && <ArrowRight size={20} />}
              </button>
            </>
          )}
        </aside>
      </main>

      {/* Fullscreen Popup Voucher Modal */}
      {showVoucherModal && (
        <div
          className="animate-backdrop-in fixed inset-0 z-50 grid place-items-center p-6"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowVoucherModal(false)
          }}
          style={{
            background: 'rgba(17, 17, 17, 0.5)',
            backdropFilter: 'blur(12px)'
          }}
        >
          <form
            onSubmit={handleValidateVoucher}
            className="animate-modal-in relative w-full max-w-[440px] rounded-[16px] p-7 border shadow-2xl"
            style={{
              background: '#F4F4F1',
              borderColor: 'var(--swf-border)',
              color: '#121212'
            }}
          >
            <button
              type="button"
              onClick={() => setShowVoucherModal(false)}
              aria-label="Tutup"
              className="absolute top-4 right-4 w-9 h-9 rounded-[8px] grid place-items-center border-0 cursor-pointer"
              style={{
                background: 'rgba(18, 18, 18, 0.08)',
                color: '#525351'
              }}
            >
              <X size={19} />
            </button>

            <h2 className="font-display text-2xl font-semibold m-0 mb-5">
              Masukkan kode voucher
            </h2>

            <input
              type="text"
              autoFocus
              value={voucherCode}
              onChange={(e) => {
                setVoucherCode(e.target.value.toUpperCase())
                setVoucherError('')
              }}
              placeholder="Kode voucher"
              className="w-full h-16 px-5 rounded-[12px] text-xl font-display font-semibold tracking-widest uppercase border-2 outline-none"
              style={{
                background: '#FFFFFF',
                borderColor: voucherError
                  ? '#DC2626'
                  : 'rgba(18, 18, 18, 0.16)',
                color: '#121212'
              }}
            />

            <p
              className="text-xs font-medium min-h-[20px] m-0 mt-2 mb-4"
              style={{ color: voucherError ? '#DC2626' : 'transparent' }}
            >
              {voucherError || '.'}
            </p>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setShowVoucherModal(false)}
                className="swf-btn-secondary flex-1 text-base"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={!voucherCode.trim() || voucherChecking}
                className="swf-btn-primary flex-1 text-base border-0"
              >
                {voucherChecking ? 'Mengecek...' : 'Pakai'}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  )
}

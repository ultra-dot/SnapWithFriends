import type {
  BoothSettings,
  VoucherValidationRequest,
  VoucherValidationResult
} from '../shared/types'
import { loadSettings, saveSettings } from './settingsStore'

function getLocalTodayIsoDate(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export async function validateVoucherRequest(
  req: VoucherValidationRequest
): Promise<VoucherValidationResult> {
  const code = req.code.trim().toUpperCase()
  const settings = await loadSettings()

  const voucher = settings.vouchers.find(
    (v) => v.code.trim().toUpperCase() === code
  )

  if (!voucher) {
    return {
      valid: false,
      code,
      message: 'Kode voucher tidak ditemukan.'
    }
  }

  if (!voucher.enabled) {
    return {
      valid: false,
      code,
      message: 'Kode voucher sedang tidak aktif.'
    }
  }

  if (voucher.expiresAt && getLocalTodayIsoDate() > voucher.expiresAt) {
    return {
      valid: false,
      code,
      message: 'Kode voucher sudah kadaluarsa.'
    }
  }

  if (voucher.maxUses !== null && voucher.usedCount >= voucher.maxUses) {
    return {
      valid: false,
      code,
      message: 'Kuota pemakaian voucher sudah habis.'
    }
  }

  if (voucher.maxCopies !== null && req.copies > voucher.maxCopies) {
    return {
      valid: false,
      code,
      message: `Voucher ini hanya berlaku maksimal ${voucher.maxCopies} lembar cetak.`
    }
  }

  const subtotal = Math.max(0, Math.round(req.subtotal))
  let discountAmount = 0

  if (voucher.type === 'free') {
    discountAmount = subtotal
  } else if (voucher.type === 'percent') {
    const pct = Math.max(0, Math.min(100, voucher.value))
    discountAmount = Math.round((subtotal * pct) / 100)
  } else if (voucher.type === 'fixed') {
    discountAmount = Math.min(subtotal, Math.max(0, Math.round(voucher.value)))
  }

  const finalAmount = Math.max(0, subtotal - discountAmount)
  const isFullyFree = finalAmount === 0

  return {
    valid: true,
    code: voucher.code,
    voucher,
    discountAmount,
    finalAmount,
    isFullyFree,
    message: isFullyFree
      ? `Voucher ${voucher.code} berhasil diterapkan!`
      : `Diskon Rp${discountAmount.toLocaleString('id-ID')} diterapkan.`
  }
}

export async function redeemVoucherCode(code: string): Promise<BoothSettings> {
  const normalized = code.trim().toUpperCase()
  const settings = await loadSettings()

  let updated = false
  const nextVouchers = settings.vouchers.map((v) => {
    if (v.code.trim().toUpperCase() !== normalized) return v
    if (v.maxUses !== null && v.usedCount >= v.maxUses) return v
    updated = true
    return {
      ...v,
      usedCount: v.usedCount + 1
    }
  })

  if (!updated) return settings
  return saveSettings({ vouchers: nextVouchers })
}

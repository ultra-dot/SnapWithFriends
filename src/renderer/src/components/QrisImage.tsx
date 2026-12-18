import type { QrisCropConfig } from '../../../shared/types'
import defaultQrisImg from '../assets/payment/qris-static.png'

interface QrisImageProps {
  src?: string | null
  crop?: QrisCropConfig | null
  alt?: string
  className?: string
}

export function QrisImage({
  src,
  crop,
  alt = 'QRIS Pembayaran',
  className = ''
}: QrisImageProps) {
  const panX = crop?.panX ?? 0
  const panY = crop?.panY ?? 0
  const zoom = crop?.zoom ?? 1

  return (
    <div className={`relative overflow-hidden bg-white select-none ${className}`}>
      <img
        src={src || defaultQrisImg}
        alt={alt}
        draggable={false}
        className="w-full h-full object-contain block pointer-events-none"
        style={{
          transform: `translate(${panX * 100}%, ${panY * 100}%) scale(${zoom})`,
          transformOrigin: 'center center'
        }}
      />
    </div>
  )
}

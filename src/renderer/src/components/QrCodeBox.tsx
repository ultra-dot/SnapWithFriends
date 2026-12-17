import swfIconBlackBg from '../assets/brand/swf-icon-black-bg.png'

interface QrCodeBoxProps {
  svg: string
  size?: number
  badgeText?: string
  label?: string
}

export function QrCodeBox({
  svg,
  size = 210,
  badgeText = 'SWF',
  label
}: QrCodeBoxProps) {
  const useOfficialEmblem = badgeText === 'SWF'

  return (
    <div
      className="relative grid place-items-center rounded-[12px] bg-white p-3.5 shadow-sm border"
      style={{
        width: size,
        height: size,
        borderColor: 'rgba(26, 26, 26, 0.08)'
      }}
      aria-label={label ?? 'QR Code'}
    >
      {svg ? (
        <div
          className="swf-qr-svg w-full h-full"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ) : (
        <div className="w-full h-full rounded-xl bg-zinc-100 animate-pulse" />
      )}

      {useOfficialEmblem ? (
        <span className="absolute w-11 h-11 rounded-[8px] overflow-hidden shadow-md border-[3px] border-white bg-black grid place-items-center">
          <img
            src={swfIconBlackBg}
            alt="Snap With Friends"
            draggable={false}
            className="w-full h-full object-contain"
          />
        </span>
      ) : (
        <span
          className="absolute grid place-items-center rounded-[6px] px-2.5 py-1 text-[11px] font-display font-bold shadow-md border-2 border-white"
          style={{ background: '#141414', color: '#FFFFFF' }}
        >
          {badgeText}
        </span>
      )}
    </div>
  )
}

import { createContext, useContext } from 'react'
import lockupDark from '../assets/brand/swf-lockup-dark.png'
import lockupWhite from '../assets/brand/swf-lockup-white.png'
import markDark from '../assets/brand/swf-mark-dark.png'
import markWhite from '../assets/brand/swf-mark-white.png'

export interface BrandingContextValue {
  customLogoUrl: string | null
  preferWhiteLogo: boolean | null
}

const BrandingContext = createContext<BrandingContextValue>({
  customLogoUrl: null,
  preferWhiteLogo: null
})

export function BrandingProvider({
  value,
  children
}: {
  value: BrandingContextValue
  children: React.ReactNode
}) {
  return (
    <BrandingContext.Provider value={value}>{children}</BrandingContext.Provider>
  )
}

interface SwfLogoProps {
  brandName?: string
  compact?: boolean
  markOnly?: boolean
  customLogoUrl?: string | null
  ignoreCustomLogo?: boolean
  onClick?: () => void
  ariaLabel?: string
}

export function SwfLogo({
  brandName = 'Snap With Friends',
  compact = false,
  markOnly = false,
  customLogoUrl,
  ignoreCustomLogo = false,
  onClick,
  ariaLabel
}: SwfLogoProps) {
  const ctx = useContext(BrandingContext)
  const resolvedCustomLogo = ignoreCustomLogo
    ? null
    : customLogoUrl !== undefined
      ? customLogoUrl
      : ctx.customLogoUrl

  const lightSrc = markOnly ? markDark : lockupDark
  const darkSrc = markOnly ? markWhite : lockupWhite
  const heightClass = markOnly
    ? compact
      ? 'h-7 w-auto'
      : 'h-10 w-auto'
    : compact
      ? 'h-9 w-auto'
      : 'h-12 w-auto'

  const content = resolvedCustomLogo ? (
    <span className="inline-flex items-center shrink-0 select-none">
      <img
        src={resolvedCustomLogo}
        alt={brandName}
        draggable={false}
        className={`object-contain max-w-[220px] ${heightClass}`}
      />
    </span>
  ) : ctx.preferWhiteLogo !== null && !ignoreCustomLogo ? (
    <span className="inline-flex items-center shrink-0 select-none">
      <img
        src={ctx.preferWhiteLogo ? darkSrc : lightSrc}
        alt={brandName}
        draggable={false}
        className={`object-contain ${heightClass}`}
      />
    </span>
  ) : (
    <span className="inline-flex items-center shrink-0 select-none">
      <img
        src={lightSrc}
        alt={brandName}
        draggable={false}
        className={`swf-brand-light object-contain ${heightClass}`}
      />
      <img
        src={darkSrc}
        alt={brandName}
        draggable={false}
        className={`swf-brand-dark object-contain ${heightClass}`}
      />
    </span>
  )

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel ?? brandName}
        className="inline-flex items-center px-2 py-1.5 rounded-2xl transition-transform active:scale-95 cursor-pointer bg-transparent border-0"
      >
        {content}
      </button>
    )
  }

  return content
}

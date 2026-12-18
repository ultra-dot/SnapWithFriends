import type { CSSProperties } from 'react'
import type { CustomThemeConfig, FontPresetId } from '../../../shared/types'

export interface FontPresetMeta {
  id: FontPresetId
  label: string
  hint: string
  displayFamily: string
  sansFamily: string
}

export const FONT_PRESETS: FontPresetMeta[] = [
  {
    id: 'modern',
    label: 'Modern Sans',
    hint: 'Inter — bersih & minimalis',
    displayFamily: "'Inter', system-ui, -apple-system, sans-serif",
    sansFamily: "'Inter', system-ui, -apple-system, sans-serif"
  },
  {
    id: 'editorial',
    label: 'Editorial Serif',
    hint: 'Klasik untuk wedding & gala',
    displayFamily: "Georgia, Cambria, 'Times New Roman', serif",
    sansFamily: "'Inter', system-ui, -apple-system, sans-serif"
  },
  {
    id: 'playful',
    label: 'Playful Rounded',
    hint: 'Fredoka — ceria & santai',
    displayFamily: "'Fredoka', 'Inter', system-ui, sans-serif",
    sansFamily: "'Inter', system-ui, -apple-system, sans-serif"
  },
  {
    id: 'mono',
    label: 'Studio Mono',
    hint: 'Teknis & streetwear',
    displayFamily: "'Cascadia Mono', Consolas, ui-monospace, monospace",
    sansFamily: "'Inter', system-ui, -apple-system, sans-serif"
  }
]

export function getFontPreset(id: FontPresetId): FontPresetMeta {
  return FONT_PRESETS.find((f) => f.id === id) ?? FONT_PRESETS[0]
}

function parseHexRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, '')
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16)
    const g = parseInt(clean[1] + clean[1], 16)
    const b = parseInt(clean[2] + clean[2], 16)
    if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null
    return [r, g, b]
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16)
    const g = parseInt(clean.slice(2, 4), 16)
    const b = parseInt(clean.slice(4, 6), 16)
    if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null
    return [r, g, b]
  }
  return null
}

/** Returns true if a hex color is perceptually light (YIQ >= 155). */
export function isHexLight(hex: string): boolean {
  const rgb = parseHexRgb(hex)
  if (!rgb) return false
  const [r, g, b] = rgb
  const yiq = (r * 299 + g * 587 + b * 114) / 1000
  return yiq >= 155
}

export function getAutoContrastInk(hex: string): '#141414' | '#FFFFFF' {
  return isHexLight(hex) ? '#141414' : '#FFFFFF'
}

export function hasCustomBackgroundMedia(theme: CustomThemeConfig): boolean {
  if (theme.backgroundMode === 'color') return Boolean(theme.backgroundColor)
  if (theme.backgroundMode === 'image' || theme.backgroundMode === 'video') {
    return Boolean(theme.backgroundUrl)
  }
  return false
}

export interface KioskThemeVarsResult {
  style: CSSProperties
  preferWhiteLogo: boolean
}

export function buildKioskThemeVars(
  theme: CustomThemeConfig,
  themePreset: 'light' | 'dark',
  isCustomBgActive: boolean
): KioskThemeVarsResult {
  const font = getFontPreset(theme.fontPreset)
  const vars: Record<string, string> = {
    '--font-display': font.displayFamily,
    '--font-sans': font.sansFamily
  }

  if (theme.accentColor) {
    vars['--swf-coral'] = theme.accentColor
    vars['--swf-on-primary'] = getAutoContrastInk(theme.accentColor)
    vars['--swf-coral-soft'] = `color-mix(in srgb, ${theme.accentColor} 14%, transparent)`
  }

  // Determine whether text/foreground is light or dark so cards & default logo stay legible
  let textIsLight = themePreset === 'dark'

  if (theme.textColor) {
    textIsLight = isHexLight(theme.textColor)
    vars['--swf-ink'] = theme.textColor
    vars['--swf-muted'] = `color-mix(in srgb, ${theme.textColor} 72%, transparent)`

    if (textIsLight && themePreset === 'light') {
      vars['--swf-surface'] = 'rgba(20, 20, 22, 0.78)'
      vars['--swf-surface-glass'] = 'rgba(20, 20, 22, 0.74)'
      vars['--swf-surface-subtle'] = 'rgba(255, 255, 255, 0.11)'
      vars['--swf-border'] = 'rgba(255, 255, 255, 0.18)'
    } else if (!textIsLight && themePreset === 'dark') {
      vars['--swf-surface'] = 'rgba(248, 248, 246, 0.88)'
      vars['--swf-surface-glass'] = 'rgba(247, 247, 245, 0.84)'
      vars['--swf-surface-subtle'] = 'rgba(20, 20, 20, 0.08)'
      vars['--swf-border'] = 'rgba(18, 18, 18, 0.16)'
    }
  } else if (isCustomBgActive && theme.backgroundMode === 'color' && theme.backgroundColor) {
    // Auto-adapt logo contrast if user picked a dark solid color in light mode (or vice versa)
    textIsLight = !isHexLight(theme.backgroundColor)
  }

  return {
    style: vars as CSSProperties,
    preferWhiteLogo: textIsLight
  }
}

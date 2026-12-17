import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

sharp.cache(false)

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname, '..')
const FRAMES_DIR = path.join(ROOT_DIR, 'resources', 'frames')
const BRAND_DIR = path.join(ROOT_DIR, 'resources', 'brand')

const FRAME_DEFINITIONS = [
  {
    id: 'swf-strip-coral',
    name: 'Classic Strip',
    subtitle: '2×6 Dual Strip • 3 Foto',
    format: 'strip-2x6',
    shotCount: 3,
    canvasWidth: 1200,
    canvasHeight: 1800,
    badgeColor: 'coral',
    isDark: false,
    backgroundColor: '#FAFAF7',
    accentColor: '#FF5C39',
    secondaryColor: '#7B61FF',
    textColor: '#1A1A1A',
    mutedColor: '#6B6B6B',
    borderRadius: 18,
    slots: [
      { shotIndex: 0, x: 48, y: 90, width: 504, height: 420 },
      { shotIndex: 1, x: 48, y: 546, width: 504, height: 420 },
      { shotIndex: 2, x: 48, y: 1002, width: 504, height: 420 },
      { shotIndex: 0, x: 648, y: 90, width: 504, height: 420 },
      { shotIndex: 1, x: 648, y: 546, width: 504, height: 420 },
      { shotIndex: 2, x: 648, y: 1002, width: 504, height: 420 }
    ]
  },
  {
    id: 'swf-grid-studio',
    name: 'Studio 4R Grid',
    subtitle: '4R Kolase • 4 Foto',
    format: 'grid-4r',
    shotCount: 4,
    canvasWidth: 1200,
    canvasHeight: 1800,
    badgeColor: 'purple',
    isDark: false,
    backgroundColor: '#FFFFFF',
    accentColor: '#7B61FF',
    secondaryColor: '#FFD84D',
    textColor: '#1A1A1A',
    mutedColor: '#6B6B6B',
    borderRadius: 22,
    slots: [
      { shotIndex: 0, x: 68, y: 120, width: 512, height: 670 },
      { shotIndex: 1, x: 620, y: 120, width: 512, height: 670 },
      { shotIndex: 2, x: 68, y: 830, width: 512, height: 670 },
      { shotIndex: 3, x: 620, y: 830, width: 512, height: 670 }
    ]
  },
  {
    id: 'swf-duo-editorial',
    name: 'Minimal Duo',
    subtitle: '4R Editorial • 2 Foto',
    format: 'grid-4r',
    shotCount: 2,
    canvasWidth: 1200,
    canvasHeight: 1800,
    badgeColor: 'yellow',
    isDark: false,
    backgroundColor: '#F6F3EC',
    accentColor: '#FF5C39',
    secondaryColor: '#FFD84D',
    textColor: '#1A1A1A',
    mutedColor: '#6B6B6B',
    borderRadius: 24,
    slots: [
      { shotIndex: 0, x: 84, y: 120, width: 1032, height: 680 },
      { shotIndex: 1, x: 84, y: 842, width: 1032, height: 680 }
    ]
  },
  {
    id: 'swf-strip-midnight',
    name: 'Midnight Strip',
    subtitle: '2×6 Dark Strip • 4 Foto',
    format: 'strip-2x6',
    shotCount: 4,
    canvasWidth: 1200,
    canvasHeight: 1800,
    badgeColor: 'purple',
    isDark: true,
    backgroundColor: '#18181B',
    accentColor: '#FF5C39',
    secondaryColor: '#FFD84D',
    textColor: '#FAFAF7',
    mutedColor: '#A1A1AA',
    borderRadius: 14,
    slots: [
      { shotIndex: 0, x: 52, y: 74, width: 496, height: 344 },
      { shotIndex: 1, x: 52, y: 444, width: 496, height: 344 },
      { shotIndex: 2, x: 52, y: 814, width: 496, height: 344 },
      { shotIndex: 3, x: 52, y: 1184, width: 496, height: 344 },
      { shotIndex: 0, x: 652, y: 74, width: 496, height: 344 },
      { shotIndex: 1, x: 652, y: 444, width: 496, height: 344 },
      { shotIndex: 2, x: 652, y: 814, width: 496, height: 344 },
      { shotIndex: 3, x: 652, y: 1184, width: 496, height: 344 }
    ]
  }
]

function buildFrameArtSvg(frame) {
  const { canvasWidth: w, canvasHeight: h } = frame

  if (frame.format === 'strip-2x6') {
    const dividerColor = frame.isDark
      ? 'rgba(255,255,255,0.14)'
      : 'rgba(26,26,26,0.12)'
    const footerLineY = frame.shotCount === 4 ? 1564 : 1480
    const taglineY = frame.shotCount === 4 ? 1742 : 1720

    const stripDecor = (offsetX) => `
      <g transform="translate(${offsetX}, 0)">
        <circle cx="68" cy="44" r="9" fill="${frame.accentColor}" />
        <circle cx="96" cy="44" r="5" fill="${frame.secondaryColor}" />
        <text x="548" y="50" text-anchor="end" font-family="Segoe UI, Arial, sans-serif" font-weight="700" font-size="20" letter-spacing="4" fill="${frame.mutedColor}">SWF BOOTH</text>
        <rect x="48" y="${footerLineY}" width="504" height="2" fill="${dividerColor}" />
        <text x="300" y="${taglineY}" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-weight="600" font-size="18" letter-spacing="3.5" fill="${frame.accentColor}">SENYUM HARI INI • 2026</text>
      </g>
    `

    return `
      <svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
        <rect width="${w}" height="${h}" fill="${frame.backgroundColor}" />
        <line x1="600" y1="0" x2="600" y2="${h}" stroke="${dividerColor}" stroke-width="2" stroke-dasharray="10 10" />
        ${stripDecor(0)}
        ${stripDecor(600)}
      </svg>
    `
  }

  return `
    <svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
      <rect width="${w}" height="${h}" fill="${frame.backgroundColor}" />
      <circle cx="96" cy="64" r="13" fill="${frame.accentColor}" />
      <circle cx="134" cy="64" r="7" fill="${frame.secondaryColor}" />
      <text x="1130" y="72" text-anchor="end" font-family="Segoe UI, Arial, sans-serif" font-weight="700" font-size="22" letter-spacing="5" fill="${frame.mutedColor}">STUDIO PHOTOBOOTH</text>
      <rect x="76" y="1552" width="1048" height="3" fill="rgba(26,26,26,0.08)" />
      <text x="1124" y="1655" text-anchor="end" font-family="Segoe UI, Arial, sans-serif" font-weight="700" font-size="24" letter-spacing="4" fill="${frame.accentColor}">G.SNAPWITHFRIEND.COM</text>
      <text x="1124" y="1696" text-anchor="end" font-family="Segoe UI, Arial, sans-serif" font-weight="600" font-size="20" letter-spacing="3" fill="${frame.mutedColor}">MOMEN SPESIAL • 2026</text>
    </svg>
  `
}

function buildCutoutMaskSvg(frame) {
  const { canvasWidth: w, canvasHeight: h, borderRadius } = frame
  const rects = frame.slots
    .map(
      (s) =>
        `<rect x="${s.x}" y="${s.y}" width="${s.width}" height="${s.height}" rx="${borderRadius}" ry="${borderRadius}" fill="#000000" />`
    )
    .join('\n')

  return `
    <svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
      ${rects}
    </svg>
  `
}

function buildPreviewPlaceholderSvg(frame) {
  const { canvasWidth: w, canvasHeight: h } = frame
  const palette = ['#FFD6CC', '#DDD6FE', '#FEF08A', '#BAE6FD']
  const fills = frame.slots
    .map((s) => {
      const color = palette[s.shotIndex % palette.length]
      return `
        <g>
          <rect x="${s.x}" y="${s.y}" width="${s.width}" height="${s.height}" fill="${color}" />
          <circle cx="${s.x + s.width * 0.5}" cy="${s.y + s.height * 0.44}" r="${Math.min(s.width, s.height) * 0.16}" fill="rgba(26,26,26,0.12)" />
          <text x="${s.x + s.width * 0.5}" y="${s.y + s.height * 0.48}" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-weight="700" font-size="44" fill="rgba(26,26,26,0.38)">#${s.shotIndex + 1}</text>
        </g>
      `
    })
    .join('\n')

  return `
    <svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
      <rect width="${w}" height="${h}" fill="#E4E4E7" />
      ${fills}
    </svg>
  `
}

async function generateAll() {
  await fs.mkdir(FRAMES_DIR, { recursive: true })

  const lockupDarkPath = path.join(BRAND_DIR, 'swf-lockup-dark.png')
  const lockupWhitePath = path.join(BRAND_DIR, 'swf-lockup-white.png')

  // Pre-size official SWF lockups for 2x6 strips & 4R grids
  const stripLogoDark = await sharp(lockupDarkPath)
    .resize({ height: 118 })
    .png()
    .toBuffer({ resolveWithObject: true })
  const stripLogoWhite = await sharp(lockupWhitePath)
    .resize({ height: 102 })
    .png()
    .toBuffer({ resolveWithObject: true })
  const gridLogoDark = await sharp(lockupDarkPath)
    .resize({ height: 128 })
    .png()
    .toBuffer({ resolveWithObject: true })

  for (const frame of FRAME_DEFINITIONS) {
    const dir = path.join(FRAMES_DIR, frame.id)
    await fs.mkdir(dir, { recursive: true })

    // 1. Render base frame art + official SWF logo lockup(s)
    const logoComposites = []
    if (frame.format === 'strip-2x6') {
      const chosen = frame.isDark ? stripLogoWhite : stripLogoDark
      const topY = frame.shotCount === 4 ? 1592 : 1538
      const leftX1 = Math.round(300 - chosen.info.width / 2)
      const leftX2 = Math.round(900 - chosen.info.width / 2)
      logoComposites.push(
        { input: chosen.data, left: leftX1, top: topY },
        { input: chosen.data, left: leftX2, top: topY }
      )
    } else {
      logoComposites.push({
        input: gridLogoDark.data,
        left: 84,
        top: 1598
      })
    }

    const artWithLogo = await sharp(Buffer.from(buildFrameArtSvg(frame)))
      .ensureAlpha()
      .composite(logoComposites)
      .png()
      .toBuffer()

    // 2. Punch pixel-exact transparent cutouts for photo slots
    const cutoutPng = await sharp(Buffer.from(buildCutoutMaskSvg(frame)))
      .ensureAlpha()
      .png()
      .toBuffer()

    const overlayPath = path.join(dir, 'overlay.png')
    await sharp(artWithLogo)
      .composite([{ input: cutoutPng, blend: 'dest-out' }])
      .png({ compressionLevel: 9 })
      .toFile(overlayPath)

    // 3. Render crisp preview thumbnail (400x600)
    const previewPath = path.join(dir, 'preview.png')
    const fullPreviewBuffer = await sharp(
      Buffer.from(buildPreviewPlaceholderSvg(frame))
    )
      .composite([{ input: overlayPath }])
      .png()
      .toBuffer()

    await sharp(fullPreviewBuffer)
      .resize(400, 600)
      .png({ compressionLevel: 9 })
      .toFile(previewPath)

    const metadata = {
      id: frame.id,
      name: frame.name,
      subtitle: frame.subtitle,
      format: frame.format,
      shotCount: frame.shotCount,
      canvasWidth: frame.canvasWidth,
      canvasHeight: frame.canvasHeight,
      badgeColor: frame.badgeColor,
      slots: frame.slots,
      overlayFile: 'overlay.png',
      previewFile: 'preview.png'
    }

    await fs.writeFile(
      path.join(dir, 'frame.json'),
      JSON.stringify(metadata, null, 2),
      'utf-8'
    )

    console.log(`Generated branded frame template: ${frame.id}`)
  }
}

generateAll().catch((err) => {
  console.error(err)
  process.exit(1)
})

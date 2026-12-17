import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

sharp.cache(false)

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname, '..')
const SOURCE_DIR = path.join(ROOT_DIR, 'Reference', 'File Branding', 'Logo')

const RENDERER_BRAND_DIR = path.join(
  ROOT_DIR,
  'src',
  'renderer',
  'src',
  'assets',
  'brand'
)
const RESOURCES_BRAND_DIR = path.join(ROOT_DIR, 'resources', 'brand')

const SRC_BLACK_BG = path.join(
  SOURCE_DIR,
  'logo swf - snap with friends - black bg.png'
)
const SRC_MARK_NOBG = path.join(
  SOURCE_DIR,
  'logo swf - snap with friends no bg.png'
)
const SRC_LOCKUP_NOBG = path.join(
  SOURCE_DIR,
  'logo swf w text - snap with friends no bg.png'
)

async function recolorTransparentPng(
  inputBuffer,
  color = { r: 26, g: 26, b: 26 }
) {
  const { data: alphaData, info } = await sharp(inputBuffer)
    .ensureAlpha()
    .extractChannel('alpha')
    .raw()
    .toBuffer({ resolveWithObject: true })

  return sharp({
    create: {
      width: info.width,
      height: info.height,
      channels: 3,
      background: color
    }
  })
    .joinChannel(alphaData, {
      raw: { width: info.width, height: info.height, channels: 1 }
    })
    .png({ compressionLevel: 9 })
    .toBuffer()
}

async function writeToBoth(filename, buffer) {
  await Promise.all([
    fs.writeFile(path.join(RENDERER_BRAND_DIR, filename), buffer),
    fs.writeFile(path.join(RESOURCES_BRAND_DIR, filename), buffer)
  ])
}

async function main() {
  await Promise.all([
    fs.mkdir(RENDERER_BRAND_DIR, { recursive: true }),
    fs.mkdir(RESOURCES_BRAND_DIR, { recursive: true })
  ])

  // 1. Square icon on black background (512x512) for app window icon & QR badge
  const iconBlackBg = await sharp(SRC_BLACK_BG, { limitInputPixels: false })
    .resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 1 } })
    .png({ compressionLevel: 9 })
    .toBuffer()
  await writeToBoth('swf-icon-black-bg.png', iconBlackBg)

  // 2. Standalone SWF starburst mark (white & dark ink, 512px wide)
  const markWhite = await sharp(SRC_MARK_NOBG, { limitInputPixels: false })
    .resize({ width: 512, withoutEnlargement: true })
    .ensureAlpha()
    .png({ compressionLevel: 9 })
    .toBuffer()
  const markDark = await recolorTransparentPng(markWhite, { r: 26, g: 26, b: 26 })
  await writeToBoth('swf-mark-white.png', markWhite)
  await writeToBoth('swf-mark-dark.png', markDark)

  // 3. Full SWF lockup with "Snap With Friends" text (white & dark ink, 802x422)
  const lockupWhite = await sharp(SRC_LOCKUP_NOBG, { limitInputPixels: false })
    .ensureAlpha()
    .png({ compressionLevel: 9 })
    .toBuffer()
  const lockupDark = await recolorTransparentPng(lockupWhite, {
    r: 26,
    g: 26,
    b: 26
  })
  await writeToBoth('swf-lockup-white.png', lockupWhite)
  await writeToBoth('swf-lockup-dark.png', lockupDark)

  console.log('Generated SWF brand assets in src/renderer/src/assets/brand and resources/brand')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})

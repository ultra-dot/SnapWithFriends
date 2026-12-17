import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

sharp.cache(false)

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname, '..')
const SOURCE_DIR = path.join(
  ROOT_DIR,
  'Reference',
  'File Branding',
  'Template',
  'Frame Strip With GreenScreen'
)
const FRAMES_DIR = path.join(ROOT_DIR, 'resources', 'frames')

// Exact print reference canvas from Reference/File Branding/Template/Frame Strip Hasil Foto (1200x1800)
const TARGET_WIDTH = 1200
const TARGET_HEIGHT = 1800

const TEMPLATE_CONFIGS = [
  {
    sourceFile: 'Frame 183.png',
    id: 'swf-stripe-pop',
    name: 'Stripe Pop',
    subtitle: '4R Dual Strip • 4 Foto',
    format: 'strip-2x6',
    badgeColor: 'coral'
  },
  {
    sourceFile: 'Frame 185 (1).png',
    id: 'swf-charcoal-luxe',
    name: 'Charcoal Luxe',
    subtitle: '4R Dual Strip • 4 Foto',
    format: 'strip-2x6',
    badgeColor: 'purple'
  },
  {
    sourceFile: 'Frame 192 (1).png',
    id: 'swf-leopard-wild',
    name: 'Leopard Strip',
    subtitle: '4R Dual Strip • 6 Foto',
    format: 'strip-2x6',
    badgeColor: 'yellow'
  },
  {
    sourceFile: 'Frame 193 (2).png',
    id: 'swf-fawn-fur',
    name: 'Fawn Strip',
    subtitle: '4R Dual Strip • 6 Foto',
    format: 'strip-2x6',
    badgeColor: 'coral'
  }
]

function isCoreChromaGreen(r, g, b) {
  return g >= 170 && g - r >= 85 && g - b >= 85 && b <= 95
}

/**
 * Find connected components of core chroma-green pixels to recover exact slot rectangles
 * even when decorative elements (sparkles/waves) overlap corners of the slot.
 */
function detectGreenSlots(data, width, height) {
  const visited = new Uint8Array(width * height)
  const mask = new Uint8Array(width * height)

  for (let idx = 0; idx < width * height; idx++) {
    const p = idx * 4
    if (isCoreChromaGreen(data[p], data[p + 1], data[p + 2])) {
      mask[idx] = 1
    }
  }

  const boxes = []
  const queue = new Int32Array(width * height)
  const minArea = Math.round(width * height * 0.02)

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const start = y * width + x
      if (!mask[start] || visited[start]) continue

      let head = 0
      let tail = 0
      queue[tail++] = start
      visited[start] = 1

      let minX = x
      let maxX = x
      let minY = y
      let maxY = y
      let area = 0

      while (head < tail) {
        const curr = queue[head++]
        const cy = Math.floor(curr / width)
        const cx = curr - cy * width
        area++

        if (cx < minX) minX = cx
        if (cx > maxX) maxX = cx
        if (cy < minY) minY = cy
        if (cy > maxY) maxY = cy

        const neighbors = [
          cx > 0 ? curr - 1 : -1,
          cx < width - 1 ? curr + 1 : -1,
          cy > 0 ? curr - width : -1,
          cy < height - 1 ? curr + width : -1
        ]

        for (const n of neighbors) {
          if (n >= 0 && mask[n] && !visited[n]) {
            visited[n] = 1
            queue[tail++] = n
          }
        }
      }

      if (area >= minArea) {
        boxes.push({
          x: minX,
          y: minY,
          width: maxX - minX + 1,
          height: maxY - minY + 1
        })
      }
    }
  }

  // Sort column-first (left strip top->bottom, then right strip top->bottom)
  const midX = width / 2
  boxes.sort((a, b) => {
    const colA = a.x + a.width / 2 < midX ? 0 : 1
    const colB = b.x + b.width / 2 < midX ? 0 : 1
    if (colA !== colB) return colA - colB
    return a.y - b.y
  })

  return boxes
}

/**
 * Chroma-key bright green to transparent + clean VFX green despill on anti-aliased fringes
 * inside detected slot regions so overlapping sparkles/waves stay crisp with zero green halo.
 */
function chromaKeyAndDespillInPlace(data, width, height, rawBoxes) {
  // Build quick lookup with 4px padding around each green slot box so non-slot artwork is untouched
  const pad = 4
  const paddedBoxes = rawBoxes.map((b) => ({
    x0: Math.max(0, b.x - pad),
    y0: Math.max(0, b.y - pad),
    x1: Math.min(width - 1, b.x + b.width + pad),
    y1: Math.min(height - 1, b.y + b.height + pad)
  }))

  for (const box of paddedBoxes) {
    for (let y = box.y0; y <= box.y1; y++) {
      for (let x = box.x0; x <= box.x1; x++) {
        const p = (y * width + x) * 4
        const r = data[p]
        const g = data[p + 1]
        const b = data[p + 2]
        const a = data[p + 3]
        if (a === 0) continue

        const maxRB = Math.max(r, b)
        const greenDiff = g - maxRB

        if (isCoreChromaGreen(r, g, b)) {
          data[p] = 0
          data[p + 1] = 0
          data[p + 2] = 0
          data[p + 3] = 0
        } else if (greenDiff > 18 && b < 130) {
          const spillFactor = Math.min(1, (greenDiff - 18) / 95)
          const nextAlpha = Math.round(a * (1 - spillFactor))
          data[p + 1] = Math.min(g, maxRB)
          data[p + 3] = nextAlpha
        }
      }
    }
  }
}

function buildPreviewPlaceholderSvg(width, height, slots) {
  const palette = ['#FFD6CC', '#DDD6FE', '#FEF08A', '#BAE6FD', '#BBF7D0', '#FBCFE8']
  const rects = slots
    .map((s) => {
      const color = palette[s.shotIndex % palette.length]
      return `
        <g>
          <rect x="${s.x}" y="${s.y}" width="${s.width}" height="${s.height}" fill="${color}" />
          <circle cx="${s.x + s.width * 0.5}" cy="${s.y + s.height * 0.5}" r="${Math.round(Math.min(s.width, s.height) * 0.16)}" fill="rgba(26,26,26,0.12)" />
          <text x="${s.x + s.width * 0.5}" y="${s.y + s.height * 0.5 + 16}" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-weight="800" font-size="46" fill="rgba(26,26,26,0.42)">#${s.shotIndex + 1}</text>
        </g>
      `
    })
    .join('\n')

  return `
    <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
      <rect width="${width}" height="${height}" fill="#E4E4E7" />
      ${rects}
    </svg>
  `
}

async function importAll() {
  // Clean existing frame folders so only official SWF templates appear
  await fs.rm(FRAMES_DIR, { recursive: true, force: true })
  await fs.mkdir(FRAMES_DIR, { recursive: true })

  for (const cfg of TEMPLATE_CONFIGS) {
    const srcPath = path.join(SOURCE_DIR, cfg.sourceFile)
    const metaSrc = await sharp(srcPath).metadata()

    // For 2x (2400x3600) templates, first downscale cleanly to 1200x1800 with nearest/lanczos?
    // Even better: chroma-key at exact 1200x1800 if >1200 using nearest-neighbor only for mask detection,
    // or shrink 2x->1x with sharp.concurrency(1) to keep vips memory super low on Windows!
    sharp.concurrency(1)

    const { data, info } = await sharp(srcPath)
      .resize(TARGET_WIDTH, TARGET_HEIGHT, { fit: 'fill', kernel: 'lanczos3' })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })

    // 1. Detect exact green slot boxes at target 1200x1800 resolution
    const rawBoxes = detectGreenSlots(data, info.width, info.height)
    if (rawBoxes.length === 0) {
      throw new Error(`No greenscreen slots detected in ${cfg.sourceFile}`)
    }

    // 2. Chroma-key & despill in-place (handles both pure green & anti-aliased edge pixels cleanly)
    chromaKeyAndDespillInPlace(data, info.width, info.height, rawBoxes)

    const outDir = path.join(FRAMES_DIR, cfg.id)
    await fs.mkdir(outDir, { recursive: true })

    const overlayPath = path.join(outDir, 'overlay.png')
    await sharp(data, {
      raw: { width: info.width, height: info.height, channels: 4 }
    })
      .withMetadata({ density: 300 })
      .png({ compressionLevel: 9 })
      .toFile(overlayPath)

    // 3. Map detected slots to exact 1200x1800 coordinates with 2px bleed underneath frame edge
    const bleed = 2

    const slots = rawBoxes.map((b, index) => {
      const x = Math.max(0, b.x - bleed)
      const y = Math.max(0, b.y - bleed)
      const w = Math.min(TARGET_WIDTH - x, b.width + bleed * 2)
      const h = Math.min(TARGET_HEIGHT - y, b.height + bleed * 2)
      return {
        shotIndex: index,
        x,
        y,
        width: w,
        height: h
      }
    })

    // 4. Generate crisp 400x600 preview thumbnail with numbered pastel photo placeholders behind overlay
    const previewPath = path.join(outDir, 'preview.png')
    const fullPreviewBuf = await sharp(
      Buffer.from(buildPreviewPlaceholderSvg(TARGET_WIDTH, TARGET_HEIGHT, slots))
    )
      .composite([{ input: overlayPath }])
      .png()
      .toBuffer()

    await sharp(fullPreviewBuf)
      .resize(400, 600)
      .png({ compressionLevel: 9 })
      .toFile(previewPath)

    const metadata = {
      id: cfg.id,
      name: cfg.name,
      subtitle: cfg.subtitle,
      format: cfg.format,
      shotCount: slots.length,
      canvasWidth: TARGET_WIDTH,
      canvasHeight: TARGET_HEIGHT,
      badgeColor: cfg.badgeColor,
      slots,
      overlayFile: 'overlay.png',
      previewFile: 'preview.png'
    }

    await fs.writeFile(
      path.join(outDir, 'frame.json'),
      JSON.stringify(metadata, null, 2),
      'utf-8'
    )

    console.log(
      `Imported ${cfg.sourceFile} (${metaSrc.width}x${metaSrc.height}) -> ${cfg.id} (${TARGET_WIDTH}x${TARGET_HEIGHT}, ${slots.length} slots)`
    )
    for (const s of slots) {
      console.log(`   slot #${s.shotIndex + 1}: x=${s.x}, y=${s.y}, w=${s.width}, h=${s.height}`)
    }
  }
}

importAll().catch((err) => {
  console.error(err)
  process.exit(1)
})

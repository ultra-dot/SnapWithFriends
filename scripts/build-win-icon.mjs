import fs from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'

const SIZES = [16, 24, 32, 48, 64, 128, 256]
const SRC_PNG = path.resolve('resources/brand/swf-icon-black-bg.png')
const OUT_ICO = path.resolve('resources/brand/swf-icon.ico')

async function buildIco() {
  const pngBuffers = await Promise.all(
    SIZES.map((size) =>
      sharp(SRC_PNG)
        .resize(size, size, { fit: 'contain', background: { r: 18, g: 18, b: 18, alpha: 1 } })
        .png()
        .toBuffer()
    )
  )

  // Standard Windows ICO header (6 bytes) + 16-byte directory entry per image (PNG-compressed)
  const count = pngBuffers.length
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0) // Reserved
  header.writeUInt16LE(1, 2) // Type: 1 = ICO
  header.writeUInt16LE(count, 4)

  const dirEntries = []
  let offset = 6 + count * 16

  for (let i = 0; i < count; i++) {
    const size = SIZES[i]
    const buf = pngBuffers[i]
    const entry = Buffer.alloc(16)
    entry.writeUInt8(size >= 256 ? 0 : size, 0) // Width (0 = 256)
    entry.writeUInt8(size >= 256 ? 0 : size, 1) // Height (0 = 256)
    entry.writeUInt8(0, 2) // Color palette
    entry.writeUInt8(0, 3) // Reserved
    entry.writeUInt16LE(1, 4) // Color planes
    entry.writeUInt16LE(32, 6) // Bits per pixel
    entry.writeUInt32LE(buf.length, 8) // Image data size
    entry.writeUInt32LE(offset, 12) // Data offset
    dirEntries.push(entry)
    offset += buf.length
  }

  const icoBuffer = Buffer.concat([header, ...dirEntries, ...pngBuffers])
  await fs.writeFile(OUT_ICO, icoBuffer)
  console.log(`Generated ${OUT_ICO} (${icoBuffer.length} bytes, sizes: ${SIZES.join(', ')})`)
}

buildIco().catch((err) => {
  console.error(err)
  process.exit(1)
})

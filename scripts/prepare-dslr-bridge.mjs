import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '..')
const destDir = path.join(projectRoot, 'resources', 'dslr-bridge')

const SOURCE_CANDIDATES = [
  process.env.SWF_DCC_SOURCE || '',
  'C:\\Program Files (x86)\\digiCamControl',
  'C:\\Program Files\\digiCamControl',
  process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, 'digiCamControl')
    : ''
].filter(Boolean)

// Safe-to-prune bloat that is never used by SWF DSLR USB live view / capture
// Note: keep Tools/exiv2.exe (+ libexpat.dll, vcomp110.dll) so digiCamControl
// can read EXIF metadata & cache captured DSLR photos without Exiv2Helper errors.
const EXCLUDED_DIRS = new Set(['Plugins'])
const EXCLUDED_FILES = new Set([
  'ffmpeg.exe',
  'ngrok.exe',
  'dcraw.exe',
  'MtpTester.exe',
  'regwia.bat',
  'DigiCamControl.xbs',
  'CameraControl.PluginManager.exe.config',
  'CameraControl.PluginManager.vshost.exe.config',
  'PhotoBooth.exe.config'
])
const EXCLUDED_REL_FILES = new Set(['Tools/align_image_stack.exe'])

async function exists(p) {
  try {
    await fs.access(p)
    return true
  } catch {
    return false
  }
}

async function copyFiltered(src, dst, relRoot = '') {
  const entries = await fs.readdir(src, { withFileTypes: true })
  await fs.mkdir(dst, { recursive: true })

  let copiedFiles = 0
  let totalBytes = 0

  for (const entry of entries) {
    const name = entry.name
    const srcPath = path.join(src, name)
    const dstPath = path.join(dst, name)
    const relPath = relRoot ? `${relRoot}/${name}` : name

    if (entry.isDirectory()) {
      if (relRoot === '' && EXCLUDED_DIRS.has(name)) {
        continue
      }
      const sub = await copyFiltered(srcPath, dstPath, relPath)
      copiedFiles += sub.copiedFiles
      totalBytes += sub.totalBytes
      continue
    }

    if (name.toLowerCase().endsWith('.pdb')) continue
    if (relRoot === '' && EXCLUDED_FILES.has(name)) continue
    if (EXCLUDED_REL_FILES.has(relPath)) continue
    if (relRoot === 'Languages' && name.toLowerCase() !== 'en_us.xml') {
      continue
    }

    await fs.copyFile(srcPath, dstPath)
    const stat = await fs.stat(dstPath)
    copiedFiles += 1
    totalBytes += stat.size
  }

  return { copiedFiles, totalBytes }
}

async function main() {
  let sourceDir = null
  for (const candidate of SOURCE_CANDIDATES) {
    if (await exists(path.join(candidate, 'CameraControl.exe'))) {
      sourceDir = candidate
      break
    }
  }

  if (!sourceDir) {
    console.error(
      '[prepare-dslr-bridge] digiCamControl tidak ditemukan. Install digiCamControl atau set SWF_DCC_SOURCE.'
    )
    process.exit(1)
  }

  console.log(`[prepare-dslr-bridge] Sumber: ${sourceDir}`)
  console.log(`[prepare-dslr-bridge] Tujuan: ${destDir}`)

  await fs.mkdir(destDir, { recursive: true })
  const existing = await fs.readdir(destDir)
  for (const entry of existing) {
    await fs
      .rm(path.join(destDir, entry), { recursive: true, force: true })
      .catch(() => {})
  }

  const { copiedFiles, totalBytes } = await copyFiltered(sourceDir, destDir)

  // Suppress digiCamControl red splash screen, welcome dialog, and update prompts
  const brandingXml =
    `<?xml version="1.0" encoding="utf-8"?>\r\n` +
    `<Branding xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">\r\n` +
    `  <ApplicationTitle>Snap With Friends DSLR Engine</ApplicationTitle>\r\n` +
    `  <ShowStartupScreen>false</ShowStartupScreen>\r\n` +
    `  <ShowStartupScreenAnimation>false</ShowStartupScreenAnimation>\r\n` +
    `  <ShowWelcomeScreen>false</ShowWelcomeScreen>\r\n` +
    `  <CheckForUpdate>false</CheckForUpdate>\r\n` +
    `</Branding>\r\n`
  await fs.writeFile(path.join(destDir, 'branding.xml'), brandingXml, 'utf-8')

  const sizeMb = (totalBytes / (1024 * 1024)).toFixed(2)
  console.log(
    `[prepare-dslr-bridge] Selesai! ${copiedFiles + 1} file (${sizeMb} MB) siap di-bundle.`
  )
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})

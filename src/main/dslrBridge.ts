import { execFile, spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { app, shell } from 'electron'
import sharp from 'sharp'
import type { DslrBridgeStatus, SavedCapture } from '../shared/types'
import { getSessionDir } from './paths'
import { toMediaUrl } from './protocol'

const execFileAsync = promisify(execFile)

const DIGICAMCONTROL_DOWNLOAD_URL = 'https://digicamcontrol.com/download'
const IGNORED_SLC_TOKENS = new Set([
  '',
  'ok',
  '?',
  '-',
  'none',
  'null',
  'unknown',
  'no camera',
  'no cameras'
])

let launchedBySwf = false
let managedSidecarPid: number | null = null
let managedBaseUrl = 'http://127.0.0.1:5513'
let launchInFlight: Promise<{ ok: boolean; message: string }> | null = null

function normalizeBaseUrl(raw?: string): string {
  const cleaned = (raw || 'http://127.0.0.1:5513').trim().replace(/\/+$/, '')
  return cleaned || 'http://127.0.0.1:5513'
}

function extractPort(baseUrl: string): number {
  try {
    const u = new URL(baseUrl)
    const p = Number.parseInt(u.port, 10)
    return Number.isFinite(p) && p > 0 ? p : 5513
  } catch {
    return 5513
  }
}

async function fileExists(p: string): Promise<boolean> {
  try {
    await fs.access(p)
    return true
  } catch {
    return false
  }
}

export async function resolveDslrBridgeExecutable(): Promise<{
  executablePath: string | null
  bundled: boolean
}> {
  // 1. Bundled inside packaged Electron app (resources/dslr-bridge/CameraControl.exe)
  const packagedBundled = path.join(
    process.resourcesPath,
    'dslr-bridge',
    'CameraControl.exe'
  )
  if (await fileExists(packagedBundled)) {
    return { executablePath: packagedBundled, bundled: true }
  }

  // 2. Bundled inside dev workspace (resources/dslr-bridge/CameraControl.exe)
  const devBundled = path.join(
    app.getAppPath(),
    'resources',
    'dslr-bridge',
    'CameraControl.exe'
  )
  if (await fileExists(devBundled)) {
    return { executablePath: devBundled, bundled: true }
  }

  // 3. Fallback to system-installed digiCamControl
  const localAppData = process.env.LOCALAPPDATA || ''
  const programFilesX86 =
    process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'
  const programFiles = process.env.ProgramFiles || 'C:\\Program Files'

  const systemCandidates = [
    path.join(programFilesX86, 'digiCamControl', 'CameraControl.exe'),
    path.join(programFiles, 'digiCamControl', 'CameraControl.exe'),
    localAppData
      ? path.join(localAppData, 'digiCamControl', 'CameraControl.exe')
      : '',
    path.join(os.homedir(), 'digiCamControl', 'CameraControl.exe')
  ].filter(Boolean)

  for (const candidate of systemCandidates) {
    if (await fileExists(candidate)) {
      return { executablePath: candidate, bundled: false }
    }
  }

  return { executablePath: null, bundled: false }
}

function upsertXmlTag(xml: string, tag: string, value: string): string {
  const rx = new RegExp(`<${tag}>[^<]*</${tag}>`, 'i')
  if (rx.test(xml)) {
    return xml.replace(rx, `<${tag}>${value}</${tag}>`)
  }
  return xml.replace(
    /<\/Settings>/i,
    `  <${tag}>${value}</${tag}>\r\n</Settings>`
  )
}

/**
 * Ensures digiCamControl's settings.xml enables its local HTTP Webserver and
 * starts minimized to tray with webcam scanning disabled.
 */
async function ensureSidecarSettingsXml(port: number): Promise<void> {
  const programData = process.env.ProgramData || 'C:\\ProgramData'
  const cfgDir = path.join(programData, 'digiCamControl')
  const cfgPath = path.join(cfgDir, 'settings.xml')

  const desiredTags: Array<[string, string]> = [
    ['UseWebserver', 'true'],
    ['WebserverPort', String(port)],
    ['AllowWebserverActions', 'true'],
    ['StartMinimized', 'true'],
    ['MinimizeToTrayIcon', 'false'],
    ['HideTrayNotifications', 'true'],
    ['WebcamSupport', 'false'],
    ['SendUsageStatistics', 'false'],
    ['LastUpdateCheckDate', '2099-01-01T00:00:00']
  ]

  try {
    await fs.mkdir(cfgDir, { recursive: true })
    let xml = ''
    if (await fileExists(cfgPath)) {
      xml = await fs.readFile(cfgPath, 'utf-8')
    }

    if (!xml.includes('</Settings>')) {
      const inner = desiredTags
        .map(([k, v]) => `  <${k}>${v}</${k}>`)
        .join('\r\n')
      xml =
        `<?xml version="1.0" encoding="utf-8"?>\r\n` +
        `<Settings xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">\r\n` +
        `${inner}\r\n` +
        `</Settings>\r\n`
    } else {
      for (const [k, v] of desiredTags) {
        xml = upsertXmlTag(xml, k, v)
      }
    }

    await fs.writeFile(cfgPath, xml, 'utf-8')
  } catch {
    // Non-fatal if ProgramData is read-only
  }
}

async function fetchTextWithTimeout(
  url: string,
  timeoutMs = 2000
): Promise<{ ok: boolean; status: number; text: string }> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal
    })
    const text = await res.text()
    return { ok: res.ok, status: res.status, text }
  } catch {
    return { ok: false, status: 0, text: '' }
  } finally {
    clearTimeout(timer)
  }
}

async function fetchBytesWithTimeout(
  url: string,
  timeoutMs = 2500
): Promise<Buffer | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal
    })
    if (!res.ok) return null
    const arr = await res.arrayBuffer()
    if (arr.byteLength < 64) return null
    return Buffer.from(arr)
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

function isValidJpeg(buf: Buffer | null): buf is Buffer {
  return Boolean(
    buf && buf.length > 200 && buf[0] === 0xff && buf[1] === 0xd8
  )
}

function isMeaningfulToken(raw: string): boolean {
  const lower = raw.trim().toLowerCase()
  if (!lower) return false
  if (IGNORED_SLC_TOKENS.has(lower)) return false
  if (/^error\b/i.test(lower)) return false
  return true
}

function parseSlcList(raw: string): string[] {
  const trimmed = raw.trim()
  if (!isMeaningfulToken(trimmed)) return []

  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed)
      if (Array.isArray(parsed)) {
        return parsed
          .map((v) => String(v).trim())
          .filter((v) => isMeaningfulToken(v))
      }
    } catch {
      // Fall through to line/comma parsing
    }
  }
  return trimmed
    .split(/[\r\n,;]+/)
    .map((s) => s.replace(/^["']|["']$/g, '').trim())
    .filter((s) => isMeaningfulToken(s))
}

function cleanSlcValue(raw: string): string {
  const trimmed = raw.trim().replace(/^["']|["']$/g, '')
  return isMeaningfulToken(trimmed) ? trimmed : ''
}

async function isWebserverReachable(baseUrl: string): Promise<boolean> {
  const ping = await fetchTextWithTimeout(
    `${baseUrl}/?slc=list&param1=cameras&param2=`,
    1200
  )
  if (ping.ok) return true
  const root = await fetchTextWithTimeout(`${baseUrl}/`, 1000)
  return root.ok
}

export async function getDslrBridgeStatus(
  rawBaseUrl?: string
): Promise<DslrBridgeStatus> {
  const baseUrl = normalizeBaseUrl(rawBaseUrl)
  const { executablePath, bundled } = await resolveDslrBridgeExecutable()
  const installed = Boolean(executablePath)

  const listRes = await fetchTextWithTimeout(
    `${baseUrl}/?slc=list&param1=cameras&param2=`,
    1800
  )

  if (!listRes.ok) {
    const rootRes = await fetchTextWithTimeout(`${baseUrl}/`, 1200)
    if (!rootRes.ok) {
      return {
        bundled,
        installed,
        executablePath,
        webserverReachable: false,
        cameras: [],
        activeCamera: null,
        liveViewAvailable: false,
        message: bundled
          ? 'DSLR Engine siap — klik Aktifkan atau masuk kamera.'
          : installed
            ? 'DSLR Engine belum aktif.'
            : 'DSLR Engine belum ditemukan.'
      }
    }
  }

  const cameras = parseSlcList(listRes.text)

  let activeCamera: string | null = cameras[0] ?? null
  const nameRes = await fetchTextWithTimeout(
    `${baseUrl}/?slc=get&param1=camera.name&param2=`,
    1200
  )
  const readableName = cleanSlcValue(nameRes.text)
  if (readableName) {
    activeCamera = readableName
  } else {
    const camRes = await fetchTextWithTimeout(
      `${baseUrl}/?slc=get&param1=camera&param2=`,
      1200
    )
    const fallbackName = cleanSlcValue(camRes.text)
    if (fallbackName) {
      activeCamera = fallbackName
    }
  }

  if (activeCamera && cameras.length === 0) {
    cameras.push(activeCamera)
  }

  const lvBytes = await fetchBytesWithTimeout(
    `${baseUrl}/liveview.jpg?t=${Date.now()}`,
    1200
  )
  const liveViewAvailable = isValidJpeg(lvBytes)

  const message =
    cameras.length > 0
      ? `Terhubung: ${activeCamera ?? cameras[0]}`
      : 'Engine aktif — belum ada kamera USB terdeteksi'

  return {
    bundled,
    installed,
    executablePath,
    webserverReachable: true,
    cameras,
    activeCamera,
    liveViewAvailable,
    message
  }
}

export async function launchDslrBridgeApp(
  rawBaseUrl?: string
): Promise<{ ok: boolean; message: string }> {
  if (launchInFlight) return launchInFlight

  launchInFlight = (async () => {
    const baseUrl = normalizeBaseUrl(rawBaseUrl)
    managedBaseUrl = baseUrl

    if (await isWebserverReachable(baseUrl)) {
      return { ok: true, message: 'DSLR Engine sudah aktif' }
    }

    const { executablePath } = await resolveDslrBridgeExecutable()
    if (!executablePath) {
      return {
        ok: false,
        message: 'DSLR Engine tidak ditemukan.'
      }
    }

    await ensureSidecarSettingsXml(extractPort(baseUrl))

    try {
      const child = spawn(executablePath, [], {
        cwd: path.dirname(executablePath),
        detached: true,
        stdio: 'ignore'
      })
      managedSidecarPid = child.pid ?? null
      child.unref()
      launchedBySwf = true

      for (let attempt = 0; attempt < 18; attempt++) {
        await new Promise((r) => setTimeout(r, 700))
        if (await isWebserverReachable(baseUrl)) {
          // Minimize digiCamControl window out of the way immediately after boot
          fetchTextWithTimeout(`${baseUrl}/?CMD=All_Minimize`, 1200).catch(
            () => {}
          )
          return { ok: true, message: 'DSLR Engine aktif' }
        }
      }

      return {
        ok: false,
        message: 'DSLR Engine dijalankan tapi Webserver belum merespons.'
      }
    } catch (err) {
      return {
        ok: false,
        message: `Gagal menjalankan DSLR Engine: ${err instanceof Error ? err.message : String(err)}`
      }
    }
  })().finally(() => {
    launchInFlight = null
  })

  return launchInFlight
}

/**
 * Politely closes digiCamControl when SWF exits by hiding Live View first and
 * sending a standard Windows WM_CLOSE (taskkill without /F) so digiCamControl
 * runs its own clean camera-release shutdown.
 */
export async function shutdownDslrSidecar(): Promise<void> {
  if (!launchedBySwf) return
  const pid = managedSidecarPid
  launchedBySwf = false
  managedSidecarPid = null

  await fetchTextWithTimeout(`${managedBaseUrl}/?CMD=LiveViewWnd_Hide`, 800).catch(
    () => {}
  )

  if (process.platform === 'win32') {
    const args = pid ? ['/PID', String(pid)] : ['/IM', 'CameraControl.exe']
    await execFileAsync('taskkill.exe', args, {
      timeout: 3000,
      windowsHide: true
    }).catch(() => {})
  }
}

export async function openDslrDownloadPage(): Promise<boolean> {
  await shell.openExternal(DIGICAMCONTROL_DOWNLOAD_URL)
  return true
}

export async function startDslrLiveView(
  rawBaseUrl?: string,
  autoLaunchApp = true
): Promise<{ ok: boolean; message: string }> {
  const baseUrl = normalizeBaseUrl(rawBaseUrl)

  let ping = await fetchTextWithTimeout(
    `${baseUrl}/?CMD=LiveViewWnd_Show`,
    1800
  )

  if (!ping.ok && autoLaunchApp) {
    const launched = await launchDslrBridgeApp(baseUrl)
    if (launched.ok) {
      ping = await fetchTextWithTimeout(
        `${baseUrl}/?CMD=LiveViewWnd_Show`,
        2000
      )
    }
  }

  if (!ping.ok) {
    return {
      ok: false,
      message: 'DSLR Engine belum aktif. Cek tab Perangkat atau kabel USB kamera.'
    }
  }

  await fetchTextWithTimeout(
    `${baseUrl}/?CMD=LiveView_Start`,
    1200
  ).catch(() => {})

  return { ok: true, message: 'Live View DSLR aktif' }
}

export async function stopDslrLiveView(rawBaseUrl?: string): Promise<boolean> {
  const baseUrl = normalizeBaseUrl(rawBaseUrl)
  await fetchTextWithTimeout(`${baseUrl}/?CMD=LiveViewWnd_Hide`, 1200).catch(
    () => {}
  )
  return true
}

export async function fetchDslrLiveViewFrame(
  rawBaseUrl?: string
): Promise<Uint8Array | null> {
  const baseUrl = normalizeBaseUrl(rawBaseUrl)
  const buf = await fetchBytesWithTimeout(
    `${baseUrl}/liveview.jpg?t=${Date.now()}`,
    1100
  )
  if (!isValidJpeg(buf)) return null
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
}

async function getLastCapturedName(baseUrl: string): Promise<string> {
  const res = await fetchTextWithTimeout(
    `${baseUrl}/?slc=get&param1=lastcaptured&param2=`,
    1500
  )
  if (!res.ok) return ''
  const val = res.text.trim().replace(/^["']|["']$/g, '')
  if (
    !val ||
    val === '?' ||
    /^error/i.test(val) ||
    val.toLowerCase() === 'ok'
  ) {
    return ''
  }
  return val
}

async function getSessionFolder(baseUrl: string): Promise<string> {
  const res = await fetchTextWithTimeout(
    `${baseUrl}/?slc=get&param1=session.folder&param2=`,
    1500
  )
  if (!res.ok) return ''
  return cleanSlcValue(res.text)
}

async function waitForFileReadable(
  filePath: string,
  retries = 8
): Promise<Buffer | null> {
  for (let i = 0; i < retries; i++) {
    try {
      const stat = await fs.stat(filePath)
      if (stat.size > 4096) {
        const buf = await fs.readFile(filePath)
        if (buf.length > 4096) return buf
      }
    } catch {
      // Wait for camera USB write flush
    }
    await new Promise((r) => setTimeout(r, 200))
  }
  return null
}

async function fetchCapturedBuffer(
  baseUrl: string,
  capturedRef: string,
  sessionFolder: string
): Promise<Buffer | null> {
  if (path.isAbsolute(capturedRef)) {
    const localBuf = await waitForFileReadable(capturedRef, 6)
    if (localBuf) return localBuf
  }

  const filename = path.basename(capturedRef)
  if (sessionFolder && filename) {
    const candidate = path.join(sessionFolder, filename)
    const localBuf = await waitForFileReadable(candidate, 6)
    if (localBuf) return localBuf
  }

  if (filename) {
    const httpBuf = await fetchBytesWithTimeout(
      `${baseUrl}/image/${encodeURIComponent(filename)}`,
      8000
    )
    if (isValidJpeg(httpBuf)) return httpBuf
  }

  const previewBuf = await fetchBytesWithTimeout(
    `${baseUrl}/preview.jpg?t=${Date.now()}`,
    5000
  )
  if (isValidJpeg(previewBuf)) return previewBuf

  return null
}

async function triggerAndDownloadRawDslr(options: {
  baseUrl: string
  captureNoAf: boolean
}): Promise<{ buffer: Buffer; sourceFilename: string }> {
  const { baseUrl, captureNoAf } = options

  const [beforeLast, sessionFolder] = await Promise.all([
    getLastCapturedName(baseUrl),
    getSessionFolder(baseUrl)
  ])

  const primaryUrl = captureNoAf
    ? `${baseUrl}/?CMD=CaptureNoAf`
    : `${baseUrl}/?CMD=Capture`

  let trig = await fetchTextWithTimeout(primaryUrl, 6000)
  if (!trig.ok || /^error/i.test(trig.text.trim())) {
    const fallbackUrl = captureNoAf
      ? `${baseUrl}/?slc=capturenoaf&param1=&param2=`
      : `${baseUrl}/?slc=capture&param1=&param2=`
    trig = await fetchTextWithTimeout(fallbackUrl, 6000)
  }

  if (!trig.ok) {
    throw new Error(
      'Gagal mengirim perintah shutter. Pastikan kamera USB terhubung.'
    )
  }

  const deadline = Date.now() + 14_000
  let capturedRef = ''
  let sawInProgress = false

  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 240))
    const current = await getLastCapturedName(baseUrl)
    if (!current) continue

    if (current === '-') {
      sawInProgress = true
      continue
    }

    if (current !== beforeLast || sawInProgress) {
      capturedRef = current
      break
    }
  }

  if (!capturedRef) {
    throw new Error(
      'Kamera tidak merespons hasil foto dalam 14 detik. Coba aktifkan Shutter Fokus: Tanpa AF.'
    )
  }

  await new Promise((r) => setTimeout(r, 180))
  const rawBuffer = await fetchCapturedBuffer(
    baseUrl,
    capturedRef,
    sessionFolder
  )

  if (!rawBuffer) {
    throw new Error(
      `Foto (${path.basename(capturedRef)}) berhasil dijepret, tapi gagal dibaca.`
    )
  }

  fetchTextWithTimeout(`${baseUrl}/?CMD=LiveViewWnd_Show`, 1200).catch(() => {})

  return {
    buffer: rawBuffer,
    sourceFilename: path.basename(capturedRef)
  }
}

export async function captureDslrPhoto(options: {
  baseUrl?: string
  captureNoAf?: boolean
  sessionId: string
  shotIndex: number
  eventId?: string | null
  mirror?: boolean
}): Promise<SavedCapture> {
  const baseUrl = normalizeBaseUrl(options.baseUrl)
  const { buffer } = await triggerAndDownloadRawDslr({
    baseUrl,
    captureNoAf: Boolean(options.captureNoAf)
  })

  const sessionDir = getSessionDir(options.sessionId, options.eventId)
  await fs.mkdir(sessionDir, { recursive: true })

  const stamp = Date.now()
  const filename = `dslr-shot-${options.shotIndex + 1}-${stamp}.jpg`
  const destPath = path.join(sessionDir, filename)

  let pipeline = sharp(buffer).rotate()
  if (options.mirror) {
    pipeline = pipeline.flop()
  }

  await pipeline
    .resize({ width: 2400, withoutEnlargement: true })
    .toColorspace('srgb')
    .jpeg({ quality: 94 })
    .toFile(destPath)

  const mediaUrl = options.eventId
    ? toMediaUrl(
        'events',
        path.join(options.eventId, 'sessions', options.sessionId, filename),
        stamp
      )
    : toMediaUrl('sessions', path.join(options.sessionId, filename), stamp)

  return {
    shotIndex: options.shotIndex,
    filePath: destPath,
    mediaUrl
  }
}

export async function testDslrCapture(options: {
  baseUrl?: string
  captureNoAf?: boolean
}): Promise<{
  ok: boolean
  message: string
  filename?: string
  width?: number
  height?: number
}> {
  try {
    const baseUrl = normalizeBaseUrl(options.baseUrl)
    const { buffer, sourceFilename } = await triggerAndDownloadRawDslr({
      baseUrl,
      captureNoAf: Boolean(options.captureNoAf)
    })
    const meta = await sharp(buffer).rotate().metadata()
    return {
      ok: true,
      filename: sourceFilename,
      width: meta.width,
      height: meta.height,
      message: `Sukses! ${sourceFilename} (${meta.width ?? '?'}×${meta.height ?? '?'} px)`
    }
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Gagal tes jepret DSLR'
    }
  }
}

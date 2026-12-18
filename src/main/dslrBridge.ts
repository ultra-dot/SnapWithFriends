import { execFile, spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import net from 'node:net'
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
    ['DisableNativeDrivers', 'false'],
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

function decodeChunkedBody(buf: Buffer): Buffer {
  const chunks: Buffer[] = []
  let offset = 0
  while (offset < buf.length) {
    const crlf = buf.indexOf('\r\n', offset)
    if (crlf === -1) break
    const sizeHex = buf.subarray(offset, crlf).toString('ascii').split(';')[0].trim()
    const size = Number.parseInt(sizeHex, 16)
    if (!Number.isFinite(size) || size <= 0) break
    const start = crlf + 2
    const end = Math.min(start + size, buf.length)
    chunks.push(buf.subarray(start, end))
    offset = end + 2
  }
  return Buffer.concat(chunks)
}

/**
 * Raw HTTP/1.1 GET over node:net.
 *
 * digiCamControl's WebServerModule.cs adds a duplicate `Content-Length` header
 * on every `/?slc=...` response (`context.Response.AddHeader("Content-Length", ...)`
 * alongside Griffin.Networking's own `Content-Length`), which Node.js `fetch()`
 * (undici) and `node:http` (llhttp) both reject with `HPE_UNEXPECTED_CONTENT_LENGTH`.
 * Reading directly over a local TCP socket cleanly tolerates duplicate headers.
 */
async function rawHttpGet(
  rawUrl: string,
  timeoutMs = 2000
): Promise<{ ok: boolean; status: number; body: Buffer; error?: string }> {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch (err) {
    return {
      ok: false,
      status: 0,
      body: Buffer.alloc(0),
      error: err instanceof Error ? err.message : 'Invalid URL'
    }
  }

  const host = parsed.hostname || '127.0.0.1'
  const port = parsed.port ? Number.parseInt(parsed.port, 10) : 80
  const reqPath = `${parsed.pathname || '/'}${parsed.search || ''}`

  return new Promise((resolve) => {
    let settled = false
    const chunks: Buffer[] = []
    let totalBytes = 0
    let headerEndIdx = -1
    let expectedBodyLen: number | null = null
    let isChunked = false

    const socket = net.createConnection({ host, port })

    const finish = (res: {
      ok: boolean
      status: number
      body: Buffer
      error?: string
    }) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.destroy()
      resolve(res)
    }

    const finalizeResponse = () => {
      const full = Buffer.concat(chunks, totalBytes)
      if (full.length === 0) {
        finish({ ok: false, status: 0, body: Buffer.alloc(0), error: 'Empty response' })
        return
      }
      const sep = full.indexOf('\r\n\r\n')
      const headerBuf = sep >= 0 ? full.subarray(0, sep) : full
      let bodyBuf: Buffer = sep >= 0 ? Buffer.from(full.subarray(sep + 4)) : Buffer.alloc(0)

      const headerText = headerBuf.toString('latin1')
      const statusMatch = headerText.match(/^HTTP\/\d\.\d\s+(\d{3})/i)
      const status = statusMatch ? Number.parseInt(statusMatch[1], 10) : 0

      if (isChunked) {
        bodyBuf = decodeChunkedBody(bodyBuf)
      } else if (expectedBodyLen !== null && bodyBuf.length > expectedBodyLen) {
        bodyBuf = Buffer.from(bodyBuf.subarray(0, expectedBodyLen))
      }

      finish({
        ok: status >= 200 && status < 300,
        status,
        body: bodyBuf
      })
    }

    const timer = setTimeout(() => {
      finish({ ok: false, status: 0, body: Buffer.alloc(0), error: 'Timeout' })
    }, timeoutMs)

    socket.on('connect', () => {
      const req =
        `GET ${reqPath} HTTP/1.1\r\n` +
        `Host: ${host}:${port}\r\n` +
        `Accept: */*\r\n` +
        `Connection: close\r\n\r\n`
      socket.write(req)
    })

    socket.on('data', (chunk: Buffer) => {
      chunks.push(chunk)
      totalBytes += chunk.length

      if (headerEndIdx === -1) {
        const joined = Buffer.concat(chunks, totalBytes)
        const sep = joined.indexOf('\r\n\r\n')
        if (sep !== -1) {
          headerEndIdx = sep
          const hdrs = joined.subarray(0, sep).toString('latin1')
          const clMatch = hdrs.match(/^content-length:\s*(\d+)/im)
          if (clMatch) {
            expectedBodyLen = Number.parseInt(clMatch[1], 10)
          }
          if (/^transfer-encoding:\s*chunked/im.test(hdrs)) {
            isChunked = true
          }
        }
      }

      if (
        headerEndIdx !== -1 &&
        expectedBodyLen !== null &&
        totalBytes >= headerEndIdx + 4 + expectedBodyLen
      ) {
        finalizeResponse()
      }
    })

    socket.on('end', () => {
      finalizeResponse()
    })

    socket.on('error', (err) => {
      finish({
        ok: false,
        status: 0,
        body: Buffer.alloc(0),
        error: err.message
      })
    })
  })
}

async function fetchTextWithTimeout(
  url: string,
  timeoutMs = 2000
): Promise<{ ok: boolean; status: number; text: string; error?: string }> {
  const res = await rawHttpGet(url, timeoutMs)
  return {
    ok: res.ok,
    status: res.status,
    text: res.body.toString('utf-8'),
    error: res.error
  }
}

async function fetchBytesWithTimeout(
  url: string,
  timeoutMs = 2500
): Promise<Buffer | null> {
  const res = await rawHttpGet(url, timeoutMs)
  if (!res.ok || res.body.length < 64) return null
  return res.body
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
  const devNameRes = await fetchTextWithTimeout(
    `${baseUrl}/?slc=get&param1=property.devicename&param2=`,
    1200
  )
  const readableName = cleanSlcValue(devNameRes.text)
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

  // Secondary check: some older Canon/Nikon bodies omit `list cameras` or `camera.name`,
  // yet still respond to property queries (ISO/battery) or stream Live View frames.
  if (cameras.length === 0) {
    if (liveViewAvailable) {
      activeCamera = 'Kamera USB Aktif'
      cameras.push(activeCamera)
    } else {
      const isoRes = await fetchTextWithTimeout(
        `${baseUrl}/?slc=get&param1=iso&param2=`,
        1000
      )
      const isoVal = cleanSlcValue(isoRes.text)
      if (isoVal && /^(\d+|auto)$/i.test(isoVal)) {
        activeCamera = 'Kamera USB Aktif'
        cameras.push(activeCamera)
      }
    }
  }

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
  // Match digiCamControl WebServerModule.cs order: let LiveViewWnd finish opening
  // before minimizing and switching to lightweight no-process live view streaming.
  await new Promise((r) => setTimeout(r, 350))
  await fetchTextWithTimeout(
    `${baseUrl}/?CMD=LiveView_NoProcess`,
    1000
  ).catch(() => {})
  await fetchTextWithTimeout(
    `${baseUrl}/?CMD=All_Minimize`,
    1000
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
  let buf = await fetchBytesWithTimeout(
    `${baseUrl}/liveview.jpg?t=${Date.now()}`,
    1100
  )
  if (!isValidJpeg(buf)) {
    buf = await fetchBytesWithTimeout(
      `${baseUrl}/liveviewwebcam.jpg?t=${Date.now()}`,
      1300
    )
  }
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
  const jsonRes = await fetchTextWithTimeout(`${baseUrl}/session.json`, 1500)
  if (jsonRes.ok && jsonRes.text.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(jsonRes.text) as { Folder?: string }
      if (parsed.Folder && typeof parsed.Folder === 'string') {
        return parsed.Folder.trim()
      }
    } catch {
      // fall through
    }
  }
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
    const lvCaptureRes = await fetchTextWithTimeout(
      `${baseUrl}/?CMD=LiveView_Capture`,
      6000
    )
    if (lvCaptureRes.ok && !/^error/i.test(lvCaptureRes.text.trim())) {
      trig = lvCaptureRes
    } else {
      const fallbackUrl = captureNoAf
        ? `${baseUrl}/?slc=capturenoaf&param1=&param2=`
        : `${baseUrl}/?slc=capture&param1=&param2=`
      trig = await fetchTextWithTimeout(fallbackUrl, 6000)
    }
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

  // Re-arm Live View cleanly so the next shot in the strip also streams frames
  // (Canon bodies like EOS 1100D pause Live View after mirror shutter release).
  void (async () => {
    await fetchTextWithTimeout(`${baseUrl}/?CMD=LiveViewWnd_Show`, 1200).catch(
      () => {}
    )
    await fetchTextWithTimeout(`${baseUrl}/?CMD=LiveView_Start`, 1200).catch(
      () => {}
    )
    await new Promise((r) => setTimeout(r, 300))
    await fetchTextWithTimeout(
      `${baseUrl}/?CMD=LiveView_NoProcess`,
      1000
    ).catch(() => {})
    await fetchTextWithTimeout(`${baseUrl}/?CMD=All_Minimize`, 1000).catch(
      () => {}
    )
  })()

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

export interface DslrDiagnosticReport {
  generatedAt: string
  summary: string
  reportText: string
  appLogPath: string
}

async function runReadOnlyPowerShell(
  script: string,
  timeoutMs = 5000
): Promise<string> {
  if (process.platform !== 'win32') return '(Non-Windows)'
  try {
    const { stdout, stderr } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      {
        timeout: timeoutMs,
        windowsHide: true,
        maxBuffer: 256 * 1024
      }
    )
    const out = (stdout || '').trim()
    if (out) return out
    const err = (stderr || '').trim()
    return err ? `(stderr) ${err.slice(0, 300)}` : '(tidak ada)'
  } catch (err) {
    return `(gagal query: ${err instanceof Error ? err.message : String(err)})`
  }
}

function summarizeBody(res: {
  ok: boolean
  status: number
  text: string
  error?: string
}): string {
  const clean = res.text.replace(/\s+/g, ' ').trim()
  const preview = clean.length > 180 ? `${clean.slice(0, 180)}...` : clean
  const errNote = res.error ? ` [${res.error}]` : ''
  return `HTTP ${res.status} (${res.ok ? 'OK' : 'FAIL'})${errNote} -> ${preview || '<kosong>'}`
}

/**
 * Collects a strictly read-only diagnostic snapshot so remote operators/clients
 * can copy-paste exact USB, process, HTTP API, and digiCamControl app.log traces.
 */
export async function getDslrDiagnostics(
  rawBaseUrl?: string
): Promise<DslrDiagnosticReport> {
  const generatedAt = new Date().toISOString()
  const baseUrl = normalizeBaseUrl(rawBaseUrl)
  const { executablePath, bundled } = await resolveDslrBridgeExecutable()

  let edsdkInfo = 'tidak dicek (engine path kosong)'
  let edsdkMissing = false
  if (executablePath) {
    const edsdkPath = path.join(path.dirname(executablePath), 'EDSDK.dll')
    try {
      const st = await fs.stat(edsdkPath)
      edsdkInfo = `ADA (${(st.size / 1024).toFixed(0)} KB)`
    } catch {
      edsdkInfo = 'HILANG! (kemungkinan terhapus antivirus)'
      edsdkMissing = true
    }
  }

  // 1. Live HTTP API probes (fast parallel timeouts)
  const [
    rootRes,
    listCamRes,
    camNameRes,
    camRes,
    isoRes,
    batteryRes,
    lastCapRes,
    folderRes,
    lvBytes
  ] = await Promise.all([
    fetchTextWithTimeout(`${baseUrl}/`, 1500),
    fetchTextWithTimeout(`${baseUrl}/?slc=list&param1=cameras&param2=`, 1500),
    fetchTextWithTimeout(
      `${baseUrl}/?slc=get&param1=property.devicename&param2=`,
      1500
    ),
    fetchTextWithTimeout(`${baseUrl}/?slc=get&param1=camera&param2=`, 1500),
    fetchTextWithTimeout(`${baseUrl}/?slc=get&param1=iso&param2=`, 1200),
    fetchTextWithTimeout(`${baseUrl}/?slc=get&param1=camera.battery&param2=`, 1200),
    fetchTextWithTimeout(`${baseUrl}/?slc=get&param1=lastcaptured&param2=`, 1200),
    fetchTextWithTimeout(`${baseUrl}/session.json`, 1200),
    fetchBytesWithTimeout(`${baseUrl}/liveview.jpg?t=${Date.now()}`, 1200)
  ])

  // 2. Read-only Windows USB / Imaging devices & potentially conflicting processes
  const [usbDevices, cameraProcesses] = await Promise.all([
    runReadOnlyPowerShell(
      `$d = Get-PnpDevice -PresentOnly -ErrorAction SilentlyContinue | Where-Object { ($_.Class -in @('Image','WPD','Camera')) -or ($_.FriendlyName -match 'Canon|EOS|Nikon|Sony|Fuji|Lumix|MTP|DSLR|1100D|Camera') }; if ($d) { $d | Select-Object Status, Class, FriendlyName, InstanceId | Format-Table -AutoSize | Out-String -Width 180 } else { '(tidak ada perangkat kamera/imaging terdeteksi di Windows)' }`
    ),
    runReadOnlyPowerShell(
      `$p = Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -match 'CameraControl|EOS|Canon|digiCam|dslrBooth|Nikon|ImagingEdge|Webcam|OBS|vMix|Snap' }; if ($p) { $p | Select-Object ProcessName, Id, MainWindowTitle | Format-Table -AutoSize | Out-String -Width 160 } else { '(tidak ada proses kamera aktif)' }`
    )
  ])

  // 3. Read digiCamControl settings.xml flags & app.log tail
  const programData = process.env.ProgramData || 'C:\\ProgramData'
  const settingsXmlPath = path.join(programData, 'digiCamControl', 'settings.xml')
  const appLogPath = path.join(programData, 'digiCamControl', 'Log', 'app.log')

  let settingsSummary = '(settings.xml tidak ditemukan)'
  try {
    const xml = await fs.readFile(settingsXmlPath, 'utf-8')
    const keys = [
      'UseWebserver',
      'WebserverPort',
      'AllowWebserverActions',
      'DisableNativeDrivers',
      'WebcamSupport',
      'StartMinimized',
      'MinimizeToTrayIcon'
    ]
    settingsSummary = keys
      .map((k) => {
        const m = xml.match(new RegExp(`<${k}>([^<]*)</${k}>`, 'i'))
        return `  ${k} = ${m ? m[1] : '<tidak ada>'}`
      })
      .join('\n')
  } catch {
    // ignore
  }

  let appLogTail = '(app.log belum ada / belum bisa dibaca)'
  try {
    const rawLog = await fs.readFile(appLogPath, 'utf-8')
    const lines = rawLog.split(/\r?\n/).filter((l) => l.trim().length > 0)
    appLogTail = lines.slice(-50).join('\n') || '(app.log kosong)'
  } catch {
    // ignore
  }

  // 4. Auto-diagnosis summary
  const hints: string[] = []
  if (edsdkMissing) {
    hints.push('EDSDK.dll hilang (kemungkinan dikarantina antivirus).')
  }
  if (/EOSUtility|EOS Utility|EOSUPNPSV|Canon/i.test(cameraProcesses)) {
    hints.push(
      'Terdeteksi aplikasi Canon (EOS Utility) berjalan di background — wajib ditutup total karena mengunci port USB.'
    )
  }
  if (!rootRes.ok && !listCamRes.ok) {
    hints.push('Webserver DSLR Engine tidak merespons di ' + baseUrl + '.')
  }
  if (!/Canon|EOS|Nikon|Sony|Fuji|1100D/i.test(usbDevices)) {
    hints.push(
      'Windows belum mendeteksi kamera DSLR di USB — cek kabel data Mini-USB, coba colok langsung ke port USB 2.0 (jangan hub), pastikan kamera menyala.'
    )
  } else if (/Error|Degraded|Unknown/i.test(usbDevices)) {
    hints.push('Kamera terlihat di Windows tapi status driver bermasalah (Error).')
  }
  if (/WIA_ERROR_BUSY|EDS_ERR_DEVICE_BUSY|Unable to connect/i.test(appLogTail)) {
    hints.push('Log engine mencatat DEVICE BUSY / gagal koneksi — tutup app kamera lain lalu cabut-colok USB.')
  }
  if (hints.length === 0) {
    hints.push('Engine aktif.')
  }

  const summary = hints.join(' ')
  const reportText = [
    '=== SNAP WITH FRIENDS — DSLR DIAGNOSTIC LOG ===',
    `Waktu         : ${generatedAt}`,
    `App Version   : ${app.getVersion()}`,
    `OS            : ${process.platform} ${os.release()} (${os.arch()})`,
    `Engine Path   : ${executablePath ?? 'TIDAK DITEMUKAN'} (${bundled ? 'Bundled' : 'System'})`,
    `EDSDK.dll     : ${edsdkInfo}`,
    `Base URL      : ${baseUrl}`,
    `Diagnosa Awal : ${summary}`,
    '',
    '--- [1] HTTP API PROBE ---',
    `GET /                      : HTTP ${rootRes.status} (${rootRes.ok ? 'OK' : 'FAIL'}, ${rootRes.text.length} bytes)`,
    `GET list cameras           : ${summarizeBody(listCamRes)}`,
    `GET property.devicename    : ${summarizeBody(camNameRes)}`,
    `GET camera                 : ${summarizeBody(camRes)}`,
    `GET iso                    : ${summarizeBody(isoRes)}`,
    `GET camera.battery         : ${summarizeBody(batteryRes)}`,
    `GET lastcaptured           : ${summarizeBody(lastCapRes)}`,
    `GET /session.json          : ${summarizeBody(folderRes)}`,
    `GET /liveview.jpg          : ${lvBytes ? `${lvBytes.length} bytes (valid JPEG: ${isValidJpeg(lvBytes)})` : 'null / gagal'}`,
    '',
    '--- [2] WINDOWS USB / IMAGING DEVICES ---',
    usbDevices,
    '',
    '--- [3] PROSES KAMERA AKTIF ---',
    cameraProcesses,
    '',
    `--- [4] SETTINGS (${settingsXmlPath}) ---`,
    settingsSummary,
    '',
    `--- [5] ENGINE LOG TAIL (${appLogPath}) ---`,
    appLogTail,
    '=== END OF LOG ==='
  ].join('\n')

  return {
    generatedAt,
    summary,
    reportText,
    appLogPath
  }
}

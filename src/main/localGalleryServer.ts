import fs from 'node:fs'
import fsp from 'node:fs/promises'
import http from 'node:http'
import type { UploadJobRecord } from '../shared/types'
import { loadSettings } from './settingsStore'
import { getUploadJobByCode, listUploadJobs } from './uploadQueueDb'

export interface GalleryMediaItemPayload {
  id: string
  url: string
  filename: string
  label: string
}

export interface GallerySessionPayload {
  code: string
  eventName: string
  eventDate: string
  venue: string
  expiresAt: string
  printStrip: GalleryMediaItemPayload
  gif: GalleryMediaItemPayload | null
  rawPhotos: GalleryMediaItemPayload[]
}

let server: http.Server | null = null
let activePort: number | null = null

function setCorsHeaders(res: http.ServerResponse): void {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Accept')
}

function sendJson(
  res: http.ServerResponse,
  statusCode: number,
  body: unknown
): void {
  const payload = JSON.stringify(body)
  setCorsHeaders(res)
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload)
  })
  res.end(payload)
}

function sendHtml(
  res: http.ServerResponse,
  statusCode: number,
  html: string
): void {
  setCorsHeaders(res)
  res.writeHead(statusCode, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': Buffer.byteLength(html)
  })
  res.end(html)
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function renderIndexHtml(host: string, jobs: UploadJobRecord[]): string {
  const rows =
    jobs.length === 0
      ? `<p class="muted">Belum ada sesi foto di antrean lokal. Selesaikan 1 sesi foto lalu klik <strong>Cetak</strong> di aplikasi SWF.</p>`
      : `<div class="list">${jobs
          .map(
            (j) => `
          <div class="card">
            <div>
              <div class="code">${escapeHtml(j.sessionId)}</div>
              <div class="meta">${escapeHtml(j.eventName)} · ${escapeHtml(j.frameName)} · ${escapeHtml(j.eventDate)}</div>
            </div>
            <div class="actions">
              <a class="btn primary" href="/g/${encodeURIComponent(j.sessionId)}">Buka Galeri</a>
              <a class="btn" href="/sessions/${encodeURIComponent(j.sessionId)}">JSON API</a>
            </div>
          </div>`
          )
          .join('')}</div>`

  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>SWF Local Gallery Server</title>
  <style>
    body{font-family:Inter,system-ui,sans-serif;background:#EFEFED;color:#141414;margin:0;padding:32px 20px}
    .wrap{max-width:720px;margin:0 auto}
    h1{font-size:24px;margin:0 0 6px;letter-spacing:-.02em}
    .muted{color:#666;font-size:13px;margin:0 0 24px}
    .env{background:#fff;border:1px solid #DCDCD8;border-radius:10px;padding:14px 16px;font-family:ui-monospace,monospace;font-size:13px;margin-bottom:24px}
    .list{display:flex;flex-direction:column;gap:10px}
    .card{background:#fff;border:1px solid #DCDCD8;border-radius:10px;padding:14px 16px;display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}
    .code{font-family:ui-monospace,monospace;font-weight:700;font-size:15px}
    .meta{color:#666;font-size:12px;margin-top:3px}
    .actions{display:flex;gap:8px}
    .btn{display:inline-block;padding:8px 14px;border-radius:8px;font-size:12px;font-weight:600;text-decoration:none;border:1px solid #D4D4D0;color:#141414;background:#fff}
    .btn.primary{background:#141414;color:#fff;border-color:#141414}
  </style>
</head>
<body>
  <div class="wrap">
    <h1>Snap With Friends — Local Gallery Server</h1>
    <p class="muted">Server lokal aktif di <strong>http://${escapeHtml(host)}</strong>. Total sesi tersimpan: ${jobs.length}</p>
    <div class="env">GALLERY_API_BASE_URL=http://${escapeHtml(host)}</div>
    ${rows}
  </div>
</body>
</html>`
}

function renderGalleryHtml(payload: GallerySessionPayload): string {
  const rawsHtml =
    payload.rawPhotos.length === 0
      ? ''
      : `<h2>Foto Individual (${payload.rawPhotos.length} Pose)</h2>
         <div class="grid">
           ${payload.rawPhotos
             .map(
               (p) => `
             <div class="pose-card">
               <img src="${escapeHtml(p.url)}" alt="${escapeHtml(p.label)}" loading="lazy" />
               <div class="pose-foot">
                 <span>${escapeHtml(p.label)}</span>
                 <a class="btn" href="${escapeHtml(p.url)}" download="${escapeHtml(p.filename)}">Unduh</a>
               </div>
             </div>`
             )
             .join('')}
         </div>`

  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(payload.code)} — ${escapeHtml(payload.eventName)}</title>
  <style>
    body{font-family:Inter,system-ui,sans-serif;background:#EFEFED;color:#141414;margin:0;padding:28px 18px}
    .wrap{max-width:760px;margin:0 auto}
    .top{display:flex;justify-content:space-between;align-items:flex-end;gap:12px;flex-wrap:wrap;margin-bottom:20px}
    h1{font-size:24px;margin:0;letter-spacing:-.02em}
    h2{font-size:16px;margin:28px 0 12px}
    .meta{color:#666;font-size:13px;margin-top:4px}
    .strip-box{background:#fff;border:1px solid #DCDCD8;border-radius:12px;padding:20px;text-align:center}
    .strip-box img{max-height:540px;max-width:100%;border-radius:4px;box-shadow:0 14px 36px rgba(0,0,0,.16)}
    .strip-actions{margin-top:16px;display:flex;justify-content:center;gap:10px;flex-wrap:wrap}
    .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:12px}
    .pose-card{background:#fff;border:1px solid #DCDCD8;border-radius:10px;overflow:hidden}
    .pose-card img{width:100%;aspect-ratio:4/3;object-fit:cover;display:block}
    .pose-foot{display:flex;justify-content:space-between;align-items:center;padding:10px 12px;font-size:12px;font-weight:600}
    .btn{display:inline-block;padding:8px 14px;border-radius:8px;font-size:12px;font-weight:600;text-decoration:none;border:1px solid #D4D4D0;color:#141414;background:#fff}
    .btn.primary{background:#141414;color:#fff;border-color:#141414;padding:10px 18px;font-size:13px}
  </style>
</head>
<body>
  <div class="wrap">
    <div class="top">
      <div>
        <h1>${escapeHtml(payload.eventName)}</h1>
        <div class="meta">${escapeHtml(payload.code)} · ${escapeHtml(payload.eventDate)}${payload.venue ? ` · ${escapeHtml(payload.venue)}` : ''}</div>
      </div>
      <a class="btn" href="/">← Semua Sesi</a>
    </div>
    <div class="strip-box">
      <img src="${escapeHtml(payload.printStrip.url)}" alt="${escapeHtml(payload.printStrip.label)}" />
      <div class="strip-actions">
        <a class="btn primary" href="${escapeHtml(payload.printStrip.url)}" download="${escapeHtml(payload.printStrip.filename)}">Unduh ${escapeHtml(payload.printStrip.label)}</a>
        <a class="btn" href="/sessions/${encodeURIComponent(payload.code)}">Lihat JSON API</a>
      </div>
    </div>
    ${rawsHtml}
  </div>
</body>
</html>`
}

const ID_DAYS = [
  'Minggu',
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu'
] as const

const ID_MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember'
] as const

export function formatIndonesianDeadlineWib(createdAtIso: string, days = 7): string {
  const base = new Date(createdAtIso)
  const validBase = Number.isNaN(base.getTime()) ? new Date() : base
  const expiresUtc = new Date(validBase.getTime() + days * 24 * 60 * 60 * 1000)
  const wib = new Date(expiresUtc.getTime() + 7 * 60 * 60 * 1000)
  const hh = String(wib.getUTCHours()).padStart(2, '0')
  const mm = String(wib.getUTCMinutes()).padStart(2, '0')
  return `Tersedia hingga ${ID_DAYS[wib.getUTCDay()]}, ${wib.getUTCDate()} ${ID_MONTHS[wib.getUTCMonth()]} ${wib.getUTCFullYear()}, ${hh}.${mm} WIB`
}

export function buildGallerySessionPayload(
  job: UploadJobRecord,
  options: {
    stripUrl: string
    rawPhotoUrls: string[]
    liveVideoUrl?: string | null
    liveVideoExt?: 'mp4' | 'webm'
  }
): GallerySessionPayload {
  const code = job.sessionId.toUpperCase()
  const ext = options.liveVideoExt ?? 'mp4'
  return {
    code,
    eventName: job.eventName || 'Snap With Friends',
    eventDate: job.eventDate,
    venue: job.venue || '',
    expiresAt: formatIndonesianDeadlineWib(job.createdAt, 7),
    printStrip: {
      id: `strip-${code}`,
      url: options.stripUrl,
      filename: `${code}-photo-strip.jpg`,
      label: job.stripLabel || 'Photo Strip · 2×6'
    },
    gif: options.liveVideoUrl
      ? {
          id: `live-${code}`,
          url: options.liveVideoUrl,
          filename: `${code}-live-photo.${ext}`,
          label: `Live Photo · ${ext.toUpperCase()}`
        }
      : null,
    rawPhotos: options.rawPhotoUrls.map((url, idx) => {
      const num = String(idx + 1).padStart(2, '0')
      return {
        id: `raw-${idx + 1}`,
        url,
        filename: `${code}-pose-${num}.jpg`,
        label: `Pose ${num}`
      }
    })
  }
}

async function handleRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse
): Promise<void> {
  const method = (req.method ?? 'GET').toUpperCase()
  setCorsHeaders(res)

  if (method === 'OPTIONS') {
    res.writeHead(204)
    res.end()
    return
  }

  if (method !== 'GET' && method !== 'HEAD') {
    sendJson(res, 405, { error: 'Method not allowed' })
    return
  }

  const host = req.headers.host || `localhost:${activePort ?? 4000}`
  const parsedUrl = new URL(req.url || '/', `http://${host}`)
  const pathname = parsedUrl.pathname.replace(/\/+$/, '') || '/'

  // GET / — HTML dashboard for browsers, JSON health for API clients
  if (pathname === '/') {
    const accept = String(req.headers.accept ?? '')
    if (accept.includes('text/html')) {
      sendHtml(res, 200, renderIndexHtml(host, listUploadJobs(50)))
      return
    }
    sendJson(res, 200, {
      ok: true,
      service: 'swf-local-gallery',
      port: activePort,
      sessionsCount: listUploadJobs(500).length
    })
    return
  }

  // GET /health
  if (pathname === '/health') {
    sendJson(res, 200, {
      ok: true,
      service: 'swf-local-gallery',
      port: activePort,
      sessionsCount: listUploadJobs(500).length
    })
    return
  }

  // GET /g/:kode — Built-in local preview gallery (works without Next.js running)
  const galleryMatch = pathname.match(/^\/g\/([^/]+)$/)
  if (galleryMatch) {
    const kode = decodeURIComponent(galleryMatch[1]).trim().toUpperCase()
    const job = getUploadJobByCode(kode)
    if (!job) {
      sendHtml(
        res,
        404,
        renderIndexHtml(host, listUploadJobs(50))
      )
      return
    }
    const settings = await loadSettings()
    const baseUrl = `http://${host}`
    const encodedCode = encodeURIComponent(job.sessionId)
    const stripUrl = `${baseUrl}/files/${encodedCode}/strip.jpg`
    const rawUrls: string[] = []
    if (settings.cloudSync.includeRawPhotos) {
      for (let i = 0; i < job.rawPhotoPaths.length; i++) {
        const num = String(i + 1).padStart(2, '0')
        rawUrls.push(`${baseUrl}/files/${encodedCode}/pose-${num}.jpg`)
      }
    }
    const liveExt: 'mp4' | 'webm' = job.liveVideoPath?.toLowerCase().endsWith('.webm')
      ? 'webm'
      : 'mp4'
    const liveVideoUrl = job.liveVideoPath
      ? `${baseUrl}/files/${encodedCode}/live-photo.${liveExt}`
      : null
    const payload = buildGallerySessionPayload(job, {
      stripUrl,
      rawPhotoUrls: rawUrls,
      liveVideoUrl,
      liveVideoExt: liveExt
    })
    sendHtml(res, 200, renderGalleryHtml(payload))
    return
  }

  // GET /sessions (convenience debug list)
  if (pathname === '/sessions') {
    const jobs = listUploadJobs(50)
    sendJson(res, 200, {
      sessions: jobs.map((j) => ({
        code: j.sessionId,
        eventName: j.eventName,
        eventDate: j.eventDate,
        status: j.status,
        rawCount: j.rawPhotoPaths.length,
        createdAt: j.createdAt
      }))
    })
    return
  }

  // GET /sessions/:kode — exact contract from GALLERY-INTEGRATION.md
  const sessionMatch = pathname.match(/^\/sessions\/([^/]+)$/)
  if (sessionMatch) {
    const kode = decodeURIComponent(sessionMatch[1]).trim().toUpperCase()
    const job = getUploadJobByCode(kode)
    if (!job) {
      sendJson(res, 404, { error: 'Session not found' })
      return
    }

    const settings = await loadSettings()
    const baseUrl = `http://${host}`
    const encodedCode = encodeURIComponent(job.sessionId)
    const stripUrl = `${baseUrl}/files/${encodedCode}/strip.jpg`

    const rawUrls: string[] = []
    if (settings.cloudSync.includeRawPhotos) {
      for (let i = 0; i < job.rawPhotoPaths.length; i++) {
        const num = String(i + 1).padStart(2, '0')
        rawUrls.push(`${baseUrl}/files/${encodedCode}/pose-${num}.jpg`)
      }
    }

    const liveExt: 'mp4' | 'webm' = job.liveVideoPath?.toLowerCase().endsWith('.webm')
      ? 'webm'
      : 'mp4'
    const liveVideoUrl = job.liveVideoPath
      ? `${baseUrl}/files/${encodedCode}/live-photo.${liveExt}`
      : null

    const payload = buildGallerySessionPayload(job, {
      stripUrl,
      rawPhotoUrls: rawUrls,
      liveVideoUrl,
      liveVideoExt: liveExt
    })
    sendJson(res, 200, payload)
    return
  }

  // GET /files/:kode/:filename — serves strip.jpg, live-photo.mp4/.webm, or pose-01.jpg..pose-NN.jpg
  const fileMatch = pathname.match(/^\/files\/([^/]+)\/([^/]+)$/)
  if (fileMatch) {
    const kode = decodeURIComponent(fileMatch[1]).trim().toUpperCase()
    const filename = decodeURIComponent(fileMatch[2]).trim().toLowerCase()
    const job = getUploadJobByCode(kode)
    if (!job) {
      sendJson(res, 404, { error: 'Session not found' })
      return
    }

    let targetFilePath: string | null = null
    let contentType = 'image/jpeg'
    if (filename === 'strip.jpg') {
      targetFilePath = job.stripPath
    } else if (filename === 'live-photo.mp4' || filename === 'live-photo.webm') {
      targetFilePath = job.liveVideoPath ?? null
      contentType = filename.endsWith('.webm') ? 'video/webm' : 'video/mp4'
    } else {
      const poseMatch = filename.match(/^pose-(\d+)\.jpg$/)
      if (poseMatch) {
        const idx = Number.parseInt(poseMatch[1], 10) - 1
        if (idx >= 0 && idx < job.rawPhotoPaths.length) {
          targetFilePath = job.rawPhotoPaths[idx]
        }
      }
    }

    if (!targetFilePath) {
      sendJson(res, 404, { error: 'File not found' })
      return
    }

    try {
      const stat = await fsp.stat(targetFilePath)
      setCorsHeaders(res)
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': stat.size,
        'Cache-Control': 'public, max-age=3600',
        'Content-Disposition': `inline; filename="${job.sessionId}-${filename}"`
      })
      if (method === 'HEAD') {
        res.end()
        return
      }
      fs.createReadStream(targetFilePath).pipe(res)
      return
    } catch {
      sendJson(res, 404, { error: 'File no longer available on disk' })
      return
    }
  }

  sendJson(res, 404, { error: 'Not found' })
}

export async function startLocalGalleryServer(port: number): Promise<boolean> {
  const safePort = Math.max(1024, Math.min(65535, Math.round(port || 4000)))
  if (server && activePort === safePort) {
    return true
  }

  await stopLocalGalleryServer()

  return new Promise((resolve) => {
    const nextServer = http.createServer((req, res) => {
      handleRequest(req, res).catch(() => {
        if (!res.headersSent) {
          sendJson(res, 500, { error: 'Internal server error' })
        }
      })
    })

    let settled = false
    const finish = (ok: boolean) => {
      if (settled) return
      settled = true
      resolve(ok)
    }

    nextServer.once('listening', () => {
      server = nextServer
      activePort = safePort
      finish(true)
    })

    // Prefer dual-stack (:: with ipv6Only=false) so both localhost (::1 / 127.0.0.1) and LAN IPv4 work on Windows
    nextServer.once('error', () => {
      nextServer.once('error', () => {
        server = null
        activePort = null
        finish(false)
      })
      nextServer.listen(safePort, '0.0.0.0')
    })

    nextServer.listen({ port: safePort, host: '::', ipv6Only: false })
  })
}

export async function stopLocalGalleryServer(): Promise<void> {
  if (!server) {
    activePort = null
    return
  }

  const closing = server
  server = null
  activePort = null

  await new Promise<void>((resolve) => {
    closing.close(() => resolve())
  })
}

export async function syncLocalGalleryServerWithSettings(): Promise<void> {
  const settings = await loadSettings()
  if (settings.cloudSync.localServerEnabled) {
    await startLocalGalleryServer(settings.cloudSync.localServerPort)
  } else {
    await stopLocalGalleryServer()
  }
}

export function getLocalServerStatus(): {
  running: boolean
  url: string | null
  port: number | null
} {
  return {
    running: server !== null && activePort !== null,
    url: activePort !== null ? `http://localhost:${activePort}` : null,
    port: activePort
  }
}

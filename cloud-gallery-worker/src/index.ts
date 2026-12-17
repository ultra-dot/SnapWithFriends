export interface Env {
  SWF_BUCKET: R2Bucket
  /** Secret via `npx wrangler secret put GALLERY_API_KEY` (dipakai booth & Next.js) */
  GALLERY_API_KEY?: string
  /** Base URL publik API ini, contoh: https://api.swfriends.my.id */
  PUBLIC_BASE_URL?: string
}

interface GalleryMediaItem {
  id: string
  url: string
  filename: string
  label: string
}

interface GallerySessionMeta {
  code: string
  eventName: string
  eventDate: string
  venue: string
  expiresAt: string
  printStrip: GalleryMediaItem
  gif: null
  rawPhotos: GalleryMediaItem[]
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, POST, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept, x-booth-api-key'
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS
    }
  })
}

function getBaseUrl(request: Request, env: Env): string {
  const configured = env.PUBLIC_BASE_URL?.trim().replace(/\/+$/, '')
  if (configured) return configured
  const url = new URL(request.url)
  return `${url.protocol}//${url.host}`
}

function sanitizeCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 32)
}

function sanitizeFilename(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .slice(0, 64)
}

function verifyApiKey(request: Request, env: Env): boolean {
  const expected = env.GALLERY_API_KEY?.trim()
  if (!expected) return true

  const auth = request.headers.get('Authorization')?.trim() ?? ''
  const bearer = auth.toLowerCase().startsWith('bearer ')
    ? auth.slice(7).trim()
    : ''
  const boothKey = request.headers.get('x-booth-api-key')?.trim() ?? ''

  return bearer === expected || boothKey === expected
}

async function signUploadToken(
  secret: string,
  code: string,
  filename: string,
  exp: number
): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )
  const msg = new TextEncoder().encode(`${code}:${filename}:${exp}`)
  const sig = await crypto.subtle.sign('HMAC', key, msg)
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

async function verifyUploadToken(
  secret: string | undefined,
  code: string,
  filename: string,
  url: URL
): Promise<boolean> {
  const trimmed = secret?.trim()
  if (!trimmed) return true
  const exp = Number(url.searchParams.get('exp') ?? '0')
  const sig = url.searchParams.get('sig') ?? ''
  if (!exp || Date.now() > exp || !sig) return false
  const expected = await signUploadToken(trimmed, code, filename, exp)
  return expected === sig
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const method = request.method.toUpperCase()
    if (method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS })
    }

    const url = new URL(request.url)
    const pathname = url.pathname.replace(/\/+$/, '') || '/'
    const baseUrl = getBaseUrl(request, env)

    // 1. Health check
    if ((method === 'GET' || method === 'HEAD') && (pathname === '/' || pathname === '/health')) {
      return jsonResponse({
        ok: true,
        service: 'swf-cloud-gallery',
        domain: 'swfriends.my.id'
      })
    }

    // 2. GET /sessions/:kode — Kontrak GALLERY-INTEGRATION.md untuk Next.js /g/[kode]
    const sessionGetMatch = pathname.match(/^\/sessions\/([^/]+)$/)
    if (method === 'GET' && sessionGetMatch) {
      if (!verifyApiKey(request, env)) {
        return jsonResponse({ error: 'Unauthorized' }, 401)
      }
      const code = sanitizeCode(decodeURIComponent(sessionGetMatch[1]))
      if (!code) {
        return jsonResponse({ error: 'Session not found' }, 404)
      }

      const metaObj = await env.SWF_BUCKET.get(`sessions/${code}/meta.json`)
      if (!metaObj) {
        return jsonResponse({ error: 'Session not found' }, 404)
      }

      const metaText = await metaObj.text()
      return new Response(metaText, {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=60',
          ...CORS_HEADERS
        }
      })
    }

    // 3. GET /files/:kode/:filename — Public JPEG serving + CORS untuk download browser/HP
    const fileMatch = pathname.match(/^\/files\/([^/]+)\/([^/]+)$/)
    if ((method === 'GET' || method === 'HEAD') && fileMatch) {
      const code = sanitizeCode(decodeURIComponent(fileMatch[1]))
      const filename = sanitizeFilename(decodeURIComponent(fileMatch[2]))
      if (!code || !filename) {
        return jsonResponse({ error: 'File not found' }, 404)
      }

      const obj = await env.SWF_BUCKET.get(`sessions/${code}/${filename}`)
      if (!obj) {
        return jsonResponse({ error: 'File not found' }, 404)
      }

      const headers = new Headers(CORS_HEADERS)
      headers.set('Content-Type', obj.httpMetadata?.contentType || 'image/jpeg')
      headers.set('Cache-Control', 'public, max-age=86400, immutable')
      headers.set('Content-Disposition', `inline; filename="${code}-${filename}"`)
      headers.set('ETag', obj.httpEtag)

      return new Response(method === 'HEAD' ? null : obj.body, {
        status: 200,
        headers
      })
    }

    // 4. POST /sessions — REST Multipart Upload (Protokol "REST /sessions" dari Desktop App)
    if (method === 'POST' && pathname === '/sessions') {
      if (!verifyApiKey(request, env)) {
        return jsonResponse({ error: 'Unauthorized' }, 401)
      }

      const form = await request.formData()
      const rawMeta = form.get('metadata')
      if (typeof rawMeta !== 'string') {
        return jsonResponse({ error: 'Missing metadata JSON field' }, 400)
      }

      const parsed = JSON.parse(rawMeta) as {
        code: string
        eventName?: string
        eventDate?: string
        venue?: string
        stripLabel?: string
        expiresAt?: string
      }

      const code = sanitizeCode(parsed.code || '')
      if (!code) {
        return jsonResponse({ error: 'Invalid session code' }, 400)
      }

      const isFileBlob = (v: unknown): v is Blob =>
        typeof v === 'object' && v !== null && typeof (v as Blob).arrayBuffer === 'function'

      const stripEntry: unknown = form.get('strip')
      if (!isFileBlob(stripEntry)) {
        return jsonResponse({ error: 'Missing strip image file' }, 400)
      }

      // Upload strip.jpg ke R2
      await env.SWF_BUCKET.put(
        `sessions/${code}/strip.jpg`,
        await stripEntry.arrayBuffer(),
        {
          httpMetadata: { contentType: 'image/jpeg' }
        }
      )

      // Upload pose-01.jpg..pose-NN.jpg ke R2
      const rawEntries: Blob[] = (form.getAll('rawPhotos') as unknown[]).filter(
        isFileBlob
      )
      const rawPhotos: GalleryMediaItem[] = []

      for (let i = 0; i < rawEntries.length; i++) {
        const num = String(i + 1).padStart(2, '0')
        const filename = `pose-${num}.jpg`
        await env.SWF_BUCKET.put(
          `sessions/${code}/${filename}`,
          await rawEntries[i].arrayBuffer(),
          {
            httpMetadata: { contentType: 'image/jpeg' }
          }
        )
        rawPhotos.push({
          id: `raw-${i + 1}`,
          url: `${baseUrl}/files/${encodeURIComponent(code)}/${filename}`,
          filename: `${code}-pose-${num}.jpg`,
          label: `Pose ${num}`
        })
      }

      const meta: GallerySessionMeta = {
        code,
        eventName: parsed.eventName || 'Snap With Friends',
        eventDate: parsed.eventDate || '',
        venue: parsed.venue || '',
        expiresAt: parsed.expiresAt || 'Tersedia 30 hari',
        printStrip: {
          id: `strip-${code}`,
          url: `${baseUrl}/files/${encodeURIComponent(code)}/strip.jpg`,
          filename: `${code}-photo-strip.jpg`,
          label: parsed.stripLabel || 'Photo Strip · 2×6'
        },
        gif: null,
        rawPhotos
      }

      await env.SWF_BUCKET.put(
        `sessions/${code}/meta.json`,
        JSON.stringify(meta),
        {
          httpMetadata: { contentType: 'application/json; charset=utf-8' }
        }
      )

      return jsonResponse({ ok: true, session: meta }, 200)
    }

    // 5. Protokol Presigned API ("Presigned R2/S3" dari Desktop App): init -> PUT -> complete
    if (method === 'POST' && pathname === '/api/sessions/init') {
      if (!verifyApiKey(request, env)) {
        return jsonResponse({ error: 'Unauthorized' }, 401)
      }

      const body = (await request.json()) as {
        code: string
        files: Array<{ id: string; filename: string }>
      }
      const code = sanitizeCode(body.code || '')
      if (!code || !Array.isArray(body.files)) {
        return jsonResponse({ error: 'Invalid init payload' }, 400)
      }

      const exp = Date.now() + 10 * 60 * 1000 // valid 10 menit
      const uploads = await Promise.all(
        body.files.map(async (f) => {
          const safeFile = sanitizeFilename(f.filename)
          const sig = env.GALLERY_API_KEY?.trim()
            ? await signUploadToken(env.GALLERY_API_KEY.trim(), code, safeFile, exp)
            : ''
          const qs = sig ? `?exp=${exp}&sig=${sig}` : ''
          return {
            id: f.id,
            uploadUrl: `${baseUrl}/upload/${encodeURIComponent(code)}/${encodeURIComponent(safeFile)}${qs}`,
            publicUrl: `${baseUrl}/files/${encodeURIComponent(code)}/${encodeURIComponent(safeFile)}`
          }
        })
      )

      return jsonResponse({ code, uploads }, 200)
    }

    const uploadPutMatch = pathname.match(/^\/upload\/([^/]+)\/([^/]+)$/)
    if (method === 'PUT' && uploadPutMatch) {
      const code = sanitizeCode(decodeURIComponent(uploadPutMatch[1]))
      const filename = sanitizeFilename(decodeURIComponent(uploadPutMatch[2]))
      const allowed =
        verifyApiKey(request, env) ||
        (await verifyUploadToken(env.GALLERY_API_KEY, code, filename, url))

      if (!allowed) {
        return jsonResponse({ error: 'Invalid or expired upload signature' }, 401)
      }

      const bytes = await request.arrayBuffer()
      await env.SWF_BUCKET.put(`sessions/${code}/${filename}`, bytes, {
        httpMetadata: {
          contentType: request.headers.get('Content-Type') || 'image/jpeg'
        }
      })

      return jsonResponse({ ok: true, key: `sessions/${code}/${filename}` }, 200)
    }

    if (method === 'POST' && pathname === '/api/sessions/complete') {
      if (!verifyApiKey(request, env)) {
        return jsonResponse({ error: 'Unauthorized' }, 401)
      }

      const meta = (await request.json()) as GallerySessionMeta
      const code = sanitizeCode(meta.code || '')
      if (!code) {
        return jsonResponse({ error: 'Invalid session code' }, 400)
      }

      meta.code = code
      await env.SWF_BUCKET.put(
        `sessions/${code}/meta.json`,
        JSON.stringify(meta),
        {
          httpMetadata: { contentType: 'application/json; charset=utf-8' }
        }
      )

      return jsonResponse({ ok: true, code }, 200)
    }

    return jsonResponse({ error: 'Not found' }, 404)
  }
}

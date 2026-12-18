import fs from 'node:fs/promises'
import path from 'node:path'
import { protocol } from 'electron'
import { getAppPaths } from './paths'

const MIME_MAP: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime'
}

export function registerMediaScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'media',
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true
      }
    }
  ])
}

export function toMediaUrl(
  category: 'frames' | 'sessions' | 'mock-prints' | 'events' | 'branding',
  relativePath: string,
  cacheBust?: string | number
): string {
  const normalized = relativePath.split(path.sep).join('/').replace(/^\/+/, '')
  const encoded = normalized
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
  const query = cacheBust !== undefined ? `?v=${cacheBust}` : ''
  return `media://${category}/${encoded}${query}`
}

export function setupMediaProtocolHandler(): void {
  protocol.handle('media', async (request) => {
    try {
      const url = new URL(request.url)
      const category = url.hostname
      const decodedPath = decodeURIComponent(url.pathname).replace(/^\/+/, '')

      const paths = getAppPaths()
      let baseDir: string
      if (category === 'frames') {
        baseDir = paths.framesDir
      } else if (category === 'sessions') {
        baseDir = paths.sessionsDir
      } else if (category === 'mock-prints') {
        baseDir = paths.mockPrintsDir
      } else if (category === 'events') {
        baseDir = paths.eventsDir
      } else if (category === 'branding') {
        baseDir = paths.brandingDir
      } else {
        return new Response('Unknown media category', { status: 400 })
      }

      const resolvedBase = path.resolve(baseDir)
      const resolvedTarget = path.resolve(baseDir, decodedPath)

      // Strict path-traversal guard
      if (
        !resolvedTarget.startsWith(resolvedBase + path.sep) &&
        resolvedTarget !== resolvedBase
      ) {
        return new Response('Forbidden', { status: 403 })
      }

      const ext = path.extname(resolvedTarget).toLowerCase()
      const contentType = MIME_MAP[ext] ?? 'application/octet-stream'
      const stat = await fs.stat(resolvedTarget)
      const totalSize = stat.size

      // Support HTTP Range requests so MP4/WebM background videos & Live Photos seek/loop smoothly
      const rangeHeader = request.headers.get('range')
      if (rangeHeader && totalSize > 0) {
        const match = rangeHeader.match(/bytes=(\d*)-(\d*)/)
        if (match) {
          const start = match[1] ? Number.parseInt(match[1], 10) : 0
          const end = match[2]
            ? Math.min(totalSize - 1, Number.parseInt(match[2], 10))
            : totalSize - 1
          if (start <= end && start < totalSize) {
            const chunkSize = end - start + 1
            const fh = await fs.open(resolvedTarget, 'r')
            try {
              const buffer = Buffer.allocUnsafe(chunkSize)
              await fh.read(buffer, 0, chunkSize, start)
              return new Response(buffer, {
                status: 206,
                headers: {
                  'Content-Type': contentType,
                  'Content-Range': `bytes ${start}-${end}/${totalSize}`,
                  'Accept-Ranges': 'bytes',
                  'Content-Length': String(chunkSize),
                  'Cache-Control': 'no-store'
                }
              })
            } finally {
              await fh.close()
            }
          }
        }
      }

      const data = await fs.readFile(resolvedTarget)
      return new Response(data, {
        status: 200,
        headers: {
          'Content-Type': contentType,
          'Accept-Ranges': 'bytes',
          'Content-Length': String(totalSize),
          'Cache-Control': 'no-store'
        }
      })
    } catch {
      return new Response('Not Found', { status: 404 })
    }
  })
}

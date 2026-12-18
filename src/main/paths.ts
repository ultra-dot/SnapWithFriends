import fs from 'node:fs/promises'
import path from 'node:path'
import { app } from 'electron'
import type { SystemPathsInfo } from '../shared/types'

export function getSeedFramesDir(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'frames')
    : path.join(app.getAppPath(), 'resources', 'frames')
}

export function getAppPaths(): SystemPathsInfo {
  const userDataDir = app.getPath('userData')
  const sessionsDir = path.join(userDataDir, 'sessions')
  const mockPrintsDir = path.join(userDataDir, 'mock-prints')
  const framesDir = path.join(userDataDir, 'frames')
  const eventsDir = path.join(userDataDir, 'events')
  const brandingDir = path.join(userDataDir, 'branding')

  return {
    userDataDir,
    sessionsDir,
    mockPrintsDir,
    framesDir,
    eventsDir,
    brandingDir
  }
}

export function getEventPaths(eventId: string): {
  root: string
  framesDir: string
  sessionsDir: string
  printsDir: string
  metaPath: string
} {
  const safeId = eventId.replace(/[^a-zA-Z0-9_-]/g, '')
  const root = path.join(getAppPaths().eventsDir, safeId)
  return {
    root,
    framesDir: path.join(root, 'frames'),
    sessionsDir: path.join(root, 'sessions'),
    printsDir: path.join(root, 'prints'),
    metaPath: path.join(root, 'event.json')
  }
}

async function copyDirRecursive(src: string, dest: string): Promise<void> {
  await fs.mkdir(dest, { recursive: true })
  const entries = await fs.readdir(src, { withFileTypes: true })
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name)
    const destPath = path.join(dest, entry.name)
    if (entry.isDirectory()) {
      await copyDirRecursive(srcPath, destPath)
    } else {
      await fs.copyFile(srcPath, destPath)
    }
  }
}

export async function ensureAppDirectories(): Promise<SystemPathsInfo> {
  const paths = getAppPaths()
  await Promise.all([
    fs.mkdir(paths.sessionsDir, { recursive: true }),
    fs.mkdir(paths.mockPrintsDir, { recursive: true }),
    fs.mkdir(paths.framesDir, { recursive: true }),
    fs.mkdir(paths.eventsDir, { recursive: true }),
    fs.mkdir(paths.brandingDir, { recursive: true })
  ])

  // Seed default frames into writable userData/frames on first launch
  try {
    const existing = await fs.readdir(paths.framesDir)
    if (existing.length === 0) {
      const seedDir = getSeedFramesDir()
      const seedEntries = await fs.readdir(seedDir).catch(() => [])
      if (seedEntries.length > 0) {
        await copyDirRecursive(seedDir, paths.framesDir)
      }
    }
  } catch {
    // Ignore seed errors if resources/frames is absent
  }

  return paths
}

export function getSettingsFilePath(): string {
  return path.join(app.getPath('userData'), 'settings.json')
}

export function getPrintLogsFilePath(): string {
  return path.join(app.getPath('userData'), 'print-logs.json')
}

export function getBrandAssetPath(filename: string): string {
  const brandDir = app.isPackaged
    ? path.join(process.resourcesPath, 'brand')
    : path.join(app.getAppPath(), 'resources', 'brand')
  return path.join(brandDir, filename)
}

export function getSessionDir(
  sessionId: string,
  eventId?: string | null
): string {
  const safeId = sessionId.replace(/[^a-zA-Z0-9_-]/g, '')
  if (eventId) {
    return path.join(getEventPaths(eventId).sessionsDir, safeId)
  }
  return path.join(getAppPaths().sessionsDir, safeId)
}

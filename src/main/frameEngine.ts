import fs from 'node:fs/promises'
import path from 'node:path'
import type { FrameMetadata, FrameTemplate } from '../shared/types'
import { getEventById } from './eventManager'
import { getAppPaths, getEventPaths } from './paths'
import { toMediaUrl } from './protocol'
import { loadSettings } from './settingsStore'

export interface LoadedFrame extends FrameTemplate {
  overlayAbsPath: string
}

async function readFramesFromDirectory(
  framesDir: string,
  buildUrl: (folder: string, filename: string, mtime: number) => string,
  disabledSet?: Set<string>
): Promise<LoadedFrame[]> {
  let entries: string[]
  try {
    entries = await fs.readdir(framesDir)
  } catch {
    return []
  }

  const frames: LoadedFrame[] = []

  for (const folder of entries) {
    const folderPath = path.join(framesDir, folder)
    const stat = await fs.stat(folderPath).catch(() => null)
    if (!stat?.isDirectory()) continue

    const metaPath = path.join(folderPath, 'frame.json')
    try {
      const raw = await fs.readFile(metaPath, 'utf-8')
      const meta = JSON.parse(raw) as FrameMetadata
      const overlayAbsPath = path.join(folderPath, meta.overlayFile)
      const overlayStat = await fs.stat(overlayAbsPath)

      const previewFile = meta.previewFile ?? meta.overlayFile
      const previewAbsPath = path.join(folderPath, previewFile)
      const previewStat = await fs.stat(previewAbsPath).catch(() => overlayStat)

      frames.push({
        ...meta,
        overlayUrl: buildUrl(
          folder,
          meta.overlayFile,
          Math.round(overlayStat.mtimeMs)
        ),
        previewUrl: buildUrl(
          folder,
          previewFile,
          Math.round(previewStat.mtimeMs)
        ),
        overlayAbsPath,
        enabled: disabledSet ? !disabledSet.has(meta.id) : true
      })
    } catch {
      // Ignore malformed frame folders
    }
  }

  frames.sort((a, b) => a.name.localeCompare(b.name))
  return frames
}

export async function listFrames(): Promise<LoadedFrame[]> {
  const { framesDir } = getAppPaths()
  const settings = await loadSettings()
  const disabledSet = new Set(settings.disabledFrameIds)

  return readFramesFromDirectory(
    framesDir,
    (folder, filename, mtime) =>
      toMediaUrl('frames', path.join(folder, filename), mtime),
    disabledSet
  )
}

export async function listEventCustomFrames(
  eventId: string
): Promise<LoadedFrame[]> {
  const ep = getEventPaths(eventId)
  return readFramesFromDirectory(ep.framesDir, (folder, filename, mtime) =>
    toMediaUrl('events', path.join(eventId, 'frames', folder, filename), mtime)
  )
}

/**
 * Returns the frames that should be displayed on the guest-facing Kiosk.
 * In `special-event` mode with a valid active event, isolates frames to that event's custom
 * frames + any regular frames explicitly included in that event.
 */
export async function listKioskFrames(): Promise<LoadedFrame[]> {
  const settings = await loadSettings()
  const regularFrames = await listFrames()

  if (settings.mode === 'special-event' && settings.activeEventId) {
    const activeEvent = await getEventById(settings.activeEventId)
    if (activeEvent) {
      const eventCustom = await listEventCustomFrames(activeEvent.id)
      const includedRegularSet = new Set(activeEvent.includedRegularFrameIds)
      const includedRegular = regularFrames
        .filter((f) => includedRegularSet.has(f.id))
        .map((f) => ({ ...f, enabled: true }))

      const combined = [...eventCustom, ...includedRegular]
      if (combined.length > 0) {
        return combined
      }
    }
  }

  return regularFrames
}

export async function getFrameById(
  frameId: string,
  eventId?: string | null
): Promise<LoadedFrame | null> {
  if (eventId) {
    const eventFrames = await listEventCustomFrames(eventId)
    const foundInEvent = eventFrames.find((f) => f.id === frameId)
    if (foundInEvent) return foundInEvent
  }

  const frames = await listFrames()
  return frames.find((f) => f.id === frameId) ?? null
}

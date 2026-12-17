import fs from 'node:fs/promises'
import path from 'node:path'
import type {
  CreateEventRequest,
  EventProfile,
  UpdateEventRequest
} from '../shared/types'
import { getAppPaths, getEventPaths } from './paths'
import { loadSettings, saveSettings } from './settingsStore'

interface StoredEventMeta {
  id: string
  name: string
  createdAt: string
  defaultCopies: number
  autoSkipSingleFrame: boolean
  showTitleOnIdle: boolean
  includedRegularFrameIds: string[]
}

function slugifyEventId(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36)
  const datePart = new Date().toISOString().slice(0, 10)
  return `${base || 'event'}-${datePart}`
}

async function countDirEntries(dirPath: string): Promise<number> {
  try {
    const entries = await fs.readdir(dirPath)
    return entries.length
  } catch {
    return 0
  }
}

async function hydrateEventProfile(
  meta: StoredEventMeta
): Promise<EventProfile> {
  const ep = getEventPaths(meta.id)
  const [customFrameCount, printCount] = await Promise.all([
    countDirEntries(ep.framesDir),
    countDirEntries(ep.printsDir)
  ])

  return {
    ...meta,
    folderPath: ep.root,
    customFrameCount,
    printCount
  }
}

export async function listEvents(): Promise<EventProfile[]> {
  const { eventsDir } = getAppPaths()
  let folders: string[]
  try {
    folders = await fs.readdir(eventsDir)
  } catch {
    return []
  }

  const events: EventProfile[] = []
  for (const folder of folders) {
    const metaPath = path.join(eventsDir, folder, 'event.json')
    try {
      const raw = await fs.readFile(metaPath, 'utf-8')
      const meta = JSON.parse(raw) as StoredEventMeta
      events.push(await hydrateEventProfile(meta))
    } catch {
      // Ignore invalid directories
    }
  }

  events.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  )
  return events
}

export async function getEventById(
  eventId: string | null | undefined
): Promise<EventProfile | null> {
  if (!eventId) return null
  const ep = getEventPaths(eventId)
  try {
    const raw = await fs.readFile(ep.metaPath, 'utf-8')
    const meta = JSON.parse(raw) as StoredEventMeta
    return hydrateEventProfile(meta)
  } catch {
    return null
  }
}

export async function createEvent(
  req: CreateEventRequest
): Promise<EventProfile> {
  const cleanName = req.name.trim()
  if (!cleanName) {
    throw new Error('Nama event wajib diisi')
  }

  let id = slugifyEventId(cleanName)
  // Ensure unique folder slug if same name created twice on the same day
  const existing = await getEventById(id)
  if (existing) {
    id = `${id}-${Date.now().toString(36).slice(-3)}`
  }

  const ep = getEventPaths(id)
  await Promise.all([
    fs.mkdir(ep.framesDir, { recursive: true }),
    fs.mkdir(ep.sessionsDir, { recursive: true }),
    fs.mkdir(ep.printsDir, { recursive: true })
  ])

  const meta: StoredEventMeta = {
    id,
    name: cleanName,
    createdAt: new Date().toISOString(),
    defaultCopies: Math.min(4, Math.max(1, req.defaultCopies ?? 1)),
    autoSkipSingleFrame: req.autoSkipSingleFrame !== false,
    showTitleOnIdle: req.showTitleOnIdle === true,
    includedRegularFrameIds: []
  }

  await fs.writeFile(ep.metaPath, JSON.stringify(meta, null, 2), 'utf-8')
  return hydrateEventProfile(meta)
}

export async function updateEvent(
  req: UpdateEventRequest
): Promise<EventProfile> {
  const ep = getEventPaths(req.id)
  const raw = await fs.readFile(ep.metaPath, 'utf-8')
  const current = JSON.parse(raw) as StoredEventMeta

  const next: StoredEventMeta = {
    ...current,
    name: req.name !== undefined ? req.name.trim() || current.name : current.name,
    defaultCopies:
      req.defaultCopies !== undefined
        ? Math.min(4, Math.max(1, req.defaultCopies))
        : current.defaultCopies,
    autoSkipSingleFrame:
      req.autoSkipSingleFrame !== undefined
        ? req.autoSkipSingleFrame
        : current.autoSkipSingleFrame,
    showTitleOnIdle:
      req.showTitleOnIdle !== undefined
        ? req.showTitleOnIdle
        : current.showTitleOnIdle,
    includedRegularFrameIds:
      req.includedRegularFrameIds !== undefined
        ? req.includedRegularFrameIds
        : current.includedRegularFrameIds
  }

  await fs.writeFile(ep.metaPath, JSON.stringify(next, null, 2), 'utf-8')
  return hydrateEventProfile(next)
}

export async function deleteEvent(eventId: string): Promise<void> {
  const ep = getEventPaths(eventId)
  await fs.rm(ep.root, { recursive: true, force: true })

  const settings = await loadSettings()
  if (settings.activeEventId === eventId) {
    await saveSettings({
      activeEventId: null,
      mode: settings.mode === 'special-event' ? 'event' : settings.mode
    })
  }
}

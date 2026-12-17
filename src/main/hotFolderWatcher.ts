import fs from 'node:fs/promises'
import path from 'node:path'
import chokidar, { type FSWatcher } from 'chokidar'
import { dialog, type BrowserWindow } from 'electron'
import sharp from 'sharp'
import { IPC_CHANNELS } from '../shared/ipc'
import { getSessionDir } from './paths'
import { toMediaUrl } from './protocol'

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png'])

let activeWatcher: FSWatcher | null = null
let activeWatchFolder: string | null = null

export interface HotFolderPhotoEvent {
  filePath: string
  mediaUrl: string
  sourceFilename: string
}

export async function pickHotFolder(
  win: BrowserWindow | null
): Promise<{ canceled: boolean; folderPath?: string }> {
  const options: Electron.OpenDialogOptions = {
    title: 'Pilih Hot-Folder DSLR / Mirrorless (EOS Utility, digiCamControl, dll.)',
    properties: ['openDirectory', 'createDirectory']
  }
  const result = win
    ? await dialog.showOpenDialog(win, options)
    : await dialog.showOpenDialog(options)

  if (result.canceled || result.filePaths.length === 0) {
    return { canceled: true }
  }
  return { canceled: false, folderPath: result.filePaths[0] }
}

export async function startHotFolderWatch(options: {
  folderPath: string
  sessionId: string
  eventId?: string | null
  getMainWindow: () => BrowserWindow | null
}): Promise<{ ok: boolean; message: string }> {
  await stopHotFolderWatch()

  const trimmed = options.folderPath.trim()
  if (!trimmed) {
    return { ok: false, message: 'Path Hot-Folder belum diatur.' }
  }

  try {
    await fs.mkdir(trimmed, { recursive: true })
  } catch (err) {
    return {
      ok: false,
      message: `Folder tidak bisa diakses: ${err instanceof Error ? err.message : trimmed}`
    }
  }

  const sessionDir = getSessionDir(options.sessionId, options.eventId)
  await fs.mkdir(sessionDir, { recursive: true })

  const seenPaths = new Set<string>()
  const watcher = chokidar.watch(trimmed, {
    ignoreInitial: true,
    depth: 0,
    persistent: true,
    awaitWriteFinish: {
      stabilityThreshold: 260,
      pollInterval: 80
    }
  })

  watcher.on('add', async (incomingPath) => {
    const ext = path.extname(incomingPath).toLowerCase()
    if (!IMAGE_EXTENSIONS.has(ext)) return
    if (seenPaths.has(incomingPath)) return
    seenPaths.add(incomingPath)

    try {
      const stamp = Date.now()
      const filename = `dslr-${stamp}.jpg`
      const destPath = path.join(sessionDir, filename)

      // Auto-orient EXIF & cap width at 2400px so compositing stays instant even with 30MP+ DSLR files
      await sharp(incomingPath)
        .rotate()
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

      const win = options.getMainWindow()
      if (win && !win.isDestroyed()) {
        const payload: HotFolderPhotoEvent = {
          filePath: destPath,
          mediaUrl,
          sourceFilename: path.basename(incomingPath)
        }
        win.webContents.send(IPC_CHANNELS.CAMERA_HOTFOLDER_PHOTO, payload)
      }
    } catch {
      // Ignore transient/corrupt files from camera tethering
    }
  })

  activeWatcher = watcher
  activeWatchFolder = trimmed
  return { ok: true, message: `Memantau ${trimmed}` }
}

export async function stopHotFolderWatch(): Promise<void> {
  if (!activeWatcher) {
    activeWatchFolder = null
    return
  }
  const watcher = activeWatcher
  activeWatcher = null
  activeWatchFolder = null
  await watcher.close().catch(() => {})
}

export function getActiveHotFolder(): string | null {
  return activeWatchFolder
}

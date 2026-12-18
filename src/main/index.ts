import path from 'node:path'
import { app, BrowserWindow, session } from 'electron'
import { electronApp, is, optimizer } from '@electron-toolkit/utils'
import { ensureAppDirectories, getBrandAssetPath } from './paths'
import { registerMediaScheme, setupMediaProtocolHandler } from './protocol'
import { registerIpcHandlers } from './ipcHandlers'
import { launchDslrBridgeApp, shutdownDslrSidecar } from './dslrBridge'
import { stopHotFolderWatch } from './hotFolderWatcher'
import {
  stopLocalGalleryServer,
  syncLocalGalleryServerWithSettings
} from './localGalleryServer'
import { loadSettings } from './settingsStore'
import { startSyncWorker, stopSyncWorker } from './syncWorker'
import {
  cleanupOldUploadedSessions,
  closeUploadQueueDb,
  initUploadQueueDb,
  pruneOldCompletedJobs
} from './uploadQueueDb'

// Must be called before app.whenReady()
registerMediaScheme()

let mainWindow: BrowserWindow | null = null

function createMainWindow(): BrowserWindow {
  const isProdKiosk = !is.dev

  const win = new BrowserWindow({
    width: 1280,
    height: 720,
    minWidth: 1024,
    minHeight: 576,
    show: false,
    icon: getBrandAssetPath('swf-icon-black-bg.png'),
    backgroundColor: '#FAFAF7',
    autoHideMenuBar: true,
    frame: !isProdKiosk,
    kiosk: isProdKiosk,
    fullscreen: isProdKiosk,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
      devTools: is.dev
    }
  })

  win.on('ready-to-show', () => {
    // Disable pinch-to-zoom for kiosk touch stability
    win.webContents.setVisualZoomLevelLimits(1, 1).catch(() => {})
    win.show()
  })

  // Block standard kiosk exit/reload shortcuts in production
  win.webContents.on('before-input-event', (event, input) => {
    if (!isProdKiosk) return
    const key = input.key.toLowerCase()
    if (
      (input.alt && key === 'f4') ||
      key === 'f11' ||
      key === 'f12' ||
      (input.control && input.shift && key === 'i') ||
      (input.control && key === 'r')
    ) {
      event.preventDefault()
    }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    win.loadFile(path.join(__dirname, '../renderer/index.html'))
  }

  return win
}

app.whenReady().then(async () => {
  electronApp.setAppUserModelId('com.snapwithfriend.desktop')

  await ensureAppDirectories()
  initUploadQueueDb()
  pruneOldCompletedJobs(30)
  cleanupOldUploadedSessions(7).catch(() => {})
  await syncLocalGalleryServerWithSettings()
  startSyncWorker()
  setupMediaProtocolHandler()

  // Allow webcam permission seamlessly in kiosk mode
  session.defaultSession.setPermissionRequestHandler(
    (_webContents, permission, callback) => {
      if (permission === 'media' || permission === 'mediaKeySystem') {
        callback(true)
        return
      }
      callback(false)
    }
  )

  registerIpcHandlers(() => mainWindow)

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  mainWindow = createMainWindow()

  // Warm-start bundled DSLR USB Engine silently in background only when DSLR USB mode is selected
  loadSettings()
    .then((s) => {
      if (s.cameraAdapter === 'dslr-bridge' && s.dslrBridge.autoLaunchApp) {
        launchDslrBridgeApp(s.dslrBridge.baseUrl).catch(() => {})
      }
    })
    .catch(() => {})

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow()

  // Warm-start bundled DSLR USB Engine silently in background only when DSLR USB mode is selected
  loadSettings()
    .then((s) => {
      if (s.cameraAdapter === 'dslr-bridge' && s.dslrBridge.autoLaunchApp) {
        launchDslrBridgeApp(s.dslrBridge.baseUrl).catch(() => {})
      }
    })
    .catch(() => {})
    }
  })
})

let isQuitting = false

app.on('before-quit', (event) => {
  if (isQuitting) return
  isQuitting = true
  event.preventDefault()

  Promise.allSettled([
    stopHotFolderWatch(),
    shutdownDslrSidecar(),
    stopLocalGalleryServer()
  ]).finally(() => {
    stopSyncWorker()
    closeUploadQueueDb()
    app.exit(0)
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

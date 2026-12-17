import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import sharp from 'sharp'
import { BrowserWindow } from 'electron'
import type { PrintJobRequest, PrintJobResult } from '../shared/types'
import { getAppPaths, getBrandAssetPath, getEventPaths } from './paths'

export interface PrinterDeviceInfo {
  name: string
  displayName: string
  isDefault: boolean
  adapter: 'mock' | 'windows-silent'
}

export interface PrinterAdapter {
  readonly id: 'mock' | 'windows-silent'
  print(request: PrintJobRequest): Promise<PrintJobResult>
  testPrint(): Promise<PrintJobResult>
}

export class MockPrinterAdapter implements PrinterAdapter {
  readonly id = 'mock' as const

  async print(request: PrintJobRequest): Promise<PrintJobResult> {
    const targetDir = request.eventId
      ? getEventPaths(request.eventId).printsDir
      : getAppPaths().mockPrintsDir
    await fs.mkdir(targetDir, { recursive: true })

    const stamp = new Date()
      .toISOString()
      .replace(/[:.]/g, '-')
      .slice(0, 19)
    const ext = path.extname(request.filePath) || '.jpg'
    const safeSession = request.sessionId.replace(/[^a-zA-Z0-9_-]/g, '')
    const filename = `${stamp}_${safeSession}_${request.copies}x${ext}`
    const outputPath = path.join(targetDir, filename)

    await fs.copyFile(request.filePath, outputPath)

    return {
      success: true,
      adapter: 'mock',
      outputPath,
      message: `Cetakan tersimpan (${request.copies} lembar) di ${filename}`
    }
  }

  async testPrint(): Promise<PrintJobResult> {
    const { mockPrintsDir } = getAppPaths()
    await fs.mkdir(mockPrintsDir, { recursive: true })

    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    const outputPath = path.join(mockPrintsDir, `${stamp}_TEST_PRINT.jpg`)

    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1800" viewBox="0 0 1200 1800">
        <rect width="1200" height="1800" fill="#FAFAF7"/>
        <rect x="48" y="48" width="1104" height="1704" rx="28" fill="none" stroke="#1A1A1A" stroke-width="10"/>
        <text x="600" y="960" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-weight="800" font-size="64" fill="#1A1A1A">TEST PRINT 4R</text>
        <text x="600" y="1038" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-weight="600" font-size="32" fill="#4A4A4A">300 DPI (1200 × 1800 px)</text>
        <text x="600" y="1110" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-weight="500" font-size="26" fill="#6B6B6B">${new Date().toLocaleString('id-ID')}</text>
      </svg>
    `

    const logoBuffer = await sharp(getBrandAssetPath('swf-lockup-dark.png'))
      .resize({ width: 520 })
      .png()
      .toBuffer()

    await sharp(Buffer.from(svg))
      .composite([{ input: logoBuffer, left: 340, top: 540 }])
      .withMetadata({ density: 300 })
      .jpeg({ quality: 92 })
      .toFile(outputPath)

    return {
      success: true,
      adapter: 'mock',
      outputPath,
      message: `Test print berhasil disimpan ke folder mock-prints`
    }
  }
}

/**
 * Prints a 300 DPI 4R (4x6 inch) image silently to a Windows Print Spooler device
 * using a hidden Electron BrowserWindow with exact borderless 4in x 6in CSS @page layout.
 * Zero print dialogs, zero Base64 IPC, zero external binary dependencies.
 */
async function printImageSilently4R(options: {
  imagePath: string
  printerName: string
  copies: number
}): Promise<{ success: boolean; reason?: string }> {
  const tempHtmlPath = path.join(
    os.tmpdir(),
    `swf-print-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.html`
  )
  const imageFileUrl = pathToFileURL(options.imagePath).href

  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    @page { size: 4in 6in; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 4in;
      height: 6in;
      overflow: hidden;
      background: #ffffff;
    }
    img {
      width: 4in;
      height: 6in;
      object-fit: cover;
      display: block;
    }
  </style>
</head>
<body>
  <img id="target" src="${imageFileUrl}" />
</body>
</html>`

  await fs.writeFile(tempHtmlPath, html, 'utf-8')

  const printWin = new BrowserWindow({
    show: false,
    width: 400,
    height: 600,
    webPreferences: {
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  try {
    await printWin.loadFile(tempHtmlPath)

    // Ensure the 300 DPI JPEG has completely decoded before issuing spool command
    await printWin.webContents.executeJavaScript(`
      new Promise((resolve) => {
        const img = document.getElementById('target');
        if (!img || (img.complete && img.naturalWidth > 0)) {
          resolve(true);
          return;
        }
        img.addEventListener('load', () => resolve(true), { once: true });
        img.addEventListener('error', () => resolve(false), { once: true });
        setTimeout(() => resolve(true), 4000);
      });
    `)

    const safeCopies = Math.max(1, Math.min(10, Math.round(options.copies || 1)))

    const result = await new Promise<{ success: boolean; reason?: string }>(
      (resolve) => {
        printWin.webContents.print(
          {
            silent: true,
            printBackground: true,
            color: true,
            deviceName: options.printerName || undefined,
            copies: safeCopies,
            margins: { marginType: 'none' },
            // Exact 4" x 6" (4R = 101.6mm x 152.4mm) in microns
            pageSize: { width: 101600, height: 152400 }
          },
          (success, failureReason) => {
            resolve({
              success,
              reason: failureReason || undefined
            })
          }
        )
      }
    )

    return result
  } finally {
    if (!printWin.isDestroyed()) {
      printWin.destroy()
    }
    await fs.rm(tempHtmlPath, { force: true }).catch(() => {})
  }
}

export class WindowsSilentPrinterAdapter implements PrinterAdapter {
  readonly id = 'windows-silent' as const
  private readonly archive = new MockPrinterAdapter()

  constructor(private readonly printerName: string) {}

  async print(request: PrintJobRequest): Promise<PrintJobResult> {
    // Always keep a local permanent print archive in prints/ or events/<id>/prints/
    const archived = await this.archive.print(request)

    try {
      const spool = await printImageSilently4R({
        imagePath: request.filePath,
        printerName: this.printerName,
        copies: request.copies
      })

      if (!spool.success) {
        return {
          success: false,
          adapter: 'windows-silent',
          outputPath: archived.outputPath,
          message: `Gagal cetak ke "${this.printerName || 'Default'}": ${spool.reason || 'Printer tidak merespons'} (arsip lokal tersimpan)`
        }
      }

      return {
        success: true,
        adapter: 'windows-silent',
        outputPath: archived.outputPath,
        message: `Dikirim ke printer "${this.printerName || 'Default'}" (${request.copies} lembar 4R borderless)`
      }
    } catch (err) {
      return {
        success: false,
        adapter: 'windows-silent',
        outputPath: archived.outputPath,
        message: `Error printer "${this.printerName || 'Default'}": ${err instanceof Error ? err.message : 'Unknown error'}`
      }
    }
  }

  async testPrint(): Promise<PrintJobResult> {
    const generated = await this.archive.testPrint()
    if (!generated.outputPath) {
      return {
        success: false,
        adapter: 'windows-silent',
        message: 'Gagal membuat gambar test print'
      }
    }

    try {
      const spool = await printImageSilently4R({
        imagePath: generated.outputPath,
        printerName: this.printerName,
        copies: 1
      })

      return {
        success: spool.success,
        adapter: 'windows-silent',
        outputPath: generated.outputPath,
        message: spool.success
          ? `Test print 4R berhasil dikirim ke "${this.printerName || 'Default'}"`
          : `Gagal test print ke "${this.printerName || 'Default'}": ${spool.reason || 'Cek koneksi printer'}`
      }
    } catch (err) {
      return {
        success: false,
        adapter: 'windows-silent',
        outputPath: generated.outputPath,
        message: `Gagal test print: ${err instanceof Error ? err.message : 'Unknown error'}`
      }
    }
  }
}

export async function listAvailablePrinters(
  win: BrowserWindow | null
): Promise<PrinterDeviceInfo[]> {
  const devices: PrinterDeviceInfo[] = [
    {
      name: 'Mock Local Printer',
      displayName: 'Mock Local Printer (Simpan ke Folder)',
      isDefault: true,
      adapter: 'mock'
    }
  ]

  if (win && !win.isDestroyed()) {
    try {
      const osPrinters = await win.webContents.getPrintersAsync()
      for (const p of osPrinters) {
        devices.push({
          name: p.name,
          displayName: p.displayName || p.name,
          isDefault: p.isDefault,
          adapter: 'windows-silent'
        })
      }
    } catch {
      // Ignore if OS printer enumeration is unavailable
    }
  }

  return devices
}

export function createPrinterAdapter(
  adapterType: 'mock' | 'windows-silent',
  printerName: string
): PrinterAdapter {
  if (adapterType === 'windows-silent') {
    return new WindowsSilentPrinterAdapter(printerName)
  }
  return new MockPrinterAdapter()
}

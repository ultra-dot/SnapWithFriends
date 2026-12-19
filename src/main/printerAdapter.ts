import { execFile, spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import sharp from 'sharp'
import { BrowserWindow } from 'electron'
import type {
  PrintJobRequest,
  PrintJobResult,
  PrintQualityPreset,
  PrinterCalibrationConfig,
  PrinterCapabilitiesInfo
} from '../shared/types'
import { getAppPaths, getBrandAssetPath, getEventPaths } from './paths'

const execFileAsync = promisify(execFile)

export interface PrinterDeviceInfo {
  name: string
  displayName: string
  isDefault: boolean
  adapter: 'mock' | 'windows-silent'
}

export interface WindowsPrinterOptions {
  tray?: string
  quality?: PrintQualityPreset
  paperSize?: string
  calibration?: PrinterCalibrationConfig
}

function clampCalibration(
  raw?: Partial<PrinterCalibrationConfig>
): PrinterCalibrationConfig {
  const zoom = Number.isFinite(raw?.zoomPercent)
    ? Math.max(80, Math.min(120, Math.round(raw!.zoomPercent!)))
    : 100
  const ox = Number.isFinite(raw?.offsetXMm)
    ? Math.max(-15, Math.min(15, Math.round(raw!.offsetXMm! * 10) / 10))
    : 0
  const oy = Number.isFinite(raw?.offsetYMm)
    ? Math.max(-15, Math.min(15, Math.round(raw!.offsetYMm! * 10) / 10))
    : 0
  return { zoomPercent: zoom, offsetXMm: ox, offsetYMm: oy }
}

export interface PrinterAdapter {
  readonly id: 'mock' | 'windows-silent'
  print(request: PrintJobRequest): Promise<PrintJobResult>
  testPrint(): Promise<PrintJobResult>
}

export class MockPrinterAdapter implements PrinterAdapter {
  readonly id = 'mock' as const

  constructor(private readonly defaultCalibration?: PrinterCalibrationConfig) {}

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

  async testPrint(calibration?: PrinterCalibrationConfig): Promise<PrintJobResult> {
    const { mockPrintsDir } = getAppPaths()
    await fs.mkdir(mockPrintsDir, { recursive: true })

    const cal = clampCalibration(calibration ?? this.defaultCalibration)
    const fmtMm = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)} mm`
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    const outputPath = path.join(mockPrintsDir, `${stamp}_TEST_PRINT.jpg`)

    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1800" viewBox="0 0 1200 1800">
        <rect width="1200" height="1800" fill="#FAFAF7"/>
        <rect x="24" y="24" width="1152" height="1752" rx="18" fill="none" stroke="#D4D4D8" stroke-width="4" stroke-dasharray="14 10"/>
        <rect x="48" y="48" width="1104" height="1704" rx="28" fill="none" stroke="#1A1A1A" stroke-width="10"/>
        <line x1="600" y1="20" x2="600" y2="90" stroke="#1A1A1A" stroke-width="4"/>
        <line x1="600" y1="1710" x2="600" y2="1780" stroke="#1A1A1A" stroke-width="4"/>
        <line x1="20" y1="900" x2="90" y2="900" stroke="#1A1A1A" stroke-width="4"/>
        <line x1="1110" y1="900" x2="1180" y2="900" stroke="#1A1A1A" stroke-width="4"/>
        <text x="600" y="960" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-weight="800" font-size="64" fill="#1A1A1A">TEST PRINT 4R</text>
        <text x="600" y="1038" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-weight="600" font-size="32" fill="#4A4A4A">300 DPI (1200 × 1800 px)</text>
        <text x="600" y="1104" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-weight="600" font-size="28" fill="#1A1A1A">Zoom ${cal.zoomPercent}%  ·  X: ${fmtMm(cal.offsetXMm)}  ·  Y: ${fmtMm(cal.offsetYMm)}</text>
        <text x="600" y="1166" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-weight="500" font-size="24" fill="#6B6B6B">${new Date().toLocaleString('id-ID')}</text>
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
 * Queries real hardware PaperSources (Trays — e.g. Rear Tray / Cassette on Canon G6070,
 * Rear Paper Feed / PVC on Epson L8050), PaperSizes, and PrinterResolutions from the
 * Windows Printer Driver using built-in .NET System.Drawing.Printing.
 */
export async function getPrinterCapabilities(
  printerName: string
): Promise<PrinterCapabilitiesInfo> {
  const empty: PrinterCapabilitiesInfo = {
    printerName,
    trays: [],
    paperSizes: [],
    resolutions: [],
    supportsColor: true
  }

  if (
    process.platform !== 'win32' ||
    !printerName ||
    printerName === 'Mock Local Printer'
  ) {
    return empty
  }

  const psScript = `
Add-Type -AssemblyName System.Drawing
$ps = New-Object System.Drawing.Printing.PrinterSettings
$ps.PrinterName = $env:SWF_PRINTER_NAME
if (-not $ps.IsValid) {
  Write-Output '{"trays":[],"paperSizes":[],"resolutions":[],"supportsColor":true}'
  exit 0
}
$trays = @()
foreach ($src in $ps.PaperSources) {
  if ($src.SourceName -and ($trays -notcontains $src.SourceName)) {
    $trays += $src.SourceName
  }
}
$sizes = @()
foreach ($sz in $ps.PaperSizes) {
  if ($sz.PaperName -and ($sizes -notcontains $sz.PaperName)) {
    $sizes += $sz.PaperName
  }
}
$resList = @()
foreach ($r in $ps.PrinterResolutions) {
  $label = if ($r.X -gt 0 -and $r.Y -gt 0) { "$($r.Kind) ($($r.X)x$($r.Y) dpi)" } else { "$($r.Kind)" }
  if ($label -and ($resList -notcontains $label)) {
    $resList += $label
  }
}
$obj = [PSCustomObject]@{
  trays = $trays
  paperSizes = $sizes
  resolutions = $resList
  supportsColor = [bool]$ps.SupportsColor
}
$obj | ConvertTo-Json -Compress -Depth 3
`

  try {
    const encoded = Buffer.from(psScript, 'utf16le').toString('base64')
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
      {
        timeout: 9000,
        windowsHide: true,
        env: {
          ...process.env,
          SWF_PRINTER_NAME: printerName
        }
      }
    )

    const trimmed = stdout.trim()
    const jsonStart = trimmed.indexOf('{')
    if (jsonStart < 0) return empty
    const parsed = JSON.parse(trimmed.slice(jsonStart)) as {
      trays?: string[] | string
      paperSizes?: string[] | string
      resolutions?: string[] | string
      supportsColor?: boolean
    }

    const toArr = (v?: string[] | string): string[] =>
      Array.isArray(v) ? v.filter(Boolean) : v ? [v] : []

    return {
      printerName,
      trays: toArr(parsed.trays),
      paperSizes: toArr(parsed.paperSizes),
      resolutions: toArr(parsed.resolutions),
      supportsColor: parsed.supportsColor !== false
    }
  } catch {
    return empty
  }
}

/**
 * Opens the native vendor Printing Preferences dialog (Canon G6000 series Properties,
 * Epson L3210 / L8050 Preferences, etc.) so operators can pick Photo Paper Plus Glossy II,
 * Semi-gloss, Borderless Printing, and save permanently to the Windows printer DEVMODE.
 */
export async function openPrinterPreferences(
  printerName: string
): Promise<{ ok: boolean; message: string }> {
  if (
    process.platform !== 'win32' ||
    !printerName ||
    printerName === 'Mock Local Printer'
  ) {
    return {
      ok: false,
      message: 'Pilih printer Windows terlebih dahulu.'
    }
  }

  try {
    const child = spawn(
      'rundll32.exe',
      ['printui.dll,PrintUIEntry', '/e', '/n', printerName],
      {
        detached: true,
        stdio: 'ignore',
        windowsHide: false
      }
    )
    child.unref()
    return {
      ok: true,
      message: `Membuka Printing Preferences untuk ${printerName}`
    }
  } catch (err) {
    return {
      ok: false,
      message:
        err instanceof Error
          ? err.message
          : 'Gagal membuka Printing Preferences'
    }
  }
}

/**
 * Prints a 300 DPI photo silently using native Windows GDI+ PrintDocument.
 * Preserves vendor Printing Preferences (Media Type: Photo Paper Plus Glossy II / Semi-gloss,
 * Borderless Printing, Color Profile) while applying explicit SWF Tray, Quality, and Paper Size.
 */
async function printImageNativeWindows4R(options: {
  imagePath: string
  printerName: string
  copies: number
  tray?: string
  quality?: PrintQualityPreset
  paperSize?: string
  calibration?: PrinterCalibrationConfig
}): Promise<{ success: boolean; reason?: string }> {
  const safeCopies = Math.max(1, Math.min(25, Math.round(options.copies || 1)))
  const cal = clampCalibration(options.calibration)

  const psScript = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$inv = [System.Globalization.CultureInfo]::InvariantCulture
$printerName = $env:SWF_PRINTER_NAME
$imagePath = $env:SWF_IMAGE_PATH
$trayName = $env:SWF_TRAY
$qualityMode = $env:SWF_QUALITY
$paperSizeName = $env:SWF_PAPER_SIZE
$copies = [int]$env:SWF_COPIES
$zoomPct = [double]::Parse($env:SWF_ZOOM_PCT, $inv)
$offsetXMm = [double]::Parse($env:SWF_OFFSET_X_MM, $inv)
$offsetYMm = [double]::Parse($env:SWF_OFFSET_Y_MM, $inv)

$doc = New-Object System.Drawing.Printing.PrintDocument
$doc.PrinterSettings.PrinterName = $printerName
if (-not $doc.PrinterSettings.IsValid) {
  throw "Printer '$printerName' tidak ditemukan atau offline."
}
$doc.PrinterSettings.Copies = [int16]$copies
$doc.PrintController = New-Object System.Drawing.Printing.StandardPrintController

# Keep vendor Printing Preferences (Media Type, Borderless, ICC) intact and apply explicit overrides
$doc.DefaultPageSettings.Color = $true
$doc.DefaultPageSettings.Margins = New-Object System.Drawing.Printing.Margins(0, 0, 0, 0)
$doc.DefaultPageSettings.Landscape = $false
$doc.OriginAtMargins = $false

# 1. Explicit Tray / Paper Source override (e.g. Rear Tray vs Cassette on Canon G6070)
if (-not [string]::IsNullOrWhiteSpace($trayName)) {
  foreach ($src in $doc.PrinterSettings.PaperSources) {
    if ($src.SourceName -ieq $trayName) {
      $doc.DefaultPageSettings.PaperSource = $src
      break
    }
  }
}

# 2. Paper Size: explicit choice or auto-match driver 4R (4"x6" / 10x15cm)
$chosenPaper = $null
if (-not [string]::IsNullOrWhiteSpace($paperSizeName)) {
  foreach ($sz in $doc.PrinterSettings.PaperSizes) {
    if ($sz.PaperName -ieq $paperSizeName) {
      $chosenPaper = $sz
      break
    }
  }
} else {
  # Auto-match existing driver 4x6 / 10x15 paper size (preferring 4x6/10x15/4R/borderless names)
  foreach ($sz in $doc.PrinterSettings.PaperSizes) {
    $is4x6 = ($sz.Width -ge 390 -and $sz.Width -le 410 -and $sz.Height -ge 590 -and $sz.Height -le 610)
    if ($is4x6) {
      if ($null -eq $chosenPaper) { $chosenPaper = $sz }
      if ($sz.PaperName -match '4.?x.?6|10.?x.?15|4R|borderless') {
        $chosenPaper = $sz
        if ($sz.PaperName -match 'borderless') { break }
      }
    }
  }
}
if ($null -ne $chosenPaper) {
  $doc.DefaultPageSettings.PaperSize = $chosenPaper
}

# 3. Print Quality override (Default Driver / Draft / Normal / High)
if ($qualityMode -and $qualityMode -ne 'default') {
  $targetRes = $null
  if ($qualityMode -eq 'high') {
    foreach ($r in $doc.PrinterSettings.PrinterResolutions) {
      if ($r.Kind -eq [System.Drawing.Printing.PrinterResolutionKind]::High) {
        $targetRes = $r; break
      }
    }
    if ($null -eq $targetRes) {
      $bestX = 0
      foreach ($r in $doc.PrinterSettings.PrinterResolutions) {
        if ($r.X -gt $bestX) { $bestX = $r.X; $targetRes = $r }
      }
    }
  } elseif ($qualityMode -eq 'normal') {
    foreach ($r in $doc.PrinterSettings.PrinterResolutions) {
      if ($r.Kind -eq [System.Drawing.Printing.PrinterResolutionKind]::Medium) {
        $targetRes = $r; break
      }
    }
  } elseif ($qualityMode -eq 'draft') {
    foreach ($r in $doc.PrinterSettings.PrinterResolutions) {
      if ($r.Kind -eq [System.Drawing.Printing.PrinterResolutionKind]::Draft) {
        $targetRes = $r; break
      }
    }
  }
  if ($null -ne $targetRes) {
    $doc.DefaultPageSettings.PrinterResolution = $targetRes
  }
}

$img = [System.Drawing.Image]::FromFile($imagePath)
try {
  $doc.add_PrintPage({
    param($sender, $e)
    $g = $e.Graphics
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality

    $g.Clear([System.Drawing.Color]::White)

    $bounds = $e.PageBounds
    $zoomFactor = [Math]::Max(0.8, [Math]::Min(1.2, $zoomPct / 100.0))
    $scale = [Math]::Max($bounds.Width / $img.Width, $bounds.Height / $img.Height) * $zoomFactor
    $drawW = $img.Width * $scale
    $drawH = $img.Height * $scale
    # PageBounds uses 1/100 inch units: 1 mm = 100 / 25.4 units
    $unitsPerMm = 100.0 / 25.4
    $drawX = $bounds.X + ($bounds.Width - $drawW) / 2.0 + ($offsetXMm * $unitsPerMm)
    $drawY = $bounds.Y + ($bounds.Height - $drawH) / 2.0 + ($offsetYMm * $unitsPerMm)

    $destRect = New-Object System.Drawing.RectangleF($drawX, $drawY, $drawW, $drawH)
    $g.DrawImage($img, $destRect)
    $e.HasMorePages = $false
  })
  $doc.Print()
  Write-Output 'SWF_PRINT_OK'
} finally {
  $img.Dispose()
  $doc.Dispose()
}
`

  try {
    const encoded = Buffer.from(psScript, 'utf16le').toString('base64')
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
      {
        timeout: 30_000,
        windowsHide: true,
        env: {
          ...process.env,
          SWF_PRINTER_NAME: options.printerName,
          SWF_IMAGE_PATH: options.imagePath,
          SWF_TRAY: options.tray ?? '',
          SWF_QUALITY: options.quality ?? 'default',
          SWF_PAPER_SIZE: options.paperSize ?? '',
          SWF_COPIES: String(safeCopies),
          SWF_ZOOM_PCT: String(cal.zoomPercent),
          SWF_OFFSET_X_MM: cal.offsetXMm.toFixed(1),
          SWF_OFFSET_Y_MM: cal.offsetYMm.toFixed(1)
        }
      }
    )

    if (stdout.includes('SWF_PRINT_OK')) {
      return { success: true }
    }
    return { success: false, reason: 'Windows PrintDocument tidak mengembalikan konfirmasi.' }
  } catch (err) {
    return {
      success: false,
      reason: err instanceof Error ? err.message : 'Gagal mencetak lewat Windows Spooler'
    }
  }
}

/**
 * Fallback silent print via hidden Electron BrowserWindow.
 */
async function printImageSilently4R(options: {
  imagePath: string
  printerName: string
  copies: number
  calibration?: PrinterCalibrationConfig
}): Promise<{ success: boolean; reason?: string }> {
  const cal = clampCalibration(options.calibration)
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
      transform-origin: center center;
      transform: translate(${cal.offsetXMm}mm, ${cal.offsetYMm}mm) scale(${(cal.zoomPercent / 100).toFixed(4)});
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

    const safeCopies = Math.max(1, Math.min(25, Math.round(options.copies || 1)))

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

  constructor(
    private readonly printerName: string,
    private readonly options: WindowsPrinterOptions = {}
  ) {}

  private async dispatchPrint(
    imagePath: string,
    copies: number
  ): Promise<{ success: boolean; reason?: string }> {
    if (process.platform === 'win32' && this.printerName) {
      const nativeRes = await printImageNativeWindows4R({
        imagePath,
        printerName: this.printerName,
        copies,
        tray: this.options.tray,
        quality: this.options.quality,
        paperSize: this.options.paperSize,
        calibration: this.options.calibration
      })
      if (nativeRes.success) return nativeRes
    }

    return printImageSilently4R({
      imagePath,
      printerName: this.printerName,
      copies,
      calibration: this.options.calibration
    })
  }

  async print(request: PrintJobRequest): Promise<PrintJobResult> {
    const archived = await this.archive.print(request)

    try {
      const spool = await this.dispatchPrint(request.filePath, request.copies)

      if (!spool.success) {
        return {
          success: false,
          adapter: 'windows-silent',
          outputPath: archived.outputPath,
          message: `Gagal cetak ke "${this.printerName || 'Default'}": ${spool.reason || 'Printer tidak merespons'} (arsip lokal tersimpan)`
        }
      }

      const traySuffix = this.options.tray ? ` · ${this.options.tray}` : ''
      return {
        success: true,
        adapter: 'windows-silent',
        outputPath: archived.outputPath,
        message: `Dikirim ke "${this.printerName || 'Default'}" (${request.copies} lembar 4R${traySuffix})`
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
    const generated = await this.archive.testPrint(this.options.calibration)
    if (!generated.outputPath) {
      return {
        success: false,
        adapter: 'windows-silent',
        message: 'Gagal membuat gambar test print'
      }
    }

    try {
      const spool = await this.dispatchPrint(generated.outputPath, 1)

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
  printerName: string,
  options?: WindowsPrinterOptions
): PrinterAdapter {
  if (adapterType === 'windows-silent') {
    return new WindowsSilentPrinterAdapter(printerName, options)
  }
  return new MockPrinterAdapter(options?.calibration)
}

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="resources/brand/swf-lockup-white.png" />
    <source media="(prefers-color-scheme: light)" srcset="resources/brand/swf-lockup-dark.png" />
    <img src="resources/brand/swf-lockup-dark.png" alt="Snap With Friends" height="56" />
  </picture>
</p>

<h1 align="center">Snap With Friends — Desktop Photobooth</h1>

<p align="center">
  Aplikasi photobooth desktop <strong>offline-first</strong> untuk Windows berbasis Electron, React, TypeScript, dan Sharp.<br />
  Mendukung kamera <strong>DSLR/Mirrorless Direct USB</strong>, cetak foto 4R 300 DPI dengan kontrol tray &amp; kualitas Windows Native, <strong>Live Photo MP4</strong>, kustomisasi tampilan video loop, dan instant QR softcopy ke <code>www.swfriends.my.id</code>.
</p>

---

## Walkthrough Demo

Alur kiosk lengkap hingga manajemen operator `v1.1.1` (direkam menggunakan mode *Studio Demo* bawaan tanpa kamera fisik):

<p align="center">
  <img src="docs/demo-walkthrough.gif" alt="Snap With Friends v1.1.1 Step-by-Step Demo Walkthrough" width="880" />
</p>

1. **Idle & Attract Screen** — Layar pembuka touch-first (mendukung background warna, gambar, maupun video loop MP4) dengan hidden operator trigger (ketuk logo 5×).
2. **Payment & Voucher Gate** — Pilihan jumlah cetak (`1–4 lembar`), QRIS statis, dan modal kode voucher (gratis, diskon `%`, atau potongan `Rp`).
3. **Frame Template Selection** — Grid template 2:3 tanpa scroll dengan paginasi otomatis serta label harga opsional per frame (hanya tampil jika frame berbayar).
4. **Live Capture & Live Frame Preview 1:1** — Live preview dominan dengan opsi Timer (`Mati / 3 / 5 dtk`), Cermin, 8 filter real-time, pratinjau frame 1:1 langsung terisi di sisi kanan, dukungan shutter `Space / Enter`, dan kamera **Webcam / Capture Card**, **DSLR Direct USB**, atau **Hot-Folder**.
5. **Interactive Review & Edit** — Drag-to-pan dan zoom `1.0×–1.8×` pada 60 FPS dengan matematika crop identik 1:1 terhadap render 300 DPI Sharp, tap-to-assign foto antar kotak, 8 filter studio, dan selective single-shot retake.
6. **Print Copies & Add-On Modal** — Pop-up `Jumlah Cetak (- X +)` sebelum cetak dengan perhitungan otomatis tagihan add-on QRIS untuk tambahan lembar di sesi berbayar.
7. **300 DPI Print, Live Photo MP4 & Instant QR** — Cetak 4R borderless via Windows Print Spooler, render video **Live Photo MP4 H.264 (`720×1080`)** di dalam frame, dan tampilkan QR `www.swfriends.my.id/g/SWF-XXXXX` secara instan.
8. **Operator — Tampilan & Branding** — Kustomisasi background (warna solid, foto, atau video loop `.mp4`/`.webm`/`.mov`), slider gelap latar, 4 preset font offline, warna tombol & teks, teks layar depan, dan logo kustom dengan live preview 16:9.
9. **Operator — Frame & Quick Price** — Visual Frame Builder (PNG transparan & auto chroma-key greenscreen) serta input harga cepat (`Rp`) langsung pada tiap kartu frame.
10. **Operator — Galeri Lokal** — Manajemen sesi lokal lengkap dengan pratinjau strip & Live Photo, **QR Sesi** (untuk tamu yang lupa scan), cetak ulang 1 klik, upload ulang, bulk delete, dan export CSV.

---

## Arsitektur Sistem

```text
┌─────────────────────────────────────────────────────────────────────────┐
│  Renderer Process (React 19 + Tailwind CSS v4)                          │
│  6-Screen Kiosk UI · 60 FPS WYSIWYG Review · Live Photo MP4 Recorder    │
│  Custom Theme & Video Loop Backdrop · Operator Dashboard                │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │ IPC (Binary Uint8Array & media:// Range — zero Base64)
┌───────────────────────────────▼─────────────────────────────────────────┐
│  Main Process (Electron 35 / Node 22)                                   │
│  ├── Compositor (Sharp)       → print-300dpi.jpg + strip.jpg + pose-NN  │
│  ├── PrinterAdapter           → Windows Native PrintDocument (Tray,     │
│  │                              PaperSize, Quality, Driver Properties)  │
│  ├── DslrBridge               → Bundled USB DSLR Engine (Canon/Nikon/   │
│  │                              Sony/Fuji Live View + Auto-Shutter)     │
│  ├── HotFolderWatcher         → chokidar (EOS Utility / tethered shoot) │
│  ├── UploadQueue (node:sqlite)→ WAL persistent queue + 7d/30d cleanup   │
│  ├── SyncWorker               → Background upload (strip/raw/MP4) + 404 │
│  └── LocalGalleryServer       → Dual-stack HTTP :4000 (/sessions/:kode) │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │ HTTPS (REST /sessions atau Presigned R2)
┌───────────────────────────────▼─────────────────────────────────────────┐
│  Guest Gallery Web (www.swfriends.my.id/g/SWF-XXXXX)                    │
│  Photo Strip + Live Photo MP4 Switcher + Raw Poses (Vercel Blob 7-day)  │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## Tech Stack

| Layer | Teknologi | Peran & Alasan Teknis |
| :--- | :--- | :--- |
| **Desktop Runtime** | Electron 35, `electron-vite`, Vite 6 | Kiosk fullscreen Windows, akses langsung Print Spooler, filesystem, custom `media://` HTTP Range streaming, dan native SQLite. |
| **Frontend UI** | React 19, TypeScript 5, Tailwind CSS v4 | UI touch-first zero-scroll dengan animasi GPU-accelerated dan strict typing end-to-end antara Main, Preload, dan Renderer. |
| **Typography & Icons** | `@fontsource/inter`, `@fontsource/fredoka`, `lucide-react` | Seluruh preset font di-bundle lokal agar tampilan tetap identik 100% dalam kondisi offline total. |
| **Image & Live Photo** | `sharp` (`sharp.cache(false)`), Native `MediaRecorder` H.264 | Compositing 300 DPI (`1200×1800 px` sRGB `4:4:4`), chroma-key greenscreen, 8 filter warna, dan ring-buffer video MP4 (`720×1080`) di dalam frame. |
| **Local Queue & Storage** | Native `node:sqlite` (WAL mode) | Antrean upload offline persisten bawaan Node 22 / Electron 35 — tahan mati lampu dan bebas isu kompilasi C++ native module di Windows. |
| **Hardware Capture** | WebRTC `getUserMedia`, Bundled DSLR USB Engine, `chokidar` | Mendukung webcam/HDMI capture card, **DSLR/Mirrorless Direct USB** (Canon EOS 1100D/M/R, Nikon, Sony, Fuji — Live View + Auto-Shutter + Full-Res JPG), serta Hot-Folder tethering. |
| **Printing & QR** | Windows Native GDI+ `PrintDocument`, `printui.dll`, `qrcode`, `nanoid` | Cetak foto 4R tanpa dialog dengan pemilihan **Tray**, **Ukuran Kertas**, **Kualitas Cetak**, dan akses 1 klik ke *Printing Preferences* asli Canon/Epson. |
| **Packaging** | `electron-builder` | Menghasilkan Windows NSIS Installer (`.exe`) dan Portable `.exe` dengan `sharp` unpacked serta aset brand, frame, dan DSLR USB Engine terbundel. |

---

## Fitur Utama

### Mode Operasional & Harga Fleksibel
- **Self-Service:** Layar pembayaran QRIS statis, pemilih `1–4 lembar`, pop-up **Tambah Cetak (`- X +`)** dengan add-on QRIS otomatis (batas maks add-on dapat diatur, default `10`), dan **Voucher Pro** (gratis 100%, diskon `%`, potongan `Rp`, kuota, batas lembar, expired, generator kode massal).
- **Event Reguler & Event Khusus:** Profil terisolasi per acara (`events/<slug>/{frames,sessions,prints}`), frame khusus event, auto-skip jika hanya 1 frame, dan pengaturan **Lanjut Foto (`Otomatis` / `Per Foto`)** di tab *Booth*.
- **Harga Opsional per Frame + Quick Edit:** Setiap frame (reguler maupun event khusus) dapat diberi harga berbeda langsung dari kolom **`Rp`** pada kartu frame. Frame gratis tidak menampilkan label harga di kiosk; alur kiosk otomatis beralih ke layar pembayaran saat tamu memilih frame berbayar.

### Studio Imaging, Live Photo & Custom Branding
- **Live Photo MP4 ala iPhone:** Ring buffer merekam momen sebelum jepret (jalan di Webcam, Capture Card, maupun DSLR USB) lalu merender video MP4 H.264 (`720×1080`) di dalam frame — otomatis diputar ulang di layar selesai, galeri lokal, dan halaman QR web (`Live | Foto`).
- **Custom Tampilan & Branding (`Operator → Tampilan`):** Ganti latar kiosk dengan warna solid, foto, atau **video loop MP4/WebM/MOV**, atur gelap latar (`0–75%`), cakupan (`Layar Depan` / `Semua Layar`), toggle photostrip showcase, warna tombol & teks otomatis kontras, 4 font offline (*Modern Sans*, *Editorial Serif*, *Playful Rounded*, *Studio Mono*), teks layar depan, logo kustom, dan live preview 16:9.
- **Visual Frame Builder:** Upload PNG transparan maupun **greenscreen** (auto chroma-key & deteksi koordinat kotak otomatis), drag-and-resize slot dengan garis sobek tengah, dan sakelar *Duplikat Kiri-Kanan (3 Foto × 2 Strip)* vs *Semua Unik*.

### Hardware Kamera & Printer Foto Windows
- **3 Mode Kamera (`Operator → Perangkat`):**
  - **Webcam / Capture Card** — Webcam USB & HDMI Capture Card (proteksi anti-zombie stream).
  - **DSLR USB (Bundled)** — Langsung via USB tanpa install aplikasi tambahan (Canon termasuk 1100D, Nikon, Sony, Fuji) dengan Live View, Auto-Shutter, opsi **Shutter Fokus (`Autofokus` / `Tanpa AF`)**, tombol **Tes Jepret**, serta auto-minimize & auto-close bersih saat SWF ditutup.
  - **Hot-Folder** — Tethering manual via `chokidar`.
- **Kontrol Printer Foto Lengkap:** Mendukung printer multi-tray seperti **Canon PIXMA G6070**, **Epson L3210/L3211**, dan **Epson L8050** dengan selector **Tray Kertas** (baca langsung dari driver, mis. `Rear Tray` vs `Cassette`), **Ukuran Kertas**, **Kualitas Cetak (`Default` / `Normal` / `High`)**, dan tombol **Setting Driver** 1 klik ke *Printing Preferences* asli Windows (untuk *Photo Paper Plus Glossy II / Semi-gloss* & *Borderless Printing*).

### Offline-First Cloud Sync & Galeri Lokal
- **Optimistic QR:** QR langsung tampil saat cetak tanpa menunggu koneksi internet; background worker otomatis mengunggah strip, pose mentah, dan `live-photo.mp4` saat jaringan kembali.
- **Sinkronisasi Dua Arah & Galeri Lokal:** Status otomatis sinkron (`Dihapus`) saat sesi dihapus/expired 7 hari di cloud, lengkap dengan tombol **QR Sesi**, **Cetak Ulang**, **Upload Ulang**, bulk delete, auto-cleanup, dan **Export CSV** (UTF-8 BOM).

---

## Struktur Proyek

```text
├── cloud-gallery-worker/        # Alternatif backend Cloudflare Worker + R2 siap deploy
├── docs/                        # Aset dokumentasi & walkthrough GIF (demo-walkthrough.gif)
├── resources/
│   ├── brand/                   # Aset logo SWF (Light, Dark, & swf-icon.ico)
│   ├── frames/                  # 4 template seed 300 DPI (overlay.png, preview.png, frame.json)
│   └── dslr-bridge/             # (Git-ignored) Staged DSLR USB Engine hasil `npm run prepare:dslr`
├── scripts/
│   ├── prepare-dslr-bridge.mjs  # Stage & pruning engine DSLR USB + silent branding.xml
│   ├── prepare-brand-assets.mjs # Olah aset logo Light/Dark
│   ├── build-win-icon.mjs       # Generator icon Windows (.ico)
│   └── import-greenscreen-frames.mjs
├── src/
│   ├── shared/                  # Tipe TypeScript & definisi channel IPC
│   ├── preload/                 # ContextBridge aman (`window.swfApi`)
│   ├── main/                    # Main Process:
│   │   ├── compositor.ts        # Engine Sharp 300 DPI, crop pan/zoom & 8 filter
│   │   ├── printerAdapter.ts    # Windows Native PrintDocument (Tray, Quality, Driver UI)
│   │   ├── dslrBridge.ts        # DSLR Direct USB bridge (Live View, Shutter, Auto-Close)
│   │   ├── hotFolderWatcher.ts  # Watcher DSLR Hot-Folder berbasis chokidar
│   │   ├── frameEngine.ts       # Loader frame reguler & frame khusus event
│   │   ├── frameBuilder.ts      # Auto chroma-key greenscreen, editor template & quick price
│   │   ├── eventManager.ts      # Manajemen profil & isolasi direktori Event Khusus
│   │   ├── voucherEngine.ts     # Validasi diskon, kuota, expired & redeem voucher
│   │   ├── uploadQueueDb.ts     # SQLite WAL offline queue, auto-cleanup 7d & auto-prune 30d
│   │   ├── syncWorker.ts        # Background uploader (strip + raw + live-photo.mp4) + 404 sync
│   │   ├── localGalleryServer.ts# Server HTTP lokal (:4000) kontrak /sessions/:kode
│   │   ├── localGalleryManager.ts# Listing, reprint, QR, bulk delete, upload ulang & CSV
│   │   └── protocol.ts          # Custom media:// protocol dengan dukungan HTTP Range (video loop)
│   └── renderer/                # React Kiosk UI, Live Photo Renderer & Operator Dashboard
└── electron-builder.yml         # Konfigurasi build Windows Installer & Portable .exe
```

---

## Menjalankan Proyek

### Prasyarat
- **Node.js** `v20+` (diuji pada `v24.13.1`)
- **npm** `v10+`
- **Windows 10 / 11 (x64)**

### Instalasi & Development
```powershell
npm install
npm run dev
```

### Build & Packaging Windows (`.exe`)
```powershell
# Validasi TypeScript (Main & Renderer)
npm run typecheck

# Production bundle (Main, Preload, Renderer)
npm run build

# (Opsional sebelum dist:win) Stage DSLR USB Engine ke resources/dslr-bridge/
npm run prepare:dslr

# Build executable unpacked untuk uji cepat (dist/win-unpacked/)
npm run dist:dir

# Build Windows NSIS Installer & Portable .exe (dist/)
npm run dist:win
```

> Setelah mengubah file di `src/main/` atau `src/preload/`, restart `npm run dev` agar Electron memuat ulang Main Process dan Preload.

---

## Konfigurasi Default & Penyimpanan Lokal

| Item | Nilai Default |
| :--- | :--- |
| **PIN Operator** | `1234` (ketuk logo SWF **5×** di Layar Idle) |
| **Output Cetak** | `1200 × 1800 px` (4R 4"×6", 300 DPI, JPEG `sRGB` `4:4:4`) |
| **Output Softcopy** | `strip.jpg` + `live-photo.mp4` (`720×1080` H.264) + `pose-01..NN.jpg` |
| **Domain Galeri QR** | `https://www.swfriends.my.id/g/SWF-XXXXX` |
| **Endpoint Cloud Default** | `https://www.swfriends.my.id/api/booth` (`REST /sessions`) |
| **Server Galeri Lokal** | `http://localhost:4000` |
| **Voucher Bawaan** | `SWFVIP` (Gratis Unlimited), `SWF2026` (Diskon 20%, kuota 50), `FREE` (Gratis 1×, maks. 1 lembar) |

Seluruh data operasional tersimpan di `%APPDATA%\swf-desktop-photobooth\`:
- `settings.json` — Konfigurasi booth, tema kustom, printer/kamera, harga, voucher, dan cloud sync.
- `branding/` — File background gambar/video loop dan logo kustom.
- `upload-queue.db` — Database SQLite antrean upload offline dan status sinkronisasi.

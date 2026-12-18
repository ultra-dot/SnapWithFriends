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
  Dirancang untuk operasional <em>self-service</em> maupun <em>event</em> dengan cetak 4R 300 DPI tanpa dialog dan instant QR softcopy ke <code>www.swfriends.my.id</code>.
</p>

---

## Walkthrough Demo

Seluruh alur kiosk hingga manajemen galeri operator (direkam menggunakan mode *Studio Demo* bawaan tanpa kamera fisik):

<p align="center">
  <img src="docs/demo-walkthrough.gif" alt="Snap With Friends Step-by-Step Demo Walkthrough" width="880" />
</p>

1. **Idle Screen** — Layar pembuka touch-first dengan rotasi showcase strip dan hidden operator trigger (ketuk logo 5×).
2. **Payment & Voucher Gate** — Pilihan jumlah cetak (`1–4 lembar`), QRIS statis, dan modal kode voucher (gratis, diskon `%`, atau potongan `Rp`).
3. **Frame Selection** — Grid template 2:3 tanpa scroll (paginasi otomatis, mendukung frame 2×6 duplikat maupun grid 4R unik).
4. **Live Capture** — Live preview dominan dengan opsi Timer (`Mati / 3 / 5 dtk`), Cermin, 8 filter real-time, **Live Frame Preview 1:1** di sisi kanan, dukungan shutter `Space / Enter`, **DSLR / Mirrorless Direct USB** (Canon, Nikon, Sony, Fuji), dan DSLR Hot-Folder.
5. **Interactive Review & Edit** — Drag-to-pan dan zoom `1.0×–1.8×` pada 60 FPS dengan matematika crop identik 1:1 terhadap render 300 DPI Sharp, tap-to-assign foto antar kotak, selective single-shot retake, dan pop-up **Jumlah Cetak (`- X +`)** dengan hitung add-on QRIS otomatis.
6. **300 DPI Print, Live Photo MP4 & Instant QR** — Cetak 4R borderless senyap ke Windows Print Spooler, render **Live Photo MP4 H.264** (looping di dalam frame), dan tampilkan QR `www.swfriends.my.id/g/SWF-XXXXX` secara instan tanpa menunggu upload selesai.
7. **Operator Dashboard** — Panel ber-PIN untuk manajemen Booth, **Tampilan & Branding** (background warna/foto/video loop MP4, 4 font offline, warna tombol & teks, logo kustom), Event Khusus, Voucher Pro, Perangkat, Visual Frame Builder, Cloud Sync, dan Galeri Lokal (preview foto + Live Photo, QR sesi, reprint 1 klik, bulk delete, export CSV).

---

## Arsitektur Sistem

```text
┌─────────────────────────────────────────────────────────────────────────┐
│  Renderer Process (React 19 + Tailwind CSS v4)                          │
│  6-Screen Kiosk UI · 60 FPS WYSIWYG Review · Operator Dashboard         │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │ IPC (Binary Uint8Array & media:// — zero Base64)
┌───────────────────────────────▼─────────────────────────────────────────┐
│  Main Process (Electron 35 / Node 22)                                   │
│  ├── Compositor (Sharp)       → print-300dpi.jpg + strip.jpg + pose-NN  │
│  ├── PrinterAdapter           → Silent 4R Borderless (Windows Spooler)  │
│  ├── HotFolderWatcher         → chokidar (EOS Utility / digiCamControl) │
│  ├── UploadQueue (node:sqlite)→ WAL persistent queue + 7d/30d cleanup   │
│  ├── SyncWorker               → Background upload + 404/expired sync    │
│  └── LocalGalleryServer       → Dual-stack HTTP :4000 (/sessions/:kode) │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │ HTTPS (REST /sessions atau Presigned R2)
┌───────────────────────────────▼─────────────────────────────────────────┐
│  Guest Gallery Web (www.swfriends.my.id/g/SWF-XXXXX)                    │
│  Vercel Blob (7-day Cron auto-cleanup + /admin) atau Cloudflare R2      │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## Tech Stack

| Layer | Teknologi | Peran & Alasan Teknis |
| :--- | :--- | :--- |
| **Desktop Runtime** | Electron 35, `electron-vite`, Vite 6 | Kiosk fullscreen Windows, akses langsung Print Spooler, filesystem, dan native SQLite tanpa dependensi server eksternal. |
| **Frontend UI** | React 19, TypeScript 5, Tailwind CSS v4 | UI touch-first zero-scroll dengan animasi GPU-accelerated dan strict typing end-to-end antara Main, Preload, dan Renderer. |
| **Typography & Icons** | `@fontsource/inter`, `@fontsource/fredoka`, `lucide-react` | Seluruh font di-bundle lokal agar tampilan dan preset font identik 100% dalam kondisi offline total. |
| **Image Engine** | `sharp` (`sharp.cache(false)`) | Compositing paralel 300 DPI (`1200×1800 px` sRGB `4:4:4`), chroma-key otomatis untuk template greenscreen, dan 8 filter warna tanpa file locking di Windows. |
| **Local Queue & Storage** | Native `node:sqlite` (WAL mode) | Antrean upload offline persisten bawaan Node 22 / Electron 35 — tahan mati lampu dan bebas isu kompilasi C++ native module di Windows. |
| **Hardware Capture** | WebRTC `getUserMedia`, Bundled DSLR USB Bridge, `chokidar` | Mendukung webcam/HDMI capture card, kamera **DSLR/Mirrorless Direct USB** (Canon, Nikon, Sony, Fuji — Live View + Auto-Shutter + Full-Res JPG), serta Hot-Folder tethering. |
| **Printing & QR** | Electron Silent Print, `qrcode`, `nanoid` | Cetak 4R (`4×6 in`) borderless tanpa dialog print OS dan generasi SVG QR code secara offline dalam hitungan milidetik. |
| **Packaging** | `electron-builder` | Menghasilkan Windows NSIS Installer (`.exe`) dan versi Portable dengan `sharp` unpacked serta aset frame/brand terbundel rapi. |

---

## Fitur Utama

### Mode Operasional
- **Self-Service:** Layar pembayaran QRIS statis, pemilih `1–4 lembar`, dan validasi **Voucher Pro** (gratis 100%, diskon `%`, potongan `Rp`, kuota pemakaian, batas lembar, tanggal kadaluarsa, serta generator kode acak massal).
- **Event Reguler:** Melewati layar pembayaran (unlimited) menggunakan daftar template reguler.
- **Event Khusus:** Profil terisolasi per acara/klien (`events/<slug>/{frames,sessions,prints}`), frame khusus event, auto-skip jika hanya 1 frame, dan filter laporan per event.

### Studio Imaging, Live Photo & Custom Branding
- **Live Photo MP4 di Dalam Frame:** Rolling ring buffer merekam momen sebelum jepret dan merender video MP4 H.264 (`720×1080`) di dalam frame photostrip — otomatis diputar ulang di layar selesai, galeri lokal, dan halaman QR tamu (`www.swfriends.my.id/g/SWF-XXXXX`).
- **Custom Tampilan & Branding:** Ubah background layar kiosk dengan warna solid, gambar, atau **video loop MP4/WebM**, atur overlay gelap, warna tombol & teks otomatis kontras, 4 preset font offline, judul/tombol layar depan, dan upload logo kustom event.
- **Visual Frame Builder:** Upload PNG transparan maupun **greenscreen** (auto chroma-key & deteksi koordinat kotak otomatis), drag-and-resize slot dengan garis sobek tengah, serta sakelar *Duplikat Kiri-Kanan (3 Foto × 2 Strip)* vs *Semua Unik*.
- **8 Filter Studio:** `Original`, `B&W`, `Vintage`, `Soft Glow`, `Cool Film`, `Matte`, `Peach`, dan `Noir` dengan live preview di layar kamera dan thumbnail foto asli di layar edit.

### Offline-First Cloud Sync & Galeri Lokal
- **Optimistic QR:** QR langsung tampil saat cetak tanpa menunggu koneksi internet; background worker otomatis mengunggah ulang tiap 10 detik saat jaringan kembali.
- **Sinkronisasi Status Dua Arah:** Sesi yang dihapus dari web `/admin` atau melewati masa simpan 7 hari otomatis diperbarui statusnya menjadi `Dihapus` di desktop, dengan opsi **Upload Ulang** kapan saja dari file lokal.
- **Manajemen Galeri Lokal:** Thumbnail photo strip, modal preview (strip + seluruh pose mentah), **Cetak Ulang (Reprint)** 1 klik, buka folder sesi, hapus lokal/massal, pembersihan temp otomatis (> 7 hari), dan **Export CSV** (UTF-8 BOM untuk Excel).
- **Built-in Local Gallery Server (`http://localhost:4000`):** Server HTTP dual-stack IPv4/IPv6 untuk preview galeri lokal (`/g/:kode`) maupun integrasi langsung saat pengembangan Next.js (`GALLERY_API_BASE_URL=http://localhost:4000`).

---

## Struktur Proyek

```text
├── cloud-gallery-worker/      # Alternatif backend Cloudflare Worker + R2 siap deploy
├── docs/                      # Aset dokumentasi & demo walkthrough GIF
├── resources/
│   ├── brand/                 # Aset logo SWF (Light, Dark, & swf-icon.ico)
│   └── frames/                # 4 template seed 300 DPI (overlay.png, preview.png, frame.json)
├── scripts/                   # Utilitas build icon Windows, import greenscreen & aset brand
├── src/
│   ├── shared/                # Tipe TypeScript & definisi channel IPC
│   ├── preload/               # ContextBridge aman (`window.swfApi`)
│   ├── main/                  # Main Process:
│   │   ├── compositor.ts      # Engine Sharp 300 DPI, crop pan/zoom & 8 filter
│   │   ├── printerAdapter.ts  # MockPrinterAdapter & WindowsSilentPrinterAdapter (4R)
│   │   ├── hotFolderWatcher.ts# Watcher DSLR Hot-Folder berbasis chokidar
│   │   ├── frameEngine.ts     # Loader frame reguler & frame khusus event
│   │   ├── frameBuilder.ts    # Auto chroma-key greenscreen & editor template
│   │   ├── eventManager.ts    # Manajemen profil & isolasi direktori Event Khusus
│   │   ├── voucherEngine.ts   # Validasi diskon, kuota, expired & redeem voucher
│   │   ├── uploadQueueDb.ts   # SQLite WAL offline queue, auto-cleanup 7d & auto-prune 30d
│   │   ├── syncWorker.ts      # Background uploader (REST /sessions & Presigned) + 404 sync
│   │   ├── localGalleryServer.ts  # Server HTTP lokal (:4000) kontrak /sessions/:kode
│   │   ├── localGalleryManager.ts # Listing, reprint, bulk delete, upload ulang & export CSV
│   │   └── protocol.ts        # Custom media:// protocol (anti Base64 IPC)
│   └── renderer/              # React Kiosk UI & Operator Dashboard
└── electron-builder.yml       # Konfigurasi build Windows Installer & Portable .exe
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
| **Output Softcopy** | `strip.jpg` + `pose-01..NN.jpg` (JPEG `sRGB` universal iOS/Android) |
| **Domain Galeri QR** | `https://www.swfriends.my.id/g/SWF-XXXXX` |
| **Endpoint Cloud Default** | `https://www.swfriends.my.id/api/booth` (`REST /sessions`) |
| **Server Galeri Lokal** | `http://localhost:4000` |
| **Voucher Bawaan** | `SWFVIP` (Gratis Unlimited), `SWF2026` (Diskon 20%, kuota 50), `FREE` (Gratis 1×, maks. 1 lembar) |

Seluruh data operasional tersimpan di `%APPDATA%\swf-desktop-photobooth\`:
- `settings.json` — Konfigurasi booth, harga, voucher, dan pengaturan cloud sync.
- `upload-queue.db` — Database SQLite antrean upload offline dan status sinkronisasi.
- `print-logs.json` — Riwayat cetak lokal.
- `frames/`, `sessions/`, `mock-prints/`, `events/<slug>/` — Aset template, file sesi, dan arsip cetak.

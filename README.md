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
  Mendukung kamera <strong>DSLR/Mirrorless Direct USB</strong>, cetak foto 4R 300 DPI dengan <strong>Preset Cepat Multi-Printer</strong> &amp; <strong>Kalibrasi Cetak (Zoom/Offset mm)</strong>, <strong>Live Photo MP4 Full HD</strong>, Form Data Tamu, kustomisasi tampilan video loop, instant QR softcopy, serta sinkronisasi transaksi ke <code>www.swfriends.my.id</code>.
</p>

---

## Walkthrough Demo

Alur kiosk lengkap hingga pengaturan operator (direkam menggunakan mode *Studio Demo* bawaan tanpa kamera fisik):

<p align="center">
  <img src="docs/demo-walkthrough-v1.1.5.gif" alt="Snap With Friends v1.1.5 Dark Mode Walkthrough" width="880" />
</p>

1. **Idle Screen** — Layar pembuka touch-first (mendukung background warna, gambar, maupun video loop MP4) dengan akses operator tersembunyi (ketuk logo 5×).
2. **Form Data Tamu (Opsional)** — Layar sapaan dinamis (`Hai! Siapa namamu?` → `Hai, [Nama]!`) dengan pengaturan per kolom (`Sembunyikan / Opsional / Wajib`) untuk Nama, No. WhatsApp, dan Email.
3. **Frame Selection** — Grid template 2:3 tanpa scroll dengan paginasi otomatis serta label harga opsional per frame (hanya tampil jika frame diberi harga).
4. **Payment & Voucher Gate** — Pilihan jumlah cetak (`1–4 lembar`), QRIS custom (dengan drag & zoom cropper), serta kode voucher (gratis, diskon `%`, atau potongan `Rp`).
5. **Live Capture & Preview Frame 1:1** — Live preview kamera dengan Timer (`Mati / 3 / 5 dtk`), Cermin, 8 filter warna, pratinjau frame langsung terisi di sisi kanan, dukungan shutter `Space / Enter`, dan kamera **Webcam / Capture Card**, **DSLR Direct USB**, atau **Hot-Folder**.
6. **Review & Edit** — Drag-to-pan dan zoom `1.0×–1.8×` yang sesuai 1:1 dengan hasil render 300 DPI Sharp, tukar posisi foto antar kotak, 8 filter warna, dan retake per pose.
7. **Jumlah Cetak & Add-On** — Pop-up `Jumlah Cetak (- X +)` sebelum cetak dengan perhitungan otomatis tagihan tambahan lembar (add-on) pada sesi berbayar.
8. **Cetak 300 DPI, Live Photo MP4 & Instant QR** — Cetak 4R via Windows Print Spooler, render video **Live Photo MP4 H.264 5 detik** (`9:16 Story & Reels` atau `2:3 Strip Asli`), dan tampilkan QR `www.swfriends.my.id/g/SWF-XXXXX` langsung tanpa menunggu upload selesai.
9. **Operator — Perangkat (Kamera, Printer & Kalibrasi)** — Kartu **Kamera** terpisah (DSLR USB + Tes Jepret + Log Diagnostik), kartu **Printer** dengan **Preset Cepat Multi-Printer**, Tray, Ukuran Kertas, Kualitas (`Default / Normal / High`), Setting Driver, serta kartu **Kalibrasi cetak** (`Zoom`, `Geser horizontal`, `Geser vertikal`).
10. **Operator — Cloud, Analitik & Galeri Lokal** — Upload background foto/video + label mode sesi (`Self-Service / Event Reguler / Event Khusus`), sinkronisasi transaksi berbayar ke `/admin` Analitik, serta Galeri Lokal dengan tombol `WA` tamu, `QR Sesi`, cetak ulang, dan export CSV.

---

## Arsitektur Sistem

```text
┌─────────────────────────────────────────────────────────────────────────┐
│  Renderer Process (React 19 + Tailwind CSS v4)                          │
│  7-Screen Kiosk UI · Review Pan/Zoom · WebCodecs Live Photo MP4         │
│  Custom Theme & Video Loop Backdrop · Operator Dashboard                │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │ IPC (Binary Uint8Array & media:// Range)
┌───────────────────────────────▼─────────────────────────────────────────┐
│  Main Process (Electron 35 / Node 22)                                   │
│  ├── Compositor (Sharp)       → print-300dpi.jpg + strip.jpg + pose-NN  │
│  ├── PrinterAdapter           → Windows Native PrintDocument (Preset,   │
│  │                              Tray, PaperSize, Quality, Zoom/Offset)  │
│  ├── DslrBridge               → Bundled USB DSLR Engine (Raw TCP HTTP,  │
│  │                              Live View, Shutter, Log Diagnostik)     │
│  ├── HotFolderWatcher         → chokidar (tethering folder eksternal)   │
│  ├── UploadQueue (node:sqlite)→ WAL queue (upload_jobs + tx sync queue) │
│  ├── SyncWorker               → Upload strip/raw/MP4 + sessionMode +    │
│  │                              live sync transaksi berbayar/add-on     │
│  └── LocalGalleryServer       → Dual-stack HTTP :4000 (/sessions/:kode) │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │ HTTPS
┌───────────────────────────────▼─────────────────────────────────────────┐
│  Web Platform (www.swfriends.my.id)                                     │
│  ├── /g/SWF-XXXXX             → Galeri QR (Strip + Live Photo MP4 + Raw)│
│  └── /admin                   → Galeri Cloud (filter mode) & Analitik   │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## Tech Stack

| Layer | Teknologi | Peran |
| :--- | :--- | :--- |
| **Desktop Runtime** | Electron 35, `electron-vite`, Vite 6 | Kiosk fullscreen Windows, akses Print Spooler, clipboard native (`electron.clipboard`), `media://` HTTP Range streaming, dan SQLite bawaan. |
| **Frontend UI** | React 19, TypeScript 5, Tailwind CSS v4 | UI layar sentuh tanpa scroll dengan strict typing antara Main, Preload, dan Renderer. |
| **Typography & Icons** | `@fontsource/inter`, `@fontsource/fredoka`, `lucide-react` | Font di-bundle lokal agar tampilan konsisten dalam kondisi offline. |
| **Image & Live Photo** | `sharp` (`sharp.cache(false)`), WebCodecs `VideoEncoder` + `mp4-muxer` | Compositing 300 DPI (`1200×1800 px` sRGB `4:4:4`), auto chroma-key greenscreen, 8 filter warna, dan encode Live Photo MP4 H.264 5.0 detik CFR 24fps (`fastStart: 'in-memory'`). |
| **Local Queue & Storage** | Native `node:sqlite` (WAL mode) | Antrean upload foto (`upload_jobs`) dan transaksi (`transaction_sync_queue`) persisten di lokal — tahan mati listrik dan tanpa build native C++ tambahan. |
| **Hardware Capture** | WebRTC `getUserMedia`, Bundled DSLR USB Engine (`digiCamControl` + `exiv2.exe`), `chokidar` | Mendukung Webcam / HDMI Capture Card, DSLR Direct USB (Canon termasuk EOS 1100D, Nikon, Sony, Fuji) via raw TCP HTTP client (`node:net`), serta Hot-Folder tethering. |
| **Printing & QR** | Windows Native GDI+ `PrintDocument`, `printui.dll`, `qrcode`, `nanoid` | Cetak foto 4R silent dengan pemilihan Tray, Ukuran Kertas, Kualitas (`High (Foto)`), Preset Cepat multi-printer, dan Kalibrasi Zoom/Offset (mm). |
| **Packaging** | `electron-builder` | Menghasilkan Windows NSIS Installer (`Setup.exe`) dan `Portable.exe` dengan `sharp`, aset brand, frame, dan DSLR USB Engine terbundel. |

---

## Fitur Utama

### Mode Operasional, Data Tamu & Pembayaran
- **3 Mode Operasi (`Operator → Booth`):**
  - **Self-Service:** Pembayaran QRIS custom / voucher sebelum sesi, pilihan `1–4 lembar`, dan pop-up **Tambah Cetak (`- X +`)** dengan hitung tagihan add-on otomatis.
  - **Event Reguler:** Sesi gratis memakai koleksi frame reguler dan folder penyimpanan standar.
  - **Event Khusus:** Profil terpisah per acara (`events/<slug>/{frames,sessions,prints}`), koleksi frame khusus event, auto-skip jika hanya 1 frame, dan pengaturan **Lanjut Foto (`Otomatis` / `Per Foto`)**.
- **Form Data Tamu (`Operator → Booth`):** Opsional dinyalakan/dimatikan, dengan kontrol per kolom (**Nama**, **No. WhatsApp**, **Email**) masing-masing ke `Sembunyikan`, `Opsional`, atau `Wajib`. Data tamu tersimpan per sesi, muncul di Galeri Lokal, dan ikut masuk ke **Export CSV**.
- **Harga per Frame, Custom QRIS & Voucher (`Operator → Frame` & `Harga & Voucher`):**
  - Harga khusus (`Rp`) dapat diisi langsung di setiap kartu frame (frame tanpa harga tidak menampilkan label harga di kiosk).
  - Upload gambar **QRIS Custom** lengkap dengan editor drag posisi & slider zoom agar kode QR pas di tengah kotak pembayaran.
  - Manajemen voucher (Gratis 100%, Diskon `%`, Potongan `Rp`, batas kuota, batas lembar, tanggal kedaluwarsa, dan generate kode batch).

### Studio Imaging, Live Photo & Custom Branding
- **Live Photo MP4 Full HD (Siap IG Reels & Story):** Merekam momen sebelum jepret (jalan di Webcam, Capture Card, maupun DSLR USB) lalu merender MP4 H.264 5.0 detik non-fragmented via WebCodecs + `mp4-muxer` dalam dua pilihan format di tab *Booth*:
  - **`9:16 Story & Reels` (`1080×1920`)** — latar belakang blur halus + photo strip melayang bersudut rapi.
  - **`2:3 Strip Asli` (`1080×1620`)** — frame penuh tanpa margin samping.
- **Custom Tampilan & Branding (`Operator → Tampilan`):** Ganti latar belakang dengan warna solid, foto, atau **video loop** (`.mp4`/`.webm`/`.mov`), atur gelap latar (`0–75%`), cakupan (`Layar Depan` / `Semua Layar`), toggle showcase strip, 4 preset font offline, warna aksen & teks, judul/CTA layar depan, serta logo kustom dengan live preview 16:9.
- **Visual Frame Builder (`Operator → Frame`):** Upload PNG transparan atau greenscreen (auto chroma-key & deteksi koordinat kotak otomatis), drag/resize slot dengan garis bantu tengah, dan mode *Duplikat Kiri-Kanan (3 Foto × 2 Strip)* vs *Semua Unik*.

### Kamera DSLR/Webcam, Multi-Printer Preset & Kalibrasi Cetak
- **Kotak Kamera (`Operator → Perangkat`):**
  - **DSLR USB (Bundled):** Koneksi USB langsung (teruji di Canon EOS 1100D, mendukung Canon/Nikon/Sony/Fuji) dengan Live View, Auto-Shutter, opsi **Shutter Fokus (`Autofokus` / `Tanpa AF`)**, tombol **Tes Jepret**, **Log Diagnostik** 1-klik (`Salin Log`), serta auto-close bersih saat aplikasi ditutup (baik dari tombol `X` maupun `Keluar ke Desktop`).
  - **Webcam / Capture Card** & **Hot-Folder** untuk kebutuhan capture card HDMI atau tethering software eksternal.
- **Kotak Printer & Preset Cepat (`Operator → Perangkat`):**
  - Mendukung printer multi-tray seperti **Canon PIXMA G6070**, **Epson L3210/L3211**, dan **Epson L8050** dengan selector **Tray Kertas** (dibaca langsung dari driver, mis. `Rear Tray` / `Cassette`), **Ukuran Kertas**, **Kualitas Cetak (`Default` / `Normal` / `High (Foto)`)**, serta tombol **Setting Driver** ke *Printing Preferences* Windows.
  - **Preset Cepat Multi-Printer:** Simpan konfigurasi printer, tray, ukuran kertas, kualitas, dan angka kalibrasi sebagai preset (`+ Simpan Preset` / `Update Preset`) untuk berpindah antar mesin printer dalam 1 klik.
- **Kotak Kalibrasi Cetak (`Operator → Perangkat`):**
  - Pengaturan **Zoom (`80–120%`)**, **Geser horizontal (`-15.0` s.d. `+15.0 mm`)**, dan **Geser vertikal (`-15.0` s.d. `+15.0 mm`)** dengan tombol reset per baris.
  - Tombol **Test** mencetak lembar kalibrasi 4R lengkap dengan garis bantu batas, titik tengah, dan info nilai zoom/offset aktif.

### Offline-First Cloud Sync, Live Analitik & Galeri Lokal
- **Upload Foto & Mode Sesi (`POST /api/booth/sessions`):** QR langsung tampil saat cetak; background worker mengunggah strip, pose satuan, `live-photo.mp4`, dan metadata `sessionMode` (`self-service`, `event`, atau `special-event`) dari antrean SQLite.
- **Sinkronisasi Transaksi ke Analitik (`/admin` → `POST /api/booth/transactions`):** Transaksi dari sesi berbayar, voucher, maupun tambahan lembar cetak (add-on) otomatis masuk antrean SQLite dan disinkronkan ke dashboard **Analitik & Data** di web (sesi event gratis tidak dikirim agar data penjualan tetap bersih).
- **Galeri Lokal (`Operator → Galeri Lokal`):** Pratinjau strip & Live Photo, info data tamu, tombol **WA** (1 klik buka WhatsApp dengan link QR terisi otomatis), **QR Sesi**, **Cetak Ulang**, **Upload Ulang**, sinkronisasi status `Dihapus` dari cloud, bulk delete, dan **Export CSV** (UTF-8 BOM).

---

## Struktur Proyek

```text
├── cloud-gallery-worker/        # Alternatif backend Cloudflare Worker + R2
├── docs/                        # Aset dokumentasi & walkthrough GIF (demo-walkthrough-v1.1.5.gif)
├── resources/
│   ├── brand/                   # Aset logo SWF (Light, Dark, & swf-icon.ico)
│   ├── frames/                  # 4 template bawaan 300 DPI (overlay.png, preview.png, frame.json)
│   └── dslr-bridge/             # (Git-ignored) Staged DSLR USB Engine hasil `npm run prepare:dslr`
├── scripts/
│   ├── prepare-dslr-bridge.mjs  # Stage engine DSLR USB + Tools/exiv2.exe + branding.xml
│   ├── prepare-brand-assets.mjs # Olah aset logo Light/Dark
│   ├── build-win-icon.mjs       # Generator icon Windows (.ico)
│   └── import-greenscreen-frames.mjs
├── src/
│   ├── shared/                  # Tipe TypeScript & definisi channel IPC
│   ├── preload/                 # ContextBridge aman (`window.swfApi`)
│   ├── main/                    # Electron Main Process:
│   │   ├── compositor.ts        # Engine Sharp 300 DPI, crop pan/zoom & 8 filter
│   │   ├── printerAdapter.ts    # Windows Native PrintDocument (Tray, Quality, Zoom/Offset mm)
│   │   ├── dslrBridge.ts        # DSLR Direct USB bridge (Raw TCP HTTP, Live View, Log)
│   │   ├── hotFolderWatcher.ts  # Watcher DSLR Hot-Folder berbasis chokidar
│   │   ├── frameEngine.ts       # Loader frame reguler & frame khusus event
│   │   ├── frameBuilder.ts      # Auto chroma-key greenscreen, editor template & quick price
│   │   ├── eventManager.ts      # Manajemen profil & isolasi direktori Event Khusus
│   │   ├── voucherEngine.ts     # Validasi diskon, kuota, expired & redeem voucher
│   │   ├── uploadQueueDb.ts     # SQLite WAL: antrean upload foto & antrean sync transaksi
│   │   ├── syncWorker.ts        # Background uploader (sessions + transactions) & 404 sync
│   │   ├── localGalleryServer.ts# Server HTTP lokal (:4000) kontrak /sessions/:kode
│   │   ├── localGalleryManager.ts# Listing, reprint, QR, WA, bulk delete & Export CSV
│   │   └── protocol.ts          # Custom media:// protocol dengan dukungan HTTP Range
│   └── renderer/                # React Kiosk UI (termasuk GuestInfoScreen), WebCodecs Live Photo & Operator Dashboard
└── electron-builder.yml         # Konfigurasi build Windows Setup & Portable .exe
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
$env:NODE_OPTIONS='--max-old-space-size=4096'
npm run dist:win
```

> Setelah mengubah file di `src/main/` atau `src/preload/`, restart `npm run dev` agar Electron memuat ulang Main Process dan Preload.

---

## Konfigurasi Default & Penyimpanan Lokal

| Item | Nilai Default |
| :--- | :--- |
| **PIN Operator** | `1234` (ketuk logo SWF **5×** di Layar Idle) |
| **Output Cetak** | `1200 × 1800 px` (4R 4"×6", 300 DPI, JPEG `sRGB` `4:4:4`) |
| **Output Softcopy** | `strip.jpg` + `live-photo.mp4` (`1080×1920` 9:16 atau `1080×1620` 2:3, H.264 5.0s) + `pose-01..NN.jpg` |
| **Domain Galeri QR** | `https://www.swfriends.my.id/g/SWF-XXXXX` |
| **Endpoint Cloud & Analitik** | `https://www.swfriends.my.id/api/booth` (`/sessions` & `/transactions`) |
| **Server Galeri Lokal** | `http://localhost:4000` |
| **Voucher Bawaan** | `SWFVIP` (Gratis Unlimited), `SWF2026` (Diskon 20%, kuota 50), `FREE` (Gratis 1×, maks. 1 lembar) |

Seluruh data operasional tersimpan di `%APPDATA%\swf-desktop-photobooth\`:
- `settings.json` — Konfigurasi booth, tema kustom, printer/preset/kalibrasi, kamera, harga, voucher, dan cloud sync.
- `branding/` — File background gambar/video loop, logo kustom, dan gambar QRIS custom.
- `upload-queue.db` — Database SQLite untuk antrean upload foto/video dan antrean sinkronisasi transaksi.

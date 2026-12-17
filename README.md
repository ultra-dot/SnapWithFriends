# Snap With Friends (SWF) — Desktop Photobooth App

Aplikasi photobooth desktop **offline-first** berbasis **Electron + React + TypeScript + Sharp** untuk operasional *self-service* maupun *event* (wedding, corporate, pensi), terintegrasi dengan ekosistem galeri softcopy `swfriends.my.id`.

Dirancang ringan untuk laptop/PC Windows spesifikasi standar (RAM 4–8 GB) dengan stabilitas jangka panjang tanpa kebocoran memori (*zero Base64 over IPC*, custom `media://` protocol, `sharp.cache(false)`).

---

## Fitur Utama

### 1. Tiga Mode Operasional
- **Self-Service:** Layar pembayaran QRIS + pemilih jumlah cetak (`1–4 lembar`) + sistem **Voucher Pro** (Gratis 100%, Diskon `%`, Potongan `Rp`, kuota pakai, maks. lembar, kadaluarsa, & generator kode acak).
- **Event Reguler:** Melewati layar pembayaran (unlimited) dengan template frame reguler.
- **Event Khusus:** Profil terisolasi per acara/klien dengan folder sendiri (`events/<nama-event>/{frames,sessions,prints}`), frame khusus event, jumlah cetak otomatis, opsi auto-skip Pilih Frame jika hanya 1 frame, serta filter statistik riwayat per event.

### 2. Alur Kiosk 6 Layar (Touch-First, Zero Scroll)
1. **Idle / Attract Screen:** Showcase photostrip asli dengan crossfade halus, tema *monochrome silver-mist* & *darkroom*, plus *hidden trigger* (ketuk logo **5×** → PIN Operator).
2. **Payment & Voucher Gate:** Pilihan jumlah cetak (`1–4 lembar`), tampilan QRIS statis resmi, dan modal input kode voucher.
3. **Frame Selection:** Grid template 2:3 tanpa scroll (paginasi Next/Prev).
4. **Live Capture:**
   - Live view dominan dengan kontrol **Timer (`Mati / 3 dtk / 5 dtk`)**, **Cermin**, dan **8 Live Filter**.
   - Mode **Tanpa Timer (Manual Shutter)** mendukung tombol **Spasi / Enter** atau *remote shutter Bluetooth*.
   - Efek *radial countdown ring*, *analog shutter blink*, flash putih, dan suara beep/shutter sintetis offline (Web Audio API).
   - Manajemen kamera anti-leak: kamera hanya aktif di halaman kamera dan otomatis mati begitu sesi jepret selesai atau berpindah layar.
5. **Interactive Review & Edit (60 FPS WYSIWYG):**
   - **Drag-to-Pan & Zoom (`1.0× – 1.8×`)** langsung di dalam kotak frame — matematika crop 100% identik antara live preview dan output cetak 300 DPI `sharp`.
   - **Tap-to-Assign:** Bebas pilih/tukar foto ke kotak mana saja (otomatis sinkron kiri & kanan pada template *2×6 Duplikat Strip*).
   - **Selective Single-Shot Retake:** Ulang hanya 1 foto terpilih tanpa mengulang seluruh sesi.
   - **8 Filter Studio & Analog:** `Original`, `B&W`, `Vintage`, `Soft Glow`, `Cool Film`, `Matte`, `Peach`, `Noir` dengan live thumbnail foto asli tamu.
6. **Printing & Optimistic QR:**
   - Render paralel **Print File 300 DPI (`1200×1800 px`, JPEG `sRGB` `4:4:4`)**, **Web Strip (`strip.jpg`, JPEG `sRGB`)**, & **Foto Individual (`pose-01.jpg..pose-NN.jpg`)** di Main Process.
   - Animasi *printer eject* + **Optimistic QR Code** (`https://swfriends.my.id/g/SWF-XXXXX`) tampil instan tanpa menunggu upload cloud, diikuti *auto-reset* 45 detik.
   - Antrean upload offline tersimpan persisten di **SQLite (`upload-queue.db`)** + **Background Cloud Sync Worker** (otomatis retry saat internet kembali) + **Server Galeri Lokal (`http://localhost:4000`)** yang langsung kompatibel dengan `/g/[kode]` Next.js (`GALLERY_API_BASE_URL=http://localhost:4000`).

### 3. Menu Operator (Hidden, Ber-PIN)
Akses dengan mengetuk logo **Snap With Friends 5× berturut-turut** di Layar Idle (PIN default: **`1234`**):
- **Booth:** Ganti mode operasional, default timer, jeda antar foto, batas retake, suara shutter, & tema (`Silver Light` / `Darkroom`).
- **Event Khusus:** Buat/aktifkan profil event, buka/salin path folder event, atur cetak otomatis & frame khusus event.
- **Harga & Voucher:** Edit harga sesi/lembar, buat voucher manual atau **Generate Kode Acak** sekali pakai (`3 / 5 / 10` kode) + *Salin Semua*.
- **Perangkat:** Pilih mode kamera (**Webcam / Capture Card** atau **DSLR Hot-Folder** via `chokidar` untuk EOS Utility / digiCamControl / Sony Imaging Edge), pilih printer Windows (**Silent Print 4R borderless** tanpa dialog), tombol **Test Print**, serta daftar path lengkap + tombol Salin/Buka folder lokal.
- **Visual Frame Builder:** Upload PNG transparan maupun **greenscreen** (auto chroma-key + deteksi kotak otomatis), drag & resize kotak foto dengan garis sobek tengah, serta sakelar **Duplikat Kiri-Kanan (3 Foto × 2 Strip)** vs **Semua Unik**.
- **Cloud & Galeri:** Pre-configured untuk domain **`https://www.swfriends.my.id`** (`https://www.swfriends.my.id/api/booth`, protokol `REST /sessions`), toggle Server Galeri Lokal (`localhost:4000`), status antrean SQLite real-time, *Sync Sekarang*, *Tes Koneksi*, dan *Retry* per sesi.
- **Galeri Lokal:** Manajemen foto & riwayat lokal bergaya `/admin` lengkap dengan thumbnail photo strip, modal **Preview** (strip + semua pose individual), **Cetak Ulang (Reprint)** 1 klik, **Salin Link QR**, **Buka Folder**, **Bulk Delete** (hapus lokal), **Bersihkan > 7 Hari**, filter per event, serta **Export CSV** untuk laporan Excel.
- **Keamanan:** Ubah PIN Operator (`4–6 digit`), *Toggle Fullscreen*, & *Exit to Desktop*.

---

## Tech Stack

- **Desktop & Build:** Electron 35, `electron-vite`, Vite 6, TypeScript 5
- **Frontend UI:** React 19, Tailwind CSS v4, `lucide-react`, `@fontsource/inter` (bundled offline)
- **Image Compositing:** `sharp` (Electron Main Process, `sharp.cache(false)`)
- **Utilities:** `nanoid` (session ID), `qrcode` (SVG QR offline)

---

## Struktur Proyek

```text
├── cloud-gallery-worker/      # Backend Cloudflare Worker + R2 siap deploy (`api.swfriends.my.id`)
├── electron-builder.yml       # Konfigurasi packaging Windows Installer (.exe NSIS & Portable)
├── resources/
│   ├── brand/                 # Aset logo SWF (Light, Dark, & Window Icon)
│   └── frames/                # Seed template frame 300 DPI (overlay.png, preview.png, frame.json)
├── scripts/
│   ├── prepare-brand-assets.mjs       # Optimasi aset logo sumber ke Light/Dark PNG
│   ├── import-greenscreen-frames.mjs  # Batch chroma-key & import template greenscreen
│   └── generate-dummy-frames.mjs      # Generator template frame bawaan
└── src/
    ├── shared/                # Tipe TypeScript & konstanta channel IPC
    ├── preload/               # Bridge contextIsolation (`window.swfApi`)
    ├── main/                  # Electron Main Process:
    │   ├── index.ts           # Lifecycle window, kiosk lock & permission media
    │   ├── protocol.ts        # Custom `media://` protocol (anti Base64 IPC)
    │   ├── paths.ts           # Manajemen direktori userData (frames, sessions, prints, events)
    │   ├── compositor.ts      # Engine compositing 300 DPI, pan/zoom crop & 8 filter Sharp
    │   ├── frameEngine.ts     # Loader frame reguler & frame khusus event
    │   ├── frameBuilder.ts    # Upload PNG, auto chroma-key greenscreen & simpan frame
    │   ├── eventManager.ts    # CRUD profil Event Khusus & isolasi folder
    │   ├── voucherEngine.ts   # Validasi diskon/kuota/expired & redeem voucher
    │   ├── printerAdapter.ts  # Abstraksi PrinterAdapter (`Mock` & `WindowsSilent` 4R borderless)
    │   ├── hotFolderWatcher.ts # Watcher Hot-Folder DSLR/Mirrorless (`chokidar`)
    │   ├── settingsStore.ts   # Persistensi pengaturan & log cetak lokal
    │   ├── uploadQueueDb.ts   # SQLite offline upload queue & 7-day auto-cleanup
    │   ├── localGalleryManager.ts # Manajemen galeri lokal (list, reprint, bulk delete, export CSV)
    │   ├── localGalleryServer.ts # Server HTTP lokal (localhost:4000) kontrak /sessions/:kode
    │   ├── syncWorker.ts      # Background upload worker (Presigned R2/S3 & REST /sessions)
    │   └── ipcHandlers.ts     # Registrasi seluruh handler IPC
    └── renderer/              # React Kiosk UI & Operator Dashboard
        └── src/
            ├── adapters/      # `CameraAdapter` & `WebcamAdapter` (anti zombie-stream)
            ├── components/    # `SwfLogo`, `QrCodeBox`, `PinModal`, `OperatorModal`, `FrameBuilderModal`, `VoucherManagerSection`, `CloudSyncSection`, `LocalGallerySection`
            ├── screens/       # 6 layar Kiosk utama (`Idle`, `Payment`, `FrameSelection`, `Capture`, `Review`, `Printing`)
            ├── styles/        # Design system monochrome silver-mist, film grain & animasi GPU
            └── utils/         # Web Audio synthesizer untuk beep & shutter offline
```

---

## Cara Menjalankan (Development)

### Prasyarat
- **Node.js** `v20+` (diuji pada `v24.13.1`)
- **npm** `v10+`
- OS target: **Windows 10 / 11**

### Instalasi & Jalankan
```powershell
# 1. Install dependensi
npm install

# 2. Jalankan mode development (Electron + Vite HMR)
npm run dev
```

### Script Lainnya
```powershell
# Cek TypeScript (Node/Main & Web/Renderer)
npm run typecheck

# Production build (typecheck + bundle Main, Preload, & Renderer)
npm run build

# Preview hasil production build
npm start

# Paketkan Windows executable unpacked (uji cepat)
npm run dist:dir

# Paketkan Windows Installer (.exe NSIS) & Portable .exe siap sebar
npm run dist:win
```

> **Catatan:** Setelah perubahan pada file di `src/main/` atau `src/preload/`, hentikan proses (`Ctrl + C`) dan jalankan ulang `npm run dev` agar Electron memuat ulang Main Process & Preload terbaru.

---

## Konfigurasi Default

| Item | Nilai Default |
| :--- | :--- |
| **PIN Operator** | `1234` (ketuk logo **5×** di Layar Idle) |
| **Mode Awal** | `Self-Service` |
| **Resolusi Cetak** | `1200 × 1800 px` (4R 4"×6", 300 DPI, JPEG `sRGB` `4:4:4`) |
| **Softcopy Web** | `strip.jpg` + `pose-01..NN.jpg` (JPEG `sRGB` universal iOS/Android) |
| **Format QR Galeri** | `https://swfriends.my.id/g/SWF-XXXXX` |
| **Server Galeri Lokal** | `http://localhost:4000` (`GET /sessions/:kode` & `GET /files/:kode/:file`) |
| **Voucher Bawaan** | `SWFVIP` (Gratis Unlimited), `SWF2026` (Diskon 20%, kuota 50), `FREE` (Gratis 1× pakai, maks. 1 lembar) |

---

## Lokasi Penyimpanan Lokal (Windows)

Seluruh data operasional tersimpan otomatis di direktori `userData` aplikasi (`%APPDATA%\swf-desktop-photobooth\`):

- `settings.json` — Konfigurasi booth, harga, cloud sync, & data voucher
- `upload-queue.db` — Database SQLite antrean upload offline & metadata galeri
- `print-logs.json` — Riwayat cetak lokal & status antrean cloud
- `frames/` — Template frame reguler (otomatis ter-seed saat pertama jalan)
- `sessions/` — Foto mentah & hasil compositing sesi reguler
- `mock-prints/` — Output cetak lokal pada mode `MockPrinterAdapter`
- `events/<nama-event>/` — Folder terisolasi per **Event Khusus** (`event.json`, `frames/`, `sessions/`, `prints/`)

---

## Roadmap

- [x] **Milestone 1 — Core Kiosk UI, Visual Frame Builder, Event Khusus, Voucher Pro & Mock Flow**
- [x] **Milestone 2 — Offline Upload Queue (SQLite), Background Cloud Sync (`swfriends.my.id`), & Built-in Local Gallery Server (`localhost:4000`)**
- [~] **Milestone 3 — Payment Gateway QRIS Dinamis (Out of Scope — menggunakan QRIS statis resmi + Voucher Pro)**
- [x] **Milestone 4 — Hardware Integration (`WindowsSilentPrinterAdapter` 4R borderless, `HotFolderAdapter` DSLR via `chokidar`, Cloudflare Worker + R2 Backend `cloud-gallery-worker/`, & Packaging `.exe` via `electron-builder`)**

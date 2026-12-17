# SWF Cloud Gallery API — Cloudflare Worker + R2 (`swfriends.my.id`)

Backend ringan **serverless** (Cloudflare Workers + Cloudflare R2) untuk menghubungkan aplikasi Desktop Photobooth SWF dengan halaman galeri tamu **`https://swfriends.my.id/g/{KODE}`**.

- **Gratis hingga 10 GB storage R2 + 10 juta request/bulan** (zero egress fee!).
- **Tanpa database tambahan:** metadata sesi (`meta.json`), `strip.jpg`, dan `pose-01..NN.jpg` semua tersimpan rapi di 1 bucket R2 (`sessions/{KODE}/...`).
- **100% sesuai kontrak `GALLERY-INTEGRATION.md`** (`GET /sessions/:kode`, `GET /files/:kode/:filename` + CORS `*`).
- Mendukung **kedua protokol upload** dari Desktop App (`Presigned R2/S3` maupun `REST /sessions`).

---

## Cara Deploy (5 Menit)

```powershell
cd cloud-gallery-worker

# 1. Install Wrangler & TypeScript types
npm install

# 2. Login ke akun Cloudflare
npx wrangler login

# 3. Buat R2 bucket bernama "swf-gallery"
npx wrangler r2 bucket create swf-gallery

# 4. Pasang API Key rahasia (buat string acak panjang, dipakai di Desktop App & Next.js)
npx wrangler secret put GALLERY_API_KEY

# 5. Deploy ke Cloudflare Workers
npm run deploy
```

### Opsional: Pasang Custom Domain `api.swfriends.my.id`
1. Buka **Cloudflare Dashboard → Workers & Pages → `swf-gallery-api` → Settings → Domains & Routes**.
2. Klik **Add → Custom Domain** → isi `api.swfriends.my.id`.
3. Di menu **R2 → `swf-gallery` → Settings → Object Lifecycle Rules**, tambahkan rule: **Delete objects after 30 days** agar foto sesi lama otomatis bersih tanpa biaya tambahan.

---

## Cara Menghubungkan ke Desktop App & Next.js

### 1. Di SWF Desktop Photobooth (`Operator → Cloud & Galeri`)
- **Domain Galeri QR:** `https://swfriends.my.id`
- **Backend API Base URL:** `https://api.swfriends.my.id` (atau URL `*.workers.dev` hasil deploy)
- **API Key / Bearer Token:** isi sama persis dengan `GALLERY_API_KEY`
- **Protokol Upload Cloud:** `Presigned R2/S3` atau `REST /sessions` (keduanya didukung!)
- Aktifkan **Auto Upload On** → klik **Simpan Konfigurasi** → klik **Tes Koneksi**.

### 2. Di Next.js Landing Page (`swfriends.my.id`)
Pasang environment variables berikut di Vercel / server Next.js:
```env
GALLERY_API_BASE_URL=https://api.swfriends.my.id
GALLERY_API_KEY=<isi_sama_persis_dengan_secret_worker>
```

---

## Daftar Endpoint

| Method | Path | Fungsi |
| :--- | :--- | :--- |
| `GET` | `/health` | Health check koneksi |
| `GET` | `/sessions/:kode` | Ambil metadata JSON galeri untuk Next.js `/g/[kode]` (Bearer auth) |
| `GET` | `/files/:kode/:filename` | Download publik `strip.jpg` & `pose-01..NN.jpg` (CORS `*`, cache 24 jam) |
| `POST` | `/sessions` | Upload multipart strip + semua pose (protokol `REST /sessions`) |
| `POST` | `/api/sessions/init` | Minta URL upload bertanda tangan HMAC (protokol `Presigned R2/S3`) |
| `PUT` | `/upload/:kode/:filename` | Upload biner JPEG langsung ke R2 |
| `POST` | `/api/sessions/complete` | Finalisasi `meta.json` galeri |

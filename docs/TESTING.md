# Catatan Pengujian: Snap With Friends Desktop App (v1.1.5)

Dokumen ini merangkum hasil pengujian internal tim dan verifikasi build pada aplikasi desktop Windows **Snap With Friends (`SnapWithFriends-App` v1.1.5)**.

- **Tanggal Verifikasi:** 19 Desember 2026
- **Lingkungan Uji:** Windows 10/11 (x64), Node.js v24, Electron 35, React 19, TypeScript 5
- **Perangkat Keras Uji:** Webcam bawaan, Canon EOS 1100D (USB Camera Tether), dan Windows Print Spooler
- **Catatan Pengujian Web, AI & Data Science:** Lihat juga [TESTING.md pada repositori SnapWithFriends-LandingPage](https://github.com/AzkHikari/SnapWithFriends-LandingPage/blob/main/docs/TESTING.md).

---

## 1. Verifikasi Build dan Tipe Data (Otomatis)

| Pemeriksaan | Perintah | Hasil | Catatan |
| :--- | :--- | :--- | :--- |
| TypeScript Main & Preload | `npm run typecheck:node` | **Lulus** (exit 0) | 0 error pada `tsconfig.node.json` |
| TypeScript Renderer | `npm run typecheck:web` | **Lulus** (exit 0) | 0 error pada `tsconfig.web.json` |
| Production Bundle | `npm run build` | **Lulus** (exit 0) | `out/main/index.js` (177,63 kB), `out/preload/index.js` (9,67 kB), `out/renderer/` (1.667 modul) ter-build dalam 3,06 detik |

---

## 2. Alur Kiosk Utama: Sesi Foto, Review, Live Photo, dan Cetak dengan Preferensi

| ID | Aspek Diuji | Skenario & Input | Hasil Diharapkan | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| APP-01 | Alur kiosk lengkap | Jalankan alur dari Layar Depan, Form Data Tamu, Pilih Frame, Pembayaran atau Voucher, Sesi Foto bertimer 3/5 detik, Review, hingga Cetak dengan preferensi dan tampilan QR. | Hasil cetak 4R 300 DPI, Live Photo, dan QR ke `www.swfriends.my.id/g/SWF-XXXXX` terbentuk sesuai pilihan. | Seluruh layar berjalan berurutan tanpa crash; strip 4R, Live Photo, dan QR langsung tampil. | **Lulus** |
| APP-02 | Mode Operasi | Uji perpindahan 3 mode operasi di Menu Operator: Self-Service, Event Reguler, dan Event Khusus. | Self-Service menampilkan layar bayar/voucher; Event Reguler gratis; Event Khusus memisahkan folder dan koleksi frame per acara. | Ketiga mode berjalan terpisah sesuai pengaturan dan label `sessionMode` ikut terkirim saat upload. | **Lulus** |
| APP-03 | Review & Edit per slot | Pilih foto antar slot, geser dan zoom foto dalam slot, ubah 8 filter warna, dan lakukan retake pada satu pose tertentu. | Crop hasil cetak 300 DPI cocok 1:1 dengan tampilan preview Review dan pose retake menggantikan slot yang dipilih. | Posisi crop, filter warna, dan hasil retake sesuai dengan pratinjau layar. | **Lulus** |
| APP-04 | Live Photo | Rekam momen sebelum shutter pada Webcam maupun USB Camera Tether, lalu pilih format 9:16 Story & Reels dan 2:3 Strip Asli. | Live Photo berdurasi 5 detik ter-render di dalam frame dan dapat diputar di layar selesai, Galeri Lokal, serta Galeri Tamu. | Live Photo ter-render halus dan kompatibel diputar di browser ponsel maupun aplikasi pesan. | **Lulus** |
| APP-05 | USB Camera Tether | Hubungkan Canon EOS 1100D via USB, aktifkan Live View, lakukan Tes Jepret, dan periksa Log Diagnostik serta tombol Salin Log. | Live View tampil, shutter mengambil foto penuh, log diagnostik dapat disalin, dan engine tertutup bersih saat aplikasi ditutup. | Berhasil setelah perbaikan parser HTTP Canon 1100D, bundling `exiv2.exe`, dan clipboard native pada v1.1.3. | **Lulus** |
| APP-06 | Cetak dengan preferensi, Preset Printer & Kalibrasi Cetak | Atur tray kertas, ukuran kertas, kualitas cetak, simpan Preset Printer, lalu atur Zoom 80-120% dan geser horizontal/vertikal dalam mm serta klik tombol Test. | Lembar kalibrasi tercetak membawa garis batas dan nilai aktif; Preset Printer dapat dipanggil ulang dalam 1 klik. | Silent print 4R via Windows PrintDocument, Preset Printer, dan lembar uji kalibrasi berfungsi sesuai nilai yang disimpan. | **Lulus** |

---

## 3. Validasi Input: Form Data Tamu dan Kode Voucher

| ID | Aspek Diuji | Skenario & Input | Hasil Diharapkan | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| APP-07 | Kolom wajib kosong | Atur Nama, No. WhatsApp, atau Email sebagai Wajib, lalu klik lanjut tanpa mengisi kolom. | Pengiriman ditolak dengan pesan perbaikan spesifik per kolom. | Pesan `"Tulis namamu dulu ya"` / `"Tulis nomor WhatsApp kamu dulu ya"` / `"Tulis alamat email kamu dulu ya"` tampil dan layar tidak berpindah. | **Lulus** |
| APP-08 | Format Email & WhatsApp salah | Isi email tanpa `@` atau domain dan isi nomor WhatsApp kurang dari 9 digit. | Input ditolak dengan pesan format belum sesuai. | Pesan `"Format email belum pas nih, coba cek lagi"` dan `"Nomor WhatsApp minimal 9 digit ya"` tampil. | **Lulus** |
| APP-09 | Kode voucher valid & tidak valid | Uji voucher bawaan `SWFVIP`, `SWF2026`, `FREE` serta kode acak, kode kedaluwarsa, dan kode melebihi kuota. | Voucher valid memotong harga sesuai aturan; voucher tidak valid ditolak tanpa mengubah total harga. | Potongan harga terhitung otomatis untuk voucher valid; kode salah/habis kuota ditolak dengan pesan jelas. | **Lulus** |
| APP-10 | Tambahan lembar cetak | Ubah jumlah cetak pada pop-up `- X +` di sesi berbayar dan uji penambahan lembar di atas paket awal. | Total tagihan add-on dihitung otomatis tanpa input ulang. | Tagihan tambahan muncul otomatis sesuai tarif add-on dan batas maksimum lembar. | **Lulus** |

---

## 4. Antrean Upload Offline, Sinkronisasi Transaksi, dan Galeri Lokal

| ID | Aspek Diuji | Skenario & Input | Hasil Diharapkan | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| APP-11 | Antrean Upload Offline SQLite | Putuskan koneksi internet saat cetak selesai, lalu sambungkan kembali internet. | QR tetap tampil langsung, sesi masuk tabel `upload_jobs` SQLite, dan terunggah otomatis saat internet aktif lagi. | Sesi tersimpan di `%APPDATA%\swf-desktop-photobooth\upload-queue.db` dan otomatis terunggah ke `/api/booth/sessions` saat online. | **Lulus** |
| APP-12 | Sinkronisasi transaksi ke Analitik | Selesaikan 1 sesi Self-Service berbayar dan 1 sesi Event Reguler gratis. | Transaksi berbayar masuk `transaction_sync_queue` dan dikirim ke `POST /api/booth/transactions`; sesi event gratis tidak dikirim. | Hanya sesi berbayar, voucher, dan add-on yang tersinkron ke dashboard Analitik & Data tanpa duplikasi. | **Lulus** |
| APP-13 | Galeri Lokal, WA tamu & Ekspor CSV | Cari sesi di Galeri Lokal, buka QR Sesi, klik tombol WA tamu, lakukan cetak ulang, dan klik Export CSV. | Link QR terbuka di pesan WhatsApp tamu, cetak ulang bekerja, dan file CSV memuat Nama, Email, No. WhatsApp, serta tautan galeri. | Seluruh aksi berjalan lancar dan file CSV UTF-8 BOM terbaca rapi di Excel. | **Lulus** |
| APP-14 | Keamanan Operator & Keluar | Buka Menu Operator lewat ketuk logo 5x, uji PIN salah dan benar, lalu klik Keluar ke Desktop. | PIN salah ditolak; saat keluar seluruh proses termasuk engine DSLR tertutup bersih. | PIN salah ditolak dengan pesan error dan proses background tertutup tanpa sisa. | **Lulus** |

---

## 5. Uji Kemudahan Penggunaan Internal (Usability)

Anggota tim mencoba menjalankan seluruh alur tamu dan alur operator menggunakan panduan di [Panduan Penggunaan (`www.swfriends.my.id/guideline`)](https://www.swfriends.my.id/guideline) dan `README.md` tanpa bantuan pembuat kode.

- **Alur tamu:** Tombol mulai, pengisian Form Data Tamu, pemilihan frame, hitung mundur kamera, Review foto, dan pemindaian QR dapat diselesaikan mandiri tanpa kebingungan.
- **Alur operator:** Penataan tab Menu Operator, pengelolaan frame hijau otomatis, pengaturan Preset Printer, dan Kalibrasi Cetak mudah dipahami mengikuti tangkapan layar pada panduan.

---

## 6. Catatan Kendala dan Tindak Lanjut

| Versi | Kendala Ditemukan | Perbaikan yang Dilakukan | Hasil Uji Ulang |
| :--- | :--- | :--- | :--- |
| v1.1.0 | Akses PIN Darkroom pada beberapa state layar belum konsisten. | Perbaikan alur verifikasi PIN operator pada commit `7ef509b`. | **Lulus** |
| v1.1.2 - v1.1.3 | Parser HTTP engine kamera tidak membaca respons Canon EOS 1100D, binary `exiv2.exe` belum terbundel, dan salin log clipboard gagal di Windows. | Migrasi klien ke raw TCP HTTP (`node:net`), bundling `exiv2.exe`, dan penggunaan `electron.clipboard` pada commit `f0adddd` dan `e33bdda`. | **Lulus** |
| v1.1.5 | Pergantian antar printer fisik memerlukan atur ulang tray, kualitas, dan margin cetak manual. | Penambahan fitur Preset Printer dan Kalibrasi Cetak Zoom/Offset mm dengan tombol cetak Test pada commit `3de4380`. | **Lulus** |

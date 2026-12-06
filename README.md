# 📋 Aplikasi Presensi Shobahul Lughoh & English Morning
### MAN 1 Jepara / IBS Al Fikra

Presensi kegiatan bahasa pagi berbasis web untuk 4 peran: **Admin/TU**, **Koordinator Program**, **Tentor/Guru Pendamping**, dan **Wali Kelas**.

**Arsitektur (v2):** halaman statis + API serverless (`/api`) di Vercel + database **Upstash Redis** (gratis).
Seluruh data (siswa, akun, presensi, pengaturan) tersimpan **di server** dan tersinkron antar perangkat; login, hak akses peran, dan perhitungan waktu (WIB) dilakukan **di server**.

---

## 🚀 Pemasangan di Vercel (sekali saja)

1. **Hubungkan database** — di dashboard Vercel: *project* → **Storage** → **Create/Connect Database** → pilih **Upstash Redis** (paket Free) → *Connect to Project*. Variabel `KV_REST_API_URL` & `KV_REST_API_TOKEN` terisi otomatis.
2. **Setel sandi Admin** — *Settings* → **Environment Variables** → tambah `ADMIN_INITIAL_PASSWORD` = sandi yang kuat (min. 8 karakter).
3. **Redeploy** (Deployments → ⋯ → Redeploy).
4. Buka situs, login sebagai `admin` dengan sandi pada langkah 2.
5. Masuk **Manajemen Akun**, lalu setel **password sementara** untuk Koordinator, Tentor, dan Wali Kelas (klik *Ubah*, isi *Password*). Setiap pengguna **wajib membuat sandi baru** saat login pertama.

> Selama langkah 1–2 belum dilakukan, halaman login menampilkan pesan "Database/Konfigurasi belum lengkap" — itu disengaja agar tidak ada akun dengan sandi bawaan yang terbuka di internet.

Setiap `git push` ke `main` otomatis di-deploy ulang oleh Vercel (`upload_ke_github.bat` / menu [3] `deploy.bat`).

## 🔐 Keamanan

- Sandi disimpan sebagai hash **scrypt** di server; tidak pernah dikirim ke browser.
- Token login bertanda tangan HMAC (12 jam). Semua endpoint memeriksa peran di server; memalsukan data di browser tidak memberi akses.
- Kunci akun otomatis 10 menit setelah 5 kali login gagal.
- Waktu dan status keterlambatan dihitung **server** (WIB), bukan jam perangkat.
- Header keamanan + CSP di `vercel.json`; tanpa CORS terbuka.
- Data siswa/akun awal berada di `api/_seed.js` (bukan berkas publik).

> ⚠️ Riwayat git lama memuat sandi demo & data siswa. Jika repositori GitHub **publik**, jadikan **Private** (GitHub → Settings → Danger Zone → Change visibility).

## 👥 Peran & Hak Akses

| Peran | Dapat melakukan |
|---|---|
| **Admin/TU** | Data siswa & kelas, barcode (buat/cetak/terbitkan ulang), manajemen akun, pengaturan sistem (jam, toleransi, hari libur, aturan login), **unduh cadangan data**, dan seluruh fitur peran lain. |
| **Koordinator** | Dashboard, jadwal & toleransi, daftar kelompok, manajemen tentor (tambah/nonaktif/reset sandi/hapus), rekap harian & **bulanan** + CSV, deteksi pola (terlambat/alpa) & kirim peringatan ke Wali. |
| **Tentor** | Scan QR kamera / input cepat, verifikasi manual, rekap hari ini, riwayat sesi. (Hanya pada jam operasional.) |
| **Wali Kelas** | Dasbor **kelasnya saja** (kehadiran nyata, tren, siswa perlu perhatian, catatan), detail siswa & nilai karakter, koreksi kehadiran (tercatat siapa & kapan), unduh laporan, profil. |

## ✅ Aturan presensi

- **Tepat/Terlambat/Sangat terlambat** dihitung dari jam mulai + toleransi/batas maksimal (Pengaturan Sistem), memakai jam server.
- **Alpa otomatis:** pada hari sesi (hari yang punya minimal satu catatan scan Tentor, bukan hari libur), siswa yang tidak tercatat dihitung **Alpa** setelah jam kegiatan berakhir. Persentase hadir dihitung terhadap hari sesi.
- **Kartu hilang:** menerbitkan ulang barcode membuat QR lama (termasuk QR berisi NISN polos) **tidak berlaku** pada pemindaian kamera. NISN yang diketik manual tetap diterima.
- Nama yang ambigu pada input cepat **tidak ditebak**; Tentor memilih dari daftar kandidat.
- Kelas yang masih berisi siswa tidak dapat dihapus.

## 💾 Cadangan data

Admin → **Pengaturan Sistem** → **Unduh Cadangan Data (JSON)** (tanpa sandi). Simpan berkala. Paket gratis Upstash cukup untuk data satu sekolah; lakukan cadangan tiap akhir bulan.

## 🧪 Pengembangan & pengujian lokal

```bash
npm start        # http://localhost:3000  (data disimpan di .data/store.json)
npm test         # 48 pengujian API: auth, peran, presensi, keamanan
```
Lokal tanpa Upstash: akun `admin` / `admin123` (wajib ganti sandi saat login pertama); akun lain diberi sandi acak — setel lewat Manajemen Akun.

## 📁 Struktur

```
index.html, script.js, style.css     Halaman login (+ ganti sandi paksa)
data-siswa.js                        Pustaka klien SBL (cache sesi + panggilan API)
profil-umum.js                       Profil & ganti sandi (Tentor/Koordinator/Wali)
api/index.js                         API: login, peran, presensi, pengaturan, akun, cadangan
api/_store.js                        Penyimpanan: Upstash Redis (prod) / berkas lokal (dev)
api/_seed.js                         Data awal siswa, kelas, akun (tidak dipublikasikan)
ADMIN/ KOORDINATOR/ TENTOR/ WALI-KELAS/   Halaman per peran
local-server.js                      Server pengembangan lokal
test/test_suite.js                   Uji otomatis
```

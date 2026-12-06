// ============================================================================
// test/test_suite.js — Uji otomatis API (autentikasi, peran, presensi, keamanan)
// Menjalankan server API sesungguhnya di port acak dengan penyimpanan sementara.
// Jalankan: npm test
// ============================================================================
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.SBL_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sbl-test-'));
delete process.env.VERCEL;
process.env.SEED_LEGACY_PASSWORDS = '1';   // hanya untuk uji
delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;
const handler = require('../api/index.js');

let lulus = 0, gagal = 0;
function ok(kondisi, nama) {
    if (kondisi) { lulus++; console.log('  ✓ [PASS] ' + nama); }
    else { gagal++; console.log('  ✗ [FAIL] ' + nama); }
}

const server = http.createServer(function (req, res) { handler(req, res); });

server.listen(0, '127.0.0.1', async function () {
    const B = 'http://localhost:' + server.address().port;
    const j = async function (m, p, b, t) {
        const r = await fetch(B + p, {
            method: m,
            headers: Object.assign({ 'Content-Type': 'application/json' }, t ? { Authorization: 'Bearer ' + t } : {}),
            body: b ? JSON.stringify(b) : undefined
        });
        let d = {}; try { d = await r.json(); } catch (e) {}
        return { s: r.status, d: d };
    };
    try {
        console.log('====================================================');
        console.log('   AUTOMATED TEST SUITE — Presensi Shobahul Lughoh');
        console.log('====================================================');

        console.log('\n--- 1. AUTENTIKASI ---');
        let r = await j('GET', '/api/health'); ok(r.s === 200 && r.d.status === 'online', 'health online');
        ok(!JSON.stringify(r.d).includes('total_'), 'health tidak membocorkan jumlah data');
        r = await j('POST', '/api/login', { username: 'admin', password: 'salah' }); ok(r.s === 401, 'password salah ditolak (401)');
        r = await j('GET', '/api/state'); ok(r.s === 401, 'API tanpa token ditolak');
        r = await j('GET', '/api/state', null, 'abc.def'); ok(r.s === 401, 'token palsu ditolak');
        const adm = await j('POST', '/api/login', { username: 'ADMIN', password: 'admin123' });
        ok(adm.s === 200 && adm.d.wajibGanti === true, 'login admin (username tak peka huruf) → wajib ganti sandi');
        let T = adm.d.token;
        r = await j('GET', '/api/state', null, T); ok(r.s === 403 && r.d.wajibGanti, 'akses data diblokir sebelum ganti sandi');
        r = await j('POST', '/api/ganti-sandi', { passLama: 'admin123', passBaru: 'abc' }, T); ok(r.s === 400, 'sandi baru <6 karakter ditolak');
        r = await j('POST', '/api/ganti-sandi', { passLama: 'admin123', passBaru: 'AdminBaru1' }, T); ok(r.s === 200, 'ganti sandi berhasil');
        r = await j('POST', '/api/login', { username: 'admin', password: 'admin123' }); ok(r.s === 401, 'sandi lama tidak berlaku lagi');

        console.log('\n--- 2. DATA & HAK AKSES ---');
        r = await j('GET', '/api/state', null, T);
        ok(r.s === 200 && r.d.seed.siswa.length === 206 && r.d.akun.length === 13, 'state admin: 206 siswa & 13 akun');
        ok(!JSON.stringify(r.d).match(/scrypt|admin123|mutawasihx/), 'hash/sandi tidak pernah dikirim ke klien');
        const p0 = { jamMulai: '05:30', jamBerakhir: '08:00', toleransi: 5, batasMaksimal: 15 };
        r = await j('PUT', '/api/kv/pengaturanSistem', { nilai: Object.assign({}, p0, { batasiJamLogin: 'bebas' }) }, T); ok(r.s === 200, 'admin menyimpan pengaturan');
        r = await j('PUT', '/api/kv/pengaturanSistem', { nilai: Object.assign({}, p0, { toleransi: 20, batasMaksimal: 10 }) }, T); ok(r.s === 400, 'validasi toleransi ≥ batas maksimal ditolak');
        r = await j('PUT', '/api/kv/pengaturanSistem', { nilai: Object.assign({}, p0, { jamMulai: '09:00' }) }, T); ok(r.s === 400, 'validasi jam mulai ≥ jam berakhir ditolak');

        let t = await j('POST', '/api/login', { username: 'pak riki', password: 'mutawasihx' }); ok(t.s === 200 && t.d.wajibGanti, 'tentor login pertama → wajib ganti sandi');
        const TT = t.d.token;
        await j('POST', '/api/ganti-sandi', { passLama: 'mutawasihx', passBaru: 'TentorBaru1' }, TT);
        r = await j('GET', '/api/state', null, TT); ok(r.s === 200 && r.d.akun.length === 0, 'tentor tidak menerima daftar akun');
        r = await j('PUT', '/api/akun', { akun: [] }, TT); ok(r.s === 403, 'tentor tidak boleh mengubah akun');
        r = await j('PUT', '/api/kv/sbl_stu', { nilai: {} }, TT); ok(r.s === 403, 'tentor tidak boleh mengubah data siswa');
        r = await j('GET', '/api/ekspor', null, TT); ok(r.s === 403, 'tentor tidak boleh mengekspor data');

        console.log('\n--- 3. PRESENSI (waktu & status dihitung SERVER) ---');
        r = await j('POST', '/api/absen', { id: 39, aksi: 'hadir', metode: 'scan_kamera' }, TT);
        ok(r.s === 200 && r.d.rec.s === 'H' && /^\d\d:\d\d$/.test(r.d.rec.waktu) && ['tepat', 'terlambat', 'sangat_terlambat'].includes(r.d.rec.status), 'tentor mencatat hadir (waktu dari server)');
        const rec1 = r.d.rec;
        r = await j('POST', '/api/absen', { id: 39, aksi: 'hadir', waktu: '05:00', status: 'tepat' }, TT); ok(r.d.duplikat === true, 'scan ganda terdeteksi; waktu kiriman klien diabaikan');
        r = await j('POST', '/api/absen', { id: 40, aksi: 'verifikasi', s: 'I', alasan: 'Surat izin' }, TT); ok(r.s === 200 && r.d.rec.s === 'I', 'verifikasi manual → Izin');
        r = await j('POST', '/api/absen', { id: 40, aksi: 'hadir' }, TT); ok(r.s === 409 && r.d.butuhKonfirmasi, 'hadir setelah Izin butuh konfirmasi');
        r = await j('POST', '/api/absen', { id: 40, aksi: 'hadir', paksa: true }, TT); ok(r.s === 200 && r.d.rec.s === 'H', 'konfirmasi mengubah Izin → Hadir');
        r = await j('POST', '/api/absen', { id: 39, aksi: 'verifikasi', s: 'H', alasan: 'cek ulang' }, TT);
        ok(r.d.rec.waktu === rec1.waktu && r.d.rec.status === rec1.status, 'verifikasi ulang TIDAK mengubah waktu/status asli');
        r = await j('POST', '/api/absen', { id: 39, aksi: 'verifikasi', s: 'H', alasan: '' }, TT); ok(r.s === 400, 'alasan verifikasi wajib');
        r = await j('POST', '/api/absen', { id: 99999, aksi: 'hadir' }, TT); ok(r.s === 404, 'siswa tak dikenal ditolak');
        r = await j('POST', '/api/absen', { id: 39, aksi: 'koreksi', tanggal: '2026-12-01', s: 'A' }, TT); ok(r.s === 403, 'tentor tidak boleh mengoreksi tanggal lain');

        console.log('\n--- 4. WALI KELAS (terkunci ke kelasnya) ---');
        r = await j('POST', '/api/login', { username: 'bu nunuk', password: 'XE2' });
        const TW = r.d.token;
        await j('POST', '/api/ganti-sandi', { passLama: 'XE2', passBaru: 'WaliBaru1' }, TW);
        r = await j('GET', '/api/state', null, TW);
        const ids = Object.keys(r.d.att).map(Number);
        const kelasSaya = r.d.seed.siswa.filter(function (s) { return s.program === 'E2-SAINS'; }).map(function (s) { return s.id; });
        ok(ids.length > 0 && ids.every(function (i) { return kelasSaya.includes(i); }), 'wali hanya menerima presensi kelasnya');
        const lain = r.d.seed.siswa.find(function (s) { return s.program === 'F2-SAINS'; });
        r = await j('POST', '/api/absen', { id: lain.id, aksi: 'koreksi', tanggal: '2026-12-01', s: 'A' }, TW); ok(r.s === 403, 'wali tidak boleh koreksi kelas lain');
        r = await j('POST', '/api/absen', { id: 39, aksi: 'koreksi', tanggal: '2026-12-01', s: 'I', n: 'sakit' }, TW); ok(r.s === 200 && r.d.rec.koreksi.length === 1, 'wali koreksi kelasnya + jejak audit');
        r = await j('POST', '/api/absen', { id: 39, aksi: 'koreksi', tanggal: '2099-01-01', s: 'I' }, TW); ok(r.s === 400, 'tanggal masa depan ditolak');
        r = await j('PUT', '/api/kv/catatan:F2-SAINS', { nilai: 'x' }, TW); ok(r.s === 403, 'wali tak boleh menulis catatan kelas lain');
        r = await j('PUT', '/api/kv/catatan:E2-SAINS', { nilai: 'ok' }, TW); ok(r.s === 200, 'wali menulis catatan kelasnya');
        r = await j('PUT', '/api/kv/sbl_stu', { nilai: {} }, TW); ok(r.s === 403, 'wali tak boleh mengubah data siswa/NISN');

        console.log('\n--- 5. AKUN & KEAMANAN ---');
        r = await j('GET', '/api/state', null, T); let list = r.d.akun;
        list.push({ nama: 'Tentor Baru', username: 'tentor baru', peran: 'Tentor/Guru Pendamping', status: 'Aktif', password: 'abc123' });
        r = await j('PUT', '/api/akun', { akun: list }, T); ok(r.s === 200 && r.d.akun.length === 14, 'admin menambah akun');
        r = await j('PUT', '/api/akun', { akun: list.filter(function (a) { return a.peran !== 'Admin/TU'; }) }, T); ok(r.s === 400, 'tidak boleh menghapus seluruh admin');
        r = await j('PUT', '/api/akun', { akun: list.concat([{ nama: 'X', username: 'admin', peran: 'Admin/TU' }]) }, T); ok(r.s === 400, 'username duplikat ditolak');
        for (let i = 0; i < 5; i++) await j('POST', '/api/login', { username: 'bu aini', password: 'x' });
        r = await j('POST', '/api/login', { username: 'bu aini', password: 'X1F3' }); ok(r.s === 429, 'lockout setelah 5 login gagal');
        r = await j('POST', '/api/login', { username: 'koordinator', password: 'koordinator123' });
        const TK = r.d.token; await j('POST', '/api/ganti-sandi', { passLama: 'koordinator123', passBaru: 'Koor12345' }, TK);
        r = await j('POST', '/api/akun/tentor', { op: 'tambah', nama: 'T2', username: 't2', password: 'sementara1' }, TK); ok(r.s === 200, 'koordinator menambah tentor');
        r = await j('POST', '/api/akun/tentor', { op: 'reset', username: 'admin', password: 'sementara1' }, TK); ok(r.s === 404, 'koordinator tidak bisa mereset admin');
        r = await j('PUT', '/api/kv/pengaturanSistem', { nilai: { jamMulai: '05:00', jamBerakhir: '08:00', toleransi: 5, batasMaksimal: 15, batasiJamLogin: 'semua' } }, TK);
        r = await j('GET', '/api/state', null, T);
        ok(r.d.kv.pengaturanSistem.batasiJamLogin === 'bebas' && r.d.kv.pengaturanSistem.jamMulai === '05:00', 'koordinator hanya dapat mengubah 4 bidang jadwal');
        r = await j('GET', '/api/absen?dari=2026-01-01&sampai=2026-12-31', null, T); ok(r.s === 400, 'rentang >100 hari ditolak');
        r = await j('GET', '/api/ekspor', null, T); ok(r.s === 200 && !JSON.stringify(r.d).includes('scrypt') && Object.keys(r.d.absensi).length > 0, 'ekspor cadangan admin (tanpa sandi)');

        console.log('\n--- 6. KEBOCORAN BERKAS STATIS ---');
        const root = path.join(__dirname, '..');
        const publik = ['data-siswa.js', 'script.js', 'index.html'];
        ok(!fs.existsSync(path.join(root, 'initial_data.json')), 'initial_data.json tidak ada di berkas publik');
        ok(publik.every(function (f) { return !/mutawasihx|admin123|0106530206/.test(fs.readFileSync(path.join(root, f), 'utf8')); }), 'tidak ada sandi / NISN di berkas JS/HTML publik');
        ok(!fs.readFileSync(path.join(root, 'vercel.json'), 'utf8').includes('Access-Control-Allow-Origin'), 'CORS wildcard dihapus');
    } catch (e) {
        gagal++; console.log('  ✗ [ERROR]', e);
    }
    console.log('\n====================================================');
    console.log('TOTAL: ' + (lulus + gagal) + '  LULUS: ' + lulus + '  GAGAL: ' + gagal);
    console.log('====================================================');
    server.close();
    try { fs.rmSync(process.env.SBL_DATA_DIR, { recursive: true, force: true }); } catch (e) {}
    process.exit(gagal ? 1 : 0);
});

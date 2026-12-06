// ============================================================================
// api/index.js — API Presensi Shobahul Lughoh (Vercel Serverless / Node lokal)
// Semua autentikasi, otorisasi peran, dan perhitungan waktu dilakukan DI SERVER.
// ============================================================================
const crypto = require('crypto');
const { getStore } = require('./_store');
const SEED = require('./_seed');

// ---------- Keamanan host ----------
const ALLOWED_HOST_PATTERNS = [
    /^localhost$/, /^127\.0\.0\.1$/, /^.*\.vercel\.app$/, /^.*\.trycloudflare\.com$/
];
if (process.env.ALLOWED_HOSTS) {
    process.env.ALLOWED_HOSTS.split(',').forEach(function (h) {
        const t = h.trim();
        if (t) ALLOWED_HOST_PATTERNS.push(new RegExp('^' + t.replace(/\./g, '\\.').replace(/\*/g, '.*') + '$'));
    });
}
function isHostAllowed(hostHeader) {
    if (!hostHeader) return true;
    const host = hostHeader.split(':')[0].toLowerCase();
    return ALLOWED_HOST_PATTERNS.some(function (p) { return p.test(host); });
}

// ---------- Konstanta ----------
const PERAN = {
    'Admin/TU': 'admin',
    'Koordinator Program': 'koordinator',
    'Tentor/Guru Pendamping': 'tentor',
    'Wali Kelas': 'wali'
};
const HALAMAN = {
    admin: 'ADMIN/dasbor.html',
    koordinator: 'KOORDINATOR/dasboard.html',
    tentor: 'TENTOR/dasbor.html',
    wali: 'WALI-KELAS/dasbor.html'
};
const PENGATURAN_AWAL = {
    jamMulai: '05:30', jamBerakhir: '08:00', toleransi: 5, batasMaksimal: 15,
    kirimWa: 'Nonaktif', pesanNotif: 'Siswa telah tercatat hadir pada kegiatan shobahul lughoh',
    programAktif: 'Hanya Shobahul Lughoh', batasiJamLogin: 'tentor', hariLibur: []
};
const SEMUA = ['admin', 'koordinator', 'tentor', 'wali'];
const KV_ATURAN = {
    sbl_stu: { r: SEMUA, w: ['admin'] },
    sbl_kelas: { r: SEMUA, w: ['admin'] },
    pengaturanSistem: { r: SEMUA, w: ['admin', 'koordinator'] },
    riwayatBarcode: { r: ['admin', 'koordinator', 'tentor'], w: ['admin'] },
    sbl_notif_wali: { r: ['admin', 'koordinator', 'wali'], w: ['admin', 'koordinator'] }
};
const MAKS_RENTANG = 100;
const TOKEN_UMUR_MS = 12 * 3600 * 1000;

// ---------- Utilitas ----------
class HttpError extends Error {
    constructor(status, pesan, ekstra) { super(pesan); this.status = status; this.ekstra = ekstra || {}; }
}
function pad(n) { return String(n).padStart(2, '0'); }
function wib() {
    const d = new Date(Date.now() + 7 * 3600 * 1000);
    return {
        tanggal: d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()),
        jam: pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()),
        menit: d.getUTCHours() * 60 + d.getUTCMinutes(),
        ms: Date.now()
    };
}
function menitDari(t) {
    const x = String(t || '00:00').split(':');
    return (parseInt(x[0], 10) || 0) * 60 + (parseInt(x[1], 10) || 0);
}
function tglValid(t) { return /^\d{4}-\d{2}-\d{2}$/.test(String(t || '')) && !isNaN(new Date(t + 'T00:00:00Z').getTime()); }
function geser(tanggal, hari) {
    const d = new Date(tanggal + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + hari);
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
}
function daftarTanggal(dari, sampai) {
    const out = [];
    for (let t = dari; t <= sampai && out.length <= MAKS_RENTANG; t = geser(t, 1)) out.push(t);
    return out;
}
function b64u(buf) { return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function unb64u(s) { return Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64'); }

function hashSandi(sandi) {
    const salt = crypto.randomBytes(16);
    const h = crypto.scryptSync(String(sandi), salt, 32);
    return 'scrypt$' + salt.toString('hex') + '$' + h.toString('hex');
}
function cekSandi(sandi, tersimpan) {
    try {
        const p = String(tersimpan || '').split('$');
        if (p[0] !== 'scrypt') return false;
        const h = crypto.scryptSync(String(sandi), Buffer.from(p[1], 'hex'), 32);
        return crypto.timingSafeEqual(h, Buffer.from(p[2], 'hex'));
    } catch (e) { return false; }
}

// ---------- Inisialisasi (rahasia token + seed akun) ----------
let secretCache = null;
let initPromise = null;

async function init(store) {
    if (secretCache) return;
    if (!initPromise) {
        initPromise = (async function () {
            let meta = await store.hget('sbl:meta', 'secret');
            if (!meta) {
                meta = crypto.randomBytes(32).toString('hex');
                await store.hset('sbl:meta', 'secret', meta);
                // Hanya jika benar-benar baru (race kecil dapat menimpa; dibaca ulang)
                meta = await store.hget('sbl:meta', 'secret');
            }
            secretCache = process.env.SESSION_SECRET || meta;
            const sudah = await store.hget('sbl:meta', 'seeded');
            if (!sudah) {
                const adminPw = process.env.ADMIN_INITIAL_PASSWORD || '';
                const koorPw = process.env.KOORDINATOR_INITIAL_PASSWORD || '';
                // Produksi (Vercel): WAJIB menyetel ADMIN_INITIAL_PASSWORD sebelum data pertama dibuat,
                // agar sandi bawaan yang sudah publik tidak pernah aktif di internet.
                if (!adminPw && process.env.VERCEL && process.env.SEED_LEGACY_PASSWORDS !== '1') {
                    throw new HttpError(503, 'Konfigurasi awal belum lengkap: setel environment variable ADMIN_INITIAL_PASSWORD di Vercel, lalu Redeploy (lihat README).');
                }
                const akun = {};
                // Sandi bawaan lama sudah publik (riwayat git) -> akun selain Admin diberi sandi ACAK
                // yang tak diketahui siapa pun; Admin menyetel sandi sementara lewat menu Manajemen Akun.
                // (Set SEED_LEGACY_PASSWORDS=1 hanya untuk pengujian.)
                const legacy = process.env.SEED_LEGACY_PASSWORDS === '1';
                SEED.akun.forEach(function (a) {
                    const u = String(a.username).toLowerCase();
                    let pw = legacy || u === 'admin' ? a.password : crypto.randomBytes(18).toString('hex');
                    let wajib = true;
                    if (u === 'admin' && adminPw) { pw = adminPw; wajib = false; }
                    if (u === 'koordinator' && koorPw) { pw = koorPw; wajib = false; }
                    akun[u] = {
                        nama: a.nama, username: u, hash: hashSandi(pw), peran: a.peran,
                        rombel: a.rombel || '', status: a.status || 'Aktif', mustChange: wajib
                    };
                });
                await store.hsetMany('sbl:akun', akun);
                await store.hset('sbl:meta', 'seeded', wib().tanggal);
            }
        })().catch(function (e) { initPromise = null; secretCache = null; throw e; });
    }
    await initPromise;
}

// ---------- Token ----------
function buatToken(akun) {
    const payload = { u: akun.username, exp: Date.now() + TOKEN_UMUR_MS };
    const p = b64u(JSON.stringify(payload));
    const sig = b64u(crypto.createHmac('sha256', secretCache).update(p).digest());
    return p + '.' + sig;
}
function bacaToken(token) {
    const parts = String(token || '').split('.');
    if (parts.length !== 2) return null;
    const sig = b64u(crypto.createHmac('sha256', secretCache).update(parts[0]).digest());
    const a = Buffer.from(sig), b = Buffer.from(parts[1]);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    try {
        const pl = JSON.parse(unb64u(parts[0]).toString('utf8'));
        if (!pl.exp || pl.exp < Date.now()) return null;
        return pl;
    } catch (e) { return null; }
}

function akunPublik(a) {
    return {
        nama: a.nama, username: a.username, peran: a.peran, rombel: a.rombel || '',
        status: a.status, halaman: HALAMAN[PERAN[a.peran]] || 'index.html',
        mustChange: !!a.mustChange, _u: a.username
    };
}

async function pengguna(store, req) {
    const h = String(req.headers['authorization'] || '');
    const m = /^Bearer\s+(.+)$/i.exec(h);
    if (!m) throw new HttpError(401, 'Sesi tidak valid. Silakan login kembali.');
    const pl = bacaToken(m[1]);
    if (!pl) throw new HttpError(401, 'Sesi berakhir. Silakan login kembali.');
    const a = await store.hget('sbl:akun', pl.u);
    if (!a || a.status !== 'Aktif') throw new HttpError(401, 'Akun tidak aktif atau tidak ditemukan.');
    a.role = PERAN[a.peran];
    return a;
}
function wajibRole(user, daftar) {
    if (daftar.indexOf(user.role) < 0) throw new HttpError(403, 'Anda tidak memiliki hak akses untuk aksi ini.');
}

// ---------- Data siswa/kelas di server ----------
async function ambilKv(store) {
    const kv = await store.hgetall('sbl:kv');
    return kv;
}
function kelasEfektif(kv) {
    const kustom = kv.sbl_kelas;
    const hasil = {};
    Object.keys(SEED.kelas).forEach(function (k) {
        if (kustom && kustom._dihapus && kustom._dihapus[k]) return;
        hasil[k] = Object.assign({}, SEED.kelas[k], (kustom && kustom.data && kustom.data[k]) || {});
    });
    if (kustom && kustom.data) {
        Object.keys(kustom.data).forEach(function (k) {
            if (kustom._dihapus && kustom._dihapus[k]) return;
            if (!hasil[k]) hasil[k] = Object.assign({}, kustom.data[k]);
        });
    }
    return hasil;
}
function siswaEfektif(kv) {
    const ubah = kv.sbl_stu || {};
    const out = {};
    SEED.siswa.forEach(function (s) {
        const o = ubah[s.id] || {};
        if (o.dihapus) return;
        out[s.id] = { id: s.id, nama: o.nama || s.nama, program: o.program || s.program };
    });
    (Array.isArray(ubah._tambahan) ? ubah._tambahan : []).forEach(function (t) {
        if (!t || t.dihapus) return;
        const o = ubah[t.id] || {};
        if (o.dihapus) return;
        out[t.id] = { id: t.id, nama: o.nama || t.nama, program: o.program || t.program };
    });
    return out;
}
function pengaturanEfektif(kv) {
    return Object.assign({}, PENGATURAN_AWAL, kv.pengaturanSistem || {});
}
function dalamJamOperasional(p) {
    const n = wib().menit;
    return n >= menitDari(p.jamMulai) && n <= menitDari(p.jamBerakhir);
}
function statusMasuk(menit, p) {
    const mulai = menitDari(p.jamMulai);
    const tol = mulai + (parseInt(p.toleransi, 10) || 5);
    const maks = mulai + (parseInt(p.batasMaksimal, 10) || 15);
    if (menit <= tol) return 'tepat';
    if (menit <= maks) return 'terlambat';
    return 'sangat_terlambat';
}

// ---------- Filter akses ----------
function kvUntukRole(kv, user) {
    const out = {};
    Object.keys(kv).forEach(function (k) {
        let boleh = false;
        if (KV_ATURAN[k]) boleh = KV_ATURAN[k].r.indexOf(user.role) > -1;
        else if (/^(catatan|rep):/.test(k)) {
            const rb = k.split(':').slice(1).join(':');
            boleh = user.role === 'admin' || user.role === 'koordinator' || (user.role === 'wali' && rb === user.rombel);
        }
        if (!boleh) return;
        if (k === 'sbl_notif_wali' && user.role === 'wali' && Array.isArray(kv[k])) {
            out[k] = kv[k].filter(function (n) { return n.rombel === user.rombel; });
        } else out[k] = kv[k];
    });
    return out;
}
function idKelas(kv, rombel) {
    const s = siswaEfektif(kv);
    const set = {};
    Object.keys(s).forEach(function (id) { if (s[id].program === rombel) set[id] = true; });
    return set;
}

async function muatAbsensi(store, kv, user, dari, sampai) {
    const tgls = daftarTanggal(dari, sampai);
    const hasil = await store.hgetallMany(tgls.map(function (t) { return 'sbl:att:' + t; }));
    const izin = user.role === 'wali' ? idKelas(kv, user.rombel) : null;
    const att = {};
    tgls.forEach(function (t, i) {
        const h = hasil[i] || {};
        Object.keys(h).forEach(function (id) {
            if (izin && !izin[id]) return;
            (att[id] = att[id] || {})[t] = h[id];
        });
    });
    return att;
}

// ---------- Handler utama ----------
async function bacaBody(req) {
    if (req.body !== undefined && req.body !== null) {
        if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch (e) { throw new HttpError(400, 'JSON tidak valid.'); } }
        if (Buffer.isBuffer(req.body)) { try { return JSON.parse(req.body.toString('utf8')); } catch (e) { throw new HttpError(400, 'JSON tidak valid.'); } }
        return req.body;
    }
    const chunks = []; let total = 0;
    for await (const c of req) {
        total += c.length;
        if (total > 2 * 1024 * 1024) throw new HttpError(413, 'Data terlalu besar.');
        chunks.push(c);
    }
    if (!chunks.length) return {};
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { throw new HttpError(400, 'JSON tidak valid.'); }
}

function kirim(res, status, obj) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(JSON.stringify(obj));
}

async function rute(req, res, path, store) {
    const method = req.method;
    const query = new URL(req.url, 'http://x').searchParams;

    // ----- Publik -----
    if (path === '/health' || path === '/') {
        return kirim(res, 200, { status: 'online', service: 'Presensi Shobahul Lughoh API', database: { type: store ? store.kind : 'belum-dikonfigurasi', siap: !!store } });
    }
    if (!store) {
        throw new HttpError(503, 'Database belum dikonfigurasi. Admin: hubungkan Upstash Redis di dashboard Vercel (lihat README).');
    }
    await init(store);

    if (path === '/login' && method === 'POST') {
        const b = await bacaBody(req);
        const u = String(b.username || '').trim().toLowerCase();
        const sandi = String(b.password || '');
        if (!u || !sandi) throw new HttpError(400, 'Username dan password wajib diisi.');
        const rl = (await store.hget('sbl:rl', u)) || { n: 0, sampai: 0 };
        if (rl.sampai && rl.sampai > Date.now()) {
            throw new HttpError(429, 'Terlalu banyak percobaan gagal. Coba lagi dalam ' + Math.ceil((rl.sampai - Date.now()) / 60000) + ' menit.');
        }
        const a = await store.hget('sbl:akun', u);
        const ok = a && cekSandi(sandi, a.hash);
        if (!ok) {
            const n = (rl.sampai && rl.sampai <= Date.now() ? 0 : rl.n) + 1;
            await store.hset('sbl:rl', u, { n: n >= 5 ? 0 : n, sampai: n >= 5 ? Date.now() + 10 * 60000 : 0 });
            throw new HttpError(401, 'Nama pengguna atau kata sandi salah!');
        }
        if (rl.n || rl.sampai) await store.hdel('sbl:rl', u);
        if (a.status !== 'Aktif') throw new HttpError(403, 'Akun ini sudah dinonaktifkan. Hubungi Admin.');
        const role = PERAN[a.peran];
        const kv = await ambilKv(store);
        const p = pengaturanEfektif(kv);
        const aturan = p.batasiJamLogin || 'tentor';
        const wajibJam = role !== 'admin' && (aturan === 'semua' || (aturan === 'tentor' && role === 'tentor'));
        if (wajibJam && !dalamJamOperasional(p)) {
            throw new HttpError(403, 'Akses presensi terbatas pukul ' + p.jamMulai.replace(':', '.') + '–' + p.jamBerakhir.replace(':', '.') + ' WIB. (Admin dapat mengubah jam operasional di Pengaturan Sistem).');
        }
        return kirim(res, 200, { token: buatToken(a), user: akunPublik(a), wajibGanti: !!a.mustChange });
    }

    // ----- Wajib login -----
    const user = await pengguna(store, req);

    if (path === '/ganti-sandi' && method === 'POST') {
        const b = await bacaBody(req);
        if (!cekSandi(String(b.passLama || ''), user.hash)) throw new HttpError(400, 'Kata sandi lama salah!');
        const baru = String(b.passBaru || '');
        if (baru.length < 6) throw new HttpError(400, 'Kata sandi baru minimal 6 karakter.');
        if (baru === String(b.passLama)) throw new HttpError(400, 'Kata sandi baru harus berbeda dari yang lama.');
        user.hash = hashSandi(baru); user.mustChange = false;
        const simpan = Object.assign({}, user); delete simpan.role;
        await store.hset('sbl:akun', user.username, simpan);
        return kirim(res, 200, { ok: true, user: akunPublik(user) });
    }
    if (user.mustChange) throw new HttpError(403, 'Anda harus mengganti kata sandi terlebih dahulu.', { wajibGanti: true });

    const now = wib();

    if (path === '/state' && method === 'GET') {
        const kv = await ambilKv(store);
        const dari = geser(now.tanggal, -62);
        const [att, sesi, char] = await Promise.all([
            muatAbsensi(store, kv, user, dari, now.tanggal),
            store.hgetall('sbl:sesi'),
            store.hgetall('sbl:char')
        ]);
        let charOut = {};
        if (user.role !== 'tentor') {
            const izin = user.role === 'wali' ? idKelas(kv, user.rombel) : null;
            Object.keys(char).forEach(function (k) { if (!izin || izin[k.split('|')[0]]) charOut[k] = char[k]; });
        }
        let akun = [];
        if (user.role === 'admin') {
            const semua = await store.hgetall('sbl:akun');
            akun = Object.keys(semua).map(function (k) { return akunPublik(semua[k]); });
        } else if (user.role === 'koordinator') {
            const semua = await store.hgetall('sbl:akun');
            akun = Object.keys(semua).map(function (k) { return akunPublik(semua[k]); }).filter(function (a) { return PERAN[a.peran] === 'tentor'; });
        }
        return kirim(res, 200, {
            user: akunPublik(user),
            server: { tanggal: now.tanggal, jam: now.jam, ms: now.ms },
            seed: { siswa: SEED.siswa, kelas: SEED.kelas },
            kv: kvUntukRole(kv, user),
            akun: akun, att: att, sesi: Object.keys(sesi), char: charOut,
            dari: dari, sampai: now.tanggal
        });
    }

    if (path === '/absen' && method === 'GET') {
        let dari = query.get('dari'), sampai = query.get('sampai');
        if (!tglValid(dari) || !tglValid(sampai) || dari > sampai) throw new HttpError(400, 'Rentang tanggal tidak valid.');
        const kv = await ambilKv(store);
        if (daftarTanggal(dari, sampai).length > MAKS_RENTANG) throw new HttpError(400, 'Rentang maksimal ' + MAKS_RENTANG + ' hari.');
        const [att, sesiSemua] = await Promise.all([muatAbsensi(store, kv, user, dari, sampai), store.hgetall('sbl:sesi')]);
        return kirim(res, 200, { att: att, sesi: Object.keys(sesiSemua).filter(function (t) { return t >= dari && t <= sampai; }) });
    }

    if (path === '/absen' && method === 'POST') {
        const b = await bacaBody(req);
        const kv = await ambilKv(store);
        const siswa = siswaEfektif(kv)[b.id];
        if (!siswa) throw new HttpError(404, 'Siswa tidak ditemukan.');
        const p = pengaturanEfektif(kv);
        const aksi = b.aksi;

        if (aksi === 'hadir' || aksi === 'verifikasi') {
            wajibRole(user, ['tentor', 'admin']);
            const aturan = p.batasiJamLogin || 'tentor';
            const dibatasi = user.role !== 'admin' && (aturan === 'semua' || aturan === 'tentor');
            if (dibatasi && !dalamJamOperasional(p)) {
                throw new HttpError(403, 'Di luar jam operasional presensi (' + p.jamMulai + '–' + p.jamBerakhir + ' WIB).');
            }
            if ((p.hariLibur || []).indexOf(now.tanggal) > -1 && user.role !== 'admin') {
                throw new HttpError(403, 'Hari ini ditandai libur. Presensi dinonaktifkan.');
            }
            const kunciHash = 'sbl:att:' + now.tanggal;
            const lama = await store.hget(kunciHash, String(b.id));
            let rec;
            if (aksi === 'hadir') {
                if (lama && lama.s === 'H') return kirim(res, 200, { duplikat: true, rec: lama, siswa: siswa });
                if (lama && (lama.s === 'I' || lama.s === 'S') && !b.paksa) {
                    return kirim(res, 409, { butuhKonfirmasi: true, s: lama.s, error: 'Siswa tercatat ' + (lama.s === 'I' ? 'IZIN' : 'SAKIT') + ' hari ini.' });
                }
                rec = {
                    s: 'H', program: 'Shobahul Lughoh', waktu: now.jam, status: statusMasuk(now.menit, p),
                    metode: b.metode === 'manual_cepat' ? 'manual_cepat' : 'scan_kamera', oleh: user.nama, username: user.username
                };
            } else {
                const s = String(b.s || '');
                if (['H', 'I', 'S', 'A'].indexOf(s) < 0) throw new HttpError(400, 'Status tidak valid.');
                const alasan = String(b.alasan || '').trim().slice(0, 200);
                if (!alasan) throw new HttpError(400, 'Alasan verifikasi wajib diisi.');
                rec = {
                    s: s, program: 'Shobahul Lughoh', metode: 'verifikasi_manual', alasan: alasan, n: alasan,
                    oleh: user.nama, username: user.username
                };
                if (s === 'H') {
                    // Pertahankan waktu & status asli jika sebelumnya sudah Hadir (tidak dihitung ulang)
                    if (lama && lama.s === 'H') { rec.waktu = lama.waktu; rec.status = lama.status; rec.metode = lama.metode || rec.metode; }
                    else { rec.waktu = now.jam; rec.status = statusMasuk(now.menit, p); }
                } else { rec.waktu = null; rec.status = null; }
            }
            await store.hset(kunciHash, String(b.id), rec);
            await store.hset('sbl:sesi', now.tanggal, 1);
            return kirim(res, 200, { ok: true, rec: rec, siswa: siswa, tanggal: now.tanggal });
        }

        if (aksi === 'koreksi') {
            wajibRole(user, ['admin', 'koordinator', 'wali']);
            if (user.role === 'wali' && siswa.program !== user.rombel) throw new HttpError(403, 'Siswa ini bukan dari kelas perwalian Anda.');
            const tgl = String(b.tanggal || '');
            if (!tglValid(tgl) || tgl > now.tanggal) throw new HttpError(400, 'Tanggal tidak valid.');
            const s = String(b.s || '');
            if (['', 'H', 'I', 'S', 'A'].indexOf(s) < 0) throw new HttpError(400, 'Status tidak valid.');
            const kunciHash = 'sbl:att:' + tgl;
            const lama = await store.hget(kunciHash, String(b.id));
            if (s === '') {
                if (lama) {
                    await store.hdel(kunciHash, String(b.id));
                    const sisa = await store.hgetall(kunciHash);
                    if (!Object.keys(sisa).length) await store.hdel('sbl:sesi', tgl);
                }
                return kirim(res, 200, { ok: true, rec: null });
            }
            const n = String(b.n || '').trim().slice(0, 200);
            const rec = Object.assign({}, lama || {}, { s: s, n: n, alasan: n, program: 'Shobahul Lughoh' });
            if (s === 'H') {
                if (!lama || lama.s !== 'H') { rec.waktu = '-'; rec.status = 'tepat'; rec.metode = 'koreksi'; }
            } else { rec.waktu = null; rec.status = null; }
            if (!rec.oleh) { rec.oleh = user.nama; rec.username = user.username; }
            const jejak = (lama && lama.koreksi) || [];
            jejak.push({ oleh: user.nama, peran: user.peran, pada: new Date().toISOString(), dari: lama ? lama.s : '', ke: s });
            rec.koreksi = jejak.slice(-5);
            rec.diubahOleh = user.nama;
            await store.hset(kunciHash, String(b.id), rec);
            return kirim(res, 200, { ok: true, rec: rec });
        }
        throw new HttpError(400, 'Aksi tidak dikenal.');
    }

    if (path === '/karakter' && method === 'POST') {
        wajibRole(user, ['admin', 'koordinator', 'wali']);
        const b = await bacaBody(req);
        const kv = await ambilKv(store);
        const siswa = siswaEfektif(kv)[b.id];
        if (!siswa) throw new HttpError(404, 'Siswa tidak ditemukan.');
        if (user.role === 'wali' && siswa.program !== user.rombel) throw new HttpError(403, 'Siswa ini bukan dari kelas perwalian Anda.');
        if (!/^\d{4}-\d{2}$/.test(String(b.bulan || ''))) throw new HttpError(400, 'Bulan tidak valid.');
        let nilai = b.nilai === '' || b.nilai === null || b.nilai === undefined ? '' : Number(b.nilai);
        if (nilai !== '' && (isNaN(nilai) || nilai < 0 || nilai > 100)) throw new HttpError(400, 'Nilai harus 0–100.');
        await store.hset('sbl:char', b.id + '|' + b.bulan, { nilai: nilai, cat: String(b.cat || '').slice(0, 500) });
        return kirim(res, 200, { ok: true });
    }

    if (path.indexOf('/kv/') === 0 && method === 'PUT') {
        const kunci = decodeURIComponent(path.slice(4));
        const b = await bacaBody(req);
        let boleh = false;
        if (KV_ATURAN[kunci]) boleh = KV_ATURAN[kunci].w.indexOf(user.role) > -1;
        else if (/^(catatan|rep):/.test(kunci)) {
            const rb = kunci.split(':').slice(1).join(':');
            boleh = user.role === 'admin' || (user.role === 'wali' && rb === user.rombel);
        }
        if (!boleh) throw new HttpError(403, 'Anda tidak memiliki hak akses untuk menyimpan data ini.');
        let nilai = b.nilai;
        if (kunci === 'pengaturanSistem') {
            const kv = await ambilKv(store);
            const lama = pengaturanEfektif(kv);
            nilai = validasiPengaturan(user.role === 'koordinator'
                ? { jamMulai: nilai.jamMulai, jamBerakhir: nilai.jamBerakhir, toleransi: nilai.toleransi, batasMaksimal: nilai.batasMaksimal }
                : nilai, lama);
        }
        if (nilai === undefined) throw new HttpError(400, 'Nilai kosong.');
        if (nilai === null) await store.hdel('sbl:kv', kunci);
        else await store.hset('sbl:kv', kunci, nilai);
        return kirim(res, 200, { ok: true });
    }

    if (path === '/ekspor' && method === 'GET') {
        wajibRole(user, ['admin']);
        const [kv, char, sesi, akun] = await Promise.all([ambilKv(store), store.hgetall('sbl:char'), store.hgetall('sbl:sesi'), store.hgetall('sbl:akun')]);
        const tanggal = Object.keys(sesi).sort();
        const hasil = await store.hgetallMany(tanggal.map(function (t) { return 'sbl:att:' + t; }));
        const absensi = {};
        tanggal.forEach(function (t, i) { absensi[t] = hasil[i]; });
        return kirim(res, 200, {
            aplikasi: 'Presensi Shobahul Lughoh', diekspor: new Date().toISOString(),
            catatan: 'Cadangan data. Kata sandi TIDAK disertakan.',
            akun: Object.keys(akun).map(function (k) { return akunPublik(akun[k]); }),
            kv: kv, karakter: char, absensi: absensi
        });
    }

    if (path === '/akun' && method === 'PUT') {
        wajibRole(user, ['admin']);
        const b = await bacaBody(req);
        return kirim(res, 200, { akun: await simpanDaftarAkun(store, user, b.akun) });
    }

    if (path === '/akun/tentor' && method === 'POST') {
        wajibRole(user, ['koordinator', 'admin']);
        const b = await bacaBody(req);
        const uname = String(b.username || '').trim().toLowerCase();
        if (b.op === 'tambah') {
            const nama = String(b.nama || '').trim();
            if (!nama || !uname) throw new HttpError(400, 'Nama dan username wajib diisi.');
            if (String(b.password || '').length < 6) throw new HttpError(400, 'Password sementara minimal 6 karakter.');
            if (await store.hget('sbl:akun', uname)) throw new HttpError(400, 'Username sudah digunakan!');
            await store.hset('sbl:akun', uname, { nama: nama, username: uname, hash: hashSandi(b.password), peran: 'Tentor/Guru Pendamping', rombel: '', status: 'Aktif', mustChange: true });
        } else {
            const a = await store.hget('sbl:akun', uname);
            if (!a || PERAN[a.peran] !== 'tentor') throw new HttpError(404, 'Akun tentor tidak ditemukan.');
            if (b.op === 'status') a.status = a.status === 'Aktif' ? 'Nonaktif' : 'Aktif';
            else if (b.op === 'reset') {
                if (String(b.password || '').length < 6) throw new HttpError(400, 'Password sementara minimal 6 karakter.');
                a.hash = hashSandi(b.password); a.mustChange = true;
            } else if (b.op === 'hapus') { await store.hdel('sbl:akun', uname); return kirim(res, 200, { akun: await daftarTentor(store) }); }
            else throw new HttpError(400, 'Operasi tidak dikenal.');
            await store.hset('sbl:akun', uname, a);
        }
        return kirim(res, 200, { akun: await daftarTentor(store) });
    }

    if (path === '/profil' && method === 'POST') {
        const b = await bacaBody(req);
        const nama = String(b.nama || '').trim();
        if (!nama) throw new HttpError(400, 'Nama tidak boleh kosong.');
        const lama = user.username;
        let uname = lama;
        if (b.username && user.role === 'admin') {
            uname = String(b.username).trim().toLowerCase();
            if (!uname) throw new HttpError(400, 'Username tidak boleh kosong.');
            if (uname !== lama && await store.hget('sbl:akun', uname)) throw new HttpError(400, 'Username "' + uname + '" sudah dipakai akun lain!');
        }
        if (b.passBaru) {
            if (!cekSandi(String(b.passLama || ''), user.hash)) throw new HttpError(400, 'Kata sandi lama salah!');
            if (String(b.passBaru).length < 6) throw new HttpError(400, 'Kata sandi baru minimal 6 karakter.');
            user.hash = hashSandi(b.passBaru);
        }
        user.nama = nama; user.username = uname;
        const simpan = Object.assign({}, user); delete simpan.role;
        if (uname !== lama) await store.hdel('sbl:akun', lama);
        await store.hset('sbl:akun', uname, simpan);
        return kirim(res, 200, { ok: true, token: buatToken(user), user: akunPublik(user) });
    }

    throw new HttpError(404, 'Endpoint API tidak ditemukan.');
}

async function daftarTentor(store) {
    const semua = await store.hgetall('sbl:akun');
    return Object.keys(semua).map(function (k) { return akunPublik(semua[k]); }).filter(function (a) { return PERAN[a.peran] === 'tentor'; });
}

function validasiPengaturan(masuk, lama) {
    const p = Object.assign({}, lama);
    const re = /^([01]\d|2[0-3]):[0-5]\d$/;
    ['jamMulai', 'jamBerakhir'].forEach(function (k) {
        if (masuk[k] !== undefined) { if (!re.test(String(masuk[k]))) throw new HttpError(400, 'Format jam tidak valid.'); p[k] = String(masuk[k]); }
    });
    ['toleransi', 'batasMaksimal'].forEach(function (k) {
        if (masuk[k] !== undefined) {
            const n = parseInt(masuk[k], 10);
            if (isNaN(n) || n < 0 || n > 180) throw new HttpError(400, 'Toleransi/batas harus 0–180 menit.');
            p[k] = n;
        }
    });
    if (p.jamMulai >= p.jamBerakhir) throw new HttpError(400, 'Jam mulai harus lebih awal daripada jam berakhir.');
    if (p.toleransi >= p.batasMaksimal) throw new HttpError(400, 'Batas maksimal terlambat harus lebih besar dari toleransi.');
    ['kirimWa', 'pesanNotif', 'programAktif'].forEach(function (k) { if (masuk[k] !== undefined) p[k] = String(masuk[k]).slice(0, 300); });
    if (masuk.batasiJamLogin !== undefined) {
        if (['tentor', 'semua', 'bebas'].indexOf(masuk.batasiJamLogin) < 0) throw new HttpError(400, 'Aturan login tidak valid.');
        p.batasiJamLogin = masuk.batasiJamLogin;
    }
    if (masuk.hariLibur !== undefined) {
        if (!Array.isArray(masuk.hariLibur) || masuk.hariLibur.some(function (t) { return !tglValid(t); })) throw new HttpError(400, 'Daftar hari libur tidak valid.');
        p.hariLibur = masuk.hariLibur.slice().sort();
    }
    return p;
}

async function simpanDaftarAkun(store, admin, daftar) {
    if (!Array.isArray(daftar) || !daftar.length) throw new HttpError(400, 'Daftar akun tidak valid.');
    const lama = await store.hgetall('sbl:akun');
    const baru = {}; const dipakai = {};
    daftar.forEach(function (a) {
        const uname = String(a.username || '').trim().toLowerCase();
        const nama = String(a.nama || '').trim();
        if (!uname || !nama) throw new HttpError(400, 'Nama dan username wajib diisi.');
        if (dipakai[uname]) throw new HttpError(400, 'Username "' + uname + '" duplikat.');
        dipakai[uname] = true;
        if (!PERAN[a.peran]) throw new HttpError(400, 'Peran tidak valid.');
        if (PERAN[a.peran] === 'wali' && !a.rombel) throw new HttpError(400, 'Akun Wali Kelas wajib memilih rombel.');
        const asal = a._u ? lama[String(a._u).toLowerCase()] : null;
        const rec = {
            nama: nama, username: uname, peran: a.peran,
            rombel: PERAN[a.peran] === 'wali' ? String(a.rombel) : '',
            status: a.status === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
            hash: asal ? asal.hash : null, mustChange: asal ? !!asal.mustChange : true
        };
        if (a.password) {
            if (String(a.password).length < 6) throw new HttpError(400, 'Password minimal 6 karakter (' + uname + ').');
            rec.hash = hashSandi(a.password);
            rec.mustChange = (asal && asal.username === admin.username) ? false : true;
        }
        if (!rec.hash) throw new HttpError(400, 'Password wajib diisi untuk akun baru (' + uname + ').');
        baru[uname] = rec;
    });
    if (!Object.keys(baru).some(function (k) { return PERAN[baru[k].peran] === 'admin' && baru[k].status === 'Aktif'; })) {
        throw new HttpError(400, 'Harus tersisa minimal satu akun Admin yang aktif.');
    }
    // Hapus akun yang tidak ada lagi
    const hapus = Object.keys(lama).filter(function (k) { return !baru[k]; });
    for (let i = 0; i < hapus.length; i++) await store.hdel('sbl:akun', hapus[i]);
    await store.hsetMany('sbl:akun', baru);
    return Object.keys(baru).map(function (k) { return akunPublik(baru[k]); });
}

module.exports = async function handler(req, res) {
    try {
        const host = req.headers['host'] || 'localhost';
        if (!isHostAllowed(host)) throw new HttpError(403, 'Forbidden: Host not allowed by ALLOWED_HOSTS security policy');
        if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
        const pathname = new URL(req.url, 'http://' + host).pathname.replace(/^\/api/, '') || '/';
        await rute(req, res, pathname, getStore());
    } catch (e) {
        if (e instanceof HttpError) return kirim(res, e.status, Object.assign({ error: e.message }, e.ekstra));
        console.error('[API ERROR]', e);
        if (/^Database error|fetch failed/i.test(String(e && e.message))) {
            return kirim(res, 503, { error: 'Tidak dapat terhubung ke database. Periksa koneksi Upstash Redis di Vercel (KV_REST_API_URL / KV_REST_API_TOKEN).' });
        }
        kirim(res, 500, { error: 'Terjadi kesalahan pada server.' });
    }
};
module.exports._internal = { hashSandi: hashSandi, cekSandi: cekSandi, statusMasuk: statusMasuk, wib: wib };

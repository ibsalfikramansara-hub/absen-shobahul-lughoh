/* ============================================================================
   data-siswa.js — Pustaka inti klien (SBL)
   ----------------------------------------------------------------------------
   Dipakai oleh SEMUA halaman. Data TIDAK lagi disimpan di browser: seluruh
   data (siswa, akun, presensi, pengaturan) berada di server dan dilindungi
   token login. File ini hanya berisi logika & cache sesi.

   - Saat dimuat (dan token login ada) -> memuat /api/state secara sinkron.
   - Penulisan data dikirim ke server (antrian berurutan).
   - Waktu memakai jam SERVER (WIB), bukan jam perangkat.
   ============================================================================ */
var SBL = (function () {
  "use strict";

  var KUNCI = {
    AKUN: "sbl_akun",
    SISWA: "sbl_stu",
    KELAS: "sbl_kelas",
    ABSEN: "sbl_att",
    KARAKTER: "sbl_char",
    PENGATURAN: "pengaturanSistem",
    BARCODE: "riwayatBarcode",
    NOTIF_WALI: "sbl_notif_wali"
  };

  var PENGATURAN_AWAL = {
    jamMulai: "05:30",
    jamBerakhir: "08:00",
    toleransi: 5,
    batasMaksimal: 15,
    kirimWa: "Nonaktif",
    pesanNotif: "Siswa telah tercatat hadir pada kegiatan shobahul lughoh",
    programAktif: "Hanya Shobahul Lughoh",
    batasiJamLogin: "tentor",
    hariLibur: []
  };

  var ST = {
    seed: { siswa: [], kelas: {} }, kv: {}, akun: [], att: {}, sesi: [], char: {},
    user: null, delta: 0, siap: false, dimuat: {}
  };
  var SISWA = [];
  var KELAS = {};
  var KELAS_AWAL = {};
  var sesiSet = {};

  /* ---------- Jaringan ---------- */
  function token() {
    try { return sessionStorage.getItem("sbl_token") || ""; } catch (e) { return ""; }
  }
  function halamanLogin() {
    return /\/(ADMIN|KOORDINATOR|TENTOR|WALI-KELAS)\//i.test(location.pathname) ? "../index.html" : "index.html";
  }
  function sesiBerakhir(pesan) {
    try { sessionStorage.clear(); } catch (e) {}
    if (pesan) { try { alert(pesan); } catch (e) {} }
    window.location.replace(halamanLogin());
  }
  function apiSync(method, path) {
    var x = new XMLHttpRequest();
    x.open(method, path, false);
    x.setRequestHeader("Authorization", "Bearer " + token());
    try { x.send(null); } catch (e) { return { status: 0, data: { error: "Tidak dapat terhubung ke server." } }; }
    var d = {};
    try { d = JSON.parse(x.responseText); } catch (e) {}
    return { status: x.status, data: d };
  }
  var antrian = Promise.resolve();
  function api(method, path, body) {
    return fetch(path, {
      method: method,
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token() },
      body: body === undefined ? undefined : JSON.stringify(body)
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (r.status === 401) { sesiBerakhir((d && d.error) || "Sesi berakhir. Silakan login kembali."); }
        if (!r.ok) { var e = new Error((d && d.error) || ("Server error " + r.status)); e.status = r.status; e.data = d; throw e; }
        return d;
      });
    });
  }
  function kirimBerurutan(method, path, body, sukses) {
    antrian = antrian.then(function () { return api(method, path, body); }).then(function (d) {
      if (sukses) sukses(d);
    }).catch(function (e) {
      try { alert("⚠️ Gagal menyimpan ke server: " + e.message + "\nMemuat ulang data terbaru…"); } catch (x) {}
      muat();
      if (typeof SBL !== "undefined" && SBL.saatGagal) SBL.saatGagal(e);
    });
    return antrian;
  }

  function terapkanState(d) {
    ST.seed = d.seed || ST.seed;
    ST.kv = d.kv || {};
    ST.akun = d.akun || [];
    ST.char = d.char || {};
    ST.user = d.user || null;
    ST.delta = ((d.server && d.server.ms) || Date.now()) - Date.now();
    ST.sesi = d.sesi || [];
    ST.att = d.att || {};
    ST.dimuat = {};
    if (d.dari && d.sampai) {
      for (var t = d.dari; t <= d.sampai; t = geser(t, 1)) ST.dimuat[t] = true;
    }
    sesiSet = {};
    ST.sesi.forEach(function (t) { sesiSet[t] = true; });
    SISWA.length = 0;
    (ST.seed.siswa || []).forEach(function (s) { SISWA.push(s); });
    KELAS_AWAL = JSON.parse(JSON.stringify(ST.seed.kelas || {}));
    ST.siap = true;
    muatKelas();
  }

  function muat() {
    if (!token()) return false;
    var r = apiSync("GET", "/api/state");
    if (r.status === 401) { sesiBerakhir(r.data.error || "Sesi berakhir. Silakan login kembali."); return false; }
    if (r.status === 403 && r.data.wajibGanti) { sesiBerakhir("Anda harus mengganti kata sandi terlebih dahulu. Silakan login."); return false; }
    if (r.status !== 200) {
      try { alert("Tidak dapat memuat data dari server: " + (r.data.error || r.status)); } catch (e) {}
      return false;
    }
    terapkanState(r.data);
    return true;
  }

  /* ---------- Waktu (jam server, WIB) ---------- */
  function pad(n) { return String(n).padStart(2, "0"); }
  function wibSekarang() { return new Date(Date.now() + ST.delta + 7 * 3600 * 1000); }
  function hariIni() {
    var d = wibSekarang();
    return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate());
  }
  function jamSekarang() {
    var d = wibSekarang();
    return pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes());
  }
  function menitDari(t) {
    var x = String(t || "00:00").split(":");
    return (parseInt(x[0], 10) || 0) * 60 + (parseInt(x[1], 10) || 0);
  }
  function geser(tanggal, hari) {
    var d = new Date(tanggal + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() + hari);
    return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate());
  }
  function tanggalIndo(tgl) {
    var d = tgl ? new Date(tgl + "T00:00:00Z") : new Date(hariIni() + "T00:00:00Z");
    return d.toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  }

  /* ---------- Penyimpanan generik (blob per kunci) ---------- */
  function baca(kunci, bawaan) {
    var v;
    if (kunci === KUNCI.ABSEN) v = ST.att;
    else if (kunci === KUNCI.KARAKTER) v = ST.char;
    else if (kunci === KUNCI.AKUN) v = ST.akun;
    else v = ST.kv[kunci];
    return (v === null || v === undefined) ? bawaan : v;
  }
  function tulis(kunci, nilai) {
    if (kunci === KUNCI.ABSEN || kunci === KUNCI.KARAKTER || kunci === KUNCI.AKUN) return false;
    ST.kv[kunci] = nilai;
    kirimBerurutan("PUT", "/api/kv/" + encodeURIComponent(kunci), { nilai: nilai });
    return true;
  }
  function esc(v) {
    return String(v === null || v === undefined ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  /* ---------- SISWA ---------- */
  function daftarSiswa() {
    var ubah = baca(KUNCI.SISWA, {}) || {};
    var riwayatBc = baca(KUNCI.BARCODE, []) || [];
    var bcId = {}, bcNisn = {};
    if (Array.isArray(riwayatBc)) {
      // riwayat disimpan terbaru di depan -> kode pertama yang ditemukan = kode aktif
      for (var b = 0; b < riwayatBc.length; b++) {
        var r = riwayatBc[b] || {};
        if (r.id !== undefined && r.id !== null && !bcId[r.id]) bcId[r.id] = r.kodeBaru;
        var keyNisn = String(r.nisn || r.nis || "");
        if (keyNisn && !bcNisn[keyNisn]) bcNisn[keyNisn] = r.kodeBaru;
      }
    }

    function bentuk(t, tambahan) {
      var o = ubah[t.id] || {};
      if (o.dihapus) return null;
      var nisn = o.nisn !== undefined ? String(o.nisn) : String(t.nisn || "");
      var prog = o.program || t.program || "E2-SAINS";
      var kls = (KELAS[prog] && KELAS[prog].tingkat) || o.kelas || t.kelas || 10;
      var kode = bcId[t.id] || bcNisn[nisn];
      return {
        id: t.id,
        nama: o.nama || t.nama,
        nisn: nisn,
        nisnValid: /^\d{10}$/.test(nisn),
        kelas: kls,
        program: prog,
        diubah: !!ubah[t.id],
        tambahan: tambahan,
        kartuBaru: !!kode,
        kodeBarcode: kode || nisn
      };
    }

    var hasil = [];
    SISWA.forEach(function (s) { var x = bentuk(s, false); if (x) hasil.push(x); });
    (Array.isArray(ubah._tambahan) ? ubah._tambahan : []).forEach(function (t) {
      if (!t || t.dihapus) return;
      var x = bentuk(t, true); if (x) hasil.push(x);
    });
    return hasil;
  }

  function simpanSiswa(id, data) {
    var o = JSON.parse(JSON.stringify(baca(KUNCI.SISWA, {}) || {}));
    var strId = String(id);
    if (Array.isArray(o._tambahan)) {
      var idx = o._tambahan.findIndex(function (t) { return String(t.id) === strId; });
      if (idx > -1) {
        o._tambahan[idx] = Object.assign({}, o._tambahan[idx], data);
        return tulis(KUNCI.SISWA, o);
      }
    }
    o[id] = Object.assign({}, o[id] || {}, data);
    return tulis(KUNCI.SISWA, o);
  }

  function tambahSiswa(data) {
    var o = JSON.parse(JSON.stringify(baca(KUNCI.SISWA, {}) || {}));
    if (!Array.isArray(o._tambahan)) o._tambahan = [];
    var maxId = 300;
    SISWA.forEach(function (s) { if (s.id > maxId) maxId = s.id; });
    o._tambahan.forEach(function (s) { if (Number(s.id) > maxId) maxId = Number(s.id); });
    var prog = data.program || "E2-SAINS";
    var item = {
      id: maxId + 1,
      nama: String(data.nama || "").trim().toUpperCase(),
      nisn: String(data.nisn || "").trim(),
      kelas: (KELAS[prog] && KELAS[prog].tingkat) || 10,
      program: prog,
      tambahan: true
    };
    o._tambahan.push(item);
    tulis(KUNCI.SISWA, o);
    return item;
  }

  function hapusSiswa(id) {
    var o = JSON.parse(JSON.stringify(baca(KUNCI.SISWA, {}) || {}));
    var strId = String(id);
    if (Array.isArray(o._tambahan)) {
      var idx = o._tambahan.findIndex(function (t) { return String(t.id) === strId; });
      if (idx > -1) {
        o._tambahan.splice(idx, 1);
        delete o[id];
        return tulis(KUNCI.SISWA, o);
      }
    }
    o[id] = Object.assign({}, o[id] || {}, { dihapus: true });
    return tulis(KUNCI.SISWA, o);
  }

  function resetSiswa(id) {
    var o = JSON.parse(JSON.stringify(baca(KUNCI.SISWA, {}) || {}));
    delete o[id];
    return tulis(KUNCI.SISWA, o);
  }

  function resetSemuaSiswa() { return tulis(KUNCI.SISWA, {}); }

  function siswaKelas(program) {
    return daftarSiswa().filter(function (s) { return s.program === program; });
  }

  function cariSiswa(kata) {
    var k = String(kata || "").trim().toLowerCase();
    if (!k) return [];
    return daftarSiswa().filter(function (s) {
      return s.nama.toLowerCase().indexOf(k) > -1 ||
             String(s.nisn).toLowerCase().indexOf(k) > -1 ||
             String(s.kodeBarcode || "").toLowerCase() === k;
    });
  }

  function siswaById(id) {
    return daftarSiswa().filter(function (s) { return String(s.id) === String(id); })[0] || null;
  }

  function nisnValid(nisn) { return /^\d{10}$/.test(String(nisn || "").trim()); }
  function nisnTampil(nisn) { return nisnValid(nisn) ? String(nisn) : (String(nisn || "") + " (belum valid)"); }

  function nisnSudahDipakai(nisn, kecualiId) {
    var n = String(nisn || "").trim();
    if (!n) return null;
    return daftarSiswa().find(function (s) {
      return String(s.nisn).trim() === n && String(s.id) !== String(kecualiId);
    }) || null;
  }

  /* Cari siswa dari kode QR / NISN.
     - Pemindaian kamera (manual=false): hanya KODE AKTIF kartu yang diterima.
       Jika kartu sudah diterbitkan ulang (hilang/rusak), NISN polos & kode lama DITOLAK.
     - Input manual (manual=true): NISN yang diketik tetap diterima. */
  function siswaByNisn(kode, manual) {
    var n = String(kode || "").trim();
    if (!n) return null;
    var up = n.toUpperCase();
    var semua = daftarSiswa();
    var hit = semua.find(function (s) { return String(s.kodeBarcode || "").trim().toUpperCase() === up; });
    if (hit) return hit;
    if (manual) return semua.find(function (s) { return String(s.nisn).trim() === n; }) || null;
    return null;
  }

  /* ---------- KELAS / ROMBEL ---------- */
  function muatKelas() {
    var kustom = baca(KUNCI.KELAS, null);
    Object.keys(KELAS).forEach(function (k) { delete KELAS[k]; });
    Object.keys(KELAS_AWAL).forEach(function (k) {
      if (kustom && kustom._dihapus && kustom._dihapus[k]) return;
      KELAS[k] = Object.assign({}, KELAS_AWAL[k], (kustom && kustom.data && kustom.data[k]) || {});
    });
    if (kustom && kustom.data) {
      Object.keys(kustom.data).forEach(function (k) {
        if (kustom._dihapus && kustom._dihapus[k]) return;
        if (!KELAS[k]) KELAS[k] = Object.assign({}, kustom.data[k]);
      });
    }
    return KELAS;
  }

  var akunBaruTerakhir = null;

  function simpanKelas(kodeProgram, dataKelas, kodeLama) {
    var kode = String(kodeProgram || "").trim().toUpperCase();
    if (!kode) return false;
    akunBaruTerakhir = null;
    var kustom = JSON.parse(JSON.stringify(baca(KUNCI.KELAS, null) || { data: {}, _dihapus: {} }));
    if (!kustom.data) kustom.data = {};
    if (!kustom._dihapus) kustom._dihapus = {};

    if (kodeLama && kodeLama !== kode) {
      delete kustom.data[kodeLama];
      if (KELAS_AWAL[kodeLama]) kustom._dihapus[kodeLama] = true;
      var ubahSiswa = JSON.parse(JSON.stringify(baca(KUNCI.SISWA, {}) || {}));
      daftarSiswa().forEach(function (s) {
        if (s.program === kodeLama) {
          if (s.tambahan && Array.isArray(ubahSiswa._tambahan)) {
            var idx = ubahSiswa._tambahan.findIndex(function (t) { return String(t.id) === String(s.id); });
            if (idx > -1) ubahSiswa._tambahan[idx].program = kode;
          } else {
            ubahSiswa[s.id] = Object.assign({}, ubahSiswa[s.id] || {}, { program: kode });
          }
        }
      });
      tulis(KUNCI.SISWA, ubahSiswa);
    }

    delete kustom._dihapus[kode];
    var basis = KELAS_AWAL[kode] || kustom.data[kode] || {};
    var tingkat = parseInt(dataKelas.tingkat, 10) || basis.tingkat || 10;
    var label = String(dataKelas.label || basis.label || kode).trim();
    var nama = String(dataKelas.nama || (label + " - " + kode)).trim();
    var jabatan = String(dataKelas.jabatan || basis.jabatan || "IBS AL FIKRA").trim();
    var wali = String(dataKelas.wali || basis.wali || "-").trim();
    var username = String(dataKelas.username !== undefined ? dataKelas.username : (basis.username || "")).trim().toLowerCase();

    kustom.data[kode] = {
      tingkat: tingkat, label: label, nama: nama, jabatan: jabatan, wali: wali, username: username,
      cetak: "dasbor-kelas.html?kelas=" + encodeURIComponent(kode),
      program: kode, jumlah: basis.jumlah || 0,
      kode: label.replace(/^(X|XI|XII)\s+/i, "").trim() || kode,
      tambahan: !KELAS_AWAL[kode]
    };
    tulis(KUNCI.KELAS, kustom);
    muatKelas();

    // Sinkronkan akun Wali Kelas
    if ((wali && wali !== "-") || username) {
      var listAkun = daftarAkun();
      var targetRombel = kodeLama || kode;
      var idxAkun = listAkun.findIndex(function (a) {
        return a.peran === "Wali Kelas" && (a.rombel === targetRombel || a.rombel === kode || (username && String(a.username).toLowerCase() === username));
      });
      var unameFinal = username || (wali && wali !== "-" ? wali.split(",")[0].replace(/[^a-zA-Z0-9\s]/g, "").trim().toLowerCase() : ("wali_" + kode.toLowerCase()));
      if (idxAkun > -1) {
        listAkun[idxAkun] = Object.assign({}, listAkun[idxAkun], {
          rombel: kode, username: username || listAkun[idxAkun].username,
          nama: (wali && wali !== "-") ? wali : listAkun[idxAkun].nama
        });
        simpanAkun(listAkun);
      } else if (unameFinal && !listAkun.some(function (a) { return String(a.username).toLowerCase() === unameFinal; })) {
        var passAwal = (label.replace(/\s+/g, "").toUpperCase() || "WALI") + "2026";
        listAkun.push({
          nama: (wali && wali !== "-") ? wali : ("Wali Kelas " + label),
          username: unameFinal, password: passAwal, peran: "Wali Kelas",
          rombel: kode, status: "Aktif"
        });
        akunBaruTerakhir = { username: unameFinal, password: passAwal };
        simpanAkun(listAkun);
      }
    }
    return KELAS[kode];
  }

  /* Kelas yang masih berisi siswa TIDAK boleh dihapus (mencegah siswa "yatim"). */
  function hapusKelas(kodeProgram) {
    var kode = String(kodeProgram || "").trim();
    if (!kode) return false;
    if (siswaKelas(kode).length > 0) return false;
    var kustom = JSON.parse(JSON.stringify(baca(KUNCI.KELAS, null) || { data: {}, _dihapus: {} }));
    if (!kustom.data) kustom.data = {};
    if (!kustom._dihapus) kustom._dihapus = {};
    delete kustom.data[kode];
    kustom._dihapus[kode] = true;
    tulis(KUNCI.KELAS, kustom);
    muatKelas();
    return true;
  }

  function resetSemuaKelas() {
    // Hanya jika semua siswa masih berada di kelas bawaan
    var yatim = daftarSiswa().filter(function (s) { return !KELAS_AWAL[s.program]; });
    if (yatim.length) return false;
    tulis(KUNCI.KELAS, null);
    ST.kv[KUNCI.KELAS] = undefined;
    muatKelas();
    return true;
  }

  function rombelList() { muatKelas(); return Object.keys(KELAS); }
  function infoKelas(program) { muatKelas(); return KELAS[program] || null; }

  function kelasDariNama(nama) {
    muatKelas();
    var n = String(nama || "").toLowerCase();
    for (var p in KELAS) {
      if ((KELAS[p].wali || "").toLowerCase() === n || (KELAS[p].username || "").toLowerCase() === n) return p;
    }
    return null;
  }

  /* ---------- AKUN & SESI ---------- */
  function daftarAkun() {
    return (ST.akun || []).map(function (a) { return Object.assign({}, a); });
  }

  // Admin: kirim seluruh daftar. Sandi hanya dikirim bila diisi (bidang "password").
  function simpanAkun(list) {
    var kirimList = list.map(function (a) { return Object.assign({}, a); });
    ST.akun = list.map(function (a) {
      var c = Object.assign({}, a);
      delete c.password;
      c._u = String(c.username).toLowerCase();
      return c;
    });
    kirimBerurutan("PUT", "/api/akun", { akun: kirimList }, function (d) { if (d && d.akun) ST.akun = d.akun; });
    return true;
  }

  function kelolaTentor(op, data) {
    return api("POST", "/api/akun/tentor", Object.assign({ op: op }, data || {})).then(function (d) {
      ST.akun = d.akun || ST.akun;
      return d;
    });
  }

  function halamanPeran(peran) {
    if (peran === "Tentor/Guru Pendamping") return "TENTOR/dasbor.html";
    if (peran === "Wali Kelas") return "WALI-KELAS/dasbor.html";
    if (peran === "Koordinator Program") return "KOORDINATOR/dasboard.html";
    if (peran === "Admin/TU") return "ADMIN/dasbor.html";
    return "index.html";
  }

  function akunSesi() {
    if (ST.user) return { nama: ST.user.nama, username: ST.user.username, peran: ST.user.peran, rombel: ST.user.rombel || "", halaman: ST.user.halaman };
    return null;
  }

  function wajibPeran(peran) {
    var sesi = ST.user ? ST.user.peran : "";
    var daftar = Array.isArray(peran) ? peran : [peran];
    var boleh = sesi.indexOf("Admin") > -1;
    if (!boleh && sesi) {
      for (var i = 0; i < daftar.length; i++) {
        if (daftar[i] && sesi.toLowerCase().indexOf(String(daftar[i]).toLowerCase()) > -1) { boleh = true; break; }
      }
    }
    if (!sesi || !boleh) {
      if (token()) alert("Anda tidak memiliki hak akses ke halaman ini.");
      window.location.replace(halamanLogin());
      throw new Error("Akses ditolak: butuh peran " + daftar.join("/"));
    }
    return akunSesi();
  }

  function keluar() {
    try { sessionStorage.clear(); } catch (e) {}
    window.location.href = halamanLogin();
  }

  function perbaruiProfil(data) {
    return api("POST", "/api/profil", data).then(function (d) {
      if (d.token) sessionStorage.setItem("sbl_token", d.token);
      if (d.user) ST.user = d.user;
      return d;
    });
  }

  /* ---------- PENGATURAN ---------- */
  function pengaturan() {
    return Object.assign({}, PENGATURAN_AWAL, baca(KUNCI.PENGATURAN, {}) || {});
  }
  function simpanPengaturan(data) {
    var baru = Object.assign({}, pengaturan(), data || {});
    ST.kv[KUNCI.PENGATURAN] = baru;
    kirimBerurutan("PUT", "/api/kv/" + KUNCI.PENGATURAN, { nilai: data && ST.user && ST.user.peran === "Koordinator Program" ? data : baru });
    return true;
  }
  function jamOperasional() {
    var p = pengaturan();
    var sekarang = menitDari(jamSekarang());
    return sekarang >= menitDari(p.jamMulai) && sekarang <= menitDari(p.jamBerakhir);
  }
  function hariLibur(tgl) { return (pengaturan().hariLibur || []).indexOf(tgl) > -1; }

  /* ---------- ABSENSI ---------- */
  function absensi() { return ST.att; }

  function terapkanRec(id, tgl, rec, buatSesi) {
    ST.att[id] = ST.att[id] || {};
    if (rec) { ST.att[id][tgl] = rec; if (buatSesi) sesiSet[tgl] = true; }
    else delete ST.att[id][tgl];
  }

  function aksiAbsen(body) {
    return api("POST", "/api/absen", body).then(function (d) {
      var buat = body.aksi !== "koreksi";   // hanya scan/verifikasi Tentor yang membuat "hari sesi"
      if (d.rec !== undefined && !d.duplikat) terapkanRec(body.id, d.tanggal || body.tanggal || hariIni(), d.rec, buat);
      else if (d.duplikat && d.rec) terapkanRec(body.id, hariIni(), d.rec, true);
      return d;
    }).catch(function (e) {
      if (e.status === 409 && e.data && e.data.butuhKonfirmasi) return e.data;
      throw e;
    });
  }
  function catatHadir(id, metode, paksa) { return aksiAbsen({ id: id, aksi: "hadir", metode: metode, paksa: !!paksa }); }
  function verifikasi(id, s, alasan) { return aksiAbsen({ id: id, aksi: "verifikasi", s: s, alasan: alasan }); }
  function koreksi(id, tanggal, s, n) { return aksiAbsen({ id: id, aksi: "koreksi", tanggal: tanggal, s: s, n: n }); }

  // Muat rentang tanggal yang belum ada di cache (sinkron)
  function muatRentang(dari, sampai) {
    var sekarang = hariIni();
    if (sampai > sekarang) sampai = sekarang;
    var kurang = [];
    for (var t = dari; t <= sampai; t = geser(t, 1)) if (!ST.dimuat[t]) kurang.push(t);
    if (!kurang.length) return true;
    var a = kurang[0], z = kurang[kurang.length - 1];
    // pecah per 90 hari
    while (a <= z) {
      var b = geser(a, 89); if (b > z) b = z;
      var r = apiSync("GET", "/api/absen?dari=" + a + "&sampai=" + b);
      if (r.status === 401) { sesiBerakhir(r.data.error); return false; }
      if (r.status !== 200) return false;
      gabungAtt(r.data.att || {}, a, b, r.data.sesi);
      a = geser(b, 1);
    }
    return true;
  }
  function gabungAtt(att, dari, sampai, sesiRentang) {
    Object.keys(ST.att).forEach(function (id) {
      Object.keys(ST.att[id]).forEach(function (t) { if (t >= dari && t <= sampai) delete ST.att[id][t]; });
    });
    Object.keys(att).forEach(function (id) {
      Object.keys(att[id]).forEach(function (t) { (ST.att[id] = ST.att[id] || {})[t] = att[id][t]; });
    });
    var sr = {};
    (sesiRentang || []).forEach(function (t) { sr[t] = true; });
    for (var t = dari; t <= sampai; t = geser(t, 1)) {
      ST.dimuat[t] = true;
      if (sr[t]) sesiSet[t] = true; else delete sesiSet[t];
    }
  }
  function pastikanBulan(bulan) {
    if (!/^\d{4}-\d{2}$/.test(bulan || "")) return;
    var y = parseInt(bulan.slice(0, 4), 10), m = parseInt(bulan.slice(5), 10);
    var akhir = new Date(Date.UTC(y, m, 0)).getUTCDate();
    muatRentang(bulan + "-01", bulan + "-" + pad(akhir));
  }

  var timerSinkron = null;
  // Segarkan data hari ini/kemarin tiap beberapa detik (agar Tentor/Wali/Koordinator saling melihat)
  function mulaiSinkron(callback, detik) {
    if (timerSinkron) clearInterval(timerSinkron);
    timerSinkron = setInterval(function () {
      if (document.hidden || !token()) return;
      var h = hariIni(), k = geser(h, -1);
      api("GET", "/api/absen?dari=" + k + "&sampai=" + h).then(function (d) {
        ST.dimuat[k] = false; ST.dimuat[h] = false;
        gabungAtt(d.att || {}, k, h, d.sesi);
        if (callback) callback();
      }).catch(function () {});
    }, (detik || 15) * 1000);
  }

  /* Rekam hari: entri nyata, atau "Alpa otomatis" jika sesi hari itu sudah selesai */
  function adaSesi(tgl) { return !!sesiSet[tgl] && !hariLibur(tgl); }
  function sesiSelesai(tgl) {
    var h = hariIni();
    if (tgl < h) return true;
    if (tgl > h) return false;
    return menitDari(jamSekarang()) > menitDari(pengaturan().jamBerakhir);
  }
  function entriHari(idSiswa, tgl) {
    var e = (ST.att[idSiswa] || {})[tgl];
    if (e && e.s) return e;
    if (adaSesi(tgl) && sesiSelesai(tgl)) return { s: "A", otomatis: true, n: "Tidak tercatat hadir (Alpa otomatis)" };
    return null;
  }
  function tanggalSesi(awal, akhir) {
    return Object.keys(sesiSet).filter(function (t) { return (!awal || t >= awal) && (!akhir || t <= akhir) && !hariLibur(t); }).sort();
  }

  function siswaByNisnManual(n) { return siswaByNisn(n, true); }

  function statistikHari(tanggal, program) {
    var tgl = tanggal || hariIni();
    muatRentang(tgl, tgl);
    var hasil = { total: 0, H: 0, I: 0, S: 0, A: 0, belum: 0, tepat: 0, terlambat: 0, sangat_terlambat: 0, alpaOtomatis: 0 };
    daftarSiswa().forEach(function (s) {
      if (program && s.program !== program) return;
      hasil.total++;
      var e = entriHari(s.id, tgl);
      if (e && ["H", "I", "S", "A"].indexOf(e.s) > -1) {
        hasil[e.s]++;
        if (e.otomatis) hasil.alpaOtomatis++;
        if (e.s === "H") {
          if (e.status === "sangat_terlambat") hasil.sangat_terlambat++;
          else if (e.status === "terlambat") hasil.terlambat++;
          else hasil.tepat++;
        }
      } else {
        hasil.belum++;
      }
    });
    return hasil;
  }

  // Statistik per siswa untuk satu bulan ("YYYY-MM") atau rentang. Hari sesi tanpa catatan dihitung Alpa.
  function statistikSiswa(idSiswa, bulan, akhirBulan) {
    var c = { H: 0, I: 0, S: 0, A: 0, n: 0, tepat: 0, terlambat: 0, sangat_terlambat: 0, alpaOtomatis: 0 };
    var awal = null, akhir = null;
    if (bulan) {
      if (bulan.length === 7) { pastikanBulan(bulan); awal = bulan + "-01"; akhir = bulan + "-31"; }
      else { awal = bulan; akhir = akhirBulan || hariIni(); muatRentang(awal, akhir); }
    }
    var tanggalHitung = {};
    tanggalSesi(awal, akhir).forEach(function (t) { tanggalHitung[t] = true; });
    Object.keys(ST.att[idSiswa] || {}).forEach(function (t) {
      if ((!awal || t >= awal) && (!akhir || t <= akhir) && !hariLibur(t)) tanggalHitung[t] = true;
    });
    Object.keys(tanggalHitung).sort().forEach(function (tgl) {
      var e = entriHari(idSiswa, tgl);
      if (e && c[e.s] !== undefined) {
        c[e.s]++; c.n++;
        if (e.otomatis) c.alpaOtomatis++;
        if (e.s === "H") {
          if (e.status === "sangat_terlambat") c.sangat_terlambat++;
          else if (e.status === "terlambat") c.terlambat++;
          else c.tepat++;
        }
      }
    });
    c.persen = c.n ? Math.round((c.H / c.n) * 100) : 0;
    return c;
  }

  function statusMasuk(waktu) {
    var p = pengaturan();
    var m = menitDari(waktu || jamSekarang());
    var mulai = menitDari(p.jamMulai || "05:30");
    var tol = mulai + (parseInt(p.toleransi, 10) || 5);
    var batasMaks = mulai + (parseInt(p.batasMaksimal, 10) || 15);
    if (m <= tol) return "tepat";
    if (m <= batasMaks) return "terlambat";
    return "sangat_terlambat";
  }

  function labelStatus(s, subStatus) {
    if (s === "H") {
      if (subStatus === "sangat_terlambat") return { teks: "Sangat Terlambat", warna: "#b71c1c", bg: "#fde8e8", badge: "danger" };
      if (subStatus === "terlambat") return { teks: "Terlambat", warna: "#b45309", bg: "#fef3c7", badge: "warning" };
      return { teks: "Tepat Waktu", warna: "#15803d", bg: "#dcfce7", badge: "success" };
    }
    if (s === "I") return { teks: "Izin", warna: "#1d4ed8", bg: "#dbeafe", badge: "info" };
    if (s === "S") return { teks: "Sakit", warna: "#c2410c", bg: "#ffedd5", badge: "warning" };
    if (s === "A") return { teks: "Alpa", warna: "#b91c1c", bg: "#fee2e2", badge: "danger" };
    return { teks: "Belum Presensi", warna: "#6b7280", bg: "#f3f4f6", badge: "secondary" };
  }

  /* ---------- KARAKTER, CATATAN, LAPORAN ---------- */
  function simpanKarakter(idSiswa, bulan, nilai, cat) {
    return api("POST", "/api/karakter", { id: idSiswa, bulan: bulan, nilai: nilai, cat: cat }).then(function (d) {
      ST.char[idSiswa + "|" + bulan] = { nilai: nilai, cat: cat };
      return d;
    });
  }
  function ambilCatatan(rombel) { return baca("catatan:" + rombel, ""); }
  function simpanCatatan(rombel, teks) { return tulis("catatan:" + rombel, String(teks || "")); }
  function ambilLaporan(rombel) { return baca("rep:" + rombel, {}) || {}; }
  function simpanLaporan(rombel, data) { return tulis("rep:" + rombel, data); }

  /* ---------- NOTIFIKASI KOORDINATOR -> WALI KELAS ---------- */
  function kirimNotifikasiWali(data) {
    var list = baca(KUNCI.NOTIF_WALI, []) || [];
    if (!Array.isArray(list)) list = [];
    var bulan = hariIni().slice(0, 7);
    var dupe = list.find(function (n) { return n.idSiswa === data.idSiswa && String(n.tanggal).slice(0, 7) === bulan && n.jenis === (data.jenis || "terlambat"); });
    if (dupe) {
      dupe.pesan = data.pesan || dupe.pesan; dupe.tanggal = hariIni(); dupe.waktu = jamSekarang();
      tulis(KUNCI.NOTIF_WALI, list.slice(0, 200));
      dupe.diperbarui = true;
      return dupe;
    }
    var item = {
      id: Date.now(), tanggal: hariIni(), waktu: jamSekarang(), jenis: data.jenis || "terlambat",
      idSiswa: data.idSiswa || null, namaSiswa: data.namaSiswa || "", rombel: data.rombel || "",
      wali: data.wali || "", pesan: data.pesan || "", oleh: data.oleh || "Koordinator Program"
    };
    list.unshift(item);
    tulis(KUNCI.NOTIF_WALI, list.slice(0, 200));
    return item;
  }
  function ambilNotifikasiWali(rombel) {
    var list = baca(KUNCI.NOTIF_WALI, []) || [];
    if (!Array.isArray(list)) return [];
    if (!rombel) return list;
    return list.filter(function (n) { return n.rombel === rombel; });
  }

  /* ---------- Inisialisasi ---------- */
  muat();

  return {
    KUNCI: KUNCI,
    SISWA: SISWA,
    KELAS: KELAS,
    PENGATURAN_AWAL: PENGATURAN_AWAL,
    get akunBaruTerakhir() { return akunBaruTerakhir; },
    baca: baca, tulis: tulis, esc: esc, pad: pad,
    hariIni: hariIni, jamSekarang: jamSekarang, tanggalIndo: tanggalIndo, geser: geser,
    daftarSiswa: daftarSiswa, simpanSiswa: simpanSiswa, tambahSiswa: tambahSiswa, hapusSiswa: hapusSiswa, resetSiswa: resetSiswa, resetSemuaSiswa: resetSemuaSiswa,
    siswaKelas: siswaKelas, siswaById: siswaById, siswaByNisn: siswaByNisn, cariSiswa: cariSiswa,
    nisnValid: nisnValid, nisnTampil: nisnTampil, nisnSudahDipakai: nisnSudahDipakai,
    rombelList: rombelList, infoKelas: infoKelas, kelasDariNama: kelasDariNama,
    simpanKelas: simpanKelas, tambahKelas: simpanKelas, hapusKelas: hapusKelas, resetSemuaKelas: resetSemuaKelas, muatKelas: muatKelas,
    daftarAkun: daftarAkun, simpanAkun: simpanAkun, kelolaTentor: kelolaTentor, halamanPeran: halamanPeran,
    akunSesi: akunSesi, ambilPenggunaAktif: akunSesi, wajibPeran: wajibPeran, keluar: keluar, perbaruiProfil: perbaruiProfil,
    absensi: absensi, catatHadir: catatHadir, verifikasi: verifikasi, koreksi: koreksi,
    muatRentang: muatRentang, pastikanBulan: pastikanBulan, mulaiSinkron: mulaiSinkron, muat: muat,
    entriHari: entriHari, adaSesi: adaSesi, sesiSelesai: sesiSelesai, tanggalSesi: tanggalSesi, hariLibur: hariLibur,
    statistikHari: statistikHari, statistikSiswa: statistikSiswa, statusMasuk: statusMasuk, labelStatus: labelStatus,
    pengaturan: pengaturan, simpanPengaturan: simpanPengaturan, jamOperasional: jamOperasional,
    simpanKarakter: simpanKarakter, ambilCatatan: ambilCatatan, simpanCatatan: simpanCatatan, ambilLaporan: ambilLaporan, simpanLaporan: simpanLaporan,
    kirimNotifikasiWali: kirimNotifikasiWali, ambilNotifikasiWali: ambilNotifikasiWali,
    api: api, tunggu: function () { return antrian; }
  };
})();

/* ============================================================================
   UNIVERSAL MOBILE DRAWER & SIDEBAR TOGGLE
   ============================================================================ */
(function() {
  function initMobileDrawer() {
    var sb = document.getElementById('sidebar') || document.querySelector('.app-sidebar');
    if (!sb) return;

    var bd = document.getElementById('sidebarBackdrop');
    if (!bd) {
      bd = document.createElement('div');
      bd.id = 'sidebarBackdrop';
      bd.className = 'sidebar-backdrop';
      document.body.appendChild(bd);
    }

    var brand = sb.querySelector('.sidebar-brand');
    if (brand && !sb.querySelector('.sidebar-close-btn')) {
      var closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'sidebar-close-btn';
      closeBtn.setAttribute('aria-label', 'Tutup Menu');
      closeBtn.innerHTML = '✕';
      closeBtn.onclick = function(e) {
        e.preventDefault();
        e.stopPropagation();
        sb.classList.remove('sidebar-open');
        bd.classList.remove('active');
        document.body.style.overflow = '';
      };
      brand.appendChild(closeBtn);
    }

    bd.onclick = function() {
      sb.classList.remove('sidebar-open');
      bd.classList.remove('active');
      document.body.style.overflow = '';
    };

    var syncDrawer = function() {
      var isOpen = sb.classList.contains('sidebar-open');
      if (isOpen) {
        bd.classList.add('active');
        if (window.innerWidth <= 900) {
          document.body.style.overflow = 'hidden';
        }
      } else {
        bd.classList.remove('active');
        document.body.style.overflow = '';
      }
    };

    if (window.MutationObserver) {
      var observer = new MutationObserver(syncDrawer);
      observer.observe(sb, { attributes: true, attributeFilter: ['class'] });
    }

    var navItems = sb.querySelectorAll('.nav-item');
    for (var i = 0; i < navItems.length; i++) {
      navItems[i].addEventListener('click', function() {
        if (window.innerWidth <= 900) {
          sb.classList.remove('sidebar-open');
          bd.classList.remove('active');
          document.body.style.overflow = '';
        }
      });
    }
  }

  window.toggleSidebar = function() {
    var sb = document.getElementById('sidebar') || document.querySelector('.app-sidebar');
    if (!sb) return;
    var bd = document.getElementById('sidebarBackdrop');
    var willOpen = !sb.classList.contains('sidebar-open');
    sb.classList.toggle('sidebar-open');
    if (bd) {
      bd.classList.toggle('active', willOpen);
    }
    if (window.innerWidth <= 900) {
      document.body.style.overflow = willOpen ? 'hidden' : '';
    }
  };

  function sinkronTabelMobile() {
    if (!document.querySelectorAll) return;
    var tables = document.querySelectorAll('table');
    for (var t = 0; t < tables.length; t++) {
      var tbl = tables[t];
      var ths = tbl.querySelectorAll('thead th');
      if (!ths.length) ths = tbl.querySelectorAll('tr:first-child th');
      var labels = [];
      for (var h = 0; h < ths.length; h++) {
        var txt = (ths[h].innerText || ths[h].textContent || '').replace(/\s+/g, ' ').trim();
        // Persingkat label panjang seperti "Nama Lengkap Siswa (Klik untuk Edit)"
        txt = txt.replace(/\s*\(Klik[^)]*\)/gi, '').trim();
        labels.push(txt);
      }
      var rows = tbl.querySelectorAll('tbody tr');
      for (var r = 0; r < rows.length; r++) {
        var tds = rows[r].children;
        for (var c = 0; c < tds.length; c++) {
          var td = tds[c];
          if (!td || td.tagName !== 'TD') continue;
          if (td.hasAttribute('colspan')) {
            td.setAttribute('data-colspan', 'true');
            continue;
          }
          var lbl = labels[c] || '';
          if (lbl && td.getAttribute('data-label') !== lbl) {
            td.setAttribute('data-label', lbl);
          }
          var isAksi = lbl.toLowerCase().indexOf('aksi') > -1 ||
                       td.classList.contains('aksi-kolom') ||
                       !!td.querySelector('button, .btn, .btn-table-action, .aksi-grup');
          if (isAksi && !td.hasAttribute('data-field')) {
            td.setAttribute('data-aksi', 'true');
          }
        }
      }
    }
  }

  var _rafTabel = null;
  function jadwalkanSinkronTabel() {
    if (_rafTabel) return;
    _rafTabel = (window.requestAnimationFrame || setTimeout)(function() {
      _rafTabel = null;
      sinkronTabelMobile();
    }, 30);
  }

  function initUniversalMobile() {
    initMobileDrawer();
    sinkronTabelMobile();
    if (window.MutationObserver && document.body) {
      var tblObserver = new MutationObserver(jadwalkanSinkronTabel);
      tblObserver.observe(document.body, { childList: true, subtree: true });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initUniversalMobile);
  } else {
    initUniversalMobile();
  }
})();

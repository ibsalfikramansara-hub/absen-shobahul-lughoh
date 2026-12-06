// ============================================================================
// pengaturan.js — Pengaturan sistem (disimpan di server, berlaku untuk semua perangkat)
// ============================================================================
SBL.wajibPeran('Admin');

function isiForm(data) {
    document.getElementById('jamMulai').value = data.jamMulai || '05:30';
    document.getElementById('jamBerakhir').value = data.jamBerakhir || '08:00';
    document.getElementById('toleransi').value = data.toleransi !== undefined ? data.toleransi : 5;
    document.getElementById('batasMaksimal').value = data.batasMaksimal !== undefined ? data.batasMaksimal : 15;
    document.getElementById('pesanNotif').value = data.pesanNotif || 'Siswa telah tercatat hadir pada kegiatan shobahul lughoh';
    if (document.getElementById('batasiJamLogin')) {
        document.getElementById('batasiJamLogin').value = data.batasiJamLogin || 'tentor';
    }
    if (document.getElementById('hariLibur')) {
        document.getElementById('hariLibur').value = (data.hariLibur || []).join('\n');
    }
}

function bacaHariLibur() {
    const teks = document.getElementById('hariLibur').value;
    const daftar = teks.split(/[\s,;]+/).map(function (t) { return t.trim(); }).filter(Boolean);
    const tidakValid = daftar.filter(function (t) { return !/^\d{4}-\d{2}-\d{2}$/.test(t) || isNaN(new Date(t + 'T00:00:00Z').getTime()); });
    if (tidakValid.length) return { error: 'Format tanggal libur tidak valid: ' + tidakValid.join(', ') + '\nGunakan format TTTT-BB-HH, contoh 2026-12-25.' };
    return { daftar: Array.from(new Set(daftar)).sort() };
}

function simpanPengaturan(e) {
    e.preventDefault();

    const mulai = document.getElementById('jamMulai').value;
    const akhir = document.getElementById('jamBerakhir').value;
    const tol = parseInt(document.getElementById('toleransi').value, 10);
    const maks = parseInt(document.getElementById('batasMaksimal').value, 10);
    if (!mulai || !akhir || mulai >= akhir) {
        alert('Jam mulai harus lebih awal daripada jam berakhir!');
        return;
    }
    if (isNaN(tol) || isNaN(maks) || tol < 0 || maks < 0) {
        alert('Toleransi dan batas maksimal harus berupa angka menit (0 atau lebih).');
        return;
    }
    if (tol >= maks) {
        alert('Batas maksimal "sangat terlambat" harus LEBIH BESAR daripada toleransi terlambat!');
        return;
    }
    const libur = bacaHariLibur();
    if (libur.error) { alert(libur.error); return; }

    SBL.simpanPengaturan({
        jamMulai: mulai,
        jamBerakhir: akhir,
        toleransi: tol,
        batasMaksimal: maks,
        pesanNotif: document.getElementById('pesanNotif').value.trim(),
        batasiJamLogin: document.getElementById('batasiJamLogin').value,
        hariLibur: libur.daftar
    });

    alert('✅ Pengaturan sistem disimpan. Jam operasional, aturan login, hari libur, dan perhitungan keterlambatan langsung aktif untuk semua pengguna.');
}

function resetKeAwal() {
    if (!confirm('Kembalikan semua pengaturan ke nilai awal? Perubahan yang ada akan hilang.')) return;
    SBL.simpanPengaturan(SBL.PENGATURAN_AWAL);
    isiForm(SBL.pengaturan());
    alert('✅ Telah dikembalikan ke pengaturan awal!');
}

isiForm(SBL.pengaturan());
document.getElementById('formPengaturan').addEventListener('submit', simpanPengaturan);
document.getElementById('btnKembaliAwal').addEventListener('click', resetKeAwal);

// Cadangan data (seluruh presensi, siswa, pengaturan; tanpa kata sandi)
document.getElementById('btnCadangan').addEventListener('click', function () {
    const btn = this;
    btn.disabled = true;
    SBL.api('GET', '/api/ekspor').then(function (data) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
        a.download = 'cadangan-presensi-' + SBL.hariIni() + '.json';
        a.click();
    }).catch(function (e) { alert('❌ Gagal membuat cadangan: ' + e.message); })
      .then(function () { btn.disabled = false; });
});

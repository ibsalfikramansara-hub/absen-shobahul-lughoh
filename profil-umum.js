// ============================================================================
// profil-umum.js — Profil & ganti kata sandi untuk Tentor, Koordinator, Wali Kelas
// (diproses di server; kata sandi lama wajib diisi untuk mengganti kata sandi)
// ============================================================================
(function () {
    const sesi = SBL.akunSesi() || {};
    const el = function (id) { return document.getElementById(id); };
    if (el('infoPengguna')) el('infoPengguna').textContent = sesi.nama || '';
    el('profNama').value = sesi.nama || '';
    el('profUser').value = sesi.username || '';
    el('profPeran').value = sesi.peran || '';
    el('profMasuk').value = sessionStorage.getItem('sesiWaktuMasuk') || new Date().toLocaleString('id-ID');

    const form = document.querySelector('form[id^="formProfil"]');
    form.addEventListener('submit', function (e) {
        e.preventDefault();
        const nama = el('profNama').value.trim();
        const passLama = el('profPassLama').value;
        const passBaru = el('profPassBaru').value;
        const passUlang = el('profPassUlang').value;
        if (!nama) { alert('Nama lengkap tidak boleh kosong!'); return; }
        if (passLama || passBaru || passUlang) {
            if (!passLama) { alert('Masukkan kata sandi lama untuk konfirmasi.'); return; }
            if (passBaru.length < 6) { alert('Kata sandi baru minimal 6 karakter!'); return; }
            if (passBaru !== passUlang) { alert('Konfirmasi kata sandi baru tidak cocok!'); return; }
        }
        SBL.perbaruiProfil({ nama: nama, passLama: passLama, passBaru: passBaru }).then(function () {
            if (el('infoPengguna')) el('infoPengguna').textContent = nama;
            ['profPassLama', 'profPassBaru', 'profPassUlang'].forEach(function (id) { el(id).value = ''; });
            alert('✅ Profil' + (passBaru ? ' & kata sandi' : '') + ' berhasil diperbarui!');
        }).catch(function (err) { alert('❌ ' + err.message); });
    });
})();

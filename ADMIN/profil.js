// ============================================================================
// profil.js — Pengelolaan Profil Admin & Ubah Kata Sandi (diproses di server)
// ============================================================================
SBL.wajibPeran('Admin');

const sesi = SBL.akunSesi() || {};
const inputNama = document.getElementById('namaLengkap');
const inputUsername = document.getElementById('username');
const inputPeran = document.getElementById('peran');
const inputTerakhir = document.getElementById('terakhirMasuk');
const formProfil = document.getElementById('formProfil');

if (inputNama) inputNama.value = sesi.nama || '';
if (inputUsername) inputUsername.value = sesi.username || '';
if (inputPeran) inputPeran.value = sesi.peran || 'Admin/TU';
if (inputTerakhir) inputTerakhir.value = sessionStorage.getItem('sesiWaktuMasuk') || new Date().toLocaleString('id-ID');

document.querySelectorAll('.btn-lihat').forEach(function (btn) {
    btn.addEventListener('click', function () {
        const targetInput = document.getElementById(this.getAttribute('data-target'));
        if (targetInput) {
            const isPassword = targetInput.type === 'password';
            targetInput.type = isPassword ? 'text' : 'password';
            this.textContent = isPassword ? '🙈' : '👁️';
        }
    });
});

if (formProfil) {
    formProfil.addEventListener('submit', function (e) {
        e.preventDefault();
        const nama = inputNama.value.trim();
        const username = inputUsername.value.trim().toLowerCase();
        const passLama = document.getElementById('sandiLama').value;
        const passBaru = document.getElementById('sandiBaru').value;
        const sandiUlang = document.getElementById('sandiUlang').value;

        if (!nama || !username) { alert('Nama dan Username tidak boleh kosong!'); return; }
        if (passBaru || passLama || sandiUlang) {
            if (!passLama) { alert('Silakan masukkan kata sandi lama Anda untuk konfirmasi perubahan kata sandi.'); return; }
            if (passBaru.length < 6) { alert('Kata sandi baru minimal 6 karakter!'); return; }
            if (passBaru !== sandiUlang) { alert('Konfirmasi kata sandi baru tidak cocok!'); return; }
        }

        SBL.perbaruiProfil({ nama: nama, username: username, passLama: passLama, passBaru: passBaru })
            .then(function () {
                alert('✅ Profil berhasil diperbarui!');
                ['sandiLama', 'sandiBaru', 'sandiUlang'].forEach(function (id) { document.getElementById(id).value = ''; });
                const tn = document.getElementById('topbarUserName');
                if (tn) tn.textContent = nama;
            })
            .catch(function (err) { alert('❌ ' + err.message); });
    });
}

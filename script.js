// ============================================================================
// script.js — Proses login (autentikasi dilakukan di SERVER lewat /api/login)
// ============================================================================

// ===== Tampil / Sembunyikan Kata Sandi =====
function pasangToggle(tombolId, inputId) {
    const tombol = document.getElementById(tombolId);
    const input = document.getElementById(inputId);
    if (!tombol || !input) return;
    tombol.textContent = '👁';
    tombol.title = 'Tampilkan kata sandi';
    tombol.addEventListener('click', () => {
        const tersembunyi = input.type === 'password';
        input.type = tersembunyi ? 'text' : 'password';
        tombol.textContent = tersembunyi ? '🙈' : '👁';
        tombol.title = tersembunyi ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi';
    });
}
pasangToggle('togglePassword', 'password');

const formLogin = document.getElementById('loginForm');
const formGanti = document.getElementById('gantiForm');
const pesanError = document.getElementById('errorMsg');
const pesanGanti = document.getElementById('gantiMsg');
const rememberMeCheckbox = document.getElementById('rememberMe');
const usernameField = document.getElementById('username');
const tombolMasuk = formLogin.querySelector('.login-btn');

// Muat username tersimpan jika fitur "Ingat Saya" aktif sebelumnya (hanya username, bukan sandi)
if (rememberMeCheckbox && usernameField) {
    try {
        const saved = localStorage.getItem('sbl_remember_user');
        if (saved) { usernameField.value = saved; rememberMeCheckbox.checked = true; }
    } catch (e) { /* abaikan */ }
}

function tampilkanPesan(el, teks, warna) {
    el.textContent = teks;
    el.style.color = warna;
}

let hasilLogin = null;   // { token, user, wajibGanti }
let sandiSaatIni = '';

formLogin.addEventListener('submit', async function (e) {
    e.preventDefault();
    const username = usernameField.value.trim().toLowerCase();
    const password = document.getElementById('password').value;
    pesanError.textContent = '';
    tombolMasuk.disabled = true;

    try {
        const r = await fetch('/api/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: username, password: password })
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) {
            const warna = (r.status === 403 || r.status === 429) ? '#f59e0b' : '#d32f2f';
            const ikon = r.status === 403 ? '🔒 ' : (r.status === 503 ? '🛠️ ' : '❌ ');
            tampilkanPesan(pesanError, ikon + (d.error || 'Login gagal. Coba lagi.'), warna);
            if (r.status === 401) efekGetar();
            return;
        }
        hasilLogin = d;
        sandiSaatIni = password;
        sessionStorage.setItem('sbl_token', d.token);
        sessionStorage.setItem('sesiWaktuMasuk', new Date().toLocaleString('id-ID'));

        try {
            if (rememberMeCheckbox && rememberMeCheckbox.checked) localStorage.setItem('sbl_remember_user', d.user.username);
            else localStorage.removeItem('sbl_remember_user');
        } catch (e2) { /* abaikan */ }

        if (d.wajibGanti) {
            formLogin.style.display = 'none';
            formGanti.style.display = 'block';
            document.getElementById('sandiBaru').focus();
            return;
        }
        selesaiLogin();
    } catch (err) {
        tampilkanPesan(pesanError, '⚠️ Tidak dapat terhubung ke server. Periksa koneksi internet.', '#d32f2f');
    } finally {
        tombolMasuk.disabled = false;
    }
});

if (formGanti) {
    pasangToggle('toggleSandiBaru', 'sandiBaru');
    formGanti.addEventListener('submit', async function (e) {
        e.preventDefault();
        const baru = document.getElementById('sandiBaru').value;
        const ulang = document.getElementById('sandiUlang').value;
        pesanGanti.textContent = '';
        if (baru.length < 6) { tampilkanPesan(pesanGanti, '❌ Kata sandi baru minimal 6 karakter.', '#d32f2f'); return; }
        if (baru !== ulang) { tampilkanPesan(pesanGanti, '❌ Konfirmasi kata sandi tidak cocok.', '#d32f2f'); return; }
        try {
            const r = await fetch('/api/ganti-sandi', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + hasilLogin.token },
                body: JSON.stringify({ passLama: sandiSaatIni, passBaru: baru })
            });
            const d = await r.json().catch(() => ({}));
            if (!r.ok) { tampilkanPesan(pesanGanti, '❌ ' + (d.error || 'Gagal mengganti kata sandi.'), '#d32f2f'); return; }
            sandiSaatIni = '';
            selesaiLogin();
        } catch (err) {
            tampilkanPesan(pesanGanti, '⚠️ Tidak dapat terhubung ke server.', '#d32f2f');
        }
    });
}

function selesaiLogin() {
    const u = hasilLogin.user;
    if (formGanti) formGanti.style.display = 'none';
    tampilkanPopupLoading(u, u.halaman);
}

// ===== Popup Modal Animasi Loading Sukses =====
function tampilkanPopupLoading(pengguna, tujuanHalaman) {
    const modal = document.getElementById('loginLoadingModal');
    const namaEl = document.getElementById('modalUserNama');
    const roleEl = document.getElementById('modalUserRole');
    if (namaEl) namaEl.textContent = pengguna.nama;
    if (roleEl) roleEl.textContent = pengguna.peran + (pengguna.rombel ? ' · ' + pengguna.rombel : '');
    if (modal) modal.classList.add('active');
    setTimeout(() => { window.location.href = tujuanHalaman; }, 1200);
}

// ===== Efek Getar Jika Gagal =====
function efekGetar() {
    const kartu = document.querySelector('.login-card');
    if (!kartu) return;
    kartu.style.animation = 'goyang 0.4s ease';
    setTimeout(() => kartu.style.animation = '', 400);
}

const gayaAnimasi = document.createElement('style');
gayaAnimasi.textContent = `
@keyframes goyang {
    0%, 100% { transform: translateX(0); }
    20% { transform: translateX(-6px); }
    40% { transform: translateX(6px); }
    60% { transform: translateX(-6px); }
    80% { transform: translateX(6px); }
}
`;
document.head.appendChild(gayaAnimasi);

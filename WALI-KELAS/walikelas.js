// ============================================================================
// walikelas.js — Helper & Logika Halaman Wali Kelas (MAN 1 Jepara)
// ============================================================================
SBL.wajibPeran(['Wali', 'Admin', 'Koordinator']);

const HARI = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const BULAN = [
    "Januari", "Februari", "Maret", "April", "Mei", "Juni",
    "Juli", "Agustus", "September", "Oktober", "November", "Desember"
];
const ST = { H: "Hadir", I: "Izin", S: "Sakit", A: "Alpa" };
const SC = { H: 100, I: 75, S: 75, A: 0 };

function $(selector) {
    return document.querySelector(selector);
}

// Profil kelas aktif. Wali Kelas SELALU terkunci ke rombel miliknya (parameter URL diabaikan).
// Admin & Koordinator boleh memilih kelas lewat ?kelas=...
function profile() {
    const sesi = SBL.akunSesi() || {};
    const isWali = String(sesi.peran || '').toLowerCase().includes('wali');
    const urlKelas = new URLSearchParams(window.location.search).get('kelas');
    let rombelAktif;
    if (isWali) {
        rombelAktif = sesi.rombel;
    } else if (urlKelas && SBL.infoKelas(urlKelas)) {
        rombelAktif = urlKelas;
        sessionStorage.setItem('waliKelasAktif', rombelAktif);
    } else {
        rombelAktif = sessionStorage.getItem('waliKelasAktif') || SBL.rombelList()[0] || '';
    }
    const info = SBL.infoKelas(rombelAktif) || {};
    return {
        nama: isWali ? (info.wali || sesi.nama || 'Wali Kelas') : (info.wali || 'Wali Kelas'),
        username: sesi.username || '',
        peran: sesi.peran || '',
        isWali: isWali,
        rombel: rombelAktif
    };
}

function classStudents() {
    return SBL.siswaKelas(profile().rombel);
}

function today() {
    return SBL.hariIni();
}

function pad(n) {
    return SBL.pad(n);
}

function monthName(yyyy_mm) {
    if (!yyyy_mm) return '';
    const parts = yyyy_mm.split('-');
    return (BULAN[parseInt(parts[1], 10) - 1] || '') + ' ' + parts[0];
}

function predikat(val) {
    if (val === null || val === undefined || val === '' || isNaN(val)) return '-';
    const n = Number(val);
    if (n >= 90) return 'A (Sangat Baik)';
    if (n >= 80) return 'B (Baik)';
    if (n >= 70) return 'C (Cukup)';
    return 'D (Kurang)';
}

function ld(key, def) {
    return SBL.baca(key, def);
}

function att() {
    return SBL.absensi();
}

function esc(str) {
    return SBL.esc(str);
}

function toast(msg) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => {
        el.style.opacity = '0';
        setTimeout(() => el.remove(), 300);
    }, 2500);
}

// Statistik kehadiran bulanan. Hari sesi tanpa catatan dihitung Alpa (otomatis).
function stat(idSiswa, bulan) {
    const c = SBL.statistikSiswa(idSiswa, bulan);
    return { H: c.H, I: c.I, S: c.S, A: c.A, n: c.n, pct: c.persen, tepat: c.tepat, terlambat: c.terlambat, sangat_terlambat: c.sangat_terlambat, alpaOtomatis: c.alpaOtomatis };
}

function charGrade(idSiswa, bulan) {
    const c = ld("sbl_char", {})[idSiswa + "|" + bulan] || {};
    return {
        nilai: c.nilai !== undefined && c.nilai !== "" ? c.nilai : null,
        cat: c.cat || ""
    };
}

function toggleSidebar() {
    const sb = document.getElementById('sidebar');
    if (sb) sb.classList.toggle('sidebar-open');
}

function layout(activeMenu) {
    const prof = profile();
    const info = SBL.infoKelas(prof.rombel) || {};
    const cetakHref = info.cetak || 'dasbor.html';

    const header = document.getElementById('app-header');
    if (!header) return;

    header.innerHTML = `
        <!-- SIDEBAR -->
        <aside class="app-sidebar" id="sidebar">
            <div class="sidebar-brand">
                <img src="../logomansara.png" alt="Logo MAN 1 Jepara" class="brand-logo">
                <div class="brand-text">
                    <h2>MAN 1 Jepara</h2>
                    <p>IBS Al Fikra</p>
                </div>
            </div>

            <nav class="sidebar-nav">
                <a href="dasbor.html" class="nav-item ${activeMenu === 'dasbor' ? 'active' : ''}">
                    <span class="nav-icon">🏠</span>
                    <span class="nav-label">Portal Wali Kelas</span>
                </a>
                <a href="${esc(cetakHref)}" class="nav-item ${activeMenu === 'kelas' ? 'active' : ''}">
                    <span class="nav-icon">🏫</span>
                    <span class="nav-label">Dasbor ${esc(info.label || prof.rombel)}</span>
                </a>
                <a href="detail-siswa.html" class="nav-item ${activeMenu === 'detail-siswa' ? 'active' : ''}">
                    <span class="nav-icon">👤</span>
                    <span class="nav-label">Detail Siswa</span>
                </a>
                <a href="unduh-laporan.html" class="nav-item ${activeMenu === 'unduh-laporan' ? 'active' : ''}">
                    <span class="nav-icon">📥</span>
                    <span class="nav-label">Unduh Laporan</span>
                </a>
                <a href="profil.html" class="nav-item ${activeMenu === 'profil' ? 'active' : ''}">
                    <span class="nav-icon">⚙️</span>
                    <span class="nav-label">Profil & Kata Sandi</span>
                </a>

                <a href="javascript:void(0)" class="nav-item nav-logout" onclick="keluarSistem()">
                    <span class="nav-icon">🚪</span>
                    <span class="nav-label">Keluar</span>
                </a>
            </nav>

            <div class="sidebar-watermark">
                <img src="masjid-siluet.svg" alt="Watermark Masjid">
            </div>
        </aside>

        <!-- TOPBAR -->
        <div class="walikelas-topbar-wrap noprint">
            <header class="app-topbar">
                <button class="topbar-menu-toggle" onclick="toggleSidebar()" title="Toggle Sidebar">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M3 12h18M3 6h18M3 18h18"/></svg>
                </button>
                <div style="font-weight:700; font-size:15px; color:#0b4a33;">
                    Portal Wali Kelas — ${esc(info.label || prof.rombel)}
                </div>
                <div class="topbar-right">
                    <div class="topbar-user">
                        <div class="user-avatar">
                            <span class="avatar-peci">👳</span>
                        </div>
                        <div class="user-info">
                            <span class="user-name">${esc(prof.nama)}</span>
                            <span class="user-role">Wali Kelas ${esc(info.label || prof.rombel)}</span>
                        </div>
                        <span class="user-chevron">▾</span>
                    </div>
                </div>
            </header>
        </div>
    `;
}

function keluarSistem() {
    if (confirm('Yakin ingin keluar dari sistem?')) SBL.keluar();
}

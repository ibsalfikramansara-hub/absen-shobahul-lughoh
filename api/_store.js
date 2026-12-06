// ============================================================================
// api/_store.js — Lapisan penyimpanan (hash key-value)
//  - Produksi (Vercel): Upstash Redis lewat REST (env KV_REST_API_URL/TOKEN
//    atau UPSTASH_REDIS_REST_URL/TOKEN — otomatis terisi dari Vercel Marketplace)
//  - Lokal / pengembangan: berkas JSON di folder .data/
// Semua nilai disimpan sebagai string JSON di dalam hash.
// ============================================================================
const fs = require('fs');
const path = require('path');

const REST_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
const REST_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
const IS_VERCEL = !!process.env.VERCEL;

function parse(v) {
    if (v === null || v === undefined) return null;
    try { return JSON.parse(v); } catch (e) { return null; }
}

// ---------- Upstash REST ----------
async function rest(commands) {
    const res = await fetch(REST_URL + '/pipeline', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + REST_TOKEN, 'Content-Type': 'application/json' },
        body: JSON.stringify(commands)
    });
    if (!res.ok) throw new Error('Database error HTTP ' + res.status);
    const out = await res.json();
    return out.map(function (r) {
        if (r.error) throw new Error('Database error: ' + r.error);
        return r.result;
    });
}

function arrToObj(arr) {
    const o = {};
    if (Array.isArray(arr)) for (let i = 0; i + 1 < arr.length; i += 2) o[arr[i]] = parse(arr[i + 1]);
    return o;
}

const redisStore = {
    kind: 'upstash',
    async hget(key, field) { return parse((await rest([['HGET', key, field]]))[0]); },
    async hset(key, field, val) { await rest([['HSET', key, field, JSON.stringify(val)]]); },
    async hsetMany(key, obj) {
        const args = ['HSET', key];
        Object.keys(obj).forEach(function (f) { args.push(f, JSON.stringify(obj[f])); });
        if (args.length > 2) await rest([args]);
    },
    async hdel(key, field) { await rest([['HDEL', key, field]]); },
    async hgetall(key) { return arrToObj((await rest([['HGETALL', key]]))[0]); },
    async hgetallMany(keys) {
        if (!keys.length) return [];
        const out = await rest(keys.map(function (k) { return ['HGETALL', k]; }));
        return out.map(arrToObj);
    },
    async del(key) { await rest([['DEL', key]]); }
};

// ---------- Berkas lokal ----------
const DATA_DIR = process.env.SBL_DATA_DIR || path.join(__dirname, '..', '.data');
const DATA_FILE = path.join(DATA_DIR, 'store.json');
let mem = null;

function load() {
    if (mem) return mem;
    try { mem = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch (e) { mem = {}; }
    return mem;
}
function flush() {
    try {
        fs.mkdirSync(DATA_DIR, { recursive: true });
        fs.writeFileSync(DATA_FILE, JSON.stringify(mem));
    } catch (e) { /* abaikan */ }
}

const fileStore = {
    kind: 'file',
    async hget(key, field) { const h = load()[key]; return h && field in h ? parse(h[field]) : null; },
    async hset(key, field, val) { const m = load(); (m[key] = m[key] || {})[field] = JSON.stringify(val); flush(); },
    async hsetMany(key, obj) {
        const m = load(); const h = (m[key] = m[key] || {});
        Object.keys(obj).forEach(function (f) { h[f] = JSON.stringify(obj[f]); });
        flush();
    },
    async hdel(key, field) { const h = load()[key]; if (h) { delete h[field]; flush(); } },
    async hgetall(key) {
        const h = load()[key] || {}; const o = {};
        Object.keys(h).forEach(function (f) { o[f] = parse(h[f]); });
        return o;
    },
    async hgetallMany(keys) { const self = this; return Promise.all(keys.map(function (k) { return self.hgetall(k); })); },
    async del(key) { const m = load(); delete m[key]; flush(); }
};

function getStore() {
    if (REST_URL && REST_TOKEN) return redisStore;
    if (IS_VERCEL) return null; // produksi tanpa database: tolak, jangan menyimpan di /tmp
    return fileStore;
}

module.exports = { getStore };

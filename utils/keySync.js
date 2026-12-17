// keySync.js — API key auto-sync (2026-12-17, owner order).
// Owner adds a key once in Hope private chat (.addkey); it is stored
// AES-256-GCM encrypted in Neon (ai_key_sync) and Professor/psaccount
// pull + decrypt it into their rotation. Values are never logged,
// never returned by status commands (counts + short hash only).
const crypto = require("crypto");
const db = require("../db");

const PROVIDERS = {
    nvidia: "NVIDIA_API_KEY", gemini: "GEMINI_API_KEY", groq: "GROQ_API_KEY",
    openrouter: "OPENROUTER_API_KEY", openai: "OPENAI_API_KEY",
    nararouter: "NARAROUTER_API_KEY", bazaarlink: "BAZAARLINK_API_KEY",
    experiential: "EXPERIENTIAL_API_KEY", cheaperinference: "CHEAPERINFERENCE_API_KEY",
    deepseek: "DEEPSEEK_API_KEY", meta: "META_API_KEY",
};
const ENV_TO_PROVIDER = Object.fromEntries(Object.entries(PROVIDERS).map(([p, e]) => [e, p]));

function _aesKey() {
    const secret = process.env.KEY_SYNC_SECRET;
    if (!secret) return null;
    return crypto.createHash("sha256").update(secret).digest();
}
const keyHash = (k) => crypto.createHash("sha256").update(k).digest("hex");

function encryptKey(plain) {
    const key = _aesKey(); if (!key) throw new Error("KEY_SYNC_SECRET is not set");
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
    const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
    return { cipher: data.toString("base64"), iv: iv.toString("base64"),
             tag: cipher.getAuthTag().toString("base64") };
}
function decryptKey(row) {
    const key = _aesKey(); if (!key) return null;
    try {
        const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(row.iv, "base64"));
        decipher.setAuthTag(Buffer.from(row.tag, "base64"));
        return Buffer.concat([decipher.update(Buffer.from(row.cipher, "base64")),
                              decipher.final()]).toString("utf8");
    } catch (e) { return null; }
}

async function _ensureTable() {
    await db.query(`CREATE TABLE IF NOT EXISTS ai_key_sync (
        provider TEXT NOT NULL, key_hash TEXT NOT NULL,
        cipher TEXT NOT NULL, iv TEXT NOT NULL, tag TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (provider, key_hash))`);
}

// In-memory synced keys for this bot's own rotation: provider -> [keys]
let _synced = {};
async function refreshSynced() {
    if (!db.isConfigured() || !_aesKey()) return 0;
    await _ensureTable();
    const { rows } = await db.query("SELECT provider, cipher, iv, tag FROM ai_key_sync ORDER BY created_at");
    const next = {};
    for (const row of rows) {
        const plain = decryptKey(row);
        if (plain) (next[row.provider] = next[row.provider] || []).push(plain);
    }
    _synced = next;
    return Object.values(next).reduce((n, a) => n + a.length, 0);
}
function syncedKeysForEnv(envName) {
    const provider = ENV_TO_PROVIDER[envName];
    return provider ? [...(_synced[provider] || [])] : [];
}

async function addKey(provider, plain) {
    provider = String(provider || "").toLowerCase();
    if (!PROVIDERS[provider]) throw new Error("unknown provider");
    if (!plain || plain.length < 8) throw new Error("key looks too short");
    await _ensureTable();
    const enc = encryptKey(plain);
    await db.query(
        `INSERT INTO ai_key_sync (provider, key_hash, cipher, iv, tag) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (provider, key_hash) DO UPDATE SET cipher=$3, iv=$4, tag=$5`,
        [provider, keyHash(plain), enc.cipher, enc.iv, enc.tag]);
    await refreshSynced().catch(() => {});
    return { provider, hash: keyHash(plain).slice(0, 8) };
}

async function listCounts() {
    await _ensureTable();
    const { rows } = await db.query(
        "SELECT provider, key_hash FROM ai_key_sync ORDER BY provider, created_at");
    const out = {};
    for (const r of rows) (out[r.provider] = out[r.provider] || []).push(r.key_hash.slice(0, 8));
    return out;
}

async function removeKey(provider, indexOrHash) {
    provider = String(provider || "").toLowerCase();
    if (!PROVIDERS[provider]) throw new Error("unknown provider");
    await _ensureTable();
    const { rows } = await db.query(
        "SELECT key_hash FROM ai_key_sync WHERE provider=$1 ORDER BY created_at", [provider]);
    let target = null;
    const idx = parseInt(indexOrHash, 10);
    if (Number.isInteger(idx) && String(idx) === String(indexOrHash).trim() && rows[idx - 1]) {
        target = rows[idx - 1].key_hash;
    } else {
        const hit = rows.find((r) => r.key_hash.startsWith(String(indexOrHash).toLowerCase()));
        if (hit) target = hit.key_hash;
    }
    if (!target) return false;
    await db.query("DELETE FROM ai_key_sync WHERE provider=$1 AND key_hash=$2", [provider, target]);
    await refreshSynced().catch(() => {});
    return true;
}

// Startup + periodic pull so keys added elsewhere land in rotation.
let _timer = null;
function startSync() {
    refreshSynced().then((n) => console.log(`[keySync] synced keys loaded: ${n}`)).catch(() => {});
    if (!_timer) _timer = setInterval(() => refreshSynced().catch(() => {}), 5 * 60 * 1000);
    _timer.unref?.();
}

module.exports = { PROVIDERS, addKey, listCounts, removeKey, refreshSynced,
                   syncedKeysForEnv, startSync, encryptKey, decryptKey, keyHash };

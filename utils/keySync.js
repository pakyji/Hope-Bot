// keySync.js — API key auto-sync + health (2026-12-17, owner order).
// Owner adds a key once in Hope private chat (.addkey); it is tested
// against the provider first, stored AES-256-GCM encrypted in Neon
// (ai_key_sync) and owner/ps1 pull + decrypt it into their
// rotation within 5 minutes. Health (working / rate-limited / dead /
// unchecked, fail count, last checked/used) lives in the same table.
// A synced key confirmed dead by 3 definite auth failures spread over
// at least 10 minutes is auto-removed from Neon, so every bot drops
// it on the next sync cycle. Values are never logged and never
// returned by status commands (counts + short hash only).
const crypto = require("node:crypto");
const db = require("../db");

const PROVIDERS = {
    nvidia: "NVIDIA_API_KEY", gemini: "GEMINI_API_KEY", groq: "GROQ_API_KEY",
    openrouter: "OPENROUTER_API_KEY", openai: "OPENAI_API_KEY",
    nararouter: "NARAROUTER_API_KEY", bazaarlink: "BAZAARLINK_API_KEY",
    experiential: "EXPERIENTIAL_API_KEY", cheaperinference: "CHEAPERINFERENCE_API_KEY",
    deepseek: "DEEPSEEK_API_KEY", meta: "META_API_KEY",
};
const ENV_TO_PROVIDER = Object.fromEntries(Object.entries(PROVIDERS).map(([p, e]) => [e, p]));

// Minimal safe test route per provider (OpenAI-compatible chat, 1 token).
const ROUTES = {
    nvidia: ["AI_API_BASE_URL_2", "https://integrate.api.nvidia.com/v1/chat/completions", "AI_MODEL_2", "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning"],
    gemini: ["GEMINI_BASE_URL", "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", "GEMINI_MODEL", "gemini-3.5-flash-lite"],
    groq: [null, "https://api.groq.com/openai/v1/chat/completions", "GROQ_MODEL", "llama-3.3-70b-versatile"],
    openrouter: [null, "https://openrouter.ai/api/v1/chat/completions", "OPENROUTER_MODEL", "meta-llama/llama-3.3-70b-instruct:free"],
    openai: [null, "https://api.openai.com/v1/chat/completions", "OPENAI_MODEL", "gpt-4o-mini"],
    nararouter: [null, "https://router.bynara.id/v1/chat/completions", "NARAROUTER_MODEL", "claude-sonnet-5"],
    bazaarlink: [null, "https://api.bazaarlink.ai/v1/chat/completions", "BAZAARLINK_MODEL", "auto:free"],
    experiential: [null, "https://api.experientiallabs.ai/v1/chat/completions", "EXPERIENTIAL_MODEL", "experiential-small"],
    cheaperinference: [null, "https://api.cheaperinference.com/v1/chat/completions", "CHEAPERINFERENCE_MODEL", "gpt-5.4-mini"],
    deepseek: [null, "https://api.deepseek.com/chat/completions", "DEEPSEEK_MODEL", "deepseek-chat"],
    meta: ["AI_API_BASE_URL", "https://api.meta.ai/v1/chat/completions", "AI_MODEL", "muse-spark-1.3"],
};

const DEAD_FAIL_LIMIT = 3;          // definite auth failures before removal
const DEAD_SPREAD_MS = 10 * 60e3;   // ...spread over at least 10 minutes
                               // (a provider outage burst never mass-deletes)

function _aesKey() {
    const secret = process.env.KEY_SYNC_SECRET;
    if (!secret) return null;
    return crypto.createHash("sha256").update(secret).digest();
}
const keyHash = (k) => crypto.createHash("sha256").update(k).digest("hex");

function encryptKey(plain) {
    const key = _aesKey(); if (!key) throw new Error("KEY_SYNC_SECRET is not set");
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
    const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
    return { cipher: data.toString("base64"), iv: iv.toString("base64"),
             tag: cipher.getAuthTag().toString("base64") };
}
function decryptKey(row) {
    const key = _aesKey(); if (!key) return null;
    try {
        const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(row.iv, "base64"), { authTagLength: 16 });
        decipher.setAuthTag(Buffer.from(row.tag, "base64"));
        return Buffer.concat([decipher.update(Buffer.from(row.cipher, "base64")),
                              decipher.final()]).toString("utf8");
    } catch (_e) { return null; }
}

const _q = (opts) => (opts && opts.query) || db.query.bind(db);

async function _ensureTable(opts) {
    const q = _q(opts);
    await q(`CREATE TABLE IF NOT EXISTS ai_key_sync (
        provider TEXT NOT NULL, key_hash TEXT NOT NULL,
        cipher TEXT NOT NULL, iv TEXT NOT NULL, tag TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (provider, key_hash))`);
    await q(`ALTER TABLE ai_key_sync
        ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'unchecked',
        ADD COLUMN IF NOT EXISTS fail_count INT NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS first_fail_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS last_checked_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS last_used_at TIMESTAMPTZ`);
}

// --- Health classification (pure, mock-tested) ---------------------------
// 2xx working · 401/403 definite auth failure (dead) · 429 rate-limited
// (key is valid) · anything else / network error: unchecked, never a
// false rejection.
function classifyHttp(status) {
    if (status >= 200 && status < 300) return "working";
    if (status === 401 || status === 403) return "dead";
    if (status === 429) return "rate-limited";
    return "unchecked";
}

// Next health state for one synced key after an outcome. Pure function:
// row = {status, fail_count, first_fail_at}, now = ms epoch.
function nextHealth(row, outcome, now) {
    const prev = row || {};
    if (outcome === "working") {
        return { status: "working", fail_count: 0, first_fail_at: null, remove: false };
    }
    if (outcome === "rate-limited") {
        return { status: "rate-limited", fail_count: prev.fail_count || 0,
                 first_fail_at: prev.first_fail_at || null, remove: false };
    }
    if (outcome === "dead") {
        const fail = (prev.fail_count || 0) + 1;
        const first = prev.first_fail_at ? new Date(prev.first_fail_at).getTime() : now;
        const remove = fail >= DEAD_FAIL_LIMIT && (now - first) >= DEAD_SPREAD_MS;
        return { status: "dead", fail_count: fail, first_fail_at: new Date(first), remove };
    }
    return { status: prev.status || "unchecked", fail_count: prev.fail_count || 0,
             first_fail_at: prev.first_fail_at || null, remove: false };
}

// Tiny provider test: 1-token chat request, 15s timeout.
async function testKey(provider, plain, opts = {}) {
    const route = ROUTES[provider];
    if (!route) return { status: "unchecked", http: 0 };
    const [urlEnv, urlDefault, modelEnv, modelDefault] = route;
    const url = (urlEnv && process.env[urlEnv]) || urlDefault;
    const model = (modelEnv && process.env[modelEnv]) || modelDefault;
    const fetchImpl = opts.fetchImpl || fetch;
    try {
        const res = await fetchImpl(url, { method: "POST",
            headers: { "Content-Type": "application/json", "Authorization": `Bearer ${plain}` },
            body: JSON.stringify({ model, messages: [{ role: "user", content: "hi" }], max_tokens: 1 }),
            signal: AbortSignal.timeout(opts.timeoutMs || 15000) });
        return { status: classifyHttp(res.status), http: res.status };
    } catch (_e) {
        return { status: "unchecked", http: 0 };
    }
}

// In-memory synced keys for this bot's own rotation: provider -> [keys]
let _synced = {};
async function refreshSynced(opts) {
    if (!db.isConfigured() || !_aesKey()) return 0;
    await _ensureTable(opts);
    const { rows } = await _q(opts)("SELECT provider, cipher, iv, tag FROM ai_key_sync ORDER BY created_at");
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
function isSynced(provider, plain) {
    return (_synced[provider] || []).includes(plain);
}

// Auto test on add: definite auth failure rejects (nothing saved);
// 429 saves as rate-limited; network/5xx saves as unchecked.
async function addKey(provider, plain, opts = {}) {
    provider = String(provider || "").toLowerCase();
    if (!PROVIDERS[provider]) throw new Error("unknown provider");
    if (!plain || plain.length < 8) throw new Error("key looks too short");
    const test = opts.skipTest ? { status: "unchecked", http: 0 }
                               : await testKey(provider, plain, opts);
    if (test.status === "dead") {
        return { provider, rejected: true, status: "dead", http: test.http,
                 hash: keyHash(plain).slice(0, 8) };
    }
    await _ensureTable(opts);
    const enc = encryptKey(plain);
    await _q(opts)(
        `INSERT INTO ai_key_sync (provider, key_hash, cipher, iv, tag, status, fail_count, first_fail_at, last_checked_at)
         VALUES ($1,$2,$3,$4,$5,$6,0,NULL,now())
         ON CONFLICT (provider, key_hash) DO UPDATE
           SET cipher=$3, iv=$4, tag=$5, status=$6, fail_count=0,
               first_fail_at=NULL, last_checked_at=now()`,
        [provider, keyHash(plain), enc.cipher, enc.iv, enc.tag, test.status]);
    await refreshSynced(opts).catch(() => {});
    return { provider, hash: keyHash(plain).slice(0, 8), status: test.status };
}

async function listCounts(opts) {
    await _ensureTable(opts);
    const { rows } = await _q(opts)(
        "SELECT provider, key_hash FROM ai_key_sync ORDER BY provider, created_at");
    const out = {};
    for (const r of rows) (out[r.provider] = out[r.provider] || []).push(r.key_hash.slice(0, 8));
    return out;
}

// Per-provider health for .keys: status counts + last check time.
async function listHealth(opts) {
    await _ensureTable(opts);
    const { rows } = await _q(opts)(
        `SELECT provider, key_hash, status, fail_count, last_checked_at, last_used_at
         FROM ai_key_sync ORDER BY provider, created_at`);
    const out = {};
    for (const r of rows) {
        const p = out[r.provider] = out[r.provider] ||
            { total: 0, working: 0, "rate-limited": 0, dead: 0, unchecked: 0,
              hashes: [], lastChecked: null };
        p.total++;
        p[r.status in p ? r.status : "unchecked"]++;
        p.hashes.push(r.key_hash.slice(0, 8));
        const t = r.last_checked_at ? new Date(r.last_checked_at).getTime() : 0;
        if (t && (!p.lastChecked || t > p.lastChecked)) p.lastChecked = t;
    }
    return out;
}

async function removeKey(provider, indexOrHash, opts) {
    provider = String(provider || "").toLowerCase();
    if (!PROVIDERS[provider]) throw new Error("unknown provider");
    await _ensureTable(opts);
    const { rows } = await _q(opts)(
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
    await _q(opts)("DELETE FROM ai_key_sync WHERE provider=$1 AND key_hash=$2", [provider, target]);
    await refreshSynced(opts).catch(() => {});
    return true;
}

// Record a usage/test outcome for a synced key. Dead keys are removed
// from Neon after DEAD_FAIL_LIMIT definite auth failures spread over
// DEAD_SPREAD_MS; every bot then drops them on its next sync cycle.
// Env keys have no row here and stay hash-blocked locally by aiCombo.
async function recordResult(provider, plain, outcome, opts = {}) {
    try {
        if (!PROVIDERS[provider] || !plain) return { removed: false };
        await _ensureTable(opts);
        const hash = keyHash(plain);
        const { rows } = await _q(opts)(
            "SELECT status, fail_count, first_fail_at FROM ai_key_sync WHERE provider=$1 AND key_hash=$2",
            [provider, hash]);
        if (!rows.length) return { removed: false, synced: false };
        const now = opts.now || Date.now();
        const next = nextHealth(rows[0], outcome, now);
        if (next.remove) {
            await _q(opts)("DELETE FROM ai_key_sync WHERE provider=$1 AND key_hash=$2",
                           [provider, hash]);
            console.log(`[keySync] dead ${provider} key auto-removed #${hash.slice(0, 8)} (${next.fail_count} auth failures)`);
            await refreshSynced(opts).catch(() => {});
            return { removed: true, synced: true, status: "dead" };
        }
        await _q(opts)(
            `UPDATE ai_key_sync SET status=$3, fail_count=$4, first_fail_at=$5,
                    last_checked_at=now(),
                    last_used_at=CASE WHEN $6 THEN now() ELSE last_used_at END
             WHERE provider=$1 AND key_hash=$2`,
            [provider, hash, next.status, next.fail_count,
             next.first_fail_at ? new Date(next.first_fail_at).toISOString() : null,
             outcome === "working"]);
        return { removed: false, synced: true, status: next.status, fail_count: next.fail_count };
    } catch (e) {
        return { removed: false, error: e.message };
    }
}

// Env keys blocked locally as dead (hash-only file written by aiCombo).
function envDeadCount() {
    try {
        const fs = require("node:fs"), path = require("node:path");
        const list = JSON.parse(fs.readFileSync(
            path.join(__dirname, "..", "ai_dead_keys.json"), "utf8"));
        return Array.isArray(list) ? list.length : 0;
    } catch (_e) { return 0; }
}

// Startup + periodic pull so keys added elsewhere land in rotation.
let _timer = null;
function startSync() {
    refreshSynced().then((n) => console.log(`[keySync] synced keys loaded: ${n}`)).catch(() => {});
    if (!_timer) _timer = setInterval(() => refreshSynced().catch(() => {}), 5 * 60 * 1000);
    _timer.unref?.();
}

module.exports = { PROVIDERS, ROUTES, addKey, listCounts, listHealth, removeKey,
                   refreshSynced, syncedKeysForEnv, isSynced, startSync,
                   encryptKey, decryptKey, keyHash, testKey, classifyHttp,
                   nextHealth, recordResult, envDeadCount,
                   DEAD_FAIL_LIMIT, DEAD_SPREAD_MS };

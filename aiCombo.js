// aiCombo.js — one combo of four chat APIs for GAY.
//
// Primary: Venice (VENICE_API_KEY / VENICE_BASE_URL / VENICE_MODEL) —
//   venice-uncensored-1-2, OpenAI-compatible. Set primary 2026-12-06
//   at the user's order ("Is ko primary set karo").
//   NOTE (2026-12-06): the Venice account has NO balance yet — chat
//   calls fail fast with "Insufficient USD or Diem balance" and fall
//   through to NVIDIA. Top up at venice.ai/settings/api to activate.
//   NOTE: the model "venice-uncensored" (from Venice's own example) does
//   NOT exist in the API — the real id is "venice-uncensored-1-2".
// Fallback 1: NVIDIA (AI_API_KEY_2 / AI_API_BASE_URL_2 / AI_MODEL_2) —
//   nvidia/nemotron-3-nano-omni-30b-a3b-reasoning, fast (~4s).
// Fallback 2: Pollination (free, no key, GET) — fast (~10s).
// Fallback 3: Meta (AI_API_KEY / AI_API_BASE_URL / AI_MODEL) —
//   muse-spark-1.3. Needs max_tokens 8192: it is a reasoning
//   model that spends tokens thinking before it answers, so a small cap
//   returns an empty reply.
//
// NOTE (2026-11-14): the OLD Meta key died — GET /v1/models returned an
// empty list, so it had access to no models. The user supplied a NEW Meta
// key (2026-11-14) which works: muse-spark-1.3 replies in ~7s.
// The old NVIDIA fallback model meta/llama-3.1-70b-instruct is dead
// (HTTP 410, end of life 2026-08-26). Do NOT point AI_MODEL_2 at it.
//
// Tries each provider in order; returns the first real reply, or null.
// No real keys belong in this file — everything comes from env vars.


// Multiple keys per provider: NAME, NAMES (comma/semicolon/newline
// separated), NAME_2..NAME_9. Round-robin start, fall through on fail.
// Values are never logged.
const _rotation = {};
let _keySync = null;
try { _keySync = require("./utils/keySync"); _keySync.startSync(); } catch (_e) {}
function keysFor(name, aliases = []) {
    const names = [name, `${name}S`, ...Array.from({length:8},(_,i)=>`${name}_${i+2}`), ...aliases];
    const seen = new Set(); const out = [];
    for (const n of names) {
        const v = process.env[n];
        if (!v) continue;
        for (const k of v.split(/[,;\n]+/)) {
            const key = k.trim().replace(/^["']|["']$/g, "");
            if (key && !seen.has(key)) { seen.add(key); out.push(key); }
        }
    }
    // Synced keys (.addkey in Hope private chat, AES-encrypted in Neon)
    if (_keySync) for (const k of _keySync.syncedKeysForEnv(name)) {
        if (!seen.has(k)) { seen.add(k); out.push(k); }
    }
    const live = out.filter((k) => !_isDead(k));
    out.length = 0; out.push(...live);
    if (out.length > 1) {
        const start = (_rotation[name] || 0) % out.length;
        _rotation[name] = start + 1;
        return out.slice(start).concat(out.slice(0, start));
    }
    return out;
}

// --- Dead-key removal (2026-12-17, user order: failed keys remove) ---
// Keys answering 401/403 are permanently dropped from rotation.
// Only SHA-256 hashes are stored (ai_dead_keys.json), never values.
const _crypto = require("node:crypto");
const _fs = require("node:fs");
const _path = require("node:path");
const _deadFile = _path.join(__dirname, "ai_dead_keys.json");
const _keyHash = (k) => _crypto.createHash("sha256").update(k).digest("hex");
let _deadKeys = new Set();
try { _deadKeys = new Set(JSON.parse(_fs.readFileSync(_deadFile, "utf8"))); } catch (_e) {}
function _markDead(key, label) {
    const h = _keyHash(key);
    if (_deadKeys.has(h)) return;
    _deadKeys.add(h);
    try { _fs.writeFileSync(_deadFile, JSON.stringify([..._deadKeys])); } catch (_e) {}
    console.error(`[aiCombo] key removed from rotation (${label}, invalid/unauthorized); dead keys total: ${_deadKeys.size}`);
}
const _isDead = (k) => _deadKeys.has(_keyHash(k));
// Startup self-test: probe every configured key once; 401/403 removed
// for good, 429/5xx kept (rate limit is not death). Counts only.
async function _validateKeys() {
    const routes = [
        ["nvidia", keysFor("NVIDIA_API_KEY", ["AI_API_KEY_2"]),
         process.env.AI_API_BASE_URL_2 || "https://integrate.api.nvidia.com/v1/chat/completions",
         process.env.AI_MODEL_2 || "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning"],
        ["gemini", keysFor("GEMINI_API_KEY"),
         process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
         process.env.GEMINI_MODEL || "gemini-3.5-flash-lite"],
        ["groq", keysFor("GROQ_API_KEY"),
         "https://api.groq.com/openai/v1/chat/completions",
         process.env.GROQ_MODEL || "llama-3.3-70b-versatile"],
        ["openrouter", keysFor("OPENROUTER_API_KEY"),
         "https://openrouter.ai/api/v1/chat/completions",
         process.env.OPENROUTER_MODEL || "meta-llama/llama-3.3-70b-instruct:free"],
        ["openai", keysFor("OPENAI_API_KEY"),
         "https://api.openai.com/v1/chat/completions",
         process.env.OPENAI_MODEL || "gpt-4o-mini"],
        ["nararouter", keysFor("NARAROUTER_API_KEY"),
         "https://router.bynara.id/v1/chat/completions",
         process.env.NARAROUTER_MODEL || "claude-sonnet-5"],
        ["bazaarlink", keysFor("BAZAARLINK_API_KEY"),
         "https://api.bazaarlink.ai/v1/chat/completions",
         process.env.BAZAARLINK_MODEL || "auto:free"],
        ["experiential", keysFor("EXPERIENTIAL_API_KEY"),
         "https://api.experientiallabs.ai/v1/chat/completions",
         process.env.EXPERIENTIAL_MODEL || "experiential-small"],
        ["cheaperinference", keysFor("CHEAPERINFERENCE_API_KEY"),
         "https://api.cheaperinference.com/v1/chat/completions",
         process.env.CHEAPERINFERENCE_MODEL || "gpt-5.4-mini"],
        ["meta", keysFor("META_API_KEY", ["AI_API_KEY"]),
         process.env.AI_API_BASE_URL || "https://api.meta.ai/v1/chat/completions",
         process.env.AI_MODEL || "muse-spark-1.3"],
        ["deepseek", keysFor("DEEPSEEK_API_KEY"),
         "https://api.deepseek.com/chat/completions",
         process.env.DEEPSEEK_MODEL || "deepseek-chat"],
    ];
    for (const [label, keys, url, model] of routes) {
        if (!keys.length) continue;
        let alive = 0, dead = 0;
        for (const key of keys) {
            try {
                const res = await fetch(url, { method: "POST",
                    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${key}` },
                    body: JSON.stringify({ model, messages: [{ role: "user", content: "hi" }], max_tokens: 1 }),
                    signal: AbortSignal.timeout(30000) });
                const outcome = _keySync ? _keySync.classifyHttp(res.status) : "unchecked";
                if (outcome === "dead") {
                    if (_keySync && _keySync.isSynced(label, key)) {
                        const r = await _keySync.recordResult(label, key, "dead");
                        if (r.removed) dead++; else alive++;
                    } else { _markDead(key, label); dead++; }
                } else {
                    if (_keySync) _keySync.recordResult(label, key, outcome).catch(() => {});
                    alive++;
                }
            } catch (_e) { alive++; }
        }
        console.log(`[aiCombo] key check ${label}: ${alive} working, ${dead} removed`);
    }
}
setTimeout(() => { _validateKeys().catch(() => {}); }, 5000).unref?.();

const POLLINATION_URL = "https://text.pollinations.ai/";

// Build one prompt string from OpenAI-style messages for the GET API.
function messagesToPrompt(messages) {
    return messages
        .map((m) => {
            const role = m.role === "system" ? "System" : m.role === "assistant" ? "Assistant" : "User";
            return `${role}: ${m.content}`;
        })
        .join("\n");
}

async function _chatMeta(messages) {
    const key = process.env.AI_API_KEY;
    if (!key) return null;
    const baseUrl = process.env.AI_API_BASE_URL || "https://api.meta.ai/v1/chat/completions";
    const model = process.env.AI_MODEL || "muse-spark-1.3";

    let res;
    try {
        res = await fetch(baseUrl, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${key}`,
            },
            body: JSON.stringify({ model, messages, temperature: 0.9, max_tokens: 8192 }),
            signal: AbortSignal.timeout(30000),
        });
    } catch (e) {
        console.error("[aiCombo] meta request failed:", e.message);
        return null;
    }
    if (!res.ok) {
        console.error(`[aiCombo] meta API error: HTTP ${res.status}`);
        return null;
    }
    let data;
    try {
        data = await res.json();
    } catch (_e) {
        console.error("[aiCombo] meta returned invalid JSON");
        return null;
    }
    const text = data && data.choices && data.choices[0] && data.choices[0].message
        ? String(data.choices[0].message.content || "").trim()
        : "";
    return text || null;
}

async function _chatPollination(messages) {
    const prompt = messagesToPrompt(messages);
    const url = `${POLLINATION_URL + encodeURIComponent(prompt)}?model=openai`;
    let res;
    try {
        res = await fetch(url, { signal: AbortSignal.timeout(30000) });
    } catch (e) {
        console.error("[aiCombo] pollination request failed:", e.message);
        return null;
    }
    if (!res.ok) {
        console.error(`[aiCombo] pollination API error: HTTP ${res.status}`);
        return null;
    }
    const text = (await res.text()).trim();
    return text || null;
}

async function _chatVenice(messages) {
    const key = process.env.VENICE_API_KEY;
    if (!key) return null;
    const baseUrl = process.env.VENICE_BASE_URL || "https://api.venice.ai/api/v1/chat/completions";
    // "venice-uncensored" (Venice's own example) does not exist in the
    // API — the real model id is "venice-uncensored-1-2" (verified
    // against GET /v1/models, 2026-12-06).
    const model = process.env.VENICE_MODEL || "venice-uncensored-1-2";

    let res;
    try {
        res = await fetch(baseUrl, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${key}`,
            },
            body: JSON.stringify({ model, messages, temperature: 0.9, max_tokens: 2048 }),
            signal: AbortSignal.timeout(60000),
        });
    } catch (e) {
        console.error("[aiCombo] venice request failed:", e.message);
        return null;
    }
    if (!res.ok) {
        console.error(`[aiCombo] venice API error: HTTP ${res.status}`);
        return null;
    }
    let data;
    try {
        data = await res.json();
    } catch (_e) {
        console.error("[aiCombo] venice returned invalid JSON");
        return null;
    }
    const text = data && data.choices && data.choices[0] && data.choices[0].message
        ? String(data.choices[0].message.content || "").trim()
        : "";
    return text || null;
}

async function _chatNvidia(messages) {
    const key = process.env.AI_API_KEY_2 || process.env.NVIDIA_API_KEY;
    if (!key) return null;
    const baseUrl = process.env.AI_API_BASE_URL_2 || "https://integrate.api.nvidia.com/v1/chat/completions";
    // nemotron-3-nano is FAST (~2s) and good in Londonn Urdu; the 90b vision
    // model took 15-150s per reply (2026-11-14). Reasoning content stays in
    // reasoning_content, the reply comes in content (needs max_tokens 2048).
    const model = process.env.AI_MODEL_2 || "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning";

    let res;
    try {
        res = await fetch(baseUrl, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${key}`,
            },
            body: JSON.stringify({ model, messages, temperature: 0.9, max_tokens: 2048 }),
            // Fail fast so a hung provider falls back instead of blocking
            // the reply for minutes (a 150s hang was seen 2026-11-14).
            signal: AbortSignal.timeout(60000),
        });
    } catch (e) {
        console.error("[aiCombo] nvidia request failed:", e.message);
        return null;
    }
    if (!res.ok) {
        console.error(`[aiCombo] nvidia API error: HTTP ${res.status}`);
        return null;
    }
    let data;
    try {
        data = await res.json();
    } catch (_e) {
        console.error("[aiCombo] nvidia returned invalid JSON");
        return null;
    }
    const text = data && data.choices && data.choices[0] && data.choices[0].message
        ? String(data.choices[0].message.content || "").trim()
        : "";
    return text || null;
}

async function _chatGemini(messages) {
    const key = process.env.GEMINI_API_KEY;
    if (!key) return null;
    const baseUrl = process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
    // gemini-2.5-flash is closed to new users (404, verified 2026-12-07);
    // gemini-3.5-flash-lite works on the user's key via the
    // OpenAI-compatible endpoint.
    const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
    let res;
    try {
        res = await fetch(baseUrl, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${key}`,
            },
            body: JSON.stringify({ model, messages, temperature: 0.9, max_tokens: 2048 }),
            signal: AbortSignal.timeout(60000),
        });
    } catch (e) {
        console.error("[aiCombo] gemini request failed:", e.message);
        return null;
    }
    if (!res.ok) {
        console.error(`[aiCombo] gemini API error: HTTP ${res.status}`);
        return null;
    }
    let data;
    try {
        data = await res.json();
    } catch (_e) {
        console.error("[aiCombo] gemini returned invalid JSON");
        return null;
    }
    const text = data && data.choices && data.choices[0] && data.choices[0].message
        ? String(data.choices[0].message.content || "").trim()
        : "";
    return text || null;
}

// OmniRoute gateway (user idea 2026-12-07): own deployment on the
// owner account, OpenAI-compatible /v1. Providers inside it:
// Groq + Gemini (keys added via dashboard API). Model pinned to the
// verified-working Gemini route; auto/* combos need combo setup.
async function _chatOmniRoute(messages) {
    const base = process.env.OMNIROUTE_URL;
    const key = process.env.OMNIROUTE_API_KEY;
    if (!base || !key) return null;
    const model = process.env.OMNIROUTE_MODEL || "gemini/gemini-3.5-flash-lite";
    let res;
    try {
        res = await fetch(`${base.replace(/\/$/, "")}/v1/chat/completions`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${key}`,
            },
            body: JSON.stringify({ model, messages, temperature: 0.9, max_tokens: 2048 }),
            signal: AbortSignal.timeout(20000),
        });
    } catch (e) {
        console.error("[aiCombo] omniroute request failed:", e.message);
        return null;
    }
    if (!res.ok) {
        console.error(`[aiCombo] omniroute API error: HTTP ${res.status}`);
        return null;
    }
    let data;
    try {
        data = await res.json();
    } catch (_e) {
        console.error("[aiCombo] omniroute returned invalid JSON");
        return null;
    }
    const text = data && data.choices && data.choices[0] && data.choices[0].message
        ? String(data.choices[0].message.content || "").trim()
        : "";
    return text || null;
}

// Groq / OpenRouter (keys optional, panel env; skipped when absent)
async function chatOpenAICompat(messages, keyOrKeys, baseUrl, model, label, maxTokens = 2048) {
    const keys = Array.isArray(keyOrKeys) ? keyOrKeys : (keyOrKeys ? [keyOrKeys] : []);
    for (const key of keys) {
    try {
        const res = await fetch(baseUrl, { method: "POST",
            headers: { "Content-Type": "application/json", "Authorization": `Bearer ${key}` },
            body: JSON.stringify({ model, messages, temperature: 0.9, max_tokens: maxTokens }),
            signal: AbortSignal.timeout(45000) });
        if (!res.ok) {
            const outcome = _keySync ? _keySync.classifyHttp(res.status) : "unchecked";
            if (outcome === "dead" && !(_keySync && _keySync.isSynced(label, key))) _markDead(key, label);
            if (_keySync) _keySync.recordResult(label, key, outcome).catch(() => {});
            console.error(`[aiCombo] ${label} API error: HTTP ${res.status}`); continue;
        }
        const data = await res.json();
        const text = data && data.choices && data.choices[0] && data.choices[0].message
            ? String(data.choices[0].message.content || "").trim() : "";
        if (text) { if (_keySync) _keySync.recordResult(label, key, "working").catch(() => {}); return text; }
    } catch (e) { console.error("[aiCombo] %s request failed:", label, e.message); }
    }
    return null;
}

async function chat(messages) {
    // Order: NVIDIA, Gemini, Groq, OpenRouter, OpenAI, NaraRouter, Meta.
    // Every provider rotates through all its keys before falling through.
    const nvidia = await chatOpenAICompat(messages, keysFor("NVIDIA_API_KEY", ["AI_API_KEY_2"]),
        process.env.AI_API_BASE_URL_2 || "https://integrate.api.nvidia.com/v1/chat/completions",
        process.env.AI_MODEL_2 || "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning", "nvidia");
    if (nvidia) return nvidia;
    const gemini = await chatOpenAICompat(messages, keysFor("GEMINI_API_KEY"),
        process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
        process.env.GEMINI_MODEL || "gemini-3.5-flash-lite", "gemini");
    if (gemini) return gemini;
    const groq = await chatOpenAICompat(messages, keysFor("GROQ_API_KEY"),
        "https://api.groq.com/openai/v1/chat/completions",
        process.env.GROQ_MODEL || "llama-3.3-70b-versatile", "groq");
    if (groq) return groq;
    const openrouter = await chatOpenAICompat(messages, keysFor("OPENROUTER_API_KEY"),
        "https://openrouter.ai/api/v1/chat/completions",
        process.env.OPENROUTER_MODEL || "meta-llama/llama-3.3-70b-instruct:free", "openrouter");
    if (openrouter) return openrouter;
    const openai = await chatOpenAICompat(messages, keysFor("OPENAI_API_KEY"),
        "https://api.openai.com/v1/chat/completions",
        process.env.OPENAI_MODEL || "gpt-4o-mini", "openai");
    if (openai) return openai;
    const nara = await chatOpenAICompat(messages, keysFor("NARAROUTER_API_KEY"),
        "https://router.bynara.id/v1/chat/completions",
        process.env.NARAROUTER_MODEL || "claude-sonnet-5", "nararouter");
    if (nara) return nara;
    const bazaar = await chatOpenAICompat(messages, keysFor("BAZAARLINK_API_KEY"),
        "https://api.bazaarlink.ai/v1/chat/completions",
        process.env.BAZAARLINK_MODEL || "auto:free", "bazaarlink");
    if (bazaar) return bazaar;
    const experiential = await chatOpenAICompat(messages, keysFor("EXPERIENTIAL_API_KEY"),
        "https://api.experientiallabs.ai/v1/chat/completions",
        process.env.EXPERIENTIAL_MODEL || "experiential-small", "experiential");
    if (experiential) return experiential;
    const cheaper = await chatOpenAICompat(messages, keysFor("CHEAPERINFERENCE_API_KEY"),
        "https://api.cheaperinference.com/v1/chat/completions",
        process.env.CHEAPERINFERENCE_MODEL || "gpt-5.4-mini", "cheaperinference");
    if (cheaper) return cheaper;
    const deepseek = await chatOpenAICompat(messages, keysFor("DEEPSEEK_API_KEY"),
        "https://api.deepseek.com/chat/completions",
        process.env.DEEPSEEK_MODEL || "deepseek-chat", "deepseek");
    if (deepseek) return deepseek;
    const meta = await chatOpenAICompat(messages, keysFor("META_API_KEY", ["AI_API_KEY"]),
        process.env.AI_API_BASE_URL || "https://api.meta.ai/v1/chat/completions",
        process.env.AI_MODEL || "muse-spark-1.3", "meta", 8192);
    if (meta) return meta;
    return null;
}

module.exports = { chat };

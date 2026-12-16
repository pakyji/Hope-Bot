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

async function chatMeta(messages) {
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
                "Authorization": "Bearer " + key,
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
    } catch (e) {
        console.error("[aiCombo] meta returned invalid JSON");
        return null;
    }
    const text = data && data.choices && data.choices[0] && data.choices[0].message
        ? String(data.choices[0].message.content || "").trim()
        : "";
    return text || null;
}

async function chatPollination(messages) {
    const prompt = messagesToPrompt(messages);
    const url = POLLINATION_URL + encodeURIComponent(prompt) + "?model=openai";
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

async function chatVenice(messages) {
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
                "Authorization": "Bearer " + key,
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
    } catch (e) {
        console.error("[aiCombo] venice returned invalid JSON");
        return null;
    }
    const text = data && data.choices && data.choices[0] && data.choices[0].message
        ? String(data.choices[0].message.content || "").trim()
        : "";
    return text || null;
}

async function chatNvidia(messages) {
    const key = process.env.AI_API_KEY_2;
    if (!key) return null;
    const baseUrl = process.env.AI_API_BASE_URL_2 || "https://integrate.api.nvidia.com/v1/chat/completions";
    // nemotron-3-nano is FAST (~2s) and good in Roman Urdu; the 90b vision
    // model took 15-150s per reply (2026-11-14). Reasoning content stays in
    // reasoning_content, the reply comes in content (needs max_tokens 2048).
    const model = process.env.AI_MODEL_2 || "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning";

    let res;
    try {
        res = await fetch(baseUrl, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": "Bearer " + key,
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
    } catch (e) {
        console.error("[aiCombo] nvidia returned invalid JSON");
        return null;
    }
    const text = data && data.choices && data.choices[0] && data.choices[0].message
        ? String(data.choices[0].message.content || "").trim()
        : "";
    return text || null;
}

async function chatGemini(messages) {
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
                "Authorization": "Bearer " + key,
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
    } catch (e) {
        console.error("[aiCombo] gemini returned invalid JSON");
        return null;
    }
    const text = data && data.choices && data.choices[0] && data.choices[0].message
        ? String(data.choices[0].message.content || "").trim()
        : "";
    return text || null;
}

// OmniRoute gateway (user idea 2026-12-07): own deployment on the
// professor account, OpenAI-compatible /v1. Providers inside it:
// Groq + Gemini (keys added via dashboard API). Model pinned to the
// verified-working Gemini route; auto/* combos need combo setup.
async function chatOmniRoute(messages) {
    const base = process.env.OMNIROUTE_URL;
    const key = process.env.OMNIROUTE_API_KEY;
    if (!base || !key) return null;
    const model = process.env.OMNIROUTE_MODEL || "gemini/gemini-3.5-flash-lite";
    let res;
    try {
        res = await fetch(base.replace(/\/$/, "") + "/v1/chat/completions", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": "Bearer " + key,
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
    } catch (e) {
        console.error("[aiCombo] omniroute returned invalid JSON");
        return null;
    }
    const text = data && data.choices && data.choices[0] && data.choices[0].message
        ? String(data.choices[0].message.content || "").trim()
        : "";
    return text || null;
}

async function chat(messages) {
    // Order (user 2026-12-07: Venice removed too): NVIDIA primary,
    // then Gemini, Pollination, Meta last.
    // NOTE: Venice fails fast while the account has no balance
    // ("Insufficient USD or Diem balance") and falls through.
    const omni = await chatOmniRoute(messages);
    if (omni) return omni;
    const nvidia = await chatNvidia(messages);
    if (nvidia) return nvidia;
    const gemini = await chatGemini(messages);
    if (gemini) return gemini;
    const pollination = await chatPollination(messages);
    if (pollination) return pollination;
    const meta = await chatMeta(messages);
    if (meta) return meta;
    return null;
}

module.exports = { chat };

// nvidiaChat.js — chat with NVIDIA NIM (Llama 3.2) for the .muse3 command.
//
// Uses the NVIDIA API key from the NVIDIA_API_KEY env var and the
// meta/llama-3.2-90b-vision-instruct model. OpenAI-compatible endpoint.
// NVIDIA NIM is slow for this account (~2 minutes per reply), so the
// timeout is long (180s). No real key belongs in this file — it comes
// from the env var.

const NVIDIA_BASE_URL = "https://integrate.api.nvidia.com/v1/chat/completions";
const NVIDIA_MODEL = "meta/llama-3.2-90b-vision-instruct";

async function chatNvidia(messages) {
    const key = process.env.NVIDIA_API_KEY;
    if (!key) {
        console.error("[nvidia] NVIDIA_API_KEY is not set");
        return null;
    }

    let res;
    try {
        res = await fetch(NVIDIA_BASE_URL, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": "Bearer " + key,
            },
            body: JSON.stringify({
                model: NVIDIA_MODEL,
                messages,
                temperature: 0.9,
                // Llama is not a reasoning model, so a modest cap keeps
                // generation short and fast. 2048 is plenty for a roast.
                max_tokens: 2048,
            }),
            // NVIDIA NIM is slow on this account (~2 min for a tiny
            // prompt, longer for the full agent prompt). 5 minutes.
            signal: AbortSignal.timeout(300000),
        });
    } catch (e) {
        console.error("[nvidia] request failed:", e.message);
        return null;
    }

    if (!res.ok) {
        console.error(`[nvidia] API error: HTTP ${res.status}`);
        return null;
    }

    let data;
    try {
        data = await res.json();
    } catch (e) {
        console.error("[nvidia] returned invalid JSON");
        return null;
    }

    const text = data && data.choices && data.choices[0] && data.choices[0].message
        ? String(data.choices[0].message.content || "").trim()
        : "";
    return text || null;
}

module.exports = { chatNvidia, NVIDIA_MODEL };

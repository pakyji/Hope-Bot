// .pinterest <query> — find and send an image from Pinterest.
// Example: .pinterest aesthetic wallpaper | .pinterest cute cat
//
// Chain (each step honestly labelled):
// 1) Pinterest search page, then its free resource API — extract
//    i.pinimg.com image URLs from the page/JSON and send a real pin image.
//    Pinterest often gives datacenter IPs a login wall/403, so this
//    step can fail — then the next step runs.
// 2) tools.web_search site:pinterest.com results + the real Pinterest
//    search link (as text, clearly saying no direct image was found).
// 3) tools.generateImageBuffer AI image — the caption clearly says
//    it is NOT a Pinterest photo, it is AI-generated.
const B = require("../utils/bigPack");

const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chlondon/120.0 Safari/537.36";

function loadTools() {
    try { return require("../tools"); } catch (_e) { return {}; }
}

function searchUrl(query) {
    return `https://www.pinterest.com/search/pins/?q=${encodeURIComponent(query)}`;
}

// Extract pin image URLs from page/JSON text. Skip small thumbnails and
// avatar sizes, prefer larger sizes (originals/736x),
// dedupe different sizes of the same image.
function extractPinImages(text) {
    const clean = String(text || "").replace(/\\\//g, "/").replace(/&amp;/g, "&");
    const found = clean.match(/https:\/\/i\.pinimg\.com\/[^\s"'<>\\]+?\.(?:jpg|jpeg|png|webp)/gi) || [];
    const score = (u) =>
        /\/originals\//.test(u) ? 4 :
        /\/736x\//.test(u) ? 3 :
        /\/(564x|474x)\//.test(u) ? 2 :
        /\/236x\//.test(u) ? 1 : 0;
    const best = new Map();
    for (const u of found) {
        const s = score(u);
        if (!s) continue; // skip 60x60/75x75 etc. thumbnails/avatars
        const file = u.split("/").pop().toLowerCase();
        if (!best.has(file) || best.get(file).s < s) best.set(file, { u, s });
    }
    return [...best.values()].sort((a, b) => b.s - a.s).map((x) => x.u);
}

async function fetchPinterestImages(query) {
    const apiData = JSON.stringify({ options: { query, scope: "pins", page_size: 10 }, context: {} });
    const attempts = [
        {
            url: searchUrl(query),
            headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9" },
        },
        {
            url: "https://www.pinterest.com/resource/BaseSearchResource/get/?source_url=" +
                encodeURIComponent(`/search/pins/?q=${query}`) +
                "&data=" + encodeURIComponent(apiData),
            headers: {
                "User-Agent": UA,
                "Accept": "application/json",
                "Accept-Language": "en-US,en;q=0.9",
                "X-Requested-With": "XMLHttpRequest",
                "Referer": searchUrl(query),
            },
        },
    ];
    for (const a of attempts) {
        try {
            const res = await fetch(a.url, { headers: a.headers, signal: AbortSignal.timeout(12000) });
            if (!res.ok) continue;
            const images = extractPinImages(await res.text());
            if (images.length) return images;
        } catch (_e) { /* next attempt / fallback */ }
    }
    return [];
}

module.exports = B.safe("pinterest", "Find an image from Pinterest. Usage: .pinterest <query> — Example: .pinterest aesthetic wallpaper", async (sock, msg, sender, args) => {
    const query = (args || []).join(" ").trim().slice(0, 100);
    if (!query) {
        return B.send(sock, msg, sender,
            "📌 *Pinterest*\nUsage: .pinterest <what to search for>\nExample: .pinterest aesthetic wallpaper\nExample: .pinterest cute cat");
    }
    await sock.sendPresenceUpdate("composing", sender).catch(() => {});
    const link = searchUrl(query);

    // 1) Real Pinterest pin image.
    const images = await fetchPinterestImages(query);
    if (images.length) {
        const url = B.pick(images.slice(0, 8));
        try {
            return await sock.sendMessage(sender, {
                image: { url },
                caption: `📌 Pinterest: ${query}\n🔎 ${link}`,
            }, { quoted: msg });
        } catch (_e) { /* image send failed — go to fallback */ }
    }

    const tools = loadTools();

    // 2) Pinterest results from web search + search link (honest text).
    if (tools.web_search) {
        try {
            const out = await tools.web_search({ query: `site:pinterest.com ${query}` });
            if (out && !/couldn't search/i.test(out)) {
                return B.send(sock, msg, sender,
                    `📌 No direct image found from Pinterest, friend (Pinterest is showing a login wall).\n` +
                    `🔎 Check Pinterest yourself: ${link}\n\n*Pinterest results found on the web:*\n${out}`);
            }
        } catch (_e) { /* next fallback */ }
    }

    // 3) AI image — clearly labelled as not from Pinterest.
    if (tools.generateImageBuffer) {
        try {
            const buf = await tools.generateImageBuffer(query);
            return await sock.sendMessage(sender, {
                image: buf,
                caption: `📌 No image was found from Pinterest, so this is an *AI-generated* image — it is not a Pinterest photo.\n🔎 Pinterest search: ${link}`,
            }, { quoted: msg });
        } catch (_e) { /* final message below */ }
    }

    return B.send(sock, msg, sender,
        `❌ Could not find an image for "${query}" from Pinterest, friend.\n🔎 Search yourself: ${link}`);
});

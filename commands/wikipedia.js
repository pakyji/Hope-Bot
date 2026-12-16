// .wikipedia — short Wikipedia summary (REST summary API, free, no key).
// Usage: .wikipedia <topic>            Example: .wikipedia Pakistan
//        .wikipedia <lang>:<topic>    another language edition (any lang code works)
// Falls back to Wikipedia search when the exact title does not exist.
const B = require("../utils/bigPack");

async function summary(lang, title) {
    return B.fetchJson(
        `https://${lang}.wikipedia.org/api/rest_v1/page/summary/` +
        encodeURIComponent(title.replace(/\s+/g, "_"))
    );
}

async function searchTitle(lang, query) {
    const data = await B.fetchJson(
        `https://${lang}.wikipedia.org/w/api.php?action=opensearch&limit=1&namespace=0&format=json&search=` +
        encodeURIComponent(query)
    );
    return (data && data[1] && data[1][0]) || null;
}

module.exports = B.safe("wikipedia", "Wikipedia summary. Usage: .wikipedia <topic> (<lang>:<topic> for another language)", async (sock, msg, sender, args) => {
    if (!args.length) {
        return B.send(sock, msg, sender, "Usage: .wikipedia <topic>\nExample: .wikipedia Pakistan\nAnother language: .wikipedia ur:Pakistan");
    }
    let lang = "en";
    let query = args.join(" ").trim();
    const m = query.match(/^([a-z]{2,3}):\s*(.+)$/i);
    if (m) { lang = m[1].toLowerCase(); query = m[2].trim(); }
    await sock.sendPresenceUpdate("composing", sender).catch(() => {});

    let page = null;
    try { page = await summary(lang, query); } catch (e) { page = null; }
    if (!page || !page.extract) {
        try {
            const found = await searchTitle(lang, query);
            if (found) page = await summary(lang, found);
        } catch (e) { page = null; }
    }
    if (!page || !page.extract) {
        return B.send(sock, msg, sender, `❌ Nothing found on Wikipedia for "${query}".`);
    }
    const url = page.content_urls && page.content_urls.desktop && page.content_urls.desktop.page;
    let extract = page.extract.trim();
    if (extract.length > 1500) extract = extract.slice(0, 1500).trim() + "…";
    let text = `📚 *${page.title}*\n\n${extract}`;
    if (page.type === "disambiguation") text += "\n\n(This name refers to several things — be more specific to get the right page.)";
    if (url) text += `\n\n🔗 ${url}`;
    return B.send(sock, msg, sender, text);
});

// .shorturl — shorten a link (is.gd, tinyurl fallback; both free, no key).
// Usage: .shorturl <url> [custom-alias]
// Example: .shorturl https://example.com/very/long/path
//          .shorturl https://example.com mypage   (alias via is.gd only)
const B = require("../utils/bigPack");

function normalizeUrl(raw) {
    let u = String(raw || "").trim();
    if (!u) return null;
    if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
    try {
        const parsed = new URL(u);
        if (!parsed.hostname.includes(".")) return null;
        return parsed.toString();
    } catch (_e) { return null; }
}

async function shorten(url, alias) {
    // Primary: is.gd
    try {
        let api = `https://is.gd/create.php?format=simple&url=${encodeURIComponent(url)}`;
        if (alias) api += `&shorturl=${encodeURIComponent(alias)}`;
        const out = (await B.fetchText(api)).trim();
        if (/^https?:\/\/\S+$/.test(out)) return out;
        if (alias && /already exists|taken/i.test(out)) throw new Error("alias-taken");
        throw new Error(out.slice(0, 120) || "is.gd failed");
    } catch (e) {
        if (e.message === "alias-taken") throw e;
        // Fallback: tinyurl (no custom alias support on the free endpoint)
        const out = (await B.fetchText(
            `https://tinyurl.com/api-create.php?url=${encodeURIComponent(url)}`
        )).trim();
        if (/^https?:\/\/\S+$/.test(out)) return out;
        throw new Error("tinyurl failed");
    }
}

module.exports = B.safe("shorturl", "Shorten a link. Usage: .shorturl <url> [alias]", async (sock, msg, sender, args) => {
    if (!args.length) {
        return B.send(sock, msg, sender, "Usage: .shorturl <url> [custom-alias]\nExample: .shorturl https://example.com/very/long/link");
    }
    const url = normalizeUrl(args[0]);
    if (!url) return B.send(sock, msg, sender, "❌ That doesn't look like a valid link, friend. Example: .shorturl https://example.com/page");
    let alias = null;
    if (args[1]) {
        alias = String(args[1]).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 30);
        if (alias.length < 5) return B.send(sock, msg, sender, "❌ Custom alias must be at least 5 characters (letters/numbers).");
    }
    await sock.sendPresenceUpdate("composing", sender).catch(() => {});
    try {
        const short = await shorten(url, alias);
        return B.send(sock, msg, sender, `🔗 Short link:\n${short}\n\nOriginal: ${url}`);
    } catch (e) {
        if (e.message === "alias-taken") {
            return B.send(sock, msg, sender, `❌ Alias "${alias}" is already taken, try another one.`);
        }
        return B.send(sock, msg, sender, "❌ Could not shorten the link, please try again in a little while, friend.");
    }
});
module.exports.normalizeUrl = normalizeUrl;

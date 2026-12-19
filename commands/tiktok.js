// .tiktok — download a public TikTok video and send it (via .reel).
// Usage: .tiktok <tiktok link>
const B = require("../utils/bigPack");
const reel = require("./reel");

const HOSTS = new Set(["tiktok.com", "m.tiktok.com", "vm.tiktok.com", "vt.tiktok.com"]);

module.exports = B.safe("tiktok", "Download a public TikTok video. Usage: .tiktok <link>", async (sock, msg, sender, args) => {
    const m = (args || []).join(" ").match(/https?:\/\/[^\s]+/i);
    if (!m) {
        return B.send(sock, msg, sender,
            "🎵 Usage: .tiktok <tiktok link>\nExample: .tiktok https://www.tiktok.com/@user/video/1234567890\n" +
            "The short share link (vm.tiktok.com/...) works too, friend.");
    }
    let u;
    try { u = new URL(m[0].replace(/[)\]}>,.]+$/, "")); } catch (_e) {
        return B.send(sock, msg, sender, "❌ That link doesn't look right, friend. Send the full TikTok video link.");
    }
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    if (!HOSTS.has(host)) {
        return B.send(sock, msg, sender,
            `❌ .tiktok only accepts TikTok links, friend — this is a "${host}" link.\n` +
            "Use .video for other sites.");
    }
    const isShort = host === "vm.tiktok.com" || host === "vt.tiktok.com";
    if (!isShort && !/^\/@[^/]+\/video\/\d+/.test(u.pathname)) {
        return B.send(sock, msg, sender, "❌ That looks like a TikTok profile/page link, friend, not a video. Send a link to a single video (Share → Copy link).");
    }
    if (host === "m.tiktok.com") u.hostname = "www.tiktok.com";
    await sock.sendPresenceUpdate("composing", sender).catch(() => {});
    return reel.execute(sock, msg, sender, [u.toString()]);
});

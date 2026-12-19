// .video — download a public video from its link (YouTube/Instagram/
// Facebook/TikTok/X) and send it. Delegates to .reel's downloader.
// Usage: .video <video link>
const B = require("../utils/bigPack");
const reel = require("./reel");

const HOSTS = new Set([
    "youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be",
    "instagram.com", "facebook.com", "m.facebook.com", "web.facebook.com",
    "fb.watch", "tiktok.com", "vm.tiktok.com", "vt.tiktok.com",
    "x.com", "twitter.com",
]);

function firstUrl(args) {
    const m = (args || []).join(" ").match(/https?:\/\/[^\s]+/i);
    return m ? m[0].replace(/[)\]}>,.]+$/, "") : null;
}

module.exports = B.safe("video", "Download a public video (YouTube/Instagram/Facebook/TikTok/X). Usage: .video <link>", async (sock, msg, sender, args) => {
    const raw = firstUrl(args);
    if (!raw) {
        return B.send(sock, msg, sender,
            "🎬 Usage: .video <video link>\n" +
            "Example: .video https://www.youtube.com/watch?v=XXXX\n" +
            "Public video links from YouTube, Instagram, Facebook, TikTok and X work, friend.");
    }
    let u;
    try { u = new URL(raw); } catch (_e) {
        return B.send(sock, msg, sender, "❌ That link doesn't look right, friend. Send the full video link, like: .video https://www.youtube.com/watch?v=XXXX");
    }
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    if (!HOSTS.has(host)) {
        return B.send(sock, msg, sender,
            `❌ .video only accepts YouTube, Instagram, Facebook, TikTok or X links, friend — this is a "${host}" link.\n` +
            "If it's a direct .mp4 link, try .publicvideo.");
    }
    // Normalise hosts .reel's extractor doesn't know (music./web.).
    if (host === "music.youtube.com") u.hostname = "www.youtube.com";
    if (host === "web.facebook.com") u.hostname = "www.facebook.com";
    await sock.sendPresenceUpdate("composing", sender).catch(() => {});
    return reel.execute(sock, msg, sender, [u.toString()]);
});

// .publicvideo — download any PUBLIC video link and send it.
// Platform links (YouTube/Instagram/Facebook/TikTok/X) go through .reel;
// a direct public .mp4/.webm/.mov link is fetched here (16MB cap,
// private/local hosts refused). Private/login-walled videos won't work.
// Usage: .publicvideo <public video link>
const B = require("../utils/bigPack");
const reel = require("./reel");

const PLATFORM_HOSTS = new Set([
    "youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be",
    "instagram.com", "facebook.com", "m.facebook.com", "web.facebook.com",
    "fb.watch", "tiktok.com", "vm.tiktok.com", "vt.tiktok.com",
    "x.com", "twitter.com",
]);
const MAX_BYTES = 16 * 1024 * 1024;

// Refuse loopback/private/link-local hosts so the bot can't be pointed
// at internal addresses. (Hostname-only check; redirects re-checked.)
function isPrivateHost(host) {
    const h = host.toLowerCase().replace(/^\[|\]$/g,"").replace(/\.$/,"");
    if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) return true;
    const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (m) {
        const [a, b] = [Number(m[1]), Number(m[2])];
        return a === 0 || a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) ||
               (a === 192 && b === 168) || (a === 169 && b === 254) || a >= 224;
    }
    return h==="::1"||h==="::"||h.startsWith("fc")||h.startsWith("fd")||h.startsWith("fe8")||h.startsWith("fe9")||h.startsWith("fea")||h.startsWith("feb")||h.startsWith("::ffff:");
}

async function fetchDirectVideo(url) {
    let current = url;
    for (let hop = 0; hop <= 3; hop++) {
        const u = new URL(current);
        if (!/^https?:$/.test(u.protocol) || isPrivateHost(u.hostname)) {
            throw new Error("blocked host");
        }
        const res = await fetch(current, {
            redirect: "manual",
            signal: AbortSignal.timeout(120000),
            headers: { "User-Agent": "Mozilla/5.0 (compatible; GAY-Bot/1.0)" },
        });
        if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
            current = new URL(res.headers.get("location"), current).toString();
            continue;
        }
        if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
        const len = Number(res.headers.get("content-length") || 0);
        if (len > MAX_BYTES) throw new Error("too big");
        const chunks = [];
        let total = 0;
        for await (const chunk of res.body) {
            total += chunk.length;
            if (total > MAX_BYTES) throw new Error("too big");
            chunks.push(Buffer.from(chunk));
        }
        if (total < 1000) throw new Error("empty file");
        return Buffer.concat(chunks);
    }
    throw new Error("too many redirects");
}

module.exports = B.safe("publicvideo", "Download any public video link. Usage: .publicvideo <link>", async (sock, msg, sender, args) => {
    const m = (args || []).join(" ").match(/https?:\/\/[^\s]+/i);
    if (!m) {
        return B.send(sock, msg, sender,
            "🌐 Usage: .publicvideo <public video link>\n" +
            "Example: .publicvideo https://www.tiktok.com/@user/video/123\n" +
            "YouTube/Instagram/Facebook/TikTok/X or a direct .mp4 link — public videos only, friend; private ones will not work.");
    }
    let u;
    try { u = new URL(m[0].replace(/[)\]}>,.]+$/, "")); } catch (_e) {
        return B.send(sock, msg, sender, "❌ That link does not look right, friend. Send the full public video link.");
    }
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    if (PLATFORM_HOSTS.has(host)) {
        if (host === "music.youtube.com") u.hostname = "www.youtube.com";
        if (host === "web.facebook.com") u.hostname = "www.facebook.com";
        await sock.sendPresenceUpdate("composing", sender).catch(() => {});
        return reel.execute(sock, msg, sender, [u.toString()]);
    }
    if (isPrivateHost(u.hostname)) {
        return B.send(sock, msg, sender, "❌ That is a private/local address, friend — only public internet video links work.");
    }
    if (!/\.(mp4|webm|mov|m4v)$/i.test(u.pathname)) {
        return B.send(sock, msg, sender,
            `❌ I do not recognise this "${host}" link, friend.\n` +
            "Send a YouTube/Instagram/Facebook/TikTok/X link, or a direct public .mp4 link.");
    }
    await sock.sendPresenceUpdate("composing", sender).catch(() => {});
    await B.send(sock, msg, sender, "🌐 Downloading the public video, friend — please wait a moment...");
    try {
        const buf = await fetchDirectVideo(u.toString());
        const ext = (u.pathname.match(/\.(mp4|webm|mov|m4v)$/i) || [])[1].toLowerCase();
        await sock.sendMessage(sender, {
            video: buf,
            mimetype: ext === "webm" ? "video/webm" : ext === "mov" ? "video/quicktime" : "video/mp4",
            caption: "🌐 Here you go — your public video!",
        }, { quoted: msg });
    } catch (e) {
        console.error("[publicvideo] direct download failed:", e && e.message);
        const note = /too big/i.test((e && e.message) || "")
            ? "❌ This video is larger than 16MB, friend, so I cannot send it on WhatsApp."
            : "❌ This public video could not be downloaded, friend — the link may be private/expired, or the server blocked it.";
        return B.send(sock, msg, sender, note);
    }
});

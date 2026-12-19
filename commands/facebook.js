// .facebook — download a public Facebook reel/video/post (via .reel).
// Usage: .facebook <facebook link>
const B = require("../utils/bigPack");
const reel = require("./reel");

const HOSTS = new Set(["facebook.com", "m.facebook.com", "web.facebook.com", "fb.watch", "fb.com"]);

module.exports = B.safe("facebook", "Download a public Facebook reel/video. Usage: .facebook <link>", async (sock, msg, sender, args) => {
    const m = (args || []).join(" ").match(/https?:\/\/[^\s]+/i);
    if (!m) {
        return B.send(sock, msg, sender,
            "📘 Usage: .facebook <video link>\nExample: .facebook https://www.facebook.com/reel/XXXX\n" +
            "An fb.watch share link also works. Only public videos can be downloaded.");
    }
    let u;
    try { u = new URL(m[0].replace(/[)\]}>,.]+$/, "")); } catch (_e) {
        return B.send(sock, msg, sender, "❌ That link does not look valid. Please send the full Facebook video link.");
    }
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    if (!HOSTS.has(host)) {
        return B.send(sock, msg, sender,
            `❌ .facebook only accepts Facebook links — this is a "${host}" link.\n` +
            "Use .video for other sites.");
    }
    if (host !== "fb.watch" && !/^\/(reel|watch|share|photo|story\.php)/.test(u.pathname) &&
        !/^\/[^/]+\/(videos|posts)\//.test(u.pathname)) {
        return B.send(sock, msg, sender, "❌ That looks like a Facebook profile/page link, not a video. Send a link to a specific reel/video (Share → Copy link).");
    }
    // Normalise to shapes .reel's extractor handles.
    if (host === "web.facebook.com" || host === "fb.com") u.hostname = "www.facebook.com";
    await sock.sendPresenceUpdate("composing", sender).catch(() => {});
    return reel.execute(sock, msg, sender, [u.toString()]);
});

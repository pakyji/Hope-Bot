// .instagram — download a public Instagram reel/post video (via .reel).
// Usage: .instagram <instagram reel/post link>
const B = require("../utils/bigPack");
const reel = require("./reel");

module.exports = B.safe("instagram", "Download a public Instagram reel/post. Usage: .instagram <link>", async (sock, msg, sender, args) => {
    const m = (args || []).join(" ").match(/https?:\/\/[^\s]+/i);
    if (!m) {
        return B.send(sock, msg, sender,
            "📸 Usage: .instagram <reel link>\nExample: .instagram https://www.instagram.com/reel/XXXX/\n" +
            "Only public reels/posts can be downloaded.");
    }
    let u;
    try { u = new URL(m[0].replace(/[)\]}>,.]+$/, "")); } catch (_e) {
        return B.send(sock, msg, sender, "❌ That link does not look valid. Send the full Instagram reel link.");
    }
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    if (host !== "instagram.com") {
        return B.send(sock, msg, sender,
            `❌ .instagram only accepts Instagram links — this is a "${host}" link.\n` +
            "Use .video for other sites.");
    }
    if (!/^\/(reel|p|share\/reel|stories)\//.test(u.pathname)) {
        return B.send(sock, msg, sender, "❌ This looks like an Instagram profile/page link, not a reel. Send a link to a specific reel or post (Share → Copy link).");
    }
    await sock.sendPresenceUpdate("composing", sender).catch(() => {});
    return reel.execute(sock, msg, sender, [u.toString()]);
});

// .ytmp4 — download a YouTube video as MP4 and send it.
// Accepts watch/shorts/live/embed/youtu.be links, delegates to .reel.
// Usage: .ytmp4 <youtube link>
const B = require("../utils/bigPack");
const reel = require("./reel");

const HOSTS = new Set(["youtube.com", "m.youtube.com", "music.youtube.com", "youtube-nocookie.com", "youtu.be"]);

// Pull the 11-char video id out of any common YouTube link shape.
function youtubeId(u) {
    const v = u.searchParams.get("v");
    if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
    const m = u.pathname.match(/\/(?:shorts|live|embed|v)\/([A-Za-z0-9_-]{11})/) ||
              u.pathname.match(/^\/([A-Za-z0-9_-]{11})\/?$/);
    return m ? m[1] : null;
}

module.exports = B.safe("ytmp4", "Download a YouTube video as MP4. Usage: .ytmp4 <youtube link>", async (sock, msg, sender, args) => {
    const m = (args || []).join(" ").match(/https?:\/\/[^\s]+/i);
    if (!m) {
        return B.send(sock, msg, sender,
            "🎬 Usage: .ytmp4 <youtube link>\nExample: .ytmp4 https://www.youtube.com/watch?v=XXXX\nA Shorts link works too.");
    }
    let u;
    try { u = new URL(m[0].replace(/[)\]}>,.]+$/, "")); } catch (_e) {
        return B.send(sock, msg, sender, "❌ That link does not look right. Send the full YouTube video link.");
    }
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    if (!HOSTS.has(host)) {
        return B.send(sock, msg, sender,
            `❌ .ytmp4 only accepts YouTube links — this is a "${host}" link.\n` +
            "Use .video for other sites.");
    }
    const id = youtubeId(u);
    if (!id) {
        return B.send(sock, msg, sender, "❌ No video found in that YouTube link (it looks like a channel/playlist link). Send a link to a single video or Short.");
    }
    await sock.sendPresenceUpdate("composing", sender).catch(() => {});
    // Canonical watch URL — the shape .reel's extractor/download handles.
    return reel.execute(sock, msg, sender, [`https://www.youtube.com/watch?v=${id}`]);
});

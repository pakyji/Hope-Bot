// .ytmp3 — YouTube audio as MP3 (m4a if the host has no ffmpeg).
// Given a link: that video's audio (tools.downloadAudio). Given a
// name: search for the song (tools.download_song).
// Usage: .ytmp3 <youtube link>  |  .ytmp3 <song name>
const fs = require("node:fs");
const B = require("../utils/bigPack");
const tools = require("../tools");

const HOSTS = new Set(["youtube.com", "m.youtube.com", "music.youtube.com", "youtube-nocookie.com", "youtu.be"]);

function youtubeId(u) {
    const v = u.searchParams.get("v");
    if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
    const m = u.pathname.match(/\/(?:shorts|live|embed|v)\/([A-Za-z0-9_-]{11})/) ||
              u.pathname.match(/^\/([A-Za-z0-9_-]{11})\/?$/);
    return m ? m[1] : null;
}

module.exports = B.safe("ytmp3", "YouTube audio as MP3. Usage: .ytmp3 <youtube link> or .ytmp3 <song name>", async (sock, msg, sender, args) => {
    const text = (args || []).join(" ").trim();
    if (!text) {
        return B.send(sock, msg, sender,
            "🎵 Usage: .ytmp3 <youtube link>\nExample: .ytmp3 https://www.youtube.com/watch?v=XXXX\n" +
            "Or type a song name: .ytmp3 Gumrah Bohemia");
    }
    const m = text.match(/https?:\/\/[^\s]+/i);
    if (!m) {
        // Plain words = song name search; download_song sends audio itself.
        await sock.sendPresenceUpdate("composing", sender).catch(() => {});
        await B.send(sock, msg, sender, `🎵 "${text.slice(0, 80)}" searching, please wait a moment...`);
        const result = await tools.download_song({ query: text }, { sock, groupJid: sender });
        return B.send(sock, msg, sender, result || "🎵 Song sent!");
    }
    let u;
    try { u = new URL(m[0].replace(/[)\]}>,.]+$/, "")); } catch (_e) {
        return B.send(sock, msg, sender, "❌ That link does not look right. Send the full YouTube video link, or type a song name.");
    }
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    if (!HOSTS.has(host)) {
        return B.send(sock, msg, sender,
            `❌ .ytmp3 only accepts YouTube links — this is a "${host}" link.\n` +
            "For video use .video; for a song type its name: .ytmp3 <song name>");
    }
    const id = youtubeId(u);
    if (!id) {
        return B.send(sock, msg, sender, "❌ No video found in that YouTube link (it looks like a channel/playlist link). Send a link to a single video.");
    }
    await sock.sendPresenceUpdate("composing", sender).catch(() => {});
    await B.send(sock, msg, sender, "🎵 Extracting the audio, please wait a moment...");
    let out = null;
    try {
        // downloadAudio(url) -> { path, size, ext }; throws on failure.
        out = await tools.downloadAudio(`https://www.youtube.com/watch?v=${id}`);
        const ext = (out.ext || "mp3").toLowerCase();
        await sock.sendMessage(sender, {
            audio: fs.readFileSync(out.path),
            mimetype: ext === "mp3" ? "audio/mpeg" : "audio/mp4",
            fileName: `youtube-${id}.${ext}`,
        }, { quoted: msg });
    } catch (e) {
        console.error("[ytmp3] downloadAudio failed:", e && e.message);
        const note = /too big/i.test((e && e.message) || "")
            ? "❌ This audio is larger than 16MB and cannot be sent on WhatsApp. Try a shorter video."
            : "❌ Audio download failed — the video may be private or YouTube blocked it. Try again in a little while.";
        return B.send(sock, msg, sender, note);
    } finally {
        if (out && out.path) { try { fs.unlinkSync(out.path); } catch (_e) {} }
    }
});

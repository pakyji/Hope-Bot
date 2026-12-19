// .spotify — Download a song from a Spotify link.
// Get the title via Spotify oEmbed, then send the MP3 with download_song.
// Usage: .spotify <open.spotify.com track link>
const B = require("../utils/bigPack");
const { download_song } = require("../tools");

module.exports = B.safe("spotify", "Download a song from a Spotify link. Usage: .spotify <spotify track link>", async (sock, msg, sender, args) => {
    const input = args.join(" ").trim();
    const match = input.match(/https?:\/\/open\.spotify\.com\/(?:intl-[a-z]{2}\/)?track\/[A-Za-z0-9]+[^\s]*/i);
    if (!match) {
        return B.send(sock, msg, sender, "🎧 Usage: .spotify <Spotify track link>\nExample: .spotify https://open.spotify.com/track/xxxx");
    }
    const url = match[0];
    await sock.sendPresenceUpdate("composing", sender).catch(() => {});
    let title = "";
    try {
        const data = await B.fetchJson(`https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`);
        title = String((data && data.title) || "").trim();
        const author = String((data && data.author_name) || "").trim();
        if (title && author && !title.toLowerCase().includes(author.toLowerCase())) title = `${author} - ${title}`;
    } catch (_e) {
        return B.send(sock, msg, sender, "❌ Couldn't get the song name from that Spotify link, friend. Check the link and try again.");
    }
    if (!title) return B.send(sock, msg, sender, "❌ Couldn't get the song name from that Spotify link, friend.");
    await B.send(sock, msg, sender, `🎧 Spotify: *${title}*\nDownloading, please wait a moment...`);
    // download_song sends the audio itself; it returns a status string.
    const result = await download_song({ query: title }, { sock, groupJid: sender });
    return B.send(sock, msg, sender, result || "🎵 Song sent!");
});

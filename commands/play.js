// .play — download a song as MP3 and send it. Usage: .play <song name>
const B = require("../utils/bigPack");
const { download_song } = require("../tools");

module.exports = B.safe("play", "Play/download a song as MP3. Usage: .play <song name>", async (sock, msg, sender, args) => {
    const query = args.join(" ").trim();
    if (!query) return B.send(sock, msg, sender, "🎵 Usage: .play <song name>\nExample: .play Gumrah Bohemia");
    await sock.sendPresenceUpdate("composing", sender).catch(() => {});
    await B.send(sock, msg, sender, `🎵 Searching for "${query}", friend, please wait a moment...`);
    // download_song sends the audio itself; it returns a status string.
    const result = await download_song({ query }, { sock, groupJid: sender });
    return B.send(sock, msg, sender, result || "🎵 Song sent!");
});

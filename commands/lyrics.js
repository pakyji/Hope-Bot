// .lyrics — song lyrics via the free lyrics.ovh API.
// Usage: .lyrics <artist> - <title>   Example: .lyrics Bohemia - Gumrah
const B = require("../utils/bigPack");

module.exports = B.safe("lyrics", "Get song lyrics. Usage: .lyrics <artist> - <title>", async (sock, msg, sender, args) => {
    const input = args.join(" ").trim();
    const dash = input.indexOf(" - ");
    if (!input || dash < 1) {
        return B.send(sock, msg, sender, "🎤 Usage: .lyrics <artist> - <title>\nExample: .lyrics Bohemia - Gumrah");
    }
    const artist = input.slice(0, dash).trim();
    const title = input.slice(dash + 3).trim();
    if (!artist || !title) {
        return B.send(sock, msg, sender, "🎤 Usage: .lyrics <artist> - <title>\nExample: .lyrics Bohemia - Gumrah");
    }
    await sock.sendPresenceUpdate("composing", sender).catch(() => {});
    let data;
    try {
        data = await B.fetchJson(
            `https://api.lyrics.ovh/v1/${encodeURIComponent(artist)}/${encodeURIComponent(title)}`
        );
    } catch (_e) {
        return B.send(sock, msg, sender, `❌ No lyrics found for "${artist} - ${title}". Check the name and try again.`);
    }
    const lyrics = String((data && data.lyrics) || "").replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim();
    if (!lyrics) {
        return B.send(sock, msg, sender, `❌ No lyrics found for "${artist} - ${title}".`);
    }
    return B.send(sock, msg, sender, `🎤 *${artist} - ${title}*\n\n${lyrics}`);
});

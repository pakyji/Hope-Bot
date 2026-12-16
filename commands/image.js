// .image — send a picture for a search term (Openverse, free, no key).
// Example: .image eagle  |  .image sunset beach
async function findImage(query) {
    const res = await fetch(
        "https://api.openverse.org/v1/images/?q=" + encodeURIComponent(query) + "&page_size=3",
        { headers: { "User-Agent": "HopeBot/1.0" }, signal: AbortSignal.timeout(15000) });
    if (!res.ok) return null;
    const d = await res.json();
    const results = (d && d.results) || [];
    for (const r of results) {
        if (r.url && /^https?:\/\//.test(r.url)) return { url: r.url, title: r.title || query };
    }
    return null;
}

module.exports = {
    name: "image",
    description: "Send a picture for a search term. Usage: .image <what to show>",
    async execute(sock, msg, sender, args) {
        if (!args.length) {
            return await sock.sendMessage(sender, {
                text: "Usage: .image <what to show>\nExample: .image eagle"
            }, { quoted: msg });
        }
        try {
            await sock.sendPresenceUpdate("composing", sender);
            const query = args.join(" ");
            const img = await findImage(query);
            if (!img) {
                return await sock.sendMessage(sender, {
                    text: `❌ No picture found for "${query}". Try another word.`
                }, { quoted: msg });
            }
            return await sock.sendMessage(sender, {
                image: { url: img.url },
                caption: `🖼️ ${img.title}`
            }, { quoted: msg });
        } catch (error) {
            console.error("Image command error:", error);
            await sock.sendMessage(sender, { text: "❌ Couldn't fetch a picture. Try again in a bit." }, { quoted: msg });
        }
    }
};

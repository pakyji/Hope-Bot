// .documentary — documentary script/plan on a topic.
// Usage: .documentary <topic>   e.g. .documentary the history of London
const B = require("../utils/bigPack");

module.exports = B.safe("documentary", "Documentary script. Usage: .documentary <topic>", async (sock, msg, sender, args) => {
    const topic = args.join(" ").trim();
    if (!topic) return B.send(sock, msg, sender, "🎥 Usage: `.documentary <topic>`\nExample: `.documentary the mountains of Canada`");
    return B.aiReply(sock, msg, sender,
        `Write a short documentary script/plan on: ${topic}\n\n` +
        "Structure: 🎥 Title, one-line hook, then 4-6 scenes. Each scene: 'Scene N — <title>', " +
        "🎙️ Narration: 2-3 lines the narrator would speak, 🎞️ Visuals: what to show (B-roll/shots), 🎵 Music/mood: one line. " +
        "End with a closing line and a short list of facts to verify before publishing. " +
        "Facts must be careful: do not invent statistics, dates or quotes — if unsure, phrase generally and list it under 'verify'. " +
        "Keep total under ~4000 characters for WhatsApp. Reply in English only.",
        "You are Hope Bot, friendly WhatsApp documentary writer. Accurate, no invented stats/dates/quotes.");
});

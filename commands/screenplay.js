// .screenplay — short AI screenplay/script from an idea.
// Usage: .screenplay <idea>   e.g. .screenplay a funny scene about two friends betraying each other
const B = require("../utils/bigPack");

module.exports = B.safe("screenplay", "Write a short screenplay. Usage: .screenplay <idea>", async (sock, msg, sender, args) => {
    const idea = args.join(" ").trim();
    if (!idea) return B.send(sock, msg, sender, "🎬 Usage: `.screenplay <idea>`\nExample: `.screenplay a boy looking for a job in London, funny + emotional`");
    return B.aiReply(sock, msg, sender,
        `Write a short screenplay based on this idea: ${idea}\n\n` +
        "Structure: 🎬 Title, one-line logline, characters (name + one line each), then 3-5 scenes. " +
        "Each scene: scene heading (INT./EXT. PLACE - DAY/NIGHT), 1-2 lines of action/description, then dialogue as 'NAME: line'. " +
        "Give it a clear beginning, conflict and ending — a complete mini-story, not disconnected scenes. " +
        "Keep total under ~4000 characters so it fits WhatsApp; end with one line offering to continue/expand it. " +
        "Write in English only. Original story only.",
        "You are Hope Bot, friendly WhatsApp screenwriter. Complete mini-story with real dialogue, no fake claims.");
});

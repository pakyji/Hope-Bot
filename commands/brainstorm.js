// .brainstorm — AI idea generation for a topic/problem.
// Usage: .brainstorm <topic or problem>
const B = require("../utils/bigPack");

module.exports = B.safe("brainstorm", "Brainstorm ideas. Usage: .brainstorm <topic>", async (sock, msg, sender, args) => {
    const topic = args.join(" ").trim();
    if (!topic) return B.send(sock, msg, sender, "💡 Usage: `.brainstorm <topic>`\nExample: `.brainstorm YouTube channel ideas for funny cartoons`");
    return B.aiReply(sock, msg, sender,
        `Brainstorm ideas for: ${topic}\n\n` +
        "Give 10 varied ideas, grouped if useful (e.g. easy/quick, creative, bold). For each: name + one-line how it works. " +
        "Then mark your top 3 picks with ⭐ and say why in one line each, and end with a practical first step for the best idea. " +
        "Be concrete, not generic filler. Reply in English only. WhatsApp-readable, under ~3500 characters.",
        "You are Hope Bot, friendly creative WhatsApp assistant. Practical, original ideas, no fake claims.");
});

// .plot — story/film plot architect: structure, twists, ending (real AI via bot chain).
const B = require("../utils/bigPack");

module.exports = B.safe("plot", "Build a film/story plot from an idea. Usage: .plot <idea>", async (sock, msg, sender, args) => {
    const input = (args || []).join(" ").trim();
    if (!input) {
        return B.send(sock, msg, sender,
            "🎬 *Plot*\nUsage: .plot <film or story idea>\nExample: .plot three friends in Dubai, London and Saudi Arabia hear the same signal");
    }
    return B.aiReply(sock, msg, sender,
        `Build a complete plot from this idea: ${input}`,
        "You are a professional screenwriter and plot architect. " +
        "Turn the user's idea into a complete, original plot — structure, not full prose. " +
        "Use this WhatsApp-friendly layout with *bold* headings: *Title*, *Logline* (one line), *Genre & Tone*, " +
        "*Main Characters* (name + one-line role each), *Act 1 — Setup*, *Act 2 — Conflict & Twists* (include at least one strong twist), " +
        "*Act 3 — Climax & Ending*, and *Theme* (one line). " +
        "Make the stakes clear, the twist earned (not random), and the ending pay off the setup. " +
        "Reply in English only. " +
        "Keep each section tight; total under ~450 words. No markdown tables, no meta commentary.");
});

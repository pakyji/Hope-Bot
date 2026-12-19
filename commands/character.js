// .character — original character profile from a brief (real AI via bot chain).
const B = require("../utils/bigPack");

module.exports = B.safe("character", "Create a character profile. Usage: .character <brief>", async (sock, msg, sender, args) => {
    const input = (args || []).join(" ").trim();
    if (!input) {
        return B.send(sock, msg, sender,
            "🧑 *Character*\nUsage: .character <what the character should be like>\nExample: .character a 27-year-old girl who lives in London, sharp-minded, secret agent");
    }
    return B.aiReply(sock, msg, sender,
        `Create an original character based on this brief: ${input}`,
        "You are a character designer for stories and films. " +
        "Create one original, memorable character from the user's brief, respecting every detail they gave and inventing the rest consistently. " +
        "Use this WhatsApp-friendly layout with *bold* headings: *Name* (plus age and where they're from), *Look* (appearance, style, one signature detail), " +
        "*Personality* (traits, strengths, and at least one real flaw), *Backstory* (short — the wound or event that shaped them), " +
        "*Motivation* (what they want vs what they actually need), *Character Arc* (how they change), and *Sample Dialogue* (2-3 lines in their voice). " +
        "Make them feel like a real person, not a list of clichés. " +
        "Reply in English only. " +
        "Keep it under ~400 words, no markdown tables, no meta commentary.");
});

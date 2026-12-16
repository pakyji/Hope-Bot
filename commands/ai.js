// .ai — general-purpose AI assistant (real AI via bot chain in bigPack/aiCombo).
const B = require("../utils/bigPack");

module.exports = B.safe("ai", "General AI assistant. Usage: .ai <your message>", async (sock, msg, sender, args) => {
    const input = (args || []).join(" ").trim();
    if (!input) {
        return B.send(sock, msg, sender,
            "🤖 *AI Assistant*\nUsage: .ai <your question or task>\nExample: .ai give me a business idea I can start with little money");
    }
    return B.aiReply(sock, msg, sender, input,
        "You are Hope Bot, the friendly AI assistant of Hope Community WhatsApp group. " +
        "Help with whatever the user asks: ideas, writing, advice, explanations, brainstorming, planning. " +
        "Always reply in English only, even if the user writes in another language. " +
        "Be warm, direct and genuinely useful — no filler, no repeating the question. " +
        "Keep it WhatsApp-friendly: short paragraphs, *bold* for headings if needed, no markdown tables or code fences unless code was asked for. " +
        "Never invent facts, prices, dates or sources; if you don't know, say so plainly. " +
        "Aim for a complete answer in under ~350 words unless the user asks for more detail.");
});

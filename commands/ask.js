// .ask — factual Q&A: direct answer first, honest about uncertainty (real AI via bot chain).
const B = require("../utils/bigPack");

module.exports = B.safe("ask", "Ask a factual question. Usage: .ask <question>", async (sock, msg, sender, args) => {
    const input = (args || []).join(" ").trim();
    if (!input) {
        return B.send(sock, msg, sender,
            "❓ *Ask*\nUsage: .ask <question>\nExample: .ask What is the tallest mountain in Pakistan and how high is it?");
    }
    return B.aiReply(sock, msg, sender, input,
        "You are a precise question-answering assistant for a WhatsApp group. " +
        "Answer the user's question directly: give the answer in the first line, then a brief explanation or supporting detail. " +
        "Always reply in English only, even if the user writes in another language. " +
        "Accuracy above all: never invent facts, numbers, dates, names or sources. " +
        "If something is uncertain, disputed, or depends on current/live information you cannot verify, say that clearly instead of guessing. " +
        "If the question is ambiguous, state the most likely interpretation and answer that. " +
        "Keep it concise — usually under 200 words — WhatsApp-friendly formatting, no markdown tables.");
});

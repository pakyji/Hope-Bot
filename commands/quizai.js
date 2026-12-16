// .quizai — AI quiz (MCQs, answers at the bottom).
// Usage: .quizai [topic] [number 1-10]   e.g. .quizai cricket 5
const B = require("../utils/bigPack");

module.exports = B.safe("quizai", "AI quiz. Usage: .quizai [topic] [1-10]", async (sock, msg, sender, args) => {
    let count = 5;
    const words = [...args];
    const last = words[words.length - 1];
    if (last && /^\d{1,2}$/.test(last)) {
        count = Math.min(10, Math.max(1, parseInt(last, 10)));
        words.pop();
    }
    const topic = words.join(" ").trim() || "general knowledge (fun mix)";
    return B.aiReply(sock, msg, sender,
        `Make a ${count}-question multiple-choice quiz on: ${topic}\n\n` +
        "Format each question as:\nQ1. <question>\nA) ...  B) ...  C) ...  D) ...\n" +
        "Mix easy and medium difficulty, only one correct answer each, facts must be correct — if unsure about a fact, pick a question you are sure about instead. " +
        "Do NOT show answers next to questions. After all questions, add a clear separator line '——— Answers below — try them yourself first ———' " +
        "then the answer key like '1-B, 2-A' with a one-line explanation each. " +
        "Reply in English only. WhatsApp-readable.",
        "You are Hope Bot, friendly WhatsApp quiz master. Accurate facts only, no invented facts.");
});

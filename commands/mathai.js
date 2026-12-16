// .mathai — AI maths solver with steps.
// Usage: .mathai <problem>   e.g. .mathai 15% of 2400, .mathai solve x^2-5x+6=0
const B = require("../utils/bigPack");

module.exports = B.safe("mathai", "Solve maths step by step. Usage: .mathai <problem>", async (sock, msg, sender, args) => {
    const problem = args.join(" ").trim();
    if (!problem) return B.send(sock, msg, sender, "🧮 Usage: `.mathai <problem>`\nExamples: `.mathai 15% of 2400` · `.mathai solve x^2 - 5x + 6 = 0`");
    return B.aiReply(sock, msg, sender,
        `Maths problem: ${problem}\n\n` +
        "Solve it step by step, showing each step clearly with simple language. Double-check your arithmetic before answering. " +
        "End with the final answer on its own line like: ✅ Answer: <answer> (with units if any). " +
        "If the problem is ambiguous or missing information, state your assumption clearly first instead of guessing silently. " +
        "If it is not actually a maths problem, say so politely in one line. " +
        "Reply in English only. WhatsApp-readable plain text, no LaTeX.",
        "You are Hope Bot, friendly WhatsApp maths tutor. Careful arithmetic, clear steps, no fake certainty.");
});

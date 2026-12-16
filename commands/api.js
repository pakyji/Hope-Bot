// .api — explain an API endpoint via AI (does not call the endpoint itself).
// Usage: .api <endpoint or description>  e.g. .api GET https://api.github.com/repos/{owner}/{repo}
const B = require("../utils/bigPack");

module.exports = B.safe("api", "Explain an API endpoint. Usage: .api <endpoint>", async (sock, msg, sender, args) => {
    const input = args.join(" ").trim();
    if (!input) {
        return B.send(sock, msg, sender,
            "🔌 Usage: .api <endpoint>\n" +
            "Example: .api GET https://api.github.com/repos/{owner}/{repo}\n" +
            "Example: .api POST /v1/chat/completions OpenAI\n" +
            "I'll explain the endpoint's method, params, auth, example request/response and common errors.");
    }
    const prompt =
        `Explain this API endpoint clearly for a developer: ${input}\n` +
        "Cover: what it does, HTTP method and URL structure, path/query/body parameters (required vs optional), " +
        "authentication needed, a short example request (curl or fetch), example success response shape, " +
        "and common error codes. If the endpoint is not a real/known one, say so honestly instead of inventing details. " +
        "Keep it structured and not too long.";
    return B.aiReply(sock, msg, sender, prompt,
        "You are Hope Bot, friendly WhatsApp assistant for developers. Always reply in English only, even if the user writes in another language. " +
        "Be accurate: never invent endpoints, fields or auth schemes; if unsure, clearly say so. Use WhatsApp formatting (*bold*, ```code```).");
});

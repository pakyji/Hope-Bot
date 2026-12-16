// .research — web search (tools.web_search) + AI summary.
// Safe-fail: if search is unavailable/empty, AI answers from general
// knowledge and must clearly say live sources could not be checked.
// Note: web_search returns title+snippet text only (no URLs), so the
// summary must not invent links or citations.
// Usage: .research <topic/question>
const B = require("../utils/bigPack");

module.exports = B.safe("research", "Research a topic with web search + AI summary. Usage: .research <topic>", async (sock, msg, sender, args) => {
    const query = args.join(" ").trim();
    if (!query) return B.send(sock, msg, sender, "🔎 Usage: `.research <topic>`\nExample: `.research GTA 6 release date latest news`");

    let results = "";
    try {
        const tools = require("../tools");
        if (tools && typeof tools.web_search === "function") {
            results = String(await tools.web_search({ query }) || "").trim();
        }
    } catch (e) {
        console.log("[research] web_search failed:", e.message);
        results = "";
    }
    const searchFailed = !results || /couldn't search|could not search|what should i search/i.test(results);

    const system = "You are Hope Bot, friendly WhatsApp research assistant. Reply in English only. Be accurate, structured, no fake claims, no invented links/dates/numbers.";
    if (searchFailed) {
        return B.aiReply(sock, msg, sender,
            `Research topic: ${query}\n\nLive web search is unavailable right now, so answer from general knowledge only. ` +
            "Start with one honest line that live/latest sources could not be checked, so recent facts may be outdated. " +
            "Then give: short summary, key points (bullets), and what to verify. Do not invent URLs, dates or statistics.",
            system);
    }
    return B.aiReply(sock, msg, sender,
        `Research topic: ${query}\n\nWeb search snippets (title + short description only, no URLs available):\n${results.slice(0, 3000)}\n\n` +
        "Write a clear research summary in English only: 1) short answer/summary, 2) key findings as bullets, " +
        "3) anything uncertain or conflicting between snippets, 4) conclusion/next step. " +
        "Base claims on these snippets; where you add general knowledge, keep it clearly separate. " +
        "Do NOT invent URLs, source names, dates or numbers that are not in the snippets. Keep it WhatsApp-readable, under ~3500 characters.",
        system);
});

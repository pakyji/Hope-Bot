// .search — live web search (Bing RSS first, DuckDuckGo lite + Google News RSS fallbacks).
// Example: .search GTA 6 release date  |  .search Pakistan vs India score
const { web_search } = require("../tools");

module.exports = {
    name: "search",
    description: "Search the live web. Usage: .search <your question>",
    async execute(sock, msg, sender, args) {
        if (!args.length) {
            return await sock.sendMessage(sender, {
                text: "Usage: .search <your question>\nExample: .search GTA 6 release date"
            }, { quoted: msg });
        }
        try {
            await sock.sendPresenceUpdate("composing", sender);
            const out = await web_search({ query: args.join(" ") });
            return await sock.sendMessage(sender, {
                text: `🔍 Search: ${args.join(" ")}\n\n${out}`
            }, { quoted: msg });
        } catch (error) {
            console.error("Search command error:", error);
            await sock.sendMessage(sender, { text: "❌ Search failed. Try again in a bit." }, { quoted: msg });
        }
    }
};

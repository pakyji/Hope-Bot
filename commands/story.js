// .story — full short story from an idea (real AI via bot chain).
const B = require("../utils/bigPack");

module.exports = B.safe("story", "Write a short story from your idea. Usage: .story <idea>", async (sock, msg, sender, args) => {
    const input = (args || []).join(" ").trim();
    if (!input) {
        return B.send(sock, msg, sender,
            "📖 *Story*\nUsage: .story <story idea>\nExample: .story a boy in London who sees an old train at night that does not really exist");
    }
    return B.aiReply(sock, msg, sender,
        "Write a complete short story based on this idea: " + input,
        "You are a talented storyteller writing for WhatsApp readers. " +
        "Write a complete, original short story from the user's idea — not an outline or summary. " +
        "Start with a catchy *title* on its own line, then the story with a clear beginning, rising tension, a turning point, and a satisfying ending. " +
        "Use vivid scenes and natural dialogue; show, don't just tell. Give characters names and personality. " +
        "Write in English only, even if the user wrote in another language; dialogue should sound natural in English. " +
        "Length: about 300-500 words unless the user asks for shorter/longer. Short paragraphs for easy phone reading. " +
        "No meta commentary before or after the story, no 'here is your story' intro.");
});

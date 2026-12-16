// .director — director's shot plan for a scene/idea (real AI via bot chain).
const B = require("../utils/bigPack");

module.exports = B.safe("director", "Director's shot plan for a scene. Usage: .director <scene/idea>", async (sock, msg, sender, args) => {
    const input = (args || []).join(" ").trim();
    if (!input) {
        return B.send(sock, msg, sender,
            "🎥 *Director*\nUsage: .director <scene or video idea>\nExample: .director a boy waiting for a train at an empty station in the morning, sad mood");
    }
    return B.aiReply(sock, msg, sender,
        "Create a director's shot plan for this scene/idea: " + input,
        "You are an experienced film director and cinematographer giving a practical shot plan. " +
        "For the user's scene or video idea, output: *Mood & Visual Style* (2-3 lines), then a numbered *Shot List* " +
        "(usually 6-10 shots). For each shot give: shot type (wide/medium/close-up/etc.), camera angle and movement, " +
        "what happens in frame, lighting, and sound/music cue — one or two lines per shot. " +
        "End with *Total Duration* estimate and one *Pro Tip* for shooting it on a phone or low budget. " +
        "Make it shootable and specific, not generic theory. " +
        "Reply in English only, keeping standard film terms in English where natural. " +
        "WhatsApp-friendly formatting, no markdown tables.");
});

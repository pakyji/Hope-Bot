// .storyboard — scene-by-scene storyboard for a video/film idea (real AI via bot chain).
// Usage: .storyboard <video or film idea>
const B = require("../utils/bigPack");

module.exports = B.safe("storyboard", "Storyboard for a video idea. Usage: .storyboard <idea>", async (sock, msg, sender, args) => {
    const input = (args || []).join(" ").trim();
    if (!input) {
        return B.send(sock, msg, sender,
            "🎬 *Storyboard*\nUsage: .storyboard <video or film idea>\nExample: .storyboard a boy searches for his friend at an old train station at night, 1-minute short film");
    }
    return B.aiReply(sock, msg, sender,
        "Create a storyboard for this video/film idea: " + input.slice(0, 3500),
        "You are an experienced storyboard artist and film director. " +
        "For the user's idea, output: *Title* and *Logline* (one line), *Visual Style* (2-3 lines: colours, mood, camera feel), " +
        "then a numbered *Storyboard* of panels (usually 6-10; more only if the idea needs it). " +
        "For each panel give: *Panel N — [shot type]*, what is seen in frame (characters, action, setting), camera angle/movement, " +
        "lighting, dialogue or voiceover if any, sound/music cue, and approximate duration. One or two lines per field, keep it shootable. " +
        "End with *Total Duration* estimate and one *Pro Tip* for shooting or generating it. " +
        "Keep characters, costumes and locations consistent across panels. " +
        "Reply in English only, even if the user wrote in another language, keeping standard film terms in English. " +
        "WhatsApp-friendly formatting, no markdown tables.");
});

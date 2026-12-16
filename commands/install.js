// .install [name] — owner only. HONEST REFUSAL: no arbitrary code/package
// install from chat (that is remote code execution by design). Explains the
// vetted route instead. The argument is only echoed back sanitised; nothing
// is downloaded, written, or executed.
const B = require("../utils/bigPack");

module.exports = B.safe("install", "How to add a command safely (owner only). Usage: .install [name]", async (sock, msg, sender, args) => {
    if (!(await B.requireOwner(sock, msg, sender))) return;
    const name = String(args.join(" ") || "").replace(/[^\w .@/-]/g, "").slice(0, 60).trim();

    return B.send(sock, msg, sender,
        "📦 *Install — not from chat*\n\n" +
        (name ? `You asked for: *${name}*\n\n` : "") +
        "I do *not* install any package or code from a WhatsApp message — " +
        "that is a direct remote-code-execution door, and it should not be opened even in the owner's name.\n\n" +
        "*The safe way:*\n" +
        "1. Review the command's .js file first (what it does, where it connects)\n" +
        "2. Deploy/upload the file to the commands/ folder\n" +
        "3. If there is a new npm dependency, add it to package.json and install it on the host\n" +
        "4. Load-check with .pluginreload, then .restart — only then will the command go live\n\n" +
        "Send the file and I will review it and tell you whether it is safe.");
});

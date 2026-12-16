// .update — owner only. HONEST: no self-update from chat. The bot has no
// repo credentials and pulling/running new code from a WhatsApp message is
// a security hole, so this only reports the running version and the real
// update route (deploy new files, then .restart).
const fs = require("fs");
const path = require("path");
const B = require("../utils/bigPack");

module.exports = B.safe("update", "Show version + how to update (owner only). Usage: .update", async (sock, msg, sender) => {
    if (!(await B.requireOwner(sock, msg, sender))) return;
    let version = "unknown";
    try { version = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "package.json"), "utf8")).version || version; } catch (e) {}
    let cmdCount = "?";
    try { cmdCount = fs.readdirSync(__dirname).filter((f) => f.endsWith(".js")).length; } catch (e) {}
    const upMin = Math.floor(process.uptime() / 60);

    return B.send(sock, msg, sender,
        "🔄 *Update — the honest truth*\n\n" +
        `Currently running: version *${version}*, Node ${process.version}, ${cmdCount} command files, uptime ${upMin} min.\n\n` +
        "I can *not* update myself from chat, friend — the bot doesn't have the repo keys, " +
        "and downloading and running code from a WhatsApp message is a straight security risk.\n\n" +
        "*The right way:*\n" +
        "1. Review/test the new code first\n" +
        "2. Deploy/upload it on the host (Bot-Hosting)\n" +
        "3. Then run .restart so the new code loads\n" +
        "4. Confirm with .ping that the bot is back");
});

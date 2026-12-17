// .githubnotify — owner only. GitHub -> WhatsApp notifications
// (issues, pull requests, releases, pushes, discussions) sent to
// the main group. Usage: .githubnotify on | off | status | test
const B = require("../utils/bigPack");
const gh = require("../utils/githubNotify");
const { getMainGroupJid } = require("../utils/mainGroup");

module.exports = B.safe("githubnotify", "GitHub notifications to the main group (owner only). Usage: .githubnotify on | off | status | test", async (sock, msg, sender, args) => {
    if (!(await B.requireOwner(sock, msg, sender))) return;
    const arg = (args || []).join(" ").trim().toLowerCase();
    if (arg === "on" || arg === "off") {
        gh.setEnabled(arg === "on");
        return B.send(sock, msg, sender, arg === "on" ? "🐙 GitHub notifications on." : "🐙 GitHub notifications off.");
    }
    if (arg === "test") {
        const jid = getMainGroupJid();
        if (!jid) return B.send(sock, msg, sender, "❌ No main group set. Use .setmain inside the group first.");
        await sock.sendMessage(jid, { text: gh.SAMPLE_TEXT });
        if (sender !== jid) return B.send(sock, msg, sender, "🐙 Test sent to the main group.");
        return;
    }
    const lines = [
        "🐙 GitHub notifications: " + (gh.isEnabled() ? "on" : "off"),
        "Webhook secret: " + (gh.isConfigured() ? "set" : "not set (endpoint disabled)"),
        "Main group: " + (getMainGroupJid() ? "set" : "not set"),
        "Usage: .githubnotify on | off | test",
    ];
    return B.send(sock, msg, sender, lines.join("\n"));
});

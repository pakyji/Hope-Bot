// .report — Any member reports a user/message; forwards to group admins with mentions.
// Usage: .report @user [reason]  |  reply to message + .report [reason]  |  .report <reason>
// Log: bucket("reports")[groupJid] = [{ by, targets, reason, at }] (last 50 kept)
const B = require("../utils/bigPack");

function reasonOf(args) {
    return (args || []).filter(a => !/^@/.test(a) && !/^\+?\d{7,}$/.test(String(a).replace(/[\s-]/g, ""))).join(" ").trim();
}

module.exports = B.safe("report", "Report to group admins. Usage: .report @user [reason]", async (sock, msg, sender, args) => {
    if (!String(sender).endsWith("@g.us")) return B.send(sock, msg, sender, "This command only works in a group, friend.");
    const targets = B.targetJids(msg, args);
    const reason = reasonOf(args);
    if (!targets.length && !reason) {
        return B.send(sock, msg, sender, "🚨 Usage: .report @user [reason]\nOr reply to the message you want to report and write .report.");
    }
    const meta = await B.groupMeta(sock, sender);
    const parts = (meta && meta.participants) || [];
    const admins = parts.filter(p => p.admin === "admin" || p.admin === "superadmin").map(p => p.id).filter(Boolean);
    const reporter = B.participant(msg, sender);

    // Record first, so the report exists even if the mention-send fails.
    const all = B.bucket("reports");
    if (!Array.isArray(all[sender])) all[sender] = [];
    all[sender].push({ by: reporter, targets, reason, at: new Date().toISOString() });
    if (all[sender].length > 50) all[sender] = all[sender].slice(-50);
    B.saveState();

    const lines = [
        "🚨 *Report — admins, please take a look*",
        `👤 Reporter: +${B.digits(reporter)}`,
    ];
    if (targets.length) lines.push(`🎯 Reported: ${targets.map(j => `+${B.digits(j)}`).join(", ")}`);
    if (reason) lines.push(`📝 Reason: ${reason}`);
    if (meta && meta.subject) lines.push(`📌 Group: ${meta.subject}`);
    if (admins.length) lines.push("", admins.map(j => `@${String(j).split("@")[0].split(":")[0]}`).join(" "));

    if (!admins.length) {
        return B.send(sock, msg, sender, `${lines.join("\n")}\n\n⚠️ The group admin list could not be found, but the report has been recorded.`);
    }
    try {
        return await sock.sendMessage(sender, { text: lines.join("\n").slice(0, 6000), mentions: [...new Set([...admins, reporter, ...targets])] }, { quoted: msg });
    } catch (_e) {
        return B.send(sock, msg, sender, lines.join("\n"));
    }
});

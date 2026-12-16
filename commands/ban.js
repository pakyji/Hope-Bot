// .ban — Admin: add user(s) to this group's ban list and remove them from the group.
// Usage: .ban @user [reason]  |  reply to their message + .ban [reason]  |  .ban (shows ban list)
// Storage (for the integrator's auto-hook enforcement):
//   bucket("bans")[groupJid] = { [userJid]: { reason, by, at } }
const B = require("../utils/bigPack");

function reasonOf(args) {
    return (args || []).filter(a => !/^@/.test(a) && !/^\+?\d{7,}$/.test(String(a).replace(/[\s-]/g, ""))).join(" ").trim();
}

module.exports = B.safe("ban", "Ban user from group (admin). Usage: .ban @user [reason]", async (sock, msg, sender, args) => {
    if (!(await B.requireAdmin(sock, msg, sender))) return;
    const all = B.bucket("bans");
    if (!all[sender] || Array.isArray(all[sender])) {
        // Normalise any legacy array shape into the object shape.
        const legacy = Array.isArray(all[sender]) ? all[sender] : [];
        all[sender] = {};
        for (const j of legacy) all[sender][j] = { reason: "", by: null, at: null };
    }
    const list = all[sender];
    const targets = B.targetJids(msg, args);

    if (!targets.length) {
        const entries = Object.entries(list);
        if (!entries.length) return B.send(sock, msg, sender, "🚫 The ban list is empty.\nUsage: .ban @user [reason] — or reply to the user's message and type .ban.");
        const lines = entries.map(([jid, info]) =>
            `• +${B.digits(jid)}${info && info.reason ? " — " + info.reason : ""}${info && info.at ? " (" + String(info.at).slice(0, 10) + ")" : ""}`);
        return B.send(sock, msg, sender, `🚫 *Ban list (${entries.length})*\n${lines.join("\n")}\n\nTo remove someone: .unban @user`);
    }

    const meta = await B.groupMeta(sock, sender);
    const parts = (meta && meta.participants) || [];
    const me = B.participant(msg, sender);
    const botJid = sock.user && (sock.user.id || sock.user.jid);
    const reason = reasonOf(args);
    const done = [], skipped = [], removeFailed = [];

    for (const jid of targets) {
        const d = B.digits(jid);
        if (d && d === B.digits(me)) { skipped.push(`+${d} (you cannot ban yourself)`); continue; }
        if (botJid && d && d === B.digits(botJid)) { skipped.push(`+${d} (you cannot ban the bot)`); continue; }
        const p = parts.find(x => x.id === jid || (d && B.digits(x.id) === d) || (x.phoneNumber && d && B.digits(x.phoneNumber) === d));
        if (p && (p.admin === "admin" || p.admin === "superadmin")) { skipped.push(`+${d} (is an admin — remove admin first)`); continue; }
        list[jid] = { reason, by: me, at: new Date().toISOString() };
        done.push(jid);
        // Best-effort removal; ban list entry stands even if removal fails
        // (e.g. bot is not admin) — enforcement hook re-removes on activity/rejoin.
        try {
            if (typeof sock.groupParticipantsUpdate === "function") {
                await sock.groupParticipantsUpdate(sender, [jid], "remove");
            } else removeFailed.push(jid);
        } catch (e) { removeFailed.push(jid); }
    }
    if (done.length) B.saveState();

    const lines = [];
    if (done.length) lines.push(`🚫 Banned: ${done.map(j => "+" + B.digits(j)).join(", ")}${reason ? `\nReason: ${reason}` : ""}`);
    if (removeFailed.length) lines.push(`⚠️ Added to the ban list but could not be removed from the group (is the bot an admin?): ${removeFailed.map(j => "+" + B.digits(j)).join(", ")}`);
    if (skipped.length) lines.push(`⏭️ Skip: ${skipped.join(", ")}`);
    return B.send(sock, msg, sender, lines.join("\n") || "Nothing was banned.");
});

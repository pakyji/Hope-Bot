// .unban — Admin: remove user(s) from this group's ban list. Does NOT re-add them to the group.
// Usage: .unban @user  |  reply + .unban  |  .unban (shows ban list)
// Storage: bucket("bans")[groupJid] = { [userJid]: { reason, by, at } }
const B = require("../utils/bigPack");

module.exports = B.safe("unban", "Unban user (admin). Usage: .unban @user", async (sock, msg, sender, args) => {
    if (!(await B.requireAdmin(sock, msg, sender))) return;
    const all = B.bucket("bans");
    if (!all[sender] || Array.isArray(all[sender])) {
        const legacy = Array.isArray(all[sender]) ? all[sender] : [];
        all[sender] = {};
        for (const j of legacy) all[sender][j] = { reason: "", by: null, at: null };
    }
    const list = all[sender];
    const targets = B.targetJids(msg, args);

    if (!targets.length) {
        const entries = Object.entries(list);
        if (!entries.length) return B.send(sock, msg, sender, "🚫 The ban list is empty — there's no one to unban.\nUsage: .unban @user");
        const lines = entries.map(([jid, info]) =>
            `• +${B.digits(jid)}${info && info.reason ? ` — ${info.reason}` : ""}`);
        return B.send(sock, msg, sender, `🚫 *Ban list (${entries.length})*\n${lines.join("\n")}\n\nUsage: .unban @user`);
    }

    const done = [], notBanned = [];
    for (const jid of targets) {
        // Match by exact jid or by phone digits (mention may be a lid jid).
        const key = list[jid] ? jid
            : Object.keys(list).find(k => B.digits(k) && B.digits(k) === B.digits(jid));
        if (key) { delete list[key]; done.push(key); }
        else notBanned.push(jid);
    }
    if (done.length) B.saveState();

    const lines = [];
    if (done.length) lines.push(`✅ Unbanned: ${done.map(j => `+${B.digits(j)}`).join(", ")}\nNote: they have not been added back to the group — they can rejoin via an invite/link.`);
    if (notBanned.length) lines.push(`ℹ️ Not on the ban list: ${notBanned.map(j => `+${B.digits(j)}`).join(", ")}`);
    return B.send(sock, msg, sender, lines.join("\n"));
});

// .groupstats — Real stats from group metadata + ban/rules state. No fake counts.
// Usage: .groupstats   (group only)
const B = require("../utils/bigPack");

module.exports = B.safe("groupstats", "Group stats: members, admins, age, bans, rules. Usage: .groupstats", async (sock, msg, sender, _args) => {
    if (!String(sender).endsWith("@g.us")) return B.send(sock, msg, sender, "This command only works in a group.");
    const meta = await B.groupMeta(sock, sender);
    if (!meta) return B.send(sock, msg, sender, "❌ Could not get the group info. Please try again in a little while.");
    const parts = meta.participants || [];
    const admins = parts.filter(p => p.admin === "admin" || p.admin === "superadmin");
    const supers = parts.filter(p => p.admin === "superadmin");
    const bans = B.bucket("bans")[sender] || {};
    const banCount = Array.isArray(bans) ? bans.length : Object.keys(bans).length;
    const rules = B.setting(sender, "rules", null);
    const created = meta.creation ? new Date(meta.creation * 1000) : null;
    const ageDays = created ? Math.max(0, Math.floor((Date.now() - created.getTime()) / 86400000)) : null;
    const lines = [
        "📊 *Group Stats*",
        "",
        `📌 Name: ${meta.subject || "—"}`,
        `👤 Members: ${parts.length}`,
        `🛡️ Admins: ${admins.length}${supers.length ? ` (superadmin: ${supers.length})` : ""}`,
        `👥 Regular members: ${Math.max(0, parts.length - admins.length)}`,
    ];
    if (created) lines.push(`📅 Created: ${created.toLocaleDateString("en-GB")} (${ageDays} days ago)`);
    if (meta.owner) lines.push(`👑 Owner: +${B.digits(meta.owner)}`);
    lines.push(`📝 Description: ${meta.desc ? `${meta.desc.length} characters` : "none"}`);
    lines.push(`📜 Rules set: ${rules ? "yes ✅ (.rules)" : "no ❌ (admin: .setrules <rules>)"}`);
    lines.push(`🚫 Banned list: ${banCount} user${banCount === 1 ? "" : "s"}`);
    if (typeof meta.announce === "boolean") lines.push(`📣 Only admins can send messages: ${meta.announce ? "yes" : "no"}`);
    if (typeof meta.restrict === "boolean") lines.push(`🔒 Only admins can change group info: ${meta.restrict ? "yes" : "no"}`);
    if (meta.ephemeralDuration) lines.push(`⏳ Disappearing messages: ${Math.round(meta.ephemeralDuration / 3600)} hours`);
    lines.push("", `🆔 ${sender}`);
    return B.send(sock, msg, sender, lines.join("\n"));
});

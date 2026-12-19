// .kick — Remove member(s) from the group. Admin only, bot must be admin.
// Usage: .kick @user [@user2] [reason] | reply to their message with .kick
//        | .kick 15550101234 (full number with country code)
const B = require("../utils/bigPack");

function tag(j) { return `@${String(j).split("@")[0].split(":")[0]}`; }
async function sendMentions(sock, msg, sender, text, mentions) {
    try { return await sock.sendMessage(sender, { text, mentions }, { quoted: msg }); }
    catch (_e) { return B.send(sock, msg, sender, text); }
}
function findParticipant(meta, jid) {
    if (!meta) return null;
    const d = B.digits(jid);
    return (meta.participants || []).find((p) =>
        p.id === jid || p.lid === jid ||
        (d && (B.digits(p.id) === d || B.digits(p.phoneNumber) === d || B.digits(p.lid) === d))) || null;
}
function botParticipant(meta, sock) {
    const ids = [sock.user && sock.user.id, sock.user && sock.user.lid].filter(Boolean);
    for (const id of ids) { const p = findParticipant(meta, id); if (p) return p; }
    return null;
}

module.exports = B.safe("kick", "Remove member from group (admin). Usage: .kick @user [reason]", async (sock, msg, sender, args) => {
    if (!(await B.requireAdmin(sock, msg, sender))) return;
    const targets = B.targetJids(msg, args);
    if (!targets.length) {
        return B.send(sock, msg, sender, "Usage: .kick @user [reason]\nOr reply to someone's message with .kick, or use .kick 15550101234 (number with country code).");
    }
    const meta = await B.groupMeta(sock, sender);
    const bp = botParticipant(meta, sock);
    if (bp && bp.admin !== "admin" && bp.admin !== "superadmin") {
        return B.send(sock, msg, sender, "❌ I (the bot) am not an admin in this group. Make me an admin first, then .kick will work.");
    }
    const me = B.participant(msg, sender);
    const botIds = [sock.user && sock.user.id, sock.user && sock.user.lid].filter(Boolean);
    const toKick = [], skipped = [];
    for (const t of targets) {
        if (B.digits(t) && B.digits(t) === B.digits(me)) { skipped.push(`${tag(t)} — you cannot kick yourself`); continue; }
        if (botIds.some((id) => id === t || (B.digits(id) && B.digits(id) === B.digits(t)))) { skipped.push(`${tag(t)} — you cannot kick me (the bot)`); continue; }
        const p = findParticipant(meta, t);
        if (meta && !p) { skipped.push(`${tag(t)} — not a member of the group`); continue; }
        if (p && p.admin === "superadmin") { skipped.push(`${tag(p.id)} — the group creator cannot be kicked`); continue; }
        const jid = p ? p.id : t;
        if (!toKick.includes(jid)) toKick.push(jid);
    }
    const reason = (args || []).filter((a) => !/^@?\+?[\d][\d-]*$/.test(String(a))).join(" ").trim();
    const lines = [];
    if (toKick.length) {
        let results = null;
        try { results = await sock.groupParticipantsUpdate(sender, toKick, "remove"); }
        catch (e) {
            return B.send(sock, msg, sender, `❌ Could not kick (${(e && e.message) || "WhatsApp error"}). Check that I am a group admin.`);
        }
        const byJid = new Map();
        for (const r of results || []) if (r && r.jid) byJid.set(r.jid, String(r.status || ""));
        let freshMeta = null;
        if (!results || !results.length) freshMeta = await B.groupMeta(sock, sender);
        for (const jid of toKick) {
            let status = byJid.get(jid);
            if (status === undefined) {
                const r = (results || []).find((x) => x && B.digits(x.jid) && B.digits(x.jid) === B.digits(jid));
                status = r ? String(r.status || "") : undefined;
            }
            if (status === "200") lines.push(`✅ Removed ${tag(jid)} from the group.`);
            else if (status) lines.push(`❌ ${tag(jid)} was not kicked (WhatsApp status ${status}).`);
            else if (freshMeta && !findParticipant(freshMeta, jid)) lines.push(`✅ Removed ${tag(jid)} from the group.`);
            else if (freshMeta) lines.push(`❌ ${tag(jid)} is still in the group — the kick was not confirmed.`);
            else lines.push(`⚠️ WhatsApp did not confirm for ${tag(jid)} — check the group members.`);
        }
    }
    for (const s of skipped) lines.push(`⏭️ ${s}.`);
    if (reason && toKick.length) lines.push(`📝 Reason: ${reason}`);
    return sendMentions(sock, msg, sender, lines.join("\n"), toKick);
});

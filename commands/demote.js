// .demote — Remove admin rights from member(s). Admin only, bot must be admin.
// Usage: .demote @user [@user2] | reply to their message with .demote
//        | .demote 15550101234   (group creator cannot be demoted)
const B = require("../utils/bigPack");

function tag(j) { return "@" + String(j).split("@")[0].split(":")[0]; }
async function sendMentions(sock, msg, sender, text, mentions) {
    try { return await sock.sendMessage(sender, { text, mentions }, { quoted: msg }); }
    catch (e) { return B.send(sock, msg, sender, text); }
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

module.exports = B.safe("demote", "Remove admin rights (admin). Usage: .demote @user", async (sock, msg, sender, args) => {
    if (!(await B.requireAdmin(sock, msg, sender))) return;
    const targets = B.targetJids(msg, args);
    if (!targets.length) {
        return B.send(sock, msg, sender, "Usage: .demote @user\nOr reply to someone\'s message with .demote, or use .demote 15550101234.");
    }
    const meta = await B.groupMeta(sock, sender);
    const bp = botParticipant(meta, sock);
    if (bp && bp.admin !== "admin" && bp.admin !== "superadmin") {
        return B.send(sock, msg, sender, "❌ I (the bot) am not an admin in this group. Make me an admin first, then .demote will work.");
    }
    const botIds = [sock.user && sock.user.id, sock.user && sock.user.lid].filter(Boolean);
    const toDemote = [], lines = [];
    for (const t of targets) {
        if (botIds.some((id) => id === t || (B.digits(id) && B.digits(id) === B.digits(t)))) {
            lines.push(`⏭️ ${tag(t)} — you cannot demote me (the bot), or commands will stop working.`); continue;
        }
        const p = findParticipant(meta, t);
        if (meta && !p) { lines.push(`⏭️ ${tag(t)} — is not a member of this group.`); continue; }
        if (p && p.admin === "superadmin") { lines.push(`⏭️ ${tag(p.id)} — the group creator cannot be demoted.`); continue; }
        if (p && p.admin !== "admin") { lines.push(`⏭️ ${tag(p.id)} is not an admin already.`); continue; }
        const jid = p ? p.id : t;
        if (!toDemote.includes(jid)) toDemote.push(jid);
    }
    if (toDemote.length) {
        let results = null;
        try { results = await sock.groupParticipantsUpdate(sender, toDemote, "demote"); }
        catch (e) {
            return B.send(sock, msg, sender, `❌ Could not demote (${(e && e.message) || "WhatsApp error"}). Please check that I am a group admin.`);
        }
        let freshMeta = null;
        if (!results || !results.length) freshMeta = await B.groupMeta(sock, sender);
        for (const jid of toDemote) {
            const r = (results || []).find((x) => x && (x.jid === jid || (B.digits(x.jid) && B.digits(x.jid) === B.digits(jid))));
            const status = r ? String(r.status || "") : undefined;
            if (status === "200") lines.push(`✅ ${tag(jid)}\'s admin rights have been removed.`);
            else if (status) lines.push(`❌ ${tag(jid)} was not demoted (WhatsApp status ${status}).`);
            else {
                const p = freshMeta && findParticipant(freshMeta, jid);
                if (p && p.admin !== "admin" && p.admin !== "superadmin") lines.push(`✅ ${tag(jid)}\'s admin rights have been removed.`);
                else if (freshMeta) lines.push(`❌ ${tag(jid)}\'s demotion was not confirmed.`);
                else lines.push(`⚠️ WhatsApp did not confirm for ${tag(jid)} — please check the group info.`);
            }
        }
    }
    return sendMentions(sock, msg, sender, lines.join("\n"), toDemote);
});

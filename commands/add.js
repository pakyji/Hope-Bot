// .add — Add member(s) to the group by phone number. Admin only, bot must be admin.
// Usage: .add 15550101234 [15550101235]  (full number with country code,
//        commas/spaces allowed). If the person's privacy settings block direct
//        adds, an invite link is sent instead.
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
// Parse numbers: ".add +1 555 010 2030" (fragments of one number) and
// ".add 15550102030 15550102031" (several full numbers) both work.
function parseNumbers(args) {
    const out = [], invalid = [];
    for (const chunk of (args || []).join(" ").split(/[,;]+/)) {
        const parts = chunk.split(/\s+/).map((t) => t.replace(/\D/g, "")).filter(Boolean);
        if (!parts.length) continue;
        const nums = (parts.length > 1 && parts.every((d) => d.length >= 9)) ? parts : [parts.join("")];
        for (let d of nums) {
            if (d.startsWith("00")) d = d.slice(2);
            if (d.length >= 8 && d.length <= 15) out.push(`${d}@s.whatsapp.net`);
            else invalid.push(d);
        }
    }
    return { numbers: [...new Set(out)], invalid };
}

module.exports = B.safe("add", "Add member by number (admin). Usage: .add 15550101234", async (sock, msg, sender, args) => {
    if (!(await B.requireAdmin(sock, msg, sender))) return;
    const { numbers, invalid } = parseNumbers(args);
    const targets = [...new Set([...B.mentionsOf(msg), ...numbers])];
    if (!targets.length) {
        return B.send(sock, msg, sender, "Usage: .add 15550101234\nWrite the number with its country code (the + is optional). You can give several numbers at once.");
    }
    const meta = await B.groupMeta(sock, sender);
    const bp = botParticipant(meta, sock);
    if (bp && bp.admin !== "admin" && bp.admin !== "superadmin") {
        return B.send(sock, msg, sender, "❌ I (the bot) am not an admin in this group. Make me an admin first, then .add will work.");
    }
    const toAdd = [], lines = [];
    for (const t of targets) {
        if (meta && findParticipant(meta, t)) { lines.push(`⏭️ ${tag(t)} is already in the group.`); continue; }
        if (!toAdd.includes(t)) toAdd.push(t);
    }
    for (const d of invalid) lines.push(`⏭️ ${d} — this number doesn't look right (give the full number with country code).`);
    let inviteNeeded = false;
    if (toAdd.length) {
        let results = null;
        try { results = await sock.groupParticipantsUpdate(sender, toAdd, "add"); }
        catch (e) {
            return B.send(sock, msg, sender, `❌ Could not add (${(e && e.message) || "WhatsApp error"}). Check that I am a group admin.`);
        }
        let freshMeta = null;
        if (!results || !results.length) freshMeta = await B.groupMeta(sock, sender);
        for (const jid of toAdd) {
            const r = (results || []).find((x) => x && (x.jid === jid || (B.digits(x.jid) && B.digits(x.jid) === B.digits(jid))));
            const status = r ? String(r.status || "") : undefined;
            if (status === "200") lines.push(`✅ ${tag(jid)} has been added to the group.`);
            else if (status === "409") lines.push(`⏭️ ${tag(jid)} is already in the group.`);
            else if (status === "403") { lines.push(`❌ ${tag(jid)}'s privacy settings don't allow direct adds — sending an invite link.`); inviteNeeded = true; }
            else if (status === "408") { lines.push(`❌ ${tag(jid)} recently left the group and can only be added later — sending an invite link.`); inviteNeeded = true; }
            else if (status) { lines.push(`❌ ${tag(jid)} was not added (WhatsApp status ${status}) — sending an invite link.`); inviteNeeded = true; }
            else if (freshMeta && findParticipant(freshMeta, jid)) lines.push(`✅ ${tag(jid)} has been added to the group.`);
            else if (freshMeta) { lines.push(`❌ ${tag(jid)}'s add was not confirmed — sending an invite link.`); inviteNeeded = true; }
            else lines.push(`⚠️ WhatsApp did not confirm ${tag(jid)} — check the group members list.`);
        }
    }
    if (inviteNeeded) {
        try {
            const code = await sock.groupInviteCode(sender);
            if (code) lines.push(`🔗 Invite link: https://chat.whatsapp.com/${code}`);
        } catch (_e) { lines.push("🔗 Couldn't get an invite link either — grab the link from group settings and send it."); }
    }
    return sendMentions(sock, msg, sender, lines.join("\n"), toAdd);
});

// One-time contact card send to the community group (user order 2026-12-08).
const fs = require("node:fs");
const path = require("node:path");

async function sendContactOnce(sock) {
    const flagPath = path.join(__dirname, "..", "assets", "send-contact-once.json");
    if (!fs.existsSync(flagPath)) return false;
    let groupJid;
    try {
        groupJid = JSON.parse(fs.readFileSync(flagPath, "utf8")).group;
    } catch (_e) {
        try { fs.unlinkSync(flagPath); } catch (_) {}
        return false;
    }
    if (!groupJid) {
        try { fs.unlinkSync(flagPath); } catch (_) {}
        return false;
    }
    const number = (process.env.OWNER_NUMBER || "").replace(/\D/g, "");
    const vcard = "BEGIN:VCARD\nVERSION:3.0\nFN:⚔️ Hope Bot — the community ⚔️\nORG:the community\n" +
        `TEL;type=CELL;type=VOICE;waid=${number}:+${number}\nEND:VCARD`;
    await sock.sendMessage(groupJid, {
        text: "📇 community, save my number — I am sending the contact card below, tap it and press *Save*.",
    });
    await sock.sendMessage(groupJid, {
        contacts: { displayName: "⚔️ Hope Bot — the community ⚔️", contacts: [{ vcard }] },
    });
    fs.unlinkSync(flagPath);
    console.log("[contact-once] Sent contact card to the group, flag removed.");
    return true;
}

module.exports = { sendContactOnce };

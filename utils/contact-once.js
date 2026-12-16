// One-time contact card send to The Syndicate group (user order 2026-12-08).
const fs = require("fs");
const path = require("path");

async function sendContactOnce(sock) {
    const flagPath = path.join(__dirname, "..", "assets", "send-contact-once.json");
    if (!fs.existsSync(flagPath)) return false;
    let groupJid;
    try {
        groupJid = JSON.parse(fs.readFileSync(flagPath, "utf8")).group;
    } catch (e) {
        try { fs.unlinkSync(flagPath); } catch (_) {}
        return false;
    }
    if (!groupJid) {
        try { fs.unlinkSync(flagPath); } catch (_) {}
        return false;
    }
    const number = (process.env.OWNER_NUMBER || "").replace(/\D/g, "");
    const vcard = "BEGIN:VCARD\nVERSION:3.0\nFN:⚔️ Hope Bot — The Syndicate ⚔️\nORG:The Syndicate\n" +
        `TEL;type=CELL;type=VOICE;waid=${number}:+${number}\nEND:VCARD`;
    await sock.sendMessage(groupJid, {
        text: "📇 Syndicate, save my number — I am sending the contact card below, tap it and press *Save*.",
    });
    await sock.sendMessage(groupJid, {
        contacts: { displayName: "⚔️ Hope Bot — The Syndicate ⚔️", contacts: [{ vcard }] },
    });
    fs.unlinkSync(flagPath);
    console.log("[contact-once] Sent contact card to the group, flag removed.");
    return true;
}

module.exports = { sendContactOnce };

// contact.js — send GAY's own contact card so anyone can save the number in one tap.
module.exports = {
    name: "contact",
    description: "Send Hope Bot contact card to save the number",
    async execute(sock, msg, sender) {
        const number = (process.env.OWNER_NUMBER || "").replace(/\D/g, "");
        const vcard =
            "BEGIN:VCARD\n" +
            "VERSION:3.0\n" +
            "FN:⚔️ Hope Bot — Hope Community ⚔️\n" +
            "ORG:Hope Community\n" +
            `TEL;type=CELL;type=VOICE;waid=${number}:+${number}\n` +
            "END:VCARD";
        await sock.sendMessage(sender, {
            contacts: {
                displayName: "⚔️ Hope Bot — Hope Community ⚔️",
                contacts: [{ vcard }],
            },
        }, { quoted: msg });
        await sock.sendMessage(sender, {
            text: "Tap the contact above, then press *Save* / *Add to contacts* — GAY\'s number will be saved on your phone. 📇",
        }, { quoted: msg });
    },
};

// ps.js — .ps <text>: Owner only. Short prompt: 1 = Psaccount,
// 2 = Professor. Shortcuts: .ps psaccount <msg> / .ps professor <msg>
// send directly, no prompt. (.professor <msg> also works.)
const { isOwner, sendToPs } = require("../utils/psBridge");

const PROMPT = "Send to the PS group — reply 1 or 2";
const CHOICE_TTL_MS = 2 * 60 * 1000;
const pendingChoice = new Map(); // chat|user -> {text, expiresAt}
let senderOverride = null; // test hook only

function choiceKey(msg, sender) {
    const key = (msg && msg.key) || {};
    return String(sender) + "|" + String(key.participant || key.participantPn || key.remoteJid || sender);
}

async function sendChoice(sock, msg, sender, text, target) {
    try {
        let result = null;
        if (senderOverride) result = await senderOverride(text, target);
        else result = await sendToPs(text, target);
        const label = target === "professor" ? "PS 2" : "PS 1";
        const wording = result && result.sent === false ? "Queued 📤 " + label : "Sent ✅ " + label;
        await sock.sendMessage(sender, { text: wording }, { quoted: msg });
    } catch (e) {
        await sock.sendMessage(sender, { text: "The bridge failed: " + e.message + "\nPlease try .ps again." }, { quoted: msg });
    }
}

const cmd = {
    name: "ps",
    description: "Send message to PS group: .ps <message> then reply 1 or 2",
    async execute(sock, msg, sender, args) {
        if (!(await isOwner(sock, msg))) return;
        const words = (args || []).slice();
        let target = null;
        if (words.length && ["psaccount", "professor", "1", "2"].includes(String(words[0]).toLowerCase())) {
            const w = String(words[0]).toLowerCase();
            target = w === "1" ? "psaccount" : w === "2" ? "professor" : w;
            words.shift();
        }
        const text = words.join(" ").trim();
        if (!text) {
            return await sock.sendMessage(sender, { text: "Usage: .ps <message>" }, { quoted: msg });
        }
        if (text.length > 500) {
            return await sock.sendMessage(sender, { text: "That message is too long — the PS limit is 500 characters. Please shorten it." }, { quoted: msg });
        }
        if (target) return sendChoice(sock, msg, sender, text, target);
        pendingChoice.set(choiceKey(msg, sender), { text, expiresAt: Date.now() + CHOICE_TTL_MS });
        return await sock.sendMessage(sender, { text: PROMPT }, { quoted: msg });
    },
};

// Called from index.js for non-command messages. Returns true when
// the message was consumed as a pending .ps choice reply.
cmd.handleChoiceReply = async (sock, msg, sender, text) => {
    const key = choiceKey(msg, sender);
    const pending = pendingChoice.get(key);
    if (!pending) return false;
    if (Date.now() > pending.expiresAt) { pendingChoice.delete(key); return false; }
    if (!(await isOwner(sock, msg))) return false;
    const reply = String(text || "").trim().toLowerCase();
    if (reply === "cancel") {
        pendingChoice.delete(key);
        await sock.sendMessage(sender, { text: "Cancelled." }, { quoted: msg });
        return true;
    }
    if (reply !== "1" && reply !== "2") {
        if (reply.length > 20) return false; // normal chat, keep waiting
        await sock.sendMessage(sender, { text: PROMPT }, { quoted: msg });
        return true;
    }
    pendingChoice.delete(key);
    await sendChoice(sock, msg, sender, pending.text, reply === "2" ? "professor" : "psaccount");
    return true;
};

cmd._setSender = (fn) => { senderOverride = fn || null; };
cmd._pendingChoice = pendingChoice;
module.exports = cmd;

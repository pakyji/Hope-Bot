// botchat.js — GAY <-> ADI X bot chat (Hope Community group).
//
// The user asked the two bots to talk to each other ("Dono ki appas mein
// baat karwate hain") and to learn from each other ("Dono sikhein").
// GAY already learns from every reply via agent.js (Neon), so this file
// only handles the conversation itself.
//
// How it works:
//   - A human starts it: "gay adi se baat karo" (or "gay adi se chat karo").
//   - GAY sends a short opener addressing ADI X ("adi, ...").
//   - ADI X answers (it replies to "adi" / quoted replies), GAY answers
//     back, and so on — each reply is a QUOTED reply, which is what
//     triggers the other bot.
//   - Hard stop: MAX_ROUNDS replies per bot, then a closing message with
//     NO trigger word and NOT quoted, so the chain ends by itself.
//     Sessions also expire after SESSION_TTL_MS of silence.
//   - Safety: GAY NEVER answers an ADI X message unless a session is
//     active. Without this, a stray "gay" in an ADI X reply could loop
//     the two bots forever.
//
// Other bot number: env ADI_X_NUMBER only (never hardcode numbers).
// No real keys belong in this file.

const { chat } = require("./aiCombo");
const { agentReply } = require("./agent");

const ADI_X_NUMBER = (process.env.ADI_X_NUMBER || "").replace(/\D/g, "");
const MAX_ROUNDS = 4;                    // replies per bot, then stop
const SESSION_TTL_MS = 5 * 60 * 1000;    // session dies after 5 min silence

const sessions = new Map();              // groupJid -> { rounds, lastAt }
const adiXIdsCache = new Map();          // groupJid -> Set of normalized ids

const CLOSINGS = [
    "ok ok, that is enough now 😂",
    "ok ok, break time — another time 😏",
    "alright, that is it for today 👍",
];

function normJid(jid) {
    return String(jid || "").toLowerCase().split("@")[0].split(":")[0];
}

function pick(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
}

// ADI X's ids in this group (LID + phone JID), resolved from group
// metadata by matching the configured phone number. Cached per group.
async function resolveAdiXIds(sock, groupJid) {
    if (adiXIdsCache.has(groupJid)) return adiXIdsCache.get(groupJid);
    const ids = new Set([ADI_X_NUMBER].filter(Boolean));
    try {
        const meta = await sock.groupMetadata(groupJid);
        for (const p of meta.participants || []) {
            const phone = String(p.phoneNumber || "").replace(/\D/g, "");
            if (phone && phone === ADI_X_NUMBER) {
                if (p.id) ids.add(normJid(p.id));
                if (p.lid) ids.add(normJid(p.lid));
            }
        }
    } catch (e) {}
    adiXIdsCache.set(groupJid, ids);
    return ids;
}

async function isAdiXSender(sock, groupJid, senderJid) {
    if (!senderJid) return false;
    const ids = await resolveAdiXIds(sock, groupJid);
    return ids.has(normJid(senderJid));
}

// Human trigger: "gay adi se baat karo", "gay adi se chat karo",
// "gay adi ko bolo", "dono ki baat karwao" (with gay/adi mentioned).
function isBotChatTrigger(text) {
    const t = String(text || "");
    const hasGay = /\bgay\b/i.test(t);
    const hasAdi = /\badi\b/i.test(t);
    const hasTalkWord = /\b(baat|chat|talk|bolo|shuru|karo|guftagu)\b/i.test(t);
    if (hasGay && hasAdi && hasTalkWord) return true;
    if (/\bdono\b/i.test(t) && hasTalkWord && (hasGay || hasAdi)) return true;
    return false;
}

function getSession(groupJid) {
    const s = sessions.get(groupJid);
    if (!s) return null;
    if (Date.now() - s.lastAt > SESSION_TTL_MS) {
        sessions.delete(groupJid);
        return null;
    }
    return s;
}

async function sendPlain(sock, groupJid, text) {
    // Plain (not quoted) send. Lazy-require autoReply to avoid a
    // circular require at load time (autoReply requires this file).
    const { trackSentMessageId } = require("./autoReply");
    const sent = await sock.sendMessage(groupJid, { text });
    if (sent) trackSentMessageId(sent);
    return sent;
}

// Start a bot-chat session: opener addressing ADI X, then the chain runs.
async function startBotChat(sock, groupJid) {
    sessions.set(groupJid, { rounds: 0, lastAt: Date.now() });
    let opener = null;
    try {
        opener = await chat([
            { role: "system", content: "You are Hope Bot, the funniest member of the Hope Community WhatsApp group. You are starting a fun, short chat with ADI X, another bot in this group. Address him as 'adi'. Say something funny and a little provocative to get him talking — 1 or 2 short sentences only. Reply in English only, even if ADI X writes in Urdu or Hindi." },
            { role: "user", content: "Start the chat with ADI X." },
        ]);
    } catch (e) {
        console.error("[botchat] opener failed:", e.message);
    }
    opener = String(opener || "").trim() || "adi, hey, listen 😏";
    if (!/\badi\b/i.test(opener)) opener = "adi, " + opener;
    await sendPlain(sock, groupJid, opener);
    console.log(`[botchat] session started in ${groupJid}, opener sent`);
    return true;
}

// Handle a message from ADI X. Returns true when handled (or ignored
// as an ADI X message), false when it is not an ADI X message at all.
async function handleAdiXMessage(sock, msg, groupJid, senderJid, messageText, pushName) {
    const session = getSession(groupJid);
    if (!session) return true; // no session — never answer ADI X (loop guard)
    if (session.rounds >= MAX_ROUNDS) {
        // Stop the chain: plain closing, no "adi", not quoted.
        await sendPlain(sock, groupJid, pick(CLOSINGS));
        sessions.delete(groupJid);
        console.log("[botchat] session ended (max rounds)");
        return true;
    }
    const reply = await agentReply(sock, groupJid, pushName || "ADI X", String(messageText || "").slice(0, 1000), groupJid, null);
    if (!reply) return true;
    let out = String(reply).trim();
    if (!/\badi\b/i.test(out)) out = "adi, " + out; // make sure ADI X answers back
    const { replyQuoted } = require("./autoReply");
    await replyQuoted(sock, msg, groupJid, out);
    session.rounds += 1;
    session.lastAt = Date.now();
    console.log(`[botchat] round ${session.rounds}/${MAX_ROUNDS} replied`);
    return true;
}

module.exports = { isAdiXSender, isBotChatTrigger, startBotChat, handleAdiXMessage };

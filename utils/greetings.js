// Daily greetings + welcome/goodbye (user order 2026-12-07).
// Greetings: 08:00 and 23:30 Europe/Rome to allow-listed groups,
// rotating messages, last-sent persisted so restarts don't repeat.
// Welcome/goodbye: group-participants.update in allow-listed groups.
const fs = require("fs");
const path = require("path");

const STATE_FILE = path.join(__dirname, "..", "data", "greetings.json");

const MORNING = [
    "🌅 Good morning Syndicate! New day, new energy. Have your tea and start the work ☕",
    "🌞 Good morning everyone! Today is your day, full energy 💪",
    "☀️ Good morning The Syndicate! Get up, wash your face, and shake the world 😎",
    "🌅 Good morning! May today be a good day for everyone 🤲",
    "🌞 Good morning! What did not happen yesterday, make it happen today 🔥",
    "☀️ Good morning everyone! Had breakfast? Then turn the scene on 🍳",
    "🌅 Good morning Syndicate family! Start the day with a smile 😊",
    "🌞 Good morning! No excuses today, only work 💯",
    "☀️ Good morning! Pick up your cup of tea and make a plan ☕",
    "🌅 Good morning! A new morning, a new hope 🌹",
    "🌞 Good morning everyone! May everyone stay safe 🤲",
    "☀️ Good morning The Syndicate! Time to be a legend again today 🏆",
];

const NIGHT = [
    "🌙 Good night Syndicate! See you again tomorrow 😴",
    "🌃 Good night everyone! Put the phone down and sleep, work tomorrow 💤",
    "🌙 Good night! Today is done, get some rest 🤲",
    "🌃 Good night The Syndicate! Sweet dreams 🌟",
    "🌙 Good night everyone! May everyone stay protected 🤲",
    "🌃 Good night! Wake up fresh tomorrow morning 😴",
    "🌙 Good night Syndicate family! Sleep well and dream well ✨",
    "🌃 Good night everyone! A lot happened today, now rest 💤",
    "🌙 Good night! Tomorrow is a new day, a new win 🏆",
    "🌃 Good night! Put your phone on charge and sleep 🔌",
    "🌙 Good night everyone! Take care 🌹",
    "🌃 Good night The Syndicate! See you tomorrow 🤲",
];

function loadState() {
    try { return JSON.parse(fs.readFileSync(STATE_FILE, "utf8")); }
    catch (e) { return {}; }
}

function saveState(state) {
    try {
        fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
        fs.writeFileSync(STATE_FILE, JSON.stringify(state));
    } catch (e) { console.log("[greetings] state save failed:", e.message); }
}

function romeNow() {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", hour12: false,
    }).formatToParts(new Date());
    const get = (t) => parts.find((p) => p.type === t).value;
    return {
        date: `${get("year")}-${get("month")}-${get("day")}`,
        hour: parseInt(get("hour"), 10) % 24,
        minute: parseInt(get("minute"), 10),
    };
}

function dayIndex(dateStr) {
    return Math.floor(Date.parse(dateStr + "T00:00:00Z") / 86400000);
}

let timer = null;

// getSock: () => current sock (socket is recreated on reconnect)
// getGroups: async () => [groupJid, ...] allow-listed groups
function startGreetings(getSock, getGroups) {
    if (timer) return;
    const tick = async () => {
        try {
            const { date, hour, minute } = romeNow();
            const slot = (hour === 8 && minute < 5) ? "morning"
                : (hour === 23 && minute >= 30 && minute < 35) ? "night"
                : null;
            if (!slot) return;
            const state = loadState();
            if (state[slot] === date) return;
            const sock = getSock();
            if (!sock) return;
            const groups = await getGroups();
            if (!groups.length) return;
            const pool = slot === "morning" ? MORNING : NIGHT;
            const text = pool[dayIndex(date) % pool.length];
            for (const jid of groups) {
                await sock.sendMessage(jid, { text }).catch(() => {});
            }
            state[slot] = date;
            saveState(state);
            console.log(`[greetings] ${slot} sent to ${groups.length} group(s)`);
        } catch (e) {
            console.log("[greetings] failed:", e.message);
        }
    };
    timer = setInterval(tick, 60000);
    tick();
}

// Welcome/goodbye for allow-listed groups.
async function handleParticipantsUpdate(sock, update, isAllowedGroup, loadAutoReplyConfig) {
    try {
        const { id, participants, action } = update;
        if (!id || !id.endsWith("@g.us")) return;
        if (action !== "add" && action !== "remove") return;
        if (!(await isAllowedGroup(sock, id, loadAutoReplyConfig()))) return;
        for (const p of participants || []) {
            const jid = typeof p === "string" ? p : (p.id || p.jid);
            if (!jid) continue;
            const num = jid.split("@")[0];
            const text = action === "add"
                ? `👋 Welcome @${num} to The Syndicate! ⚔️\nWelcome friend, follow the group rules and enjoy 🔥`
                : `👋 @${num} left the group. Goodbye friend, the door is always open 🌹`;
            await sock.sendMessage(id, { text, mentions: [jid] }).catch(() => {});
            if (action === "add") {
                // Auto contact card: new member can save Hope Bot's number in one tap.
                const number = (process.env.OWNER_NUMBER || "").replace(/\D/g, "");
                const vcard = "BEGIN:VCARD\nVERSION:3.0\nFN:⚔️ Hope Bot — The Syndicate ⚔️\nORG:The Syndicate\n" +
                    `TEL;type=CELL;type=VOICE;waid=${number}:+${number}\nEND:VCARD`;
                await sock.sendMessage(id, {
                    contacts: { displayName: "⚔️ Hope Bot — The Syndicate ⚔️", contacts: [{ vcard }] },
                }).catch(() => {});
                await sock.sendMessage(id, {
                    text: `@${num} tap the contact above and press *Save* to save my number 📇`,
                    mentions: [jid],
                }).catch(() => {});
            }
            console.log(`[welcome] ${action} ${num} in ${id}`);
        }
    } catch (e) {
        console.log("[welcome] failed:", e.message);
    }
}

module.exports = { startGreetings, handleParticipantsUpdate };

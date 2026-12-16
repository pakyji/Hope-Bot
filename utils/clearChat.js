// Clear-chat (user order 2026-12-06): when the owner writes "clear" in a
// group, delete the group's messages for everyone. WhatsApp has no
// "clear chat for everyone" API — the bot is a group admin, so it
// deletes messages one by one. It can only delete messages whose
// keys it has seen: everything received while online, its own sent
// messages, and whatever history sync delivers. Keys persist to
// data/clear-keys.json so restarts keep them (cap 1000 per group).
const fs = require("fs");
const path = require("path");

const STORE_FILE = path.join(__dirname, "..", "data", "clear-keys.json");
const MAX_PER_GROUP = 1000;
const DELETE_DELAY_MS = 1000;

// the owner's own numbers that may trigger a clear (env CLEAR_NUMBERS,
// comma-separated digits, overrides). Default: his Italian "Hope"
// number; his second number gets added via env when known.
const CLEAR_NUMBERS_DEFAULT = [""];

function clearNumberList() {
    const raw = process.env.CLEAR_NUMBERS;
    if (raw && raw.trim()) return raw.split(",").map((s) => s.replace(/\D/g, "")).filter(Boolean);
    return CLEAR_NUMBERS_DEFAULT.slice();
}

function jidDigits(jid) {
    return String(jid || "").split("@")[0].split(":")[0].replace(/\D/g, "");
}

// groupJid -> array of keys {remoteJid, id, participant, fromMe}
let store = {};
try {
    if (fs.existsSync(STORE_FILE)) store = JSON.parse(fs.readFileSync(STORE_FILE, "utf8")) || {};
} catch (e) { store = {}; }

let saveTimer = null;
function saveStore() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
        saveTimer = null;
        try {
            fs.mkdirSync(path.dirname(STORE_FILE), { recursive: true });
            fs.writeFileSync(STORE_FILE, JSON.stringify(store));
        } catch (e) { /* never break the bot over the key store */ }
    }, 2000);
    if (saveTimer.unref) saveTimer.unref();
}

function trackKey(key, ts) {
    if (!key || !key.remoteJid || !key.id) return;
    if (!String(key.remoteJid).endsWith("@g.us")) return;
    const arr = store[key.remoteJid] || (store[key.remoteJid] = []);
    if (arr.some((k) => k.id === key.id)) return;
    arr.push({
        remoteJid: key.remoteJid,
        id: key.id,
        // Own messages: no participant — WhatsApp only honours
        // delete-for-everyone for {fromMe:true} without it
        // (bot's own messages survived clear, 2026-12-07).
        participant: key.fromMe ? undefined : (key.participant || undefined),
        fromMe: !!key.fromMe,
        ts: Number(ts) || undefined,
    });
    if (arr.length > MAX_PER_GROUP) arr.splice(0, arr.length - MAX_PER_GROUP);
    saveStore();
}

const lidPhoneCache = new Map();
async function isClearSender(sock, msg) {
    const allowed = clearNumberList();
    if (!allowed.length) return false;
    const key = msg.key || {};
    for (const cand of [key.participant, key.participantAlt, key.participantPn]) {
        if (!cand) continue;
        const d = jidDigits(cand);
        if (!d) continue;
        if (allowed.includes(d)) return true;
        if (String(cand).toLowerCase().includes("@s.whatsapp.net") &&
            allowed.some((b) => b && d.endsWith(b))) return true;
    }
    // LID participant: resolve to phone via group metadata.
    if (key.participant && String(key.remoteJid || "").endsWith("@g.us")) {
        try {
            let entry = lidPhoneCache.get(key.remoteJid);
            let map = entry && Date.now() - entry.at < 3600000 ? entry.map : null;
            if (!map) {
                map = new Map();
                const meta = await sock.groupMetadata(key.remoteJid);
                for (const p of meta.participants || []) {
                    const phone = String(p.phoneNumber || "").replace(/\D/g, "");
                    if (!phone) continue;
                    if (p.id) map.set(jidDigits(p.id), phone);
                    if (p.lid) map.set(jidDigits(p.lid), phone);
                }
                lidPhoneCache.set(key.remoteJid, { map, at: Date.now() });
            }
            const phone = map.get(jidDigits(key.participant));
            if (phone && allowed.some((b) => phone === b || phone.endsWith(b))) return true;
        } catch (e) { /* metadata failure must never break the handler */ }
    }
    return false;
}

const clearing = new Set();

// Ask the phone for older history (Baileys on-demand history sync)
// so a clear also reaches messages from before the bot saw them.
// Each round requests 50 messages older than the oldest tracked
// one; new keys arrive via messaging-history.set -> trackKey.
// Best-effort: WhatsApp decides how much history it hands over.
async function fetchOlderHistory(sock, groupJid) {
    if (!sock.fetchMessageHistory) return;
    for (let round = 0; round < 20; round++) {
        const arr = (store[groupJid] || []).filter((k) => k.ts);
        if (!arr.length) return;
        const oldest = arr.reduce((a, b) => (a.ts < b.ts ? a : b));
        const before = (store[groupJid] || []).length;
        try {
            await sock.fetchMessageHistory(100, {
                remoteJid: groupJid, id: oldest.id,
                participant: oldest.participant, fromMe: oldest.fromMe,
            }, oldest.ts);
        } catch (e) {
            console.log("[clear] history fetch failed:", e.message);
            return;
        }
        await new Promise((r) => setTimeout(r, 6000));
        const after = (store[groupJid] || []).length;
        console.log(`[clear] history round ${round + 1}: ${before} -> ${after} tracked`);
        if (after <= before && round >= 2) return;
    }
}

async function runClear(sock, groupJid) {
    if (clearing.has(groupJid)) return null;
    clearing.add(groupJid);
    try {
        await fetchOlderHistory(sock, groupJid);
        const keys = (store[groupJid] || []).slice();
        // Keep keys in store until deleted: failed deletes (rate
        // limit) must be retried on the next clear, not forgotten
        // (bot's own messages survived every clear, 2026-12-07).
        const failedKeys = [];
        let ok = 0, fail = 0;
        const ownJid = sock.user && sock.user.id
            ? String(sock.user.id).split(":")[0] + "@s.whatsapp.net" : undefined;
        for (const key of keys) {
            // Own messages: try with participant = own JID first
            // (group delete needs it), then without. Others: as tracked.
            const shapes = key.fromMe
                ? [
                    { remoteJid: key.remoteJid, id: key.id, fromMe: true, participant: ownJid },
                    { remoteJid: key.remoteJid, id: key.id, fromMe: true },
                    key,
                  ]
                : [key];
            let done = false;
            for (const delKey of shapes) {
                for (let attempt = 0; attempt < 4 && !done; attempt++) {
                    try {
                        await sock.sendMessage(groupJid, { delete: delKey });
                        done = true;
                    } catch (e) {
                        console.log(`[clear] delete failed fromMe=${!!key.fromMe}: ${e.message}`);
                        // WhatsApp rate-limits deletes (live 2026-12-07:
                        // own messages failed rate-overlimit). Wait and
                        // retry the same shape instead of giving up.
                        if (/rate-overlimit/i.test(e.message)) {
                            await new Promise((r) => setTimeout(r, 5000));
                            continue;
                        }
                        break;
                    }
                }
                if (done) break;
            }
            if (done) ok++; else { fail++; failedKeys.push(key); }
            await new Promise((r) => setTimeout(r, DELETE_DELAY_MS));
        }
        store[groupJid] = failedKeys;
        saveStore();
        console.log(`[clear] ${groupJid}: deleted ${ok}, failed ${fail}, of ${keys.length} tracked`);
        return { ok, fail, total: keys.length };
    } finally {
        clearing.delete(groupJid);
    }
}

module.exports = { trackKey, isClearSender, runClear };

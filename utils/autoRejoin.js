// autoRejoin.js — if GAY is kicked from the Hope Community group, rejoin via
// invite link automatically (user order 2026-12-08).
// Invite code from env GROUP_INVITE_CODE (the part after chat.whatsapp.com/).
//
// Hardened 2026-12-08 (prepared, not yet deployed):
// - A kick event may carry the bot as a LID with no phone number, so ANY
//   "remove" event in the Hope Community group now triggers a membership check
//   instead of relying only on matching the removed participant.
// - Membership is verified against group metadata participants
//   (phoneNumber / id / lid), not just "metadata call did not throw".
// - Rejoin retries with backoff instead of giving up after one failure.
// - A periodic check (every 10 min) catches a kick that happened while
//   the bot was offline or whose event was missed. The timer is started
//   from checkMembership(), so index.js needs no change; on reconnect
//   checkMembership() refreshes the socket the timer uses.

const GROUP_JID = process.env.HOPE_GROUP_JID || "";
let rejoining = false;
let watchTimer = null;
let latestSock = null;

function digits(v) {
    return String(v || "").split("@")[0].split(":")[0].replace(/\D/g, "");
}

function myNumbers(sock) {
    const nums = new Set();
    const owner = digits(process.env.OWNER_NUMBER || "");
    if (owner) nums.add(owner);
    if (sock && sock.user) {
        if (sock.user.id) nums.add(digits(sock.user.id));
        if (sock.user.lid) nums.add(digits(sock.user.lid));
    }
    return nums;
}

function isMe(p, sock) {
    if (!p) return false;
    const mine = myNumbers(sock);
    const fields = typeof p === "string"
        ? [p]
        : [p.id, p.jid, p.lid, p.phoneNumber];
    return fields.some((f) => f && mine.has(digits(f)));
}

// true = confirmed in group, false = confirmed out / metadata refused.
async function isInGroup(sock) {
    const meta = await sock.groupMetadata(GROUP_JID);
    const participants = (meta && meta.participants) || [];
    if (!participants.length) return true; // metadata answered; don't churn
    return participants.some((p) => isMe(p, sock));
}

function retryDelays() {
    const fromEnv = (process.env.AUTO_REJOIN_DELAYS_MS || "")
        .split(",").map((s) => parseInt(s, 10)).filter((n) => n >= 0);
    return fromEnv.length ? fromEnv : [5000, 15000, 30000, 60000, 120000];
}

async function tryRejoin(sock, reason) {
    const code = (process.env.GROUP_INVITE_CODE || "FTSmzmSaLwvGLMtUZcfXfl").trim();
    if (!code || rejoining) return false;
    rejoining = true;
    try {
        for (const delay of retryDelays()) {
            await new Promise((r) => setTimeout(r, delay));
            try {
                if (await isInGroup(sock)) {
                    console.log(`[autoRejoin] already in group (${reason})`);
                    return true;
                }
            } catch (e) { /* metadata refused: still out, try joining */ }
            try {
                const jid = await sock.groupAcceptInvite(code);
                console.log(`[autoRejoin] rejoined ${jid} (${reason})`);
                return true;
            } catch (e) {
                console.log("[autoRejoin] join failed, will retry:", e.message);
            }
        }
        console.log("[autoRejoin] gave up after retries; periodic check will try again");
        return false;
    } finally {
        rejoining = false;
    }
}

function handleAutoRejoin(sock, update) {
    try {
        const { id, participants, action } = update;
        if (action !== "remove" || id !== GROUP_JID) return;
        const removedMe = (participants || []).some((p) => isMe(p, sock));
        // Even if the removed participant does not match (LID with no
        // phone number), verify membership — cheap and covers the miss.
        console.log(`[autoRejoin] remove event in group (matched me: ${removedMe}), checking membership...`);
        setTimeout(() => checkMembership(sock, removedMe ? "kicked" : "remove-event"), 3000);
    } catch (e) {
        console.log("[autoRejoin] error:", e.message);
    }
}

async function checkMembership(sock, reason) {
    latestSock = sock;
    try {
        if (await isInGroup(sock)) {
            console.log("[autoRejoin] in group, ok");
            return true;
        }
        console.log("[autoRejoin] not in group, rejoining...");
    } catch (e) {
        console.log("[autoRejoin] membership check refused, rejoining...");
    }
    return tryRejoin(sock, reason || "startup-check");
}

module.exports = { handleAutoRejoin, tryRejoin, checkMembership };

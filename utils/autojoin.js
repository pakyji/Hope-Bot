// autojoin.js — auto-join group from invite link in group status.
// Adapted 2026-12-15 from code the owner pasted (Levanter-style bot() plugin)
// to GAY's Baileys structure. Toggle: .autojoin on/off (global setting).
const { getGroupSettings, setGroupSetting } = require("./settings");

const inviteRegex = /chat\.whatsapp\.com\/(?:invite\/)?([A-Za-z0-9]{20,24})/;
const seen = new Set();
const hooked = new WeakSet();

function isAutoJoinOn() {
    return getGroupSettings("__global").autoJoinStatus === true;
}
function setAutoJoin(on) {
    setGroupSetting("__global", "autoJoinStatus", !!on);
}

function hookAutoJoin(sock) {
    if (!sock || hooked.has(sock)) return;
    hooked.add(sock);
    sock.ev.on("messages.upsert", async ({ messages }) => {
        for (const m of messages || []) {
            try {
                const jid = m.key?.remoteJid;
                if (!jid || !m.message?.groupStatusMessageV2) continue;
                if (!isAutoJoinOn()) continue; { const now=Date.now(); global.__aj=(global.__aj||[]).filter(t=>now-t<3600000); if(global.__aj.length>=2) continue; global.__aj.push(now); }
                if (seen.has(m.key.id)) continue;
                seen.add(m.key.id);
                if (seen.size > 500) seen.delete(seen.values().next().value);
                const ts = Number(m.messageTimestamp?.low ?? m.messageTimestamp ?? 0);
                if (ts && Date.now() / 1000 - ts > 600) continue;
                const inner = m.message.groupStatusMessageV2.message || {};
                const found = JSON.stringify(inner).match(inviteRegex);
                if (!found) continue;
                try {
                    await sock.groupAcceptInvite(found[1]);
                    console.log("[autojoin] joined group from status invite");
                } catch (e) {
                    console.error("[autojoin] join failed:", e.message);
                }
            } catch (_e) { /* never crash handler */ }
        }
    });
}

module.exports = { hookAutoJoin, isAutoJoinOn, setAutoJoin };

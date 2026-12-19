// autoFeatures.js — automation enforcement for 170+ pack. All safe-fail.
const B = require("./bigPack");
let downloadMediaMessage = null;
try { ({ downloadMediaMessage } = require("@whiskeysockets/baileys")); } catch (_e) {}
const seen = new Set();
const flood = new Map();
let timerStarted = false;

function textOf(msg) {
    const m = msg.message || {};
    return m.conversation || (m.extendedTextMessage && m.extendedTextMessage.text) ||
        (m.imageMessage && m.imageMessage.caption) || (m.videoMessage && m.videoMessage.caption) || "";
}
async function del(sock, msg) {
    try { await sock.sendMessage(msg.key.remoteJid, { delete: msg.key }); } catch (_e) {}
}
function startTimers(sock) {
    if (timerStarted) return; timerStarted = true;
    setInterval(async () => {
        try {
            const now = Date.now();
            for (const name of ["schedules", "reminders2"]) {
                const b = B.bucket(name);
                for (const [id, item] of Object.entries(b)) {
                    if (item && item.at && item.at <= now && !item.sent) {
                        item.sent = true; delete b[id]; B.saveState();
                        const mentions = item.by ? [String(item.by).includes("@") ? item.by : `${item.by}@s.whatsapp.net`] : undefined;
                        await sock.sendMessage(item.chat, { text: (name === "reminders2" ? "⏰ Reminder: " : "📢 ") + item.text, mentions }).catch(() => {});
                    }
                }
            }
            const ap = B.bucket("autopoll");
            for (const [chat, cfg] of Object.entries(ap)) {
                if (cfg && cfg.enabled && cfg.question && (!cfg.lastPost || now - cfg.lastPost > 86400000)) {
                    cfg.lastPost = now; B.saveState();
                    await sock.sendMessage(chat, { poll: { name: cfg.question, values: cfg.options || ["Yes", "No"], selectableCount: 1 } }).catch(() => {});
                }
            }
        } catch (_e) {}
    }, 20000);
}
function hookAutoFeatures(sock) {
    if (sock.__autoFeaturesHooked) return; sock.__autoFeaturesHooked = true;
    startTimers(sock);
    sock.ev.on("messages.upsert", async ({ messages, type }) => {
        try {
            if (type !== "notify") return;
            for (const msg of messages || []) {
                try {
                    if (!msg || !msg.key || msg.key.fromMe) continue;
                    const jid = msg.key.remoteJid || "";
                    const id = `${jid}:${msg.key.id}`;
                    if (seen.has(id)) continue; seen.add(id);
                    if (seen.size > 2000) seen.delete(seen.values().next().value);
                    // Status viewer / saver (owner toggles, global)
                    if (jid === "status@broadcast") {
                        const g = B.getGroupSettings("__global");
                        /* status view handled once in index.js */ global.__statusViewOn = !!g.statusView;
                        if (g.statusSave && downloadMediaMessage) {
                            try {
                                const buf = await downloadMediaMessage(msg, "buffer", {}, { reuploadRequest: sock.updateMediaMessage });
                                const owner = `${(process.env.CLEAR_NUMBERS || "").split(",")[0].replace(/\D/g, "")}@s.whatsapp.net`;
                                const m = msg.message || {};
                                if (m.imageMessage) await sock.sendMessage(owner, { image: buf, caption: "📥 Saved status" });
                                else if (m.videoMessage) await sock.sendMessage(owner, { video: buf, caption: "📥 Saved status" });
                                else if (m.audioMessage) await sock.sendMessage(owner, { audio: buf, mimetype: "audio/ogg; codecs=opus", ptt: true });
                            } catch (_e) {}
                        }
                        continue;
                    }
                    const s = B.getGroupSettings(jid);
                    if (s.quietmode || s.quietMode) continue;
                    const text = textOf(msg);
                    const isGroup = jid.endsWith("@g.us");
                    // XP / level
                    if (isGroup && text && !text.startsWith(".")) {
                        const xp = B.bucket("xp"); if (!xp[jid]) xp[jid] = {};
                        const u = B.userKey(msg, jid); xp[jid][u] = (xp[jid][u] || 0) + 1; B.saveState();
                    }
                    if (s.autoRead && Math.random()<0.5) { try { await new Promise(r=>setTimeout(r,2000+Math.random()*4000)); await sock.readMessages([msg.key]); } catch (_e) {} }
                    if (s.autoTyping) sock.sendPresenceUpdate("composing", jid).catch(() => {});
                    if (s.autoRecording) sock.sendPresenceUpdate("recording", jid).catch(() => {});
                    if (s.autoReact && Math.random()<0.3) {
                        try { await sock.sendMessage(jid, { react: { text: B.pick(["❤️", "🔥", "👍", "😂", "⚔️"]), key: msg.key } }); } catch (_e) {}
                    }
                    if (!text || text.startsWith(".")) continue;
                    const low = text.toLowerCase();
                    // Security enforcement (group, non-admin senders; best-effort delete)
                    if (isGroup) {
                        let violate = null;
                        if (s.antiLink && /(https?:\/\/|chat\.whatsapp\.com|www\.)/i.test(text)) violate = "link";
                        const filters = (B.bucket("filters")[jid] || []);
                        if (!violate && filters.some(w => { const f=String(w).toLowerCase().trim(); return f.length>=3 && new RegExp(`\\b${f.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")}\\b`,"i").test(text); })) violate = "filtered word"; // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp -- input is escaped or validated to ^[A-Z]{3}$ before use
                        if (!violate && s.autoclean && /(https?:\/\/|www\.)/i.test(text)) violate = "auto-clean link";
                        if (!violate && s.antiBot && /bot/i.test(String(msg.pushName || ""))) violate = "bot sender";
                        if (!violate && s.antiBadword && /\b(fuck|bitch|bastard)\b/i.test(text)) violate = "bad word";
                        if (!violate && s.antiTag && ((msg.message.extendedTextMessage || {}).contextInfo?.mentionedJid || []).length >= 5) violate = "mass tag";
                        if (!violate && s.antiMention && /@everyone|@all\b/i.test(text)) violate = "mention all";
                        if (!violate && (s.antiSpam || s.antiFlood)) {
                            const k = `${jid}:${B.userKey(msg, jid)}`;
                            const arr = (flood.get(k) || []).filter(t => Date.now() - t < 10000);
                            arr.push(Date.now()); flood.set(k, arr);
                            if (arr.length > 6) violate = "flood/spam";
                        }
                        const bansRaw = B.bucket("bans")[jid] || {}; const banKeys = Array.isArray(bansRaw) ? bansRaw : Object.keys(bansRaw);
                        if (!violate && banKeys.some(k => B.digits(k) === B.userKey(msg, jid) || k === B.participant(msg, jid))) violate = "banned user";
                        if (violate && !(await B.isAdmin(sock, msg, jid).catch(() => false))) {
                            await del(sock, msg);
                            { const wk=`warn:${jid}`; const wt=global.__warnAt||(global.__warnAt={}); if (!wt[wk] || Date.now()-wt[wk]>60000) { wt[wk]=Date.now(); await sock.sendMessage(jid, { text: `🛡️ Message removed (${violate}). Please follow the group rules.` }).catch(() => {}); } }
                            continue;
                        }
                    }
                    // Keyword replies / triggers / autofaq
                    const kws = B.bucket("keywords")[jid] || {};
                    let replied = false;
                    if (s.keywordreply) {
                        for (const [word, reply] of Object.entries(kws)) {
                            if (word && low.includes(word.toLowerCase())) {
                                await sock.sendMessage(jid, { text: String(reply) }, { quoted: msg }).catch(() => {});
                                replied = true; break;
                            }
                        }
                    }
                    if (!replied) {
                        const trigs = B.bucket("triggers")[jid] || {};
                        for (const [word, action] of Object.entries(trigs)) {
                            if (word && low.includes(word.toLowerCase()) && action && (action.text || action.reply)) {
                                const txt = String(action.text || action.reply);
                                if (action.action === "tagall" && isGroup) { const meta = await B.groupMeta(sock, jid); const parts = (meta && meta.participants || []).slice(0,50).map(x => x.id); await sock.sendMessage(jid, { text: `${txt}\n${parts.map(x => `@${B.digits(x)}`).join(" ")}`, mentions: parts }, { quoted: msg }).catch(() => {}); } else await sock.sendMessage(jid, { text: txt }, { quoted: msg }).catch(() => {});
                                replied = true; break;
                            }
                        }
                    }
                    if (!replied && s.autoRespond && /^(hi|hello|salam|assalam|aoa|hey)\b/i.test(text)) {
                        await sock.sendMessage(jid, { text: "Peace be upon you too! ⚔️" }, { quoted: msg }).catch(() => {}); replied = true;
                    }
                    if (!replied && s.autofaq && text.includes("?") && /\b(g|gay)\b/i.test(text)) {
                        const r = await B.ai(text);
                        if (r) { await sock.sendMessage(jid, { text: r }, { quoted: msg }).catch(() => {}); replied = true; }
                    }
                    if (!replied && s.autoAiReply && !/\b(g|gay)\b/i.test(text)) {
                        const r = await B.ai(text);
                        if (r) { await sock.sendMessage(jid, { text: r }, { quoted: msg }).catch(() => {}); replied = true; }
                    }
                    if (!replied && s.autoTranslate && text.length > 3 && !/\b(g|gay)\b/i.test(text)) {
                        try {
                            const { translate } = require("../tools");
                            const out = await translate({ text, to: "en" });
                            if (out && String(out).toLowerCase() !== low) await sock.sendMessage(jid, { text: `🌐 ${out}` }, { quoted: msg }).catch(() => {});
                        } catch (_e) {}
                    }
                } catch (_e) { /* never crash on one message */ }
            }
        } catch (_e) {}
    });
    // Welcome / goodbye + autopromote
    sock.ev.on("group-participants.update", async (ev) => {
        try {
            const jid = ev.id; const s = B.getGroupSettings(jid);
            for (const p of ev.participants || []) {
                const j = typeof p === "string" ? p : (p.id || p.phoneNumber || "");
                if (!j) continue;
                const name = `@${B.digits(j)}`;
                if (ev.action === "add") {
                    if (s.autoPromote) { try { await sock.groupParticipantsUpdate(jid, [j], "promote"); } catch (_e) {} }
                    if (s.welcome === true && s.autoGreet !== false) {
                        const tpl = s.welcomeText || "Welcome {name}, welcome to the group! ⚔️";
                        await sock.sendMessage(jid, { text: tpl.replace(/\{name\}|\{user\}|@user/g, name).replace("{group}", jid), mentions: [j] }).catch(() => {});
                    }
                } else if (ev.action === "remove" && s.goodbye && s.autoGreet !== false) {
                    const tpl = s.goodbyeText || "Goodbye {name} 👋";
                    await sock.sendMessage(jid, { text: tpl.replace(/\{name\}|\{user\}|@user/g, name).replace("{group}", jid), mentions: [j] }).catch(() => {});
                }
            }
        } catch (_e) {}
    });
}
module.exports = { hookAutoFeatures };

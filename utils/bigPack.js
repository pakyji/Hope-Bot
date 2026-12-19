// bigPack.js — shared helpers for the 170+ command pack (2026-12-16).
// Every handler must safe-fail: wrap in try/catch, friendly message, never crash.
const fs = require("node:fs");
const path = require("node:path");
const { chat } = require("../aiCombo");
const { getGroupSettings, setGroupSetting } = require("./settings");
const { isClearSender } = require("./clearChat");
let downloadMediaMessage = null;
try { ({ downloadMediaMessage } = require("@whiskeysockets/baileys")); } catch (_e) {}

const statePath = path.join(__dirname, "bigState.json");
let state = {};
try { state = JSON.parse(fs.readFileSync(statePath, "utf8")); if (!state || typeof state!=="object" || Array.isArray(state)) throw new Error("bad state"); } catch (_e) { try { if (fs.existsSync(statePath)) fs.renameSync(statePath, `${statePath}.corrupt-${Date.now()}`); } catch(_){} state = {}; }
let saveTimer = null;
function saveState() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
        saveTimer = null;
        try { const tmp=`${statePath}.tmp-${process.pid}`; const fd=fs.openSync(tmp,"w"); fs.writeSync(fd, JSON.stringify(state,null,1)); fs.fsyncSync(fd); fs.closeSync(fd); fs.renameSync(tmp,statePath); } catch (_e) {}
    }, 500);
}
function bucket(name) { if (!state[name]) state[name] = {}; return state[name]; }

async function send(sock, msg, sender, text) {
    return sock.sendMessage(sender, { text: String(text).slice(0, 6000) }, { quoted: msg });
}
function participant(msg, sender) {
    return (msg.key && (msg.key.participant || msg.key.participantAlt)) || sender;
}
function userKey(msg, sender) {
    const p = participant(msg, sender);
    return String(p).split("@")[0].split(":")[0];
}
function mentionsOf(msg) {
    const ctx = msg.message && msg.message.extendedTextMessage && msg.message.extendedTextMessage.contextInfo;
    return (ctx && ctx.mentionedJid) || [];
}
function quotedCtx(msg) {
    const m = msg.message || {};
    for (const k of Object.keys(m)) {
        const c = m[k] && m[k].contextInfo;
        if (c && (c.quotedMessage || c.stanzaId)) return c;
    }
    return null;
}
function quotedMessage(msg) {
    const c = quotedCtx(msg);
    if (!c || !c.quotedMessage) return null;
    return { key: { remoteJid: msg.key.remoteJid, id: c.stanzaId, participant: c.participant, fromMe: false }, message: c.quotedMessage };
}
function targetJids(msg, args) {
    const out = [...mentionsOf(msg)];
    const c = quotedCtx(msg);
    if (c && c.participant) out.push(c.participant);
    for (const a of args || []) {
        const d = String(a).replace(/\D/g, "");
        if (d.length >= 7) out.push(`${d}@s.whatsapp.net`);
    }
    return [...new Set(out)];
}
async function groupMeta(sock, sender) {
    if (!String(sender).endsWith("@g.us")) return null;
    try { return await sock.groupMetadata(sender); } catch (_e) { return null; }
}
function digits(j) { return String(j || "").split("@")[0].split(":")[0].replace(/\D/g, ""); }
async function isAdmin(sock, msg, sender) {
    if (await isOwner(sock, msg)) return true;
    const meta = await groupMeta(sock, sender);
    if (!meta) return false;
    const me = participant(msg, sender);
    const p = (meta.participants || []).find(x =>
        x.id === me || digits(x.id) === digits(me) ||
        (x.phoneNumber && digits(x.phoneNumber) === digits(me)) ||
        (x.lid && x.lid === me));
    return !!(p && (p.admin === "admin" || p.admin === "superadmin"));
}
async function isOwner(sock, msg) {
    try {
        if (await isClearSender(sock, msg)) return true;
        const allowed = (process.env.CLEAR_NUMBERS || "").split(",").map(x => x.replace(/\D/g, "")).filter(x => x.length >= 7);
        const key = msg.key || {};
        for (const cand of [key.remoteJid, key.remoteJidAlt, key.participant, key.participantAlt, key.participantPn]) {
            if (cand && String(cand).endsWith("@s.whatsapp.net") && allowed.includes(digits(cand))) return true;
        }
        return false;
    } catch (_e) { return false; }
}
async function requireAdmin(sock, msg, sender) {
    if (!String(sender).endsWith("@g.us")) { await send(sock, msg, sender, "This command only works in a group."); return false; }
    if (!(await isAdmin(sock, msg, sender))) { await send(sock, msg, sender, "⛔ This is only for group admins."); return false; }
    return true;
}
async function requireOwner(sock, msg, sender) {
    if (!(await isOwner(sock, msg))) { await send(sock, msg, sender, "⛔ This is only for the owner."); return false; }
    return true;
}
async function ai(prompt, system) {
    try {
        const r = await chat([
            { role: "system", content: system || "You are Hope Bot, friendly WhatsApp assistant. Reply in English only, even if the user writes in Londonn Urdu, Urdu or Hindi. Be helpful, concise but complete. No fake claims." },
            { role: "user", content: String(prompt).slice(0, 4000) },
        ]);
        return r || null;
    } catch (_e) { return null; }
}
async function aiReply(sock, msg, sender, prompt, system) {
    await sock.sendPresenceUpdate("composing", sender).catch(() => {});
    const r = await ai(prompt, system);
    return send(sock, msg, sender, r || "❌ The AI is not answering right now, try again in a bit.");
}
async function fetchJson(url, opts) {
    const res = await fetch(url, { ...(opts || {}), signal: AbortSignal.timeout(20000), headers: { "User-Agent": "GAY-Bot/1.0", ...((opts && opts.headers) || {}) } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
}
async function fetchText(url, opts) {
    const res = await fetch(url, { ...(opts || {}), signal: AbortSignal.timeout(20000), headers: { "User-Agent": "GAY-Bot/1.0", ...((opts && opts.headers) || {}) } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.text();
}
function setting(sender, key, def) {
    const s = getGroupSettings(sender);
    return s[key] === undefined ? def : s[key];
}
async function toggleCmd(sock, msg, sender, args, key, label, adminOnly = true) {
    if (adminOnly && String(sender).endsWith("@g.us") && !(await requireAdmin(sock, msg, sender))) return;
    const v = String((args && args[0]) || "").toLowerCase();
    if (v !== "on" && v !== "off") {
        return send(sock, msg, sender, `${label}: ${setting(sender, key, false) ? "ON ✅" : "OFF ❌"}\nUsage: .${key.toLowerCase()} on/off`);
    }
    setGroupSetting(sender, key, v === "on");
    return send(sock, msg, sender, `${label} turned ${v === "on" ? "ON ✅" : "OFF ❌"}.`);
}
async function downloadQuoted(sock, msg) {
    const q = quotedMessage(msg) || msg;
    if (!downloadMediaMessage) throw new Error("media download unavailable");
    return downloadMediaMessage(q, "buffer", {}, { reuploadRequest: sock.updateMediaMessage });
}
function safe(name, description, fn) {
    return {
        name, description,
        async execute(sock, msg, sender, args) {
            try { await fn(sock, msg, sender, args || []); }
            catch (e) {
                console.error("[%s] error:", name, e && e.message);
                try { await send(sock, msg, sender, `❌ Something went wrong with .${name}, try again.`); } catch (_e2) {}
            }
        },
    };
}
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
module.exports = { state, saveState, bucket, send, participant, userKey, mentionsOf, quotedCtx, quotedMessage, targetJids, groupMeta, digits, isAdmin, isOwner, requireAdmin, requireOwner, ai, aiReply, fetchJson, fetchText, setting, toggleCmd, downloadQuoted, safe, pick, getGroupSettings, setGroupSetting };

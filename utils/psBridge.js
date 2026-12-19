// psBridge.js — GAY (WhatsApp) <-> ps1 (PSN) bridge.
// WA -> PS: Owner only. `.ps <text>` sends directly (user removed
// confirmation 2026-12-16); ps1 posts to the PS group.
// PS -> WA: ps1 POSTs /bridge/wa-send (shared secret) and the
// message lands in the community WhatsApp group. Read-only relay.
// Payload: {sender, group, text, uid, note?, media?} where media is
// {kind, mimetype, fileName, dataBase64} (kind: image/video/voice/
// audio/document/sticker, max 16 MB — bigger gets an honest English
// note instead). Legacy {text} payloads relay as plain text.
// Duplicate uids are dropped; relays capped at 30/hour here too
// (ps1 paces 2s + caps 30/hour on its side as well).
// Caption text passes through utils/autoTranslate.js
// maybeTranslate(text) when present (optional require, original
// text on any failure).
// Secret lives only in env BRIDGE_SECRET on both deployments.
const http = require("node:http");
const crypto = require("node:crypto");

const OWNER_SENDER_NUMBER = (process.env.OWNER_NUMBER || (process.env.CLEAR_NUMBERS || "").split(",")[0] || "").replace(/\D/g, ""); // only sender allowed (env, never hardcode numbers)
const { getMainGroupJid } = require("./mainGroup");
// Relay target = main group (.setmain), env group as fallback.
function MAIN_GROUP_JID() { return getMainGroupJid(); }
const PENDING_TTL_MS = 10 * 60 * 1000;

let pending = null; // {text, chatJid, at}
let serverStarted = false;
let sockRef = null;

const MEDIA_CAP_BYTES = 16 * 1024 * 1024; // WhatsApp media limit
const RELAY_CAP_PER_HOUR = 30;
const MAX_BODY_BYTES = 24 * 1024 * 1024; // 16 MB media as base64 + JSON
const seenRelayUids = new Set();
let relayTimes = [];
let autoTranslateLoader = null; // test hook; null = dynamic require
let autoTranslateModule = null;

async function translateForRelay(text) {
    const original = String(text || "");
    if (!original.trim()) return original;
    try {
        let mod = autoTranslateModule;
        if (!mod) {
            mod = autoTranslateLoader ? autoTranslateLoader() : require("./autoTranslate");
            if (!autoTranslateLoader) autoTranslateModule = mod;
        }
        if (!mod || typeof mod.maybeTranslate !== "function") return original;
        const out = await mod.maybeTranslate(original);
        return typeof out === "string" && out.trim() ? out : original;
    } catch (_e) {
        return original;
    }
}

function relayCapOk() {
    const now = Date.now();
    relayTimes = relayTimes.filter((t) => now - t < 3600000);
    if (relayTimes.length >= RELAY_CAP_PER_HOUR) return false;
    relayTimes.push(now);
    return true;
}

// Handle one ps1 -> WhatsApp relay payload. Returns
// {code, body} for the HTTP layer; never throws for bad media —
// unrelayable media becomes an honest English note instead.
async function handleWaSend(data) {
    if (!sockRef) return { code: 503, body: { ok: false, error: "whatsapp not connected" } };
    if (!MAIN_GROUP_JID()) return { code: 503, body: { ok: false, error: "no main group set" } };
    data = data && typeof data === "object" ? data : {};
    const uid = data.uid ? String(data.uid) : "";
    if (uid && seenRelayUids.has(uid)) return { code: 200, body: { ok: true, duplicate: true } };

    const sender = String(data.sender || "").trim().slice(0, 80);
    const group = String(data.group || "").trim().slice(0, 80);
    const structured = Boolean(sender || group);
    let caption = String(data.text || "").trim().slice(0, 1000);
    const note = String(data.note || "").trim().slice(0, 500);
    const media = data.media && typeof data.media === "object" ? data.media : null;
    if (!caption && !note && !media) return { code: 400, body: { ok: false, error: "empty text" } };
    if (!relayCapOk()) return { code: 429, body: { ok: false, error: "relay cap reached" } };
    if (uid) {
        seenRelayUids.add(uid);
        if (seenRelayUids.size > 500) { seenRelayUids.clear(); seenRelayUids.add(uid); }
    }

    // Legacy payload: pre-labelled plain text, relay untouched.
    if (!structured && !media && !note) {
        await sockRef.sendMessage(MAIN_GROUP_JID(), { text: caption.slice(0, 1000) });
        console.log(`[psBridge] PS -> WA relayed (${caption.length} chars)`);
        return { code: 200, body: { ok: true } };
    }

    const head = `🎮 PS [${group || "group"}] ${sender || "PS"}`;
    if (caption) caption = await translateForRelay(caption);
    const labelled = caption ? `${head}: ${caption.slice(0, 900)}` : head;

    if (note && !media) {
        const text = `${head}: ${note}${caption ? ` — ${caption.slice(0, 900)}` : ""}`;
        await sockRef.sendMessage(MAIN_GROUP_JID(), { text });
        console.log("[psBridge] PS -> WA relayed note");
        return { code: 200, body: { ok: true, note: true } };
    }

    if (media) {
        const kind = String(media.kind || "document").toLowerCase();
        const mime = String(media.mimetype || "").slice(0, 100);
        const fileName = String(media.fileName || "ps-file").slice(0, 120);
        let buffer = null;
        try {
            buffer = Buffer.from(String(media.dataBase64 || ""), "base64");
        } catch (_e) { buffer = null; }
        if (!buffer || !buffer.length || buffer.length > MEDIA_CAP_BYTES) {
            const what = kind === "voice" ? "voice message" : kind;
            const why = buffer && buffer.length > MEDIA_CAP_BYTES
                ? "that is too large to relay to WhatsApp (16 MB limit)"
                : "that could not be relayed to WhatsApp";
            await sockRef.sendMessage(MAIN_GROUP_JID(), {
                text: `${head}: sent a ${what} ${why}.${caption ? ` — ${caption.slice(0, 900)}` : ""}`,
            });
            console.log(`[psBridge] PS -> WA media note (${kind}, unusable payload)`);
            return { code: 200, body: { ok: true, note: true } };
        }
        try {
            if (kind === "image") {
                await sockRef.sendMessage(MAIN_GROUP_JID(), { image: buffer, caption: labelled });
            } else if (kind === "video") {
                await sockRef.sendMessage(MAIN_GROUP_JID(), { video: buffer, caption: labelled });
            } else if (kind === "sticker") {
                await sockRef.sendMessage(MAIN_GROUP_JID(), { text: labelled });
                await sockRef.sendMessage(MAIN_GROUP_JID(), { sticker: buffer });
            } else if (kind === "voice" || kind === "audio") {
                await sockRef.sendMessage(MAIN_GROUP_JID(), { text: labelled });
                // PSN voice is audio/3gpp; WhatsApp voice notes want
                // ogg/opus, so only mark ptt for opus, else plain audio.
                const isOpus = /ogg|opus/i.test(mime);
                await sockRef.sendMessage(MAIN_GROUP_JID(), {
                    audio: buffer,
                    ptt: kind === "voice" && isOpus,
                    mimetype: mime || "audio/3gpp",
                });
            } else {
                await sockRef.sendMessage(MAIN_GROUP_JID(), {
                    document: buffer, fileName,
                    mimetype: mime || "application/octet-stream", caption: labelled,
                });
            }
        } catch (e) {
            console.error("[psBridge] media relay send failed (%s):", kind, e.message);
            const what = kind === "voice" ? "voice message" : kind;
            try {
                await sockRef.sendMessage(MAIN_GROUP_JID(), {
                    text: `${head}: sent a ${what} that could not be relayed to WhatsApp.`,
                });
            } catch (_e2) {}
            return { code: 200, body: { ok: true, note: true } };
        }
        console.log(`[psBridge] PS -> WA relayed ${kind} (${buffer.length} bytes)`);
        return { code: 200, body: { ok: true } };
    }

    await sockRef.sendMessage(MAIN_GROUP_JID(), { text: labelled.slice(0, 1000) });
    console.log(`[psBridge] PS -> WA relayed (${caption.length} chars)`);
    return { code: 200, body: { ok: true } };
}

function digits(jid) {
    return String(jid || "").split("@")[0].split(":")[0].replace(/\D/g, "");
}

async function isOwner(sock, msg) {
    const key = (msg && msg.key) || {};
    for (const cand of [key.participant, key.participantAlt, key.participantPn, key.remoteJid, key.remoteJidAlt]) {
        if (cand && digits(cand) === OWNER_SENDER_NUMBER) return true;
    }
    // LID participant in a group: resolve via group metadata.
    if (key.participant && String(key.remoteJid || "").endsWith("@g.us") && sock) {
        try {
            const meta = await sock.groupMetadata(key.remoteJid);
            for (const p of meta.participants || []) {
                const phone = String(p.phoneNumber || "").replace(/\D/g, "");
                if (phone !== OWNER_SENDER_NUMBER) continue;
                if (digits(p.id) === digits(key.participant)) return true;
                if (p.lid && digits(p.lid) === digits(key.participant)) return true;
            }
        } catch (_e) { /* never break handler */ }
    }
    return false;
}

function setPending(text, chatJid) {
    pending = { text, chatJid, at: Date.now() };
    return pending;
}
function getPending() {
    if (pending && Date.now() - pending.at > PENDING_TTL_MS) pending = null;
    return pending;
}
function clearPending() { pending = null; }

// WA -> PS target: "ps1" (default, PS_BRIDGE_URL/BRIDGE_SECRET)
// or "owner" (PS2_BRIDGE_URL/PS2_BRIDGE_SECRET).
// Both bots post to the same PS community group; the owner picks who.
async function sendToPs(text, target) {
    const prof = String(target || "").toLowerCase() === "ps2";
    const base = (prof ? process.env.PS2_BRIDGE_URL : process.env.PS_BRIDGE_URL || "").replace(/\/$/, "");
    const secret = prof ? (process.env.PS2_BRIDGE_SECRET || "") : (process.env.BRIDGE_SECRET || "");
    if (!base || !secret) throw new Error(`Bridge not configured (${prof ? "PS2_BRIDGE_URL/PS2_BRIDGE_SECRET" : "PS_BRIDGE_URL/BRIDGE_SECRET"} missing)`);
    const res = await fetch(`${base}/bridge/ps-send`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-bridge-secret": secret },
        body: JSON.stringify({ text }),
        signal: AbortSignal.timeout(50000), // owner bridge waits for actual PS send
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(`${prof ? "ps2" : "ps1"} bridge HTTP ${res.status}`);
    return data;
}
// owner <-> ps1 chat toggle on owner (secret endpoint).
// action: "on" | "off" | "status" -> { pschat: boolean }
async function psChat(action) {
    const base = (process.env.PS2_BRIDGE_URL || "").replace(/\/$/, "");
    const secret = process.env.PS2_BRIDGE_SECRET || "";
    if (!base || !secret) throw new Error("Bridge not configured (PS2_BRIDGE_URL/PS2_BRIDGE_SECRET missing)");
    const res = await fetch(`${base}/bridge/ps-chat`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-bridge-secret": secret },
        body: JSON.stringify({ action: String(action || "status") }),
        signal: AbortSignal.timeout(10000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(`owner bridge HTTP ${res.status}`);
    return { pschat: Boolean(data.pschat) };
}
function ps2Configured() {
    return Boolean(process.env.PS2_BRIDGE_URL && process.env.PS2_BRIDGE_SECRET);
}

// PS relay toggle/status on ps1 (secret-protected endpoint).
// action: "on" | "off" | "status" -> { relay: boolean }
async function psRelay(action) {
    const base = (process.env.PS_BRIDGE_URL || "").replace(/\/$/, "");
    const secret = process.env.BRIDGE_SECRET || "";
    if (!base || !secret) throw new Error("Bridge not configured (PS_BRIDGE_URL/BRIDGE_SECRET missing)");
    const res = await fetch(`${base}/bridge/ps-relay`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-bridge-secret": secret },
        body: JSON.stringify({ action: String(action || "status") }),
        signal: AbortSignal.timeout(10000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(`ps1 bridge HTTP ${res.status}`);
    return { relay: Boolean(data.relay) };
}
function psConfigured() {
    return Boolean(process.env.PS_BRIDGE_URL && process.env.BRIDGE_SECRET);
}

function secretOk(req) {
    const want = String(process.env.BRIDGE_SECRET || "").trim();
    const got = String(req.headers["x-bridge-secret"] || "").trim();
    if (!want || got.length !== want.length) return false;
    return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

function startBridgeServer(sock) {
    sockRef = sock;
    try { require("./sessionNotify").setSock(sock); } catch (_e) {}
    try { require("./uptimeMonitor").startUptimeMonitor(sock); } catch (e) { console.error("[uptime] start failed:", e.message); }
    if (serverStarted) return;
    serverStarted = true;
    const port = Number(process.env.SERVER_PORT || 25760);
    const server = http.createServer((req, res) => { // nosemgrep: problem-based-packs.insecure-transport.js-node.using-http-server.using-http-server -- plain HTTP only behind the hosting TLS proxy; routes are secret-checked
        const send = (code, obj) => {
            res.writeHead(code, { "content-type": "application/json" });
            res.end(JSON.stringify(obj));
        };
        try {
            if (req.url && (req.url.startsWith("/s/") || req.url.startsWith("/public/") || req.url.startsWith("/bg-anime.mp4"))) {
                const { handleQrRequest } = require("./qrSession");
                if (handleQrRequest(req, res)) return;
            }
            if (req.method === "GET" && req.url === "/bridge/health") {
                return send(200, { ok: true, bridge: "gay", configured: Boolean(process.env.BRIDGE_SECRET) });
            }
            if (req.method === "POST" && req.url === "/github-webhook") {
                const chunks = [];
                let total = 0;
                let tooBig = false;
                req.on("data", (c) => {
                    total += c.length;
                    if (total > 1024 * 1024) { tooBig = true; req.destroy(); return; }
                    chunks.push(c);
                });
                req.on("end", async () => {
                    if (tooBig) return send(413, { ok: false, error: "payload too large" });
                    try {
                        const { handleGithubWebhook } = require("./githubNotify");
                        const result = await handleGithubWebhook({ headers: req.headers, rawBody: Buffer.concat(chunks), sock: sockRef });
                        return send(result.code, result.body);
                    } catch (e) {
                        console.error("[githubNotify] webhook failed:", e.message);
                        return send(500, { ok: false, error: "send failed" });
                    }
                });
                return;
            }
            if (req.method === "POST" && req.url === "/stripe-webhook") {
                const chunks = [];
                let total = 0;
                let tooBig = false;
                req.on("data", (c) => {
                    total += c.length;
                    if (total > 1024 * 1024) { tooBig = true; req.destroy(); return; }
                    chunks.push(c);
                });
                req.on("end", async () => {
                    if (tooBig) return send(413, { ok: false, error: "payload too large" });
                    try {
                        const { handleStripeWebhook } = require("./stripeNotify");
                        const result = await handleStripeWebhook({ headers: req.headers, rawBody: Buffer.concat(chunks), sock: sockRef });
                        return send(result.code, result.body);
                    } catch (e) {
                        console.error("[stripeNotify] webhook failed:", e.message);
                        return send(500, { ok: false, error: "send failed" });
                    }
                });
                return;
            }
            if (req.method === "POST" && req.url === "/bridge/wa-send") {
                if (!secretOk(req)) return send(401, { ok: false, error: "unauthorized" });
                const chunks = [];
                let total = 0;
                let tooBig = false;
                req.on("data", (c) => {
                    total += c.length;
                    if (total > MAX_BODY_BYTES) { tooBig = true; req.destroy(); return; }
                    chunks.push(c);
                });
                req.on("end", async () => {
                    if (tooBig) return send(413, { ok: false, error: "payload too large" });
                    try {
                        const data = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
                        const result = await handleWaSend(data);
                        return send(result.code, result.body);
                    } catch (e) {
                        console.error("[psBridge] wa-send failed:", e.message);
                        return send(500, { ok: false, error: "send failed" });
                    }
                });
                return;
            }
            return send(404, { ok: false });
        } catch (_e) {
            return send(500, { ok: false });
        }
    });
    server.on("error", (e) => console.error("[psBridge] server error:", e.message));
    server.listen(port, () => console.log(`[psBridge] listening on ${port}`));
}

module.exports = {
    isOwner, psRelay, psChat, psConfigured, ps2Configured, setPending, getPending, clearPending, sendToPs, startBridgeServer, mainGroupJid: MAIN_GROUP_JID,
    // Test hooks (not part of the bridge contract).
    handleWaSend,
    _setSock: (s) => { sockRef = s; },
    _setAutoTranslateLoader: (fn) => { autoTranslateLoader = fn || null; autoTranslateModule = null; },
    _translateForRelay: translateForRelay,
    _resetRelayState: () => { seenRelayUids.clear(); relayTimes = []; },
};

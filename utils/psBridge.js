// psBridge.js — GAY (WhatsApp) <-> proposta (PSN) bridge.
// WA -> PS: owner only. `.ps <text>` sends directly (user removed
// confirmation 2026-12-16); proposta posts to the PS group.
// PS -> WA: proposta POSTs /bridge/wa-send (shared secret) and the
// message lands in the Syndicate WhatsApp group. Read-only relay.
// Secret lives only in env BRIDGE_SECRET on both deployments.
const http = require("http");
const crypto = require("crypto");

const OWNER_SENDER_NUMBER = process.env.OWNER_NUMBER || ""; // only sender allowed
const SYNDICATE_JID = process.env.WA_SYNDICATE_JID || "";
const PENDING_TTL_MS = 10 * 60 * 1000;

let pending = null; // {text, chatJid, at}
let serverStarted = false;
let sockRef = null;

function digits(jid) {
    return String(jid || "").split("@")[0].split(":")[0].replace(/\D/g, "");
}

async function isInayat(sock, msg) {
    const key = (msg && msg.key) || {};
    for (const cand of [key.participant, key.participantAlt, key.participantPn, key.remoteJid]) {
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
        } catch (e) { /* never break handler */ }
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

async function sendToPs(text) {
    const base = (process.env.PS_BRIDGE_URL || "").replace(/\/$/, "");
    const secret = process.env.BRIDGE_SECRET || "";
    if (!base || !secret) throw new Error("Bridge not configured (PS_BRIDGE_URL/BRIDGE_SECRET missing)");
    const res = await fetch(base + "/bridge/ps-send", {
        method: "POST",
        headers: { "content-type": "application/json", "x-bridge-secret": secret },
        body: JSON.stringify({ text }),
        signal: AbortSignal.timeout(15000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error("proposta bridge HTTP " + res.status);
    return data;
}

// PS relay toggle/status on proposta (secret-protected endpoint).
// action: "on" | "off" | "status" -> { relay: boolean }
async function psRelay(action) {
    const base = (process.env.PS_BRIDGE_URL || "").replace(/\/$/, "");
    const secret = process.env.BRIDGE_SECRET || "";
    if (!base || !secret) throw new Error("Bridge not configured (PS_BRIDGE_URL/BRIDGE_SECRET missing)");
    const res = await fetch(base + "/bridge/ps-relay", {
        method: "POST",
        headers: { "content-type": "application/json", "x-bridge-secret": secret },
        body: JSON.stringify({ action: String(action || "status") }),
        signal: AbortSignal.timeout(10000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error("proposta bridge HTTP " + res.status);
    return { relay: Boolean(data.relay) };
}
function psConfigured() {
    return Boolean(process.env.PS_BRIDGE_URL && process.env.BRIDGE_SECRET);
}

function secretOk(req) {
    const want = process.env.BRIDGE_SECRET || "";
    const got = String(req.headers["x-bridge-secret"] || "");
    if (!want || got.length !== want.length) return false;
    return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

function startBridgeServer(sock) {
    sockRef = sock;
    if (serverStarted) return;
    serverStarted = true;
    const port = Number(process.env.SERVER_PORT || 25760);
    const server = http.createServer((req, res) => {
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
            if (req.method === "POST" && req.url === "/bridge/wa-send") {
                if (!secretOk(req)) return send(401, { ok: false, error: "unauthorized" });
                let body = "";
                req.on("data", (c) => { body += c; if (body.length > 8192) req.destroy(); });
                req.on("end", async () => {
                    try {
                        const data = JSON.parse(body || "{}");
                        const text = String(data.text || "").trim().slice(0, 1000);
                        if (!text) return send(400, { ok: false, error: "empty text" });
                        if (!sockRef) return send(503, { ok: false, error: "whatsapp not connected" });
                        await sockRef.sendMessage(SYNDICATE_JID, { text });
                        console.log("[psBridge] PS -> WA relayed (" + text.length + " chars)");
                        return send(200, { ok: true });
                    } catch (e) {
                        console.error("[psBridge] wa-send failed:", e.message);
                        return send(500, { ok: false, error: "send failed" });
                    }
                });
                return;
            }
            return send(404, { ok: false });
        } catch (e) {
            return send(500, { ok: false });
        }
    });
    server.on("error", (e) => console.error("[psBridge] server error:", e.message));
    server.listen(port, () => console.log("[psBridge] listening on " + port));
}

module.exports = { isInayat, psRelay, psConfigured, setPending, getPending, clearPending, sendToPs, startBridgeServer, SYNDICATE_JID };

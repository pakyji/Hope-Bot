// voiceCall.js — WhatsApp voice calls via baileys-voip (Baileys 7.2).
// Incoming call: auto-answer, play greeting, hang up after greeting.
// Outgoing: placeCall(jid) used by .call command.
// All failures are caught: calls must never break the message bot.
//
// 2026-12-14 relay fix: default dialer uses iceServers:[] (host candidate =
// container private IP only) and a 10s timeout; live call failed with
// "relay connect failed: Timed out opening the relay channel". Custom
// dialRelay below races two PeerConnections (STUN srflx candidate + plain),
// 25s timeout, and logs ICE state/candidates + a UDP egress self-test so
// logs show whether the host blocks outbound UDP.
const fs = require("node:fs");
const path = require("node:path");
const dgram = require("node:dgram");

const GREETING = path.join(__dirname, "..", "assets", "call-greeting.mp3");
const FFMPEG = path.join(__dirname, "..", "ffmpeg");
if (!process.env.FFMPEG_PATH && fs.existsSync(FFMPEG)) {
    try { fs.chmodSync(FFMPEG, 0o755); } catch (_e) {}
    process.env.FFMPEG_PATH = FFMPEG;
}

let calls = null;
let callsSock = null;
let voip = null;

// --- UDP egress self-test (STUN binding request) ---------------------------
function testUdpEgress() {
    try {
        const sock = dgram.createSocket("udp4");
        const req = Buffer.alloc(20);
        req.writeUInt16BE(0x0001, 0); // binding request
        req.writeUInt16BE(0, 2);
        req.writeUInt32BE(0x2112a442, 4); // magic cookie
        for (let i = 8; i < 20; i++) req[i] = Math.floor(Math.random() * 256);
        const timer = setTimeout(() => {
            console.log("[call] udp-egress FAIL: no STUN reply in 5s (host may block outbound UDP)");
            try { sock.close(); } catch (_e) {}
        }, 5000);
        sock.on("message", () => {
            clearTimeout(timer);
            console.log("[call] udp-egress ok: STUN reply received");
            try { sock.close(); } catch (_e) {}
        });
        sock.on("error", (e) => {
            clearTimeout(timer);
            console.log("[call] udp-egress FAIL:", e.message);
            try { sock.close(); } catch (_err) {}
        });
        sock.send(req, 19302, "stun.l.google.com");
    } catch (e) {
        console.log("[call] udp-egress FAIL:", e.message);
    }
}

// --- Custom relay dialer ---------------------------------------------------
// Synthetic answer SDP, same shape baileys-voip builds (WAWeb relay utils).
const RELAY_FINGERPRINT = "F9:CA:0C:98:A3:CC:71:D6:42:CE:5A:E2:53:D2:15:20:D3:1B:BA:D8:57:A4:F0:AF:BE:0B:FB:F3:6B:0C:A0:68";
function buildRelayAnswerSdp(offer, { ip, port, iceUfrag, icePwd }) {
    return offer.trimEnd().split(/\r?\n/)
        .filter((line) => !/^a=(?:candidate:|end-of-candidates$|ice-options:)/.test(line))
        .map((line) => {
            if (line === "a=setup:actpass") return "a=setup:passive";
            if (line.startsWith("a=ice-ufrag:")) return `a=ice-ufrag:${iceUfrag}`;
            if (line.startsWith("a=ice-pwd:")) return `a=ice-pwd:${icePwd}`;
            if (line.startsWith("a=fingerprint:")) return `a=fingerprint:sha-256 ${RELAY_FINGERPRINT}`;
            if (line.startsWith("a=max-message-size:")) return "a=max-message-size:1500";
            return line;
        })
        .concat(`a=candidate:2 1 udp 2122262783 ${ip} ${port} typ host generation 0 network-cost 5`, "a=end-of-candidates", "")
        .join("\r\n");
}

function dialOnce(native, endpoint, events, config, label, timeoutMs) {
    return new Promise((resolve, reject) => {
        let settled = false;
        let opened = false;
        const pc = new native.PeerConnection("baileys-voip-relay", config);
        const finish = (reason) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            try { pc.close(); } catch (_e) {}
            if (!opened) reject(new Error(reason || "relay closed"));
            else events.onClose(reason);
        };
        const timer = setTimeout(() => finish(`Timed out opening the relay channel (${label})`), timeoutMs);
        pc.onStateChange((state) => {
            console.log(`[call] relay ${label} state=${state}`);
            if (state === "failed") finish(`Relay peer connection failed (${label})`);
            if (state === "closed" && opened) finish();
        });
        pc.onIceStateChange((state) => {
            console.log(`[call] relay ${label} ice=${state}`);
            if (state === "failed") finish(`Relay ICE failed (${label})`);
        });
        pc.onLocalCandidate((candidate) => {
            const m = /typ (\w+)/.exec(candidate || "");
            console.log(`[call] relay ${label} local candidate typ=${m ? m[1] : "?"}`);
        });
        const channel = pc.createDataChannel("pre-negotiated", { negotiated: true, id: 0, maxRetransmits: 0, unordered: true });
        channel.onOpen(() => {
            if (settled) { try { pc.close(); } catch (_e) {} return; }
            opened = true;
            settled = true;
            clearTimeout(timer);
            console.log(`[call] relay ${label} channel open`);
            resolve({
                send(packet) {
                    if (!channel.isOpen()) return;
                    try { channel.sendMessageBinary(Buffer.from(packet.buffer, packet.byteOffset, packet.byteLength)); } catch (_e) {}
                },
                close: () => { try { pc.close(); } catch (_e) {} events.onClose(); },
                bufferedAmount: () => { try { return channel.bufferedAmount(); } catch (_e) { return 0; } },
                _pc: pc,
            });
        });
        channel.onClosed(() => { if (opened) { try { pc.close(); } catch (_e) {} events.onClose(); } });
        channel.onError(() => finish(`Relay data channel failed (${label})`));
        channel.onMessage((message) => {
            if (typeof message !== "string") events.onPacket(message instanceof ArrayBuffer ? new Uint8Array(message) : message);
        });
        pc.onLocalDescription((sdp) => {
            try { pc.setRemoteDescription(buildRelayAnswerSdp(sdp, endpoint), "answer"); }
            catch (_e) { finish(`Could not negotiate relay (${label})`); }
        });
        pc.setLocalDescription("offer");
    });
}

// --- werift dialer (pure-TS WebRTC stack, alternative to libdatachannel) ---
async function dialWerift(endpoint, events, label, timeoutMs, iceLite) {
    const { RTCPeerConnection } = await import("werift");
    return new Promise((resolve, reject) => {
        let settled = false, opened = false;
        const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
        const finish = (reason) => {
            if (settled) return; settled = true; clearTimeout(timer);
            try { pc.close(); } catch (_e) {}
            if (!opened) reject(new Error(reason || "relay closed")); else events.onClose(reason);
        };
        const timer = setTimeout(() => finish(`Timed out opening the relay channel (${label})`), timeoutMs);
        pc.iceConnectionStateChange.subscribe((st) => {
            console.log(`[call] relay ${label} ice=${st}`);
            if (st === "failed" || st === "disconnected") finish(`Relay ICE ${st} (${label})`);
        });
        pc.onIceCandidate.subscribe((c) => { if (c) console.log(`[call] relay ${label} local candidate typ=${(c.candidate.match(/typ (\w+)/)||[])[1]||"?"}`); });
        const channel = pc.createDataChannel("pre-negotiated", { negotiated: true, id: 0, ordered: false, maxRetransmits: 0 });
        channel.onopen = () => {
            if (settled) { try { pc.close(); } catch (_e) {} return; }
            opened = true; settled = true; clearTimeout(timer);
            console.log(`[call] relay ${label} channel open`);
            resolve({
                send(packet) { try { channel.send(Buffer.from(packet.buffer, packet.byteOffset, packet.byteLength)); } catch (_e) {} },
                close: () => { try { pc.close(); } catch (_e) {} events.onClose(); },
                bufferedAmount: () => 0,
            });
        };
        channel.onmessage = (ev) => { const d = ev.data; if (d) events.onPacket(d instanceof Uint8Array ? d : new Uint8Array(d)); };
        channel.onclose = () => { if (opened) finish(); };
        (async () => {
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            let answer = buildRelayAnswerSdp(pc.localDescription.sdp, endpoint);
            if (iceLite) answer = answer.replace("a=setup:passive", "a=ice-lite\r\na=setup:passive");
            await pc.setRemoteDescription({ type: "answer", sdp: answer });
        })().catch((e) => finish(`werift negotiate failed (${label}): ${e.message}`));
    });
}

async function dialRelay(endpoint, events) {
    console.log(`[call] dialing relay ${endpoint.ip}:${endpoint.port}`);
    const native = await import("node-datachannel");
    const attempts = [
        ["voip-default", () => voip.createNodeDatachannelDialer()(endpoint, events)],
        ["werift", () => dialWerift(endpoint, events, "werift", 30000, false)],
        ["werift-lite", () => dialWerift(endpoint, events, "werift-lite", 30000, true)],
        ["stun", () => dialOnce(native, endpoint, events, { iceServers: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"], disableAutoNegotiation: true }, "stun", 30000)],
    ];
    const promises = attempts.map(([label, fn]) =>
        fn().then((ch) => ({ ch, label }))
            .catch((e) => { console.log(`[call] relay ${label} failed: ${e.message}`); throw e; })
    );
    try {
        const winner = await Promise.any(promises);
        console.log(`[call] relay connected via ${winner.label}`);
        // Close the losing attempt when it eventually settles/opens.
        for (const p of promises) p.then(({ ch }) => { if (ch !== winner.ch) ch.close(); }).catch(() => {});
        return winner.ch;
    } catch (_e) {
        throw new Error("relay connect failed: werift, werift-lite and libdatachannel attempts all timed out");
    }
}

// --- Call manager ----------------------------------------------------------
async function initVoiceCalls(sock) {
    if (calls && callsSock === sock) return calls;
    try {
        voip = await import("baileys-voip");
        calls = voip.createCallManager(sock, { dialRelay });
        callsSock = sock;
        testUdpEgress();
        calls.on("error", (e) => console.error("[call] manager error:", e?.message || e));
        calls.on("incoming", async (offer) => { { const now=Date.now(); global.__callIn=(global.__callIn||[]).filter(t=>now-t<3600000); if(global.__callIn.length>=10) return; global.__callIn.push(now); }
            console.log(`[call] incoming from=${offer.from || offer.peer || "?"} video=${!!offer.isVideo} group=${!!offer.isGroup}`);
            let call;
            try {
                call = await offer.accept();
                call.on("debug", (ev) => console.log("[call] debug", ev?.type || ev?.kind || JSON.stringify(ev).slice(0, 160)));
                call.on("stateChange", (from, to) => console.log(`[call] ${from.status} -> ${to.status}`));
                await voip.entersState(call, voip.CallStatus.Active, 45000);
                console.log("[call] active, playing greeting");
                const player = voip.createAudioPlayer();
                call.subscribe(player);
                player.play(voip.createAudioResource(GREETING));
                player.on("stateChange", async (_from, to) => {
                    if (to.status === voip.AudioPlayerStatus.Idle) {
                        setTimeout(() => call.hangup().catch(() => {}), 1500);
                    }
                });
                setTimeout(() => call.hangup().catch(() => {}), 60000);
            } catch (e) {
                console.error("[call] answer failed:", e.message);
                try { await call?.hangup(); } catch (_err) {}
            }
        });
        calls.on("missed", (_id, reason, info) => console.log(`[call] missed reason=${reason} from=${info?.from || "?"}`));
        console.log("[call] baileys-voip ready: incoming calls auto-answer with greeting (werift + libdatachannel relay race)");
        return calls;
    } catch (e) {
        console.error("[call] baileys-voip init failed (bot continues without calls):", e.message);
        calls = null;
        callsSock = null;
        return null;
    }
}

async function placeCall(jid) { { const now=Date.now(); global.__callOut=global.__callOut||{}; const k=String(jid); if(global.__callOut[k]&&now-global.__callOut[k]<3600000) throw new Error("call cooldown for this number (1/hour)"); global.__callOut[k]=now; }
    if (!calls || !voip) throw new Error("call manager not ready");
    const call = await calls.place(jid);
    call.on("debug", (ev) => console.log("[call] debug", ev?.type || ev?.kind || JSON.stringify(ev).slice(0, 160)));
    call.on("stateChange", (from, to) => console.log(`[call] outgoing ${from.status} -> ${to.status}`));
    voip.entersState(call, voip.CallStatus.Active, 60000).then(() => {
        const player = voip.createAudioPlayer();
        call.subscribe(player);
        player.play(voip.createAudioResource(GREETING));
        player.on("stateChange", (_from, to) => {
            if (to.status === voip.AudioPlayerStatus.Idle) setTimeout(() => call.hangup().catch(() => {}), 1500);
        });
    }).catch((e) => console.error("[call] outgoing not active:", e.message));
    return call;
}

module.exports = { initVoiceCalls, placeCall };

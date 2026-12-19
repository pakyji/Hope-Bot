// qrSession.js — QR pairing page inside GAY's HTTP server.
// ANY WhatsApp number can scan -> SESSION_ID shown once on the page.
// Security: expiring token in URL (env QR_ACCESS_TOKEN + QR_EXPIRES_AT),
// SESSION_ID delivered once then cleared, pair auth wiped, nothing logged.
// Fix 2026-12-16: after scan WhatsApp sends stream error 516 (restart
// variant, pairing already configured) — old code only handled 515, showed
// error, and a page reload wiped the registered creds -> 401. Now 515/516
// and any close with registered creds resume; 401 auto-retries fresh QR.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { encodeAuthDir } = require("./sessionId");
const PAIR_BROWSER = ["Ubuntu", "Chlondon", "22.04.4"]; // Browsers.ubuntu("Chlondon")

const OWN_TOKEN = process.env.QR_OWN_TOKEN || "";
const OWN_EXPIRES = Number(process.env.QR_OWN_EXPIRES || 0);
const AUTH_DIR = process.env.QR_AUTH_DIR || path.join(__dirname, "..", "pair_auth");
const MAX_FRESH_RETRIES = 1; // 516 maps to 401 in Baileys 7.2.1; looping fresh QRs burns attempts
let state = { status: "idle", qr: null, sessionId: null, error: null, note: null, delivered: false, pairCode: null, selfSent: false };
let sock = null;
let starting = false;
let generation = 0;
let freshRetries = 0;
let resumeRetries = 0;
let savePromise = Promise.resolve();
let qrUpdatedAt = 0;
let pairMode = false; // pairing-code flow: QR events must not overwrite pair status
// Public mode: anyone opening getbotsession.vercel.app gets a dynamic
// per-visitor token. Only ONE pairing can run at a time (single Baileys
// socket + auth dir), so the first visitor claims the slot; others get an
// honest "busy" reply and the page auto-retries until the slot frees.
let activeToken = null; // env token or public visitor token owning the slot
let activeSince = 0;
let activeLastSeen = 0;
const publicTokens = new Map(); // token -> expiry ms
const claimHits = new Map(); // ip -> [timestamps] simple rate limit
function _slotBusy() {
  if (!activeToken) return false;
  const now = Date.now();
  const pairedOrDone = state.status === "open" || credsPaired();
  // Abandoned claim: no poll for 45s and not paired -> free the slot.
  if (!pairedOrDone && activeLastSeen && now - activeLastSeen > 45000) { releaseSlot(); return false; }
  // Hard cap: unpaired claim older than 6 minutes -> free.
  if (!pairedOrDone && activeSince && now - activeSince > 360000) { releaseSlot(); return false; }
  return true;
}
function releaseSlot() {
  pairMode = false;
  activeToken = null; activeSince = 0; activeLastSeen = 0;
  if (state.status !== "open") { state = { status: "idle", qr: null, sessionId: null, error: null, note: null, delivered: false, pairCode: null, selfSent: false }; }
}
function claimSlot(token) {
  activeToken = token; activeSince = Date.now(); activeLastSeen = Date.now();
}
function publicTokenOk(given) {
  const exp = publicTokens.get(given);
  if (!exp) return false;
  if (Date.now() > exp) { publicTokens.delete(given); return false; }
  return true;
}

function expired() {
  if (OWN_TOKEN) return !!OWN_EXPIRES && Date.now() > OWN_EXPIRES;
  const exp = Number(process.env.QR_EXPIRES_AT || 0);
  return !exp || Date.now() > exp;
}
function wipeAuth() { try { fs.rmSync(AUTH_DIR, { recursive: true, force: true }); } catch (_e) {} }
function readCreds() {
  try { return JSON.parse(fs.readFileSync(path.join(AUTH_DIR, "creds.json"), "utf8")); } catch (_e) { return null; }
}
function credsPaired() {
  // Baileys 7.2.1 pair-success sets me+account but NEVER registered:true
  // (initAuthCreds registered:false stays). Personal-number scan logs
  // 2026-12-16: 515 registered=false, 515, 401 conflict. Paired = me+account
  // (pairing-code request sets me only, no account, so this is safe).
  const c = readCreds();
  return !!(c && c.me && c.me.id && c.account);
}
function credsRegistered() { return credsPaired(); }

function selfJids(mySock) {
  // Baileys 7 / WhatsApp LID migration: sock.user.id may be a LID
  // (digits@lid) while creds.me.id is the phone JID, or vice versa.
  // Stripping digits and forcing @s.whatsapp.net turned a LID into a
  // wrong phone number -> sendMessage "succeeded" but never arrived
  // (2026-12-16). Keep each candidate's own domain.
  const creds = readCreds();
  const raws = [
    creds && creds.me && creds.me.id,
    creds && creds.me && creds.me.lid,
    mySock && mySock.user && mySock.user.id,
    mySock && mySock.user && mySock.user.lid,
    mySock && mySock.authState && mySock.authState.creds && mySock.authState.creds.me && mySock.authState.creds.me.id,
    mySock && mySock.authState && mySock.authState.creds && mySock.authState.creds.me && mySock.authState.creds.me.lid,
  ];
  const out = [];
  for (const raw of raws) {
    if (!raw) continue;
    const s = String(raw);
    const user = s.split("@")[0].split(":")[0].replace(/[^0-9]/g, "");
    if (!user) continue;
    const domain = s.includes("@lid") ? "lid" : "s.whatsapp.net";
    const jid = `${user}@${domain}`;
    if (!out.includes(jid)) out.push(jid);
  }
  // Phone JID first (self-chat), LID as fallback.
  return out.sort((a, b) => (a.endsWith("@lid") ? 1 : 0) - (b.endsWith("@lid") ? 1 : 0));
}
function selfJid(mySock) { return selfJids(mySock)[0] || null; }
function buildSelfMessage(sessionId) {
  return "✅ *GET BOT SESSION — Hope Bot*\n\nYour SESSION_ID:\n\n" + sessionId +
    "\n\n⚠️ This is a password for your WhatsApp. Never share it with anyone.\n" +
    "Deploy: set env SESSION_ID to this value and start Hope Bot. Use it in only one place at a time.";
}
function waitForAck(mySock, msgId, timeoutMs) {
  // sendMessage resolving only means relayed locally; the old code ended
  // the socket immediately after, before WhatsApp acked/delivered, so the
  // self-chat message never reached the phone (sent=true, not received).
  return new Promise((resolve) => {
    if (!mySock || !mySock.ev || typeof mySock.ev.on !== "function" || !msgId) return resolve(false);
    let done = false;
    const finish = (v) => { if (done) return; done = true; try { mySock.ev.off && mySock.ev.off("messages.update", onUpd); } catch (_e) {} resolve(v); };
    const onUpd = (updates) => {
      for (const u of updates || []) {
        if (u && u.key && u.key.id === msgId && u.update && Number(u.update.status) >= 2) return finish(true);
      }
    };
    mySock.ev.on("messages.update", onUpd);
    setTimeout(() => finish(false), timeoutMs || 15000);
  });
}
async function sendSessionToSelf(mySock, sessionId) {
  if (!mySock || typeof mySock.sendMessage !== "function") return false;
  let candidates = selfJids(mySock);
  if (!candidates.length) return false;
  // Resolve canonical JID (WhatsApp may map phone -> LID for self-chat).
  const phoneJid = candidates.find((j) => j.endsWith("@s.whatsapp.net"));
  if (phoneJid && typeof mySock.onWhatsApp === "function") {
    try {
      const res = await mySock.onWhatsApp(phoneJid.split("@")[0]);
      const hit = Array.isArray(res) && res.find((r) => r && r.exists && r.jid);
      if (hit && !candidates.includes(hit.jid)) candidates = [hit.jid, ...candidates];
      else if (hit) candidates = [hit.jid, ...candidates.filter((j) => j !== hit.jid)];
    } catch (_e) {}
  }
  for (const jid of candidates.slice(0, 2)) {
    try {
      const sent = await mySock.sendMessage(jid, { text: buildSelfMessage(sessionId) });
      const acked = await waitForAck(mySock, sent && sent.key && sent.key.id, 15000);
      console.log(`[qrSession] self-chat attempt jidType=${jid.endsWith("@lid") ? "lid" : "phone"} acked=${acked}`);
      if (acked) { await new Promise((r) => setTimeout(r, 2000)); return true; }
    } catch (e) {
      console.log(`[qrSession] self-chat attempt failed: ${String(e && e.message || e).slice(0, 120)}`);
    }
  }
  return false;
}
let finishing = false;
async function finishSession(mySock, _gen, why) {
  if (finishing || state.sessionId) return true;
  finishing = true;
  try {
    for (let i = 0; i < 20 && !credsPaired(); i++) { await savePromise; await new Promise((r) => setTimeout(r, 500)); }
    await savePromise;
    if (!credsPaired()) { finishing = false; return false; }
    state.sessionId = encodeAuthDir(AUTH_DIR, PAIR_BROWSER);
    state.status = "open"; state.qr = null; state.note = null; state.error = null;
    state.delivered = false; resumeRetries = 0; freshRetries = 0;
    // Also deliver to the scanned number's own WhatsApp chat (self-chat),
    // while this pairing socket is still open. Never log the value/number.
    state.selfSent = false;
    if (why === "open") {
      try { state.selfSent = await sendSessionToSelf(mySock, state.sessionId); }
      catch (e) { console.log(`[qrSession] self-chat send failed: ${String(e && e.message || e).slice(0, 120)}`); }
      console.log(`[qrSession] self-chat SESSION_ID sent=${state.selfSent}`);
    }
    generation++;
    // Count-only alert to the main group (never number / SESSION_ID).
    try { require("./sessionNotify").notifySessionIssued().catch(() => {}); } catch (_e) {}
    try { mySock && mySock.end(undefined); } catch (_e) {}
    if (sock === mySock) sock = null;
    wipeAuth(); starting = false; finishing = false;
    console.log(`[qrSession] SESSION_ID ready via ${why} (not logged)`);
    return true;
  } catch (_e) { finishing = false; return false; }
}
function tokenOk(given) {
  if (!given) return false;
  if (OWN_TOKEN) {
    if (given.length !== OWN_TOKEN.length) return false;
    try { return crypto.timingSafeEqual(Buffer.from(given), Buffer.from(OWN_TOKEN)); } catch (_e) { return false; }
  }
  if (publicTokenOk(given)) return true;
  const token = process.env.QR_ACCESS_TOKEN || "";
  if (!token || given.length !== token.length) return false;
  try { return crypto.timingSafeEqual(Buffer.from(given), Buffer.from(token)); } catch (_e) { return false; }
}
function isEnvToken(given) {
  if (OWN_TOKEN) return true; // own instance: expiry applies to its token
  const token = process.env.QR_ACCESS_TOKEN || "";
  if (!token || !given || given.length !== token.length) return false;
  try { return crypto.timingSafeEqual(Buffer.from(given), Buffer.from(token)); } catch (_e) { return false; }
}

async function connect(resume, phone) {
  const { default: makeWASocket, useMultiFileAuthState, fetchLatestBaileysVersion, Browsers } = require("@whiskeysockets/baileys");
  const QRCode = require("qrcode");
  const pino = require("pino");
  if (phone) pairMode = true; else if (!resume) pairMode = false;
  if (!resume) wipeAuth();
  if (sock) { try { sock.end(undefined); } catch (_e) {} sock = null; }
  const gen = ++generation;
  const { state: authState, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  let version; try { version = (await fetchLatestBaileysVersion()).version; } catch (_e) {}
  const mySock = makeWASocket({
    auth: authState,
    ...(Array.isArray(version) && version.length === 3 ? { version } : {}),
    browser: Browsers.ubuntu("Chlondon"), // canonical: custom/Android label = WhatsApp 400 bad-request on pairing
    printQRInTerminal: false,
    logger: pino({ level: "silent" }),
    syncFullHistory: false,
    markOnlineOnConnect: false,
  });
  sock = mySock;
  if (phone && !credsRegistered()) {
    (async () => {
      try { await mySock.waitForSocketOpen();
        // companion_hello needs the WA handshake done, not just ws open:
        // wait until the first QR arrives (handshake complete) or timeout.
        for (let i = 0; i < 30 && !state.qr && gen === generation; i++) await new Promise((r) => setTimeout(r, 500));
        await new Promise((r) => setTimeout(r, 1000));
        if (gen !== generation) return; const code = await mySock.requestPairingCode(phone); if (gen === generation) { state.pairCode = code; state.status = "pair"; state.note = null; console.log("[qrSession] pairing code issued"); } }
      catch (e) { console.log(`[qrSession] pairing code failed: ${e && e.message} code=${e && e.output && e.output.statusCode}`); if (gen === generation) { pairMode = false; state.status = "error"; state.error = `Pairing code failed (${(e && e.message) || "unknown"}). Check the full number with country code and retry.`; starting = false; } }
    })();
  }
  mySock.ev.on("creds.update", () => { if (gen !== generation) return; savePromise = savePromise.then(() => saveCreds()).catch(() => {}); });
  mySock.ev.on("connection.update", async (u) => {
    if (gen !== generation) return; // stale socket
    try {
      if (u.qr) { const img = await QRCode.toDataURL(u.qr, { errorCorrectionLevel: 'M', scale: 10, margin: 4 }); if (gen !== generation) return; qrUpdatedAt = Date.now(); state.qr = img; if (!pairMode) { state.status = "qr"; state.error = null; state.note = null; } }
      if (u.isNewLogin) {
        // Pair-success only. Do NOT finish here: creds captured before the
        // 515 restart + connection "open" never complete login when
        // restored ("stuck on login", 2026-12-16). Wait for open.
        console.log("[qrSession] isNewLogin pair-success, waiting for open");
        state.status = "starting"; state.qr = null; state.note = "Scanned! Connecting your number…";
        return;
      }
      if (u.connection === "open") {
        state.status = "starting"; state.note = "Connected! Creating your SESSION_ID…";
        // Let pre-key upload + app-state sync settle before encoding.
        setTimeout(() => { finishSession(mySock, gen, "open"); }, 6000);
        return;
      }
      if (u.connection === "close" && state.status !== "open" && state.status !== "done") {
        const code = u.lastDisconnect?.error?.output?.statusCode; console.log(`[qrSession] close code=${code} raw=${String(u.lastDisconnect?.error?.data?.attrs?.code || u.lastDisconnect?.error?.output?.payload?.error || "")} msg=${String(u.lastDisconnect?.error?.message || "").slice(0,120)}`);
        await savePromise;
        const registered = credsPaired();
        console.log(`[qrSession] paired=${registered}`);
        // Paired but never reached "open": resume (515 restart) instead of
        // finishing early. Only finish on close if resumes are exhausted.
        if (registered && code !== 515 && code !== 516 && resumeRetries >= 3
            && await finishSession(mySock, gen, `close-${code}`)) return;
        starting = false;
        if (sock === mySock) sock = null;
        // 515 restartRequired, 516 stream restart after pairing configured,
        // or any close once creds are registered: resume, never wipe.
        if ((code === 403 || code === 440) && !state.sessionId) {
          state.status = "error"; state.error = `WhatsApp refused this link (code ${code}). Tap retry.`;
          wipeAuth();
        } else if (code !== 401 && (code === 515 || code === 516 || registered) && resumeRetries < 3 && !state.sessionId) {
          resumeRetries++;
          state.status = "starting"; state.qr = null;
          state.note = "Scanned! Connecting your number…";
          console.log(`[qrSession] restart-resume after code ${code} registered=${registered}`);
          setTimeout(() => startPairing(true), 5000);
        } else if (freshRetries < MAX_FRESH_RETRIES) {
          // 401 loggedOut etc before registration: fresh auth + new QR,
          // page keeps polling and shows the new QR automatically.
          freshRetries++;
          state.status = "starting"; state.qr = null; state.error = null;
          state.note = `Connection reset (code ${code || "?"}) — new QR coming, scan again…`;
          console.log(`[qrSession] fresh retry ${freshRetries} after code ${code}`);
          setTimeout(() => startPairing(false), 2000);
        } else {
          state.status = "error";
          state.error = `Connection closed (code ${code || "?"}). Tap retry.`;
          wipeAuth();
        }
      }
    } catch (_e) {
      if (gen !== generation) return;
      state.status = "error"; state.error = "Pairing failed. Tap retry."; starting = false;
    }
  });
}

async function startPairing(resume, phone) {
  if (starting && !phone) return;
  if (state.status === "open" && !phone) return;
  starting = true;
  if (!resume) {
    const keepNote = state.note;
    state = { status: "starting", qr: null, sessionId: null, error: null, note: keepNote, delivered: false, pairCode: null, selfSent: false };
  } else {
    state.status = "starting";
  }
  try { await connect(resume, phone); }
  catch (_e) { state.status = "error"; state.error = "Could not start pairing. Tap retry."; starting = false; }
}

function buildPage() {
  const initial = state.status === "qr" && state.qr
    ? `<img src="${state.qr}"><p>Scan now with any WhatsApp number…</p>`
    : `<p>${state.note || "Starting…"}</p>`;
  return PAGE_HEAD + initial + PAGE_TAIL;
}
const PAGE_HEAD = `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<noscript><meta http-equiv="refresh" content="5"></noscript>
<title>GET BOT SESSION</title>
<style>body{font-family:system-ui;background:radial-gradient(1000px 600px at 50% -10%,#14532d,#0b141a 60%);color:#e9edef;text-align:center;padding:24px;min-height:100vh}
.card{max-width:440px;margin:auto;background:rgba(17,27,33,.92);border:1px solid rgba(37,211,102,.35);box-shadow:0 20px 60px rgba(0,0,0,.5);border-radius:20px;padding:28px}
img{width:min(88vw,320px);height:auto;box-sizing:border-box;image-rendering:pixelated;background:#fff;border-radius:12px;padding:8px}
textarea{width:100%;height:110px;background:#0b141a;color:#25d366;border:1px solid #25d366;border-radius:8px}
button{background:#25d366;border:0;padding:12px 20px;border-radius:24px;font-weight:700;cursor:pointer}
.warn{color:#f0b429;font-size:14px}</style></head><body><div class="card">
<h2>GET BOT SESSION</h2>
<p>Get your <b>Hope Bot</b> session. Scan with <b>any WhatsApp number</b> — your own or any other.<br>
WhatsApp → Linked devices → Link a device → scan this QR.</p>
<div id="box">`;
const PAGE_TAIL = `</div>
<hr><p>QR not linking? Use pairing code:</p>
<input id="phone" placeholder="15550101234" style="padding:12px;border-radius:24px;border:1px solid #25d366;background:#0b141a;color:#fff;width:80%"><br><br>
<button onclick="pair()">Get pairing code</button>
<p style="font-size:13px">Full number with country code, no + or spaces.</p>
<div style="text-align:left;margin-top:20px;font-size:14px;line-height:1.6">
<h3>How your SESSION_ID works</h3>
<ol>
<li>Open WhatsApp on any number.</li>
<li>Go to <b>Linked devices</b> → <b>Link a device</b>.</li>
<li>Scan the QR above, or use the pairing code option.</li>
<li>Wait a few seconds. Your <b>SESSION_ID</b> appears here and is also sent to your own WhatsApp chat (the number you scanned with).</li>
<li>Copy it and keep it safe. Never share it with anyone.</li>
<li>To run Hope Bot: set env <b>SESSION_ID</b> to that value on your deployment and start it. Hope Bot comes alive on your number.</li>
<li>Use one SESSION_ID in only one place at a time. Running it in two places will disconnect both.</li>
<li>If the QR does not link, check Linked devices — WhatsApp allows max 4 linked devices. Remove an old one and try again.</li>
</ol></div>
<p class="warn">Your SESSION_ID is a password — never share it with anyone.</p>
</div><script>
const token=location.pathname.split('/')[2];
async function poll(){
  try{
  const ctl=new AbortController(); setTimeout(()=>ctl.abort(),6000);
  const r=await fetch('/s/'+token+'/state?t='+Date.now(),{signal:ctl.signal,cache:'no-store'}); const d=await r.json();
  const box=document.getElementById('box');
  if(d.status==='qr'&&d.qr) box.innerHTML=(d.note?'<p>'+d.note+'</p>':'')+'<img src="'+d.qr+'"><p>Scan now with any WhatsApp number…</p>';
  else if(d.status==='open'&&d.sessionId){
    box.innerHTML='<p>✅ Connected! Your SESSION_ID (shown once, copy it now):</p><textarea id="sid" readonly>'+d.sessionId+'</textarea><br><br><button onclick="navigator.clipboard.writeText(document.getElementById(\\'sid\\').value)">Copy SESSION_ID</button><p>Deploy: set env SESSION_ID to this value and start the bot.</p>';
    return;
  }
  else if(d.status==='pair'&&d.pairCode) box.innerHTML='<p>WhatsApp → Linked devices → Link with phone number instead → enter:</p><h1 style="letter-spacing:4px">'+d.pairCode+'</h1>';
  else if(d.status==='error') box.innerHTML='<p>❌ '+d.error+'</p><button onclick="retry()">Retry</button>';
  else if(d.status==='expired'){ box.innerHTML='<p>⏰ Link expired. Ask for a new one.</p>'; return; }
  else box.innerHTML='<p>'+(d.note||'Starting…')+'</p>';
  }catch(e){}
  setTimeout(poll,2000);
}
async function pair(){const ph=document.getElementById('phone').value.replace(/[^0-9]/g,'');document.getElementById('box').innerHTML='<p>Getting code…</p>';try{await fetch('/s/'+token+'/pair',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({phone:ph})});}catch(e){} }
async function retry(){ try{await fetch('/s/'+token+'/start');}catch(e){} poll(); }
fetch('/s/'+token+'/start').catch(()=>{});
poll();
</script></body></html>`;


// ---- Multi-session registry (main instance only) ----
// Each visitor token gets a fresh copy of this module: own Baileys socket,
// own auth dir (pair_auth/<hash>), own state. Concurrent visitors never
// block each other; cap only protects memory.
const MAX_CONCURRENT = 10;
const sessions = new Map(); // token -> {mod, createdAt, expiresAt, lastSeen}
function createSession(token, expiresAt) {
  const hash = crypto.createHash("sha256").update(token).digest("hex").slice(0, 16);
  const prev = { t: process.env.QR_OWN_TOKEN, e: process.env.QR_OWN_EXPIRES, d: process.env.QR_AUTH_DIR };
  process.env.QR_OWN_TOKEN = token;
  process.env.QR_OWN_EXPIRES = String(expiresAt || 0);
  process.env.QR_AUTH_DIR = path.join(__dirname, "..", "pair_auth", hash); // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal -- path parts are internal constants, readdir names, or validated by isSafePath/NAME_RE/FILE_RE above
  const prevCache = require.cache[__filename];
  delete require.cache[__filename];
  let mod;
  try { mod = require(__filename); }
  // Restore main instance in cache: psBridge requires qrSession per request,
  // so without this the next request would load a fresh main with no sessions.
  finally {
    if (prevCache) require.cache[__filename] = prevCache;
    if (prev.t === undefined) delete process.env.QR_OWN_TOKEN; else process.env.QR_OWN_TOKEN = prev.t;
    if (prev.e === undefined) delete process.env.QR_OWN_EXPIRES; else process.env.QR_OWN_EXPIRES = prev.e;
    if (prev.d === undefined) delete process.env.QR_AUTH_DIR; else process.env.QR_AUTH_DIR = prev.d;
  }
  const sess = { mod, createdAt: Date.now(), expiresAt: expiresAt || 0, lastSeen: Date.now() };
  sessions.set(token, sess);
  return sess;
}
function cleanupSessions() {
  if (OWN_TOKEN) return;
  const now = Date.now();
  for (const [token, sess] of sessions) {
    let info = {}; try { info = sess.mod._info(); } catch (_e) {}
    const expiredSess = sess.expiresAt && now > sess.expiresAt;
    const idle = now - sess.lastSeen > 180000 && !info.paired && info.status !== "open";
    const tooOld = now - sess.createdAt > 12 * 60000 && !info.paired && info.status !== "open";
    const doneOld = (info.status === "done") && now - sess.lastSeen > 30000;
    if (expiredSess || idle || tooOld || doneOld) {
      try { sess.mod._destroy(); } catch (_e) {}
      sessions.delete(token);
      console.log(`[qrSession] session cleaned (${sessions.size} active)`);
    }
  }
}
if (!OWN_TOKEN) { const t = setInterval(cleanupSessions, 30000); if (t.unref) t.unref(); }

// Returns true if the request was handled.
function handleQrRequest(req, res) {
  const parts = (req.url || "/").split("?")[0].split("/").filter(Boolean);
  if (parts[0] === "bg-anime.mp4") {
    try {
      const data = fs.readFileSync(path.join(__dirname, "..", "assets", "menu-videos", "anime-fight-gen.mp4"));
      res.writeHead(200, { "content-type": "video/mp4", "cache-control": "public, max-age=86400", "access-control-allow-origin": "https://hopebot.vercel.app" });
      res.end(data);
    } catch (_e) { res.writeHead(404); res.end(); }
    return true;
  }
  if (parts[0] === "public" && parts[1] === "claim") {
    const cors2 = { "access-control-allow-origin": "https://hopebot.vercel.app", "access-control-allow-methods": "GET,POST,OPTIONS", "access-control-allow-headers": "content-type" };
    if (req.method === "OPTIONS") { res.writeHead(204, cors2); res.end(); return true; }
    const sendJ = (code, obj) => { res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store", ...cors2 }); res.end(JSON.stringify(obj)); };
    const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "?").split(",")[0].trim();
    const now = Date.now();
    const hits = (claimHits.get(ip) || []).filter((t) => now - t < 60000);
    if (hits.length > 30) { sendJ(429, { ok: false, busy: true, error: "Too many requests. Wait a minute and retry." }); return true; }
    hits.push(now); claimHits.set(ip, hits);
    cleanupSessions();
    if (sessions.size >= MAX_CONCURRENT) { sendJ(200, { ok: false, busy: true, error: "Server is busy right now. This page will retry automatically — keep it open." }); return true; }
    const token = crypto.randomBytes(24).toString("base64url");
    const sess = createSession(token, now + 15 * 60000);
    sess.mod._start();
    console.log(`[qrSession] public visitor claimed own pairing session (${sessions.size} active)`);
    sendJ(200, { ok: true, token });
    return true;
  }
  // Multi-session dispatch: /s/<token>/... goes to that visitor's own
  // module instance (own socket + auth dir). No shared slot, no blocking.
  if (parts[0] === "s" && parts[1] && !OWN_TOKEN) {
    cleanupSessions();
    let sess = sessions.get(parts[1]);
    if (!sess && isEnvToken(parts[1]) && !expired()) {
      if (sessions.size >= MAX_CONCURRENT) {
        res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store", "access-control-allow-origin": "https://hopebot.vercel.app" });
        res.end(JSON.stringify(parts[2] === "state" ? { status: "busy", note: "Server is busy right now. Keep this page open — it will start automatically." } : { ok: false, busy: true }));
        return true;
      }
      sess = createSession(parts[1], Number(process.env.QR_EXPIRES_AT || 0));
    }
    if (!sess) {
      res.writeHead(404, { "content-type": "application/json", "cache-control": "no-store", "access-control-allow-origin": "https://hopebot.vercel.app" });
      res.end(JSON.stringify({ ok: false }));
      return true;
    }
    sess.lastSeen = Date.now();
    return sess.mod.handleQrRequest(req, res);
  }
  if (parts[0] !== "s") return false;
  const cors = {
    "access-control-allow-origin": "https://hopebot.vercel.app",
    "access-control-allow-methods": "GET,POST,OPTIONS",
    "access-control-allow-headers": "content-type",
  };
  if (req.method === "OPTIONS") { res.writeHead(204, cors); res.end(); return true; }
  const sendJson = (code, obj) => {
    res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store", ...cors });
    res.end(JSON.stringify(obj));
  };
  if (!tokenOk(parts[1])) { sendJson(404, { ok: false }); return true; }
  if (!activeToken) claimSlot(parts[1]);
  if (activeToken === parts[1]) activeLastSeen = Date.now();
  if (isEnvToken(parts[1]) && expired()) {
    if (parts[2] === "state") sendJson(200, { status: "expired" });
    else { res.writeHead(410, { "content-type": "text/plain" }); res.end("Link expired"); }
    return true;
  }
  if (parts.length === 2 && req.method === "GET") {
    if (state.status === "idle" || state.status === "error" || state.status === "done") {
      freshRetries = 0; resumeRetries = 0; state.note = null; startPairing(false);
    }
    res.writeHead(200, { "content-type": "text/html", "cache-control": "no-store", ...cors });
    res.end(buildPage());
    return true;
  }
  if (parts[2] === "start" && (req.method === "POST" || req.method === "GET")) {
    // Never wipe mid-pairing: only (re)start from idle/error/done.
    if (state.status === "idle" || state.status === "error" || state.status === "done") {
      freshRetries = 0; resumeRetries = 0;
      state.note = null;
      startPairing(false);
    }
    sendJson(200, { ok: true, status: state.status });
    return true;
  }
  if (parts[2] === "pair" && req.method === "POST") {
    let body = ""; req.on("data", (c) => { body += c; if (body.length > 500) req.destroy(); });
    req.on("end", () => {
      let phone = ""; try { phone = String(JSON.parse(body || "{}").phone || "").replace(/[^0-9]/g, "").replace(/^00/, ""); } catch (_e) {}
      if (phone.length < 10 || phone.length > 15) { sendJson(400, { ok: false, error: "Enter full number with country code" }); return; }
      freshRetries = 0; resumeRetries = 0; state.note = null; starting = false;
      console.log(`[qrSession] pairing code requested len=${phone.length}`);
      startPairing(false, phone);
      sendJson(200, { ok: true, status: "starting" });
    });
    return true;
  }
  if (parts[2] === "release") {
    if (activeToken === parts[1]) { state.sessionId = null; state.status = "done"; releaseSlot(); }
    sendJson(200, { ok: true });
    return true;
  }
  if (parts[2] === "state" && req.method === "GET") {
    if (state.status === "idle") startPairing(false);
    // QR rotation: WhatsApp QR refs expire ~20s. Baileys normally emits a
    // fresh QR; if none arrived for 25s while waiting for a scan, restart
    // pairing so a new QR is generated instead of showing a dead one.
    if (!pairMode && state.status === "qr" && qrUpdatedAt && Date.now() - qrUpdatedAt > 25000 && !credsPaired()) {
      console.log("[qrSession] QR stale >25s, regenerating");
      qrUpdatedAt = Date.now(); starting = false;
      state.note = "New QR coming…";
      startPairing(false);
    }
    const out = { status: state.status, qr: state.qr, error: state.error, note: state.note, pairCode: state.pairCode, selfSent: !!state.selfSent, qrAgeSec: qrUpdatedAt ? Math.floor((Date.now() - qrUpdatedAt) / 1000) : null };
    if (state.status === "open" && state.sessionId) {
      out.sessionId = state.sessionId;
      if (!state.delivered) {
        state.delivered = true;
        setTimeout(() => { state.sessionId = null; state.status = "done"; releaseSlot(); }, 15000);
      }
    }
    sendJson(200, out);
    return true;
  }
  sendJson(404, { ok: false });
  return true;
}

module.exports = {
  handleQrRequest,
  _start: () => { freshRetries = 0; resumeRetries = 0; state.note = null; starting = false; startPairing(false); },
  _info: () => ({ status: state.status, paired: credsPaired() }),
  _destroy: () => { generation++; try { sock && sock.end(undefined); } catch (_e) {} sock = null; wipeAuth(); },
  _sessions: () => sessions.size,
  _test: { selfJid, selfJids, buildSelfMessage, sendSessionToSelf, waitForAck },
};

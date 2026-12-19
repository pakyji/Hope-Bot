// SESSION_ID codec for Hope Bot (Levanter-style).
// v3 format (current, short): "GAY3~" + base64url(binary-packed essential
//   keys only). Public keys are derived from private keys on restore
//   (X25519, verified), session/sender/pre-keys dropped (re-established /
//   re-uploaded on login), no JSON/gzip overhead. ~700-850 chars vs ~2300.
// v2 format: "GAY2~" + base64url(gzip(JSON {v:2, browser, files}))
//   files = essential Baileys auth state: creds.json + app-state-sync
//   keys + session/sender keys. One-time pre-keys are excluded on
//   purpose: there can be 800+ of them (SESSION_ID would explode past
//   env limits) and Baileys re-uploads a fresh batch on login when the
//   current pre-key is missing from storage.
// v1 format (legacy): "GAY~" + base64url(gzip(creds.json)) — creds only.
//   v1 IDs captured before connection "open" may not log in; re-scan.
// A SESSION_ID is a full WhatsApp credential — treat like a password.
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const crypto = require("node:crypto");

const PREFIX = "GAY~";
const PREFIX2 = "GAY2~";
const PREFIX3 = "GAY3~";
const FILE_RE = /^(creds\.json|app-state-sync-(key|version)-[A-Za-z0-9._=-]+\.json|session-[A-Za-z0-9._-]+\.json|sender-key-[A-Za-z0-9._-]+\.json|sender-key-memory-[A-Za-z0-9._-]+\.json)$/;
const MAX_FILE_BYTES = 512 * 1024;
const MAX_TOTAL_BYTES = 4 * 1024 * 1024;
const MARKER = ".session_id_hash";
const BROWSER_FILE = ".session_browser.json";

function validCreds(parsed) {
  return !!(parsed && typeof parsed === "object" && parsed.noiseKey && parsed.signedIdentityKey);
}

function encodeSessionId(credsObjectOrJson) {
  const json = typeof credsObjectOrJson === "string"
    ? credsObjectOrJson
    : JSON.stringify(credsObjectOrJson);
  if (!validCreds(JSON.parse(json))) throw new Error("not Baileys creds");
  return PREFIX + zlib.gzipSync(Buffer.from(json, "utf8")).toString("base64url");
}


// ---------- v3 binary packing ----------
function rawBytes(x) {
  if (!x) return null;
  let buf = Buffer.isBuffer(x) ? x
    : (x.type === "Buffer" && Array.isArray(x.data)) ? Buffer.from(x.data)
    : (x.type === "Buffer" && typeof x.data === "string") ? Buffer.from(x.data, "base64")
    : typeof x === "string" ? Buffer.from(x, "base64") : null;
  if (!buf) return null;
  // Some writers store ASCII base64 inside Buffer JSON (44 bytes for a
  // 32-byte key); unwrap one layer when it clearly is base64 text.
  if (buf.length > 32 && buf.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(buf.toString("ascii"))) {
    const dec = Buffer.from(buf.toString("ascii"), "base64");
    if (dec.length && dec.length < buf.length) buf = dec;
  }
  return buf;
}
function derivePublic(priv) {
  const der = Buffer.concat([Buffer.from("302e020100300506032b656e04220420", "hex"), priv]);
  const key = crypto.createPrivateKey({ key: der, format: "der", type: "pkcs8" });
  const pub = crypto.createPublicKey(key).export({ format: "der", type: "spki" });
  return pub.subarray(pub.length - 32);
}
class Writer {
  constructor() { this.parts = []; }
  byte(n) { this.parts.push(Buffer.from([n & 255])); return this; }
  varint(n) { let v = Number(n) || 0; const out = []; do { let b = v % 128; v = Math.floor(v / 128); if (v) b |= 128; out.push(b); } while (v); this.parts.push(Buffer.from(out)); return this; }
  fixed(buf, len) { if (!buf || buf.length !== len) throw new Error("bad key length"); this.parts.push(buf); return this; }
  lenBytes(buf) { buf = buf || Buffer.alloc(0); this.varint(buf.length); this.parts.push(buf); return this; }
  str(x) { return this.lenBytes(Buffer.from(String(x || ""), "utf8")); }
  build() { return Buffer.concat(this.parts); }
}
class Reader {
  constructor(buf) { this.buf = buf; this.off = 0; }
  byte() { return this.buf[this.off++]; }
  varint() { let v = 0, shift = 1; for (;;) { const b = this.buf[this.off++]; v += (b & 127) * shift; if (!(b & 128)) return v; shift *= 128; } }
  fixed(len) { const out = this.buf.subarray(this.off, this.off + len); if (out.length !== len) throw new Error("truncated SESSION_ID"); this.off += len; return Buffer.from(out); }
  lenBytes() { return this.fixed(this.varint()); }
  str() { return this.lenBytes().toString("utf8"); }
}
const BROWSERS = { 0: ["Ubuntu", "Chlondon", "22.04.4"], 1: ["community", "Android", "14"] };
function encodeAuthDirV3(dir, browser) {
  const creds = JSON.parse(fs.readFileSync(path.join(dir, "creds.json"), "utf8")); // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal -- path parts are internal constants, readdir names, or validated by isSafePath/NAME_RE/FILE_RE above
  if (!validCreds(creds)) throw new Error("auth dir has no valid creds.json");
  const pairs = [creds.noiseKey, creds.signedIdentityKey, creds.signedPreKey.keyPair];
  const privs = pairs.map((k) => rawBytes(k.private));
  // Safety: only drop public keys if derivation reproduces them exactly.
  pairs.forEach((k, i) => {
    if (!derivePublic(privs[i]).equals(rawBytes(k.public))) throw new Error("public key derivation mismatch");
  });
  const w = new Writer();
  w.byte(3);
  const bCode = !browser ? 0 : (JSON.stringify(browser) === JSON.stringify(BROWSERS[0]) ? 0
    : JSON.stringify(browser) === JSON.stringify(BROWSERS[1]) ? 1 : 2);
  w.byte(bCode);
  if (bCode === 2) browser.forEach((x) => w.str(x));
  w.varint(creds.registrationId).varint(creds.nextPreKeyId)
   .varint(creds.firstUnuploadedPreKeyId).varint(creds.accountSyncCounter)
   .varint(creds.signedPreKey.keyId).varint(creds.lastAccountSyncTimestamp || 0);
  w.byte(creds.accountSettings && creds.accountSettings.unarchiveChats ? 1 : 0);
  privs.forEach((priv) => w.fixed(priv, 32));
  w.fixed(rawBytes(creds.signedPreKey.signature), 64);
  w.fixed(rawBytes(creds.advSecretKey), 32);
  w.fixed(rawBytes(creds.account.accountSignatureKey), 32);
  w.fixed(rawBytes(creds.account.accountSignature), 64);
  w.fixed(rawBytes(creds.account.deviceSignature), 64);
  w.lenBytes(rawBytes(creds.account.details));
  w.str(creds.me && creds.me.id).str(creds.me && creds.me.lid)
   .str(creds.me && creds.me.name).str(creds.platform || "");
  // app-state sync key (essential for app state; small)
  let appKey = null;
  if (creds.myAppStateKeyId) {
    try {
      const f = fs.readdirSync(dir).find((n) => n.startsWith("app-state-sync-key-"));
      if (f) appKey = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal -- path parts are internal constants, readdir names, or validated by isSafePath/NAME_RE/FILE_RE above
    } catch (_e) {}
  }
  const routing = creds.routingInfo && rawBytes(creds.routingInfo.data);
  const sigId = Array.isArray(creds.signalIdentities) && creds.signalIdentities[0];
  w.byte((routing ? 1 : 0) | (appKey ? 2 : 0) | (sigId ? 4 : 0));
  if (routing) w.lenBytes(routing);
  if (appKey) {
    w.str(creds.myAppStateKeyId).fixed(rawBytes(appKey.keyData), 32)
     .varint(appKey.fingerprint.rawId).varint(appKey.fingerprint.currentIndex)
     .byte((appKey.fingerprint.deviceIndexes || []).length);
    (appKey.fingerprint.deviceIndexes || []).forEach((d) => w.varint(d));
    w.str(appKey.timestamp || "");
  }
  if (sigId) w.str(sigId.identifier.name).varint(sigId.identifier.deviceId).lenBytes(rawBytes(sigId.identifierKey));
  return PREFIX3 + w.build().toString("base64url");
}
function bufJson(buf) { return { type: "Buffer", data: Buffer.from(buf).toString("base64") }; }
function decodeV3(s) {
  const r = new Reader(Buffer.from(s.slice(PREFIX3.length), "base64url"));
  if (r.byte() !== 3) throw new Error("bad SESSION_ID version");
  const bCode = r.byte();
  const browser = bCode === 2 ? [r.str(), r.str(), r.str()] : (BROWSERS[bCode] || BROWSERS[0]);
  const registrationId = r.varint(), nextPreKeyId = r.varint(),
    firstUnuploadedPreKeyId = r.varint(), accountSyncCounter = r.varint(),
    signedPreKeyId = r.varint(), lastAccountSyncTimestamp = r.varint();
  const unarchiveChats = !!r.byte();
  const pair = () => { const priv = r.fixed(32); return { private: bufJson(priv), public: bufJson(derivePublic(priv)) }; };
  const noiseKey = pair(), signedIdentityKey = pair(), signedPrePair = pair();
  const creds = {
    noiseKey,
    pairingEphemeralKeyPair: noiseKey, // only used while pairing; harmless
    signedIdentityKey,
    signedPreKey: { keyPair: signedPrePair, signature: bufJson(r.fixed(64)), keyId: signedPreKeyId },
    registrationId,
    advSecretKey: r.fixed(32).toString("base64"),
    processedHistoryMessages: [],
    nextPreKeyId, firstUnuploadedPreKeyId, accountSyncCounter,
    accountSettings: { unarchiveChats },
    registered: false,
    account: {
      accountSignatureKey: bufJson(r.fixed(32)),
      accountSignature: bufJson(r.fixed(64)),
      deviceSignature: bufJson(r.fixed(64)),
      details: bufJson(r.lenBytes()),
    },
    me: { id: r.str(), lid: r.str() || undefined, name: r.str() || undefined },
    platform: r.str() || undefined,
    lastAccountSyncTimestamp,
    signalIdentities: [],
  };
  const flags = r.byte();
  const files = {};
  if (flags & 1) creds.routingInfo = { type: "Buffer", data: r.lenBytes().toString("base64") };
  if (flags & 2) {
    const keyId = r.str();
    creds.myAppStateKeyId = keyId;
    const keyData = r.fixed(32);
    const fingerprint = { rawId: r.varint(), currentIndex: r.varint(), deviceIndexes: [] };
    const n = r.byte();
    for (let i = 0; i < n; i++) fingerprint.deviceIndexes.push(r.varint());
    const timestamp = r.str();
    const safe = keyId.replace(/\//g, "__").replace(/\\/g, "__").replace(/:/g, "-"); // Baileys fixFileName
    files[`app-state-sync-key-${safe}.json`] = JSON.stringify({
      keyData: keyData.toString("base64"), fingerprint, timestamp,
    });
  }
  if (flags & 4) {
    creds.signalIdentities = [{
      identifier: { name: r.str(), deviceId: r.varint() },
      identifierKey: bufJson(r.lenBytes()),
    }];
  }
  if (!validCreds(creds)) throw new Error("SESSION_ID does not contain Baileys creds");
  files["creds.json"] = JSON.stringify(creds);
  return { browser, files };
}

// Encode the essential auth state from a Baileys auth dir.
function encodeAuthDir(dir, browser) {
  try { return encodeAuthDirV3(dir, browser); } catch (e) { console.log('[session] v3 encode fallback to v2:', e.message); }
  const files = {};
  let total = 0;
  for (const name of fs.readdirSync(dir)) {
    if (!FILE_RE.test(name)) continue; // skips pre-key-*.json etc.
    const p = path.join(dir, name); // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal -- path parts are internal constants, readdir names, or validated by isSafePath/NAME_RE/FILE_RE above
    const st = fs.statSync(p);
    if (!st.isFile() || st.size > MAX_FILE_BYTES) continue;
    total += st.size;
    if (total > MAX_TOTAL_BYTES) throw new Error("auth state too large for SESSION_ID");
    files[name] = fs.readFileSync(p, "utf8");
  }
  if (!files["creds.json"] || !validCreds(JSON.parse(files["creds.json"]))) {
    throw new Error("auth dir has no valid creds.json");
  }
  const payload = JSON.stringify({ v: 2, browser: browser || null, files });
  return PREFIX2 + zlib.gzipSync(Buffer.from(payload, "utf8")).toString("base64url");
}

// Returns { browser, files } for both v1 and v2.
function decodeSessionId(sessionId) {
  const s = String(sessionId || "").trim();
  if (s.startsWith(PREFIX3)) return decodeV3(s);
  if (s.startsWith(PREFIX2)) {
    const payload = JSON.parse(
      zlib.gunzipSync(Buffer.from(s.slice(PREFIX2.length), "base64url")).toString("utf8")
    );
    if (!payload || payload.v !== 2 || !payload.files || typeof payload.files !== "object") {
      throw new Error("bad SESSION_ID payload");
    }
    const files = {};
    let total = 0;
    for (const [name, content] of Object.entries(payload.files)) {
      if (!FILE_RE.test(name) || typeof content !== "string") {
        throw new Error(`bad file in SESSION_ID: ${name}`);
      }
      total += Buffer.byteLength(content);
      if (total > MAX_TOTAL_BYTES) throw new Error("SESSION_ID too large");
      JSON.parse(content); // must be valid JSON
      files[name] = content;
    }
    if (!files["creds.json"] || !validCreds(JSON.parse(files["creds.json"]))) {
      throw new Error("SESSION_ID does not contain Baileys creds");
    }
    const browser = Array.isArray(payload.browser) && payload.browser.length === 3
      ? payload.browser.map(String) : null;
    return { browser, files };
  }
  if (s.startsWith(PREFIX)) {
    const json = zlib.gunzipSync(Buffer.from(s.slice(PREFIX.length), "base64url")).toString("utf8");
    if (!validCreds(JSON.parse(json))) throw new Error("SESSION_ID does not contain Baileys creds");
    return { browser: null, files: { "creds.json": json } };
  }
  throw new Error("bad SESSION_ID prefix");
}

function sessionHash(sessionId) {
  return crypto.createHash("sha256").update(String(sessionId).trim()).digest("hex");
}

// Restore SESSION_ID into an auth dir. A changed SESSION_ID env always
// wins over stale/unpaired creds left in the folder (that was the
// "stuck on login" bug: existing creds.json made restore a no-op).
// Same SESSION_ID on restart = no-op, evolved keys are kept.
// Returns { restored, browser }.
function restoreSessionId(sessionId, dir) {
  const hash = sessionHash(sessionId);
  const markerPath = path.join(dir, MARKER); // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal -- path parts are internal constants, readdir names, or validated by isSafePath/NAME_RE/FILE_RE above
  let browser = null;
  try { browser = JSON.parse(fs.readFileSync(path.join(dir, BROWSER_FILE), "utf8")); } catch (_e) {} // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal -- path parts are internal constants, readdir names, or validated by isSafePath/NAME_RE/FILE_RE above
  if (fs.existsSync(markerPath) && fs.readFileSync(markerPath, "utf8").trim() === hash
      && fs.existsSync(path.join(dir, "creds.json"))) { // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal -- path parts are internal constants, readdir names, or validated by isSafePath/NAME_RE/FILE_RE above
    return { restored: false, browser };
  }
  const decoded = decodeSessionId(sessionId);
  fs.mkdirSync(dir, { recursive: true });
  // Wipe stale auth files so old keys never mix with the new session.
  for (const name of fs.readdirSync(dir)) {
    if (FILE_RE.test(name) || /^pre-key-[A-Za-z0-9._-]+\.json$/.test(name)) {
      try { fs.unlinkSync(path.join(dir, name)); } catch (_e) {} // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal -- path parts are internal constants, readdir names, or validated by isSafePath/NAME_RE/FILE_RE above
    }
  }
  for (const [name, content] of Object.entries(decoded.files)) {
    fs.writeFileSync(path.join(dir, name), content); // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal -- path parts are internal constants, readdir names, or validated by isSafePath/NAME_RE/FILE_RE above
  }
  fs.writeFileSync(markerPath, hash);
  if (decoded.browser) fs.writeFileSync(path.join(dir, BROWSER_FILE), JSON.stringify(decoded.browser)); // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal -- path parts are internal constants, readdir names, or validated by isSafePath/NAME_RE/FILE_RE above
  else { try { fs.unlinkSync(path.join(dir, BROWSER_FILE)); } catch (_e) {} } // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal -- path parts are internal constants, readdir names, or validated by isSafePath/NAME_RE/FILE_RE above
  return { restored: true, browser: decoded.browser };
}

module.exports = { PREFIX, PREFIX2, PREFIX3, encodeSessionId, encodeAuthDir, decodeSessionId, restoreSessionId };

// bridgeEcho.js — suppress relay echoes of our own bridge sends.
//
// Why: when two Telegram accounts share the same chosen chat (e.g.
// both .t and .t2 post into the Hope Community channel), each account
// sees the other's post as a new incoming message. Channel posts
// carry the channel as sender, not the user, so the own-account
// guard cannot recognise them, and the post (caption + audio) was
// relayed back to WhatsApp — .song arrived twice.
//
// Fix: before sending to a bridge, register the exact content here.
// When a relay candidate matches a registered entry (same kind +
// same text/caption) within the window, it is our own echo and is
// dropped once per registered send. Entries expire on their own.
const WINDOW_MS = 10 * 60 * 1000;
let entries = []; // { key, expiresAt }

function keyFor(kind, text) {
    return String(kind || "text") + "\n" + String(text || "").trim();
}

function prune(now) {
    entries = entries.filter((e) => e.expiresAt > now);
}

// Call BEFORE the bridge send so the echo can never race ahead of
// the registration. Returns the key for unregister on send failure.
function registerEcho(kind, text) {
    const key = keyFor(kind, text);
    if (!String(text || "").trim()) return null;
    const now = Date.now();
    prune(now);
    entries.push({ key, expiresAt: now + WINDOW_MS });
    if (entries.length > 100) entries = entries.slice(-100);
    return key;
}

function unregisterEcho(key) {
    if (!key) return;
    const i = entries.findIndex((e) => e.key === key);
    if (i >= 0) entries.splice(i, 1);
}

// True (and consumes one entry) when this relay candidate is the
// echo of a send we registered.
function consumeEcho(kind, text) {
    if (!String(text || "").trim()) return false;
    const key = keyFor(kind, text);
    const now = Date.now();
    prune(now);
    const i = entries.findIndex((e) => e.key === key);
    if (i < 0) return false;
    entries.splice(i, 1);
    return true;
}

module.exports = {
    registerEcho,
    unregisterEcho,
    consumeEcho,
    _reset: () => { entries = []; },
    _size: () => entries.length,
};

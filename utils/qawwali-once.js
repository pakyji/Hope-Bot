// One-time send of the qawwali voice note to Hope Community group.
// User order 2026-12-06: "Ab ye gay se bhej do group main".
//
// How it works: the deploy zip includes assets/send-qawwali-once.json
// (the target group JID) and assets/qawwali.ogg. On the first
// connection-open after deploy, this sends the voice note once and then
// DELETES the flag file, so a later restart never resends it. If the
// send fails, the flag stays and it retries on the next restart.

const fs = require("fs");
const path = require("path");

async function sendQawwaliOnce(sock) {
    const flagPath = path.join(__dirname, "..", "assets", "send-qawwali-once.json");
    const audioPath = path.join(__dirname, "..", "assets", "qawwali.ogg");

    if (!fs.existsSync(flagPath)) return false;

    let groupJid;
    try {
        groupJid = JSON.parse(fs.readFileSync(flagPath, "utf8")).group;
    } catch (e) {
        console.error("[qawwali-once] Bad flag file, removing it:", e.message);
        try { fs.unlinkSync(flagPath); } catch (_) {}
        return false;
    }

    if (!groupJid) {
        console.error("[qawwali-once] No group in flag file, removing it.");
        try { fs.unlinkSync(flagPath); } catch (_) {}
        return false;
    }

    if (!fs.existsSync(audioPath)) {
        console.error("[qawwali-once] Audio file missing, flag kept for next restart.");
        return false;
    }

    await sock.sendMessage(groupJid, {
        audio: fs.readFileSync(audioPath),
        mimetype: "audio/ogg; codecs=opus",
        ptt: true,
    });
    fs.unlinkSync(flagPath);
    console.log("[qawwali-once] Sent qawwali voice note to the group, flag removed.");
    return true;
}

module.exports = { sendQawwaliOnce };

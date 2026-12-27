// Voice reply (user order 2026-12-07): when a voice note addresses
// the bot ("gay" in the transcript), answer with a spoken voice note.
// TTS = Google Translate TTS (free, Urdu supported), converted to
// Opus-in-OGG with bundled ffmpeg (WhatsApp PTT format).
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { chat } = require("../aiCombo");
const { getGroupSettings } = require("./settings");

const FFMPEG = path.join(__dirname, "..", "ffmpeg");

function splitChunks(text, maxLen) {
    const words = String(text).split(/\s+/);
    const chunks = [];
    let cur = "";
    for (const w of words) {
        if ((`${cur} ${w}`).trim().length > maxLen && cur) {
            chunks.push(cur.trim());
            cur = w;
        } else {
            cur = (`${cur} ${w}`).trim();
        }
    }
    if (cur) chunks.push(cur);
    return chunks.slice(0, 6); // cap ~ voice note length
}

async function ttsMp3(text, lang) {
    const parts = [];
    for (const chunk of splitChunks(text, 180)) {
        const url = "https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=" +
            lang + "&q=" + encodeURIComponent(chunk);
        const res = await fetch(url, {
            headers: { "User-Agent": "Mozilla/5.0" },
            signal: AbortSignal.timeout(30000),
        });
        if (!res.ok) throw new Error(`tts HTTP ${res.status}`);
        parts.push(Buffer.from(await res.arrayBuffer()));
    }
    return Buffer.concat(parts);
}

async function mp3ToOggOpus(mp3) {
    const stamp = Date.now();
    const inPath = path.join(os.tmpdir(), `gay-tts-${stamp}.mp3`);
    const outPath = path.join(os.tmpdir(), `gay-tts-${stamp}.ogg`);
    fs.writeFileSync(inPath, mp3);
    try {
        try { fs.chmodSync(FFMPEG, 0o755); } catch (_e) {}
        await new Promise((resolve, reject) => {
            execFile(FFMPEG, ["-y", "-i", inPath, "-c:a", "libopus", "-b:a", "32k",
                "-ar", "48000", "-ac", "1", outPath],
                { timeout: 60000 }, (err, _stdout, stderr) => {
                    if (err) return reject(new Error(String(stderr || err.message).slice(-200)));
                    resolve();
                });
        });
        return fs.readFileSync(outPath);
    } finally {
        try { fs.unlinkSync(inPath); } catch (_e) {}
        try { fs.unlinkSync(outPath); } catch (_e) {}
    }
}

// Returns true when a voice reply was sent.
// HARD OFF (owner order 2026-12-27: "voice note off karo").
const VOICE_NOTE_HARD_OFF = true;
async function tryVoiceReply(sock, msg, sender, transcript) {
    if (VOICE_NOTE_HARD_OFF) return false;
    try {
        if (!/\b(gay|gaye|gai|gey|gae)\b/i.test(transcript)) {
            console.log("[voice-reply] skipped, no gay in transcript:", String(transcript).slice(0, 80));
            return false;
        }
        if (getGroupSettings(sender).voiceReply === false) {
            console.log("[voice-reply] off by toggle");
            return false;
        }
        console.log("[voice-reply] triggered:", String(transcript).slice(0, 80));
        const reply = await chat([
            { role: "system", content: "You are Hope Bot, the community group bot. Reply friendly, funny and short — at most 2-3 sentences. Reply in English only, even if the voice note was in Urdu or Hindi. No emoji, this will be spoken aloud." },
            { role: "user", content: transcript },
        ]);
        if (!reply) return false;
        const clean = String(reply).replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "").trim().slice(0, 600);
        const mp3 = await ttsMp3(clean, "en");
        const ogg = await mp3ToOggOpus(mp3);
        await sock.sendMessage(sender,
            { audio: ogg, mimetype: "audio/ogg; codecs=opus", ptt: true },
            { quoted: msg });
        console.log(`[voice-reply] sent in ${sender} (${ogg.length} bytes)`);
        return true;
    } catch (e) {
        console.log("[voice-reply] failed:", e.message);
        return false;
    }
}

module.exports = { tryVoiceReply, ttsMp3, mp3ToOggOpus };

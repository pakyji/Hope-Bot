// voicezip.js — reply to a voice note with .voicezip (or caption .voicezip)
// Bot returns a ZIP containing the voice as MP3 + MP4 (waveform video).
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
let downloadMediaMessage = null;
try { ({ downloadMediaMessage } = require("@whiskeysockets/baileys")); } catch (_e) {}

function unwrap(message) {
    let c = message || {};
    for (let i = 0; i < 5; i++) {
        if (c.ephemeralMessage?.message) c = c.ephemeralMessage.message;
        else if (c.viewOnceMessage?.message) c = c.viewOnceMessage.message;
        else if (c.viewOnceMessageV2?.message) c = c.viewOnceMessageV2.message;
        else if (c.documentWithCaptionMessage?.message) c = c.documentWithCaptionMessage.message;
        else break;
    }
    return c;
}
function run(cmd, args) {
    return new Promise((res, rej) => execFile(cmd, args, { timeout: 120000 }, (e, so, se) => e ? rej(new Error(se || e.message)) : res(so)));
}

module.exports = {
    name: "voicezip",
    description: "Turn a voice note into MP3 + MP4 in a ZIP: reply to a voice note with .voicezip",
    async execute(sock, msg, sender, _args) {
        const current = unwrap(msg.message);
        const type = Object.keys(current)[0];
        const ctx = current.extendedTextMessage?.contextInfo || current[type]?.contextInfo;
        const quoted = unwrap(ctx?.quotedMessage);
        const audioMsg = quoted.audioMessage ? quoted : (current.audioMessage ? current : null);
        if (!audioMsg) {
            await sock.sendMessage(sender, { text: "First send a voice recording, then reply to it with .voicezip and I will make a ZIP (MP3 + MP4)." }, { quoted: msg });
            return;
        }
        const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vz-"));
        try {
            const fakeMsg = { key: msg.key, message: audioMsg };
            const buffer = await downloadMediaMessage(fakeMsg, "buffer", {});
            const inFile = path.join(tmp, "voice.ogg");
            const mp3 = path.join(tmp, "voice.mp3");
            const mp4 = path.join(tmp, "voice.mp4");
            fs.writeFileSync(inFile, buffer);
            const ffmpeg = fs.existsSync(path.join(__dirname, "..", "ffmpeg")) ? path.join(__dirname, "..", "ffmpeg") : "ffmpeg";
            await run(ffmpeg, ["-y", "-i", inFile, "-codec:a", "libmp3lame", "-q:a", "2", mp3]);
            await run(ffmpeg, ["-y", "-i", inFile, "-filter_complex",
                "[0:a]showwaves=s=720x720:mode=line:colors=0x25D366,format=yuv420p[v]",
                "-map", "[v]", "-map", "0:a", "-c:v", "libx264", "-preset", "veryfast", "-c:a", "aac", "-b:a", "128k", "-shortest", mp4]);
            const JSZip = require("jszip");
            const zip = new JSZip();
            zip.file("voice.mp3", fs.readFileSync(mp3));
            zip.file("voice.mp4", fs.readFileSync(mp4));
            const zipBuf = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
            await sock.sendMessage(sender, {
                document: zipBuf, mimetype: "application/zip", fileName: "voice.zip",
                caption: "Done ✅ The ZIP contains both MP3 and MP4."
            }, { quoted: msg });
        } catch (_e) {
            await sock.sendMessage(sender, { text: "Could not make the ZIP, please try again." }, { quoted: msg });
        } finally {
            fs.rmSync(tmp, { recursive: true, force: true });
        }
    },
};

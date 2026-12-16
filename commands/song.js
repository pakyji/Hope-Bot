// .song — download a song as MP3.
//   .song <song name>     Professor: WhatsApp + every bridge
//                         (Telegram .t/.t2/.t3, Discord .d, PS .ps).
//                         Anyone else: WhatsApp only (old behaviour —
//                         bridges are Professor-only).
//   .song wa <song name>  WhatsApp only, even for Professor.
// Same download engine/args as tools.js download_song (bundled yt-dlp
// + QuickJS, MP3 128K, 16 MB cap, cookies + android-client retry),
// but the file is kept so it can also go to the bridges.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");
const B = require("../utils/bigPack");
const bridgeMedia = require("../utils/bridgeMedia");

const ROOT = path.join(__dirname, "..");
const YTDLP_BIN = path.join(ROOT, "yt-dlp");
const QJS_BIN = path.join(ROOT, "qjs");
const FFMPEG_BIN = path.join(ROOT, "ffmpeg");
const COOKIES_FILE = path.join(ROOT, "cookies", "youtube.txt");
const MAX_BYTES = 16 * 1024 * 1024;

let downloaderOverride = null; // test hook only

function runYtDlp(args, timeout) {
    return new Promise((resolve, reject) => {
        execFile(YTDLP_BIN, args, { timeout }, (err, stdout, stderr) => {
            const out = String(stdout || "") + "\n" + String(stderr || "");
            if (err) { const e = new Error(out); e.output = out; return reject(e); }
            resolve(out);
        });
    });
}

// Download one song MP3. Returns { buffer, size } or throws with a
// short English reason. Temp files are always cleaned up.
async function downloadSong(query) {
    if (downloaderOverride) return downloaderOverride(query);
    const stamp = Date.now() + "-" + Math.floor(Math.random() * 1e6);
    const outTpl = path.join(os.tmpdir(), "hope-song-" + stamp + ".%(ext)s");
    const cleanup = () => {
        try {
            for (const f of fs.readdirSync(os.tmpdir())) {
                if (f.startsWith("hope-song-" + stamp + ".")) {
                    try { fs.unlinkSync(path.join(os.tmpdir(), f)); } catch (e) {}
                }
            }
        } catch (e) {}
    };
    try {
        for (const bin of [YTDLP_BIN, QJS_BIN, FFMPEG_BIN]) {
            try { fs.chmodSync(bin, 0o755); } catch (e) {}
        }
        const args = [
            "--no-playlist",
            "--no-js-runtimes", "--js-runtimes", "quickjs:" + QJS_BIN,
            "-x", "--audio-format", "mp3", "--audio-quality", "128K",
            "--max-filesize", "16M",
            "-o", outTpl,
        ];
        if (fs.existsSync(FFMPEG_BIN)) args.push("--ffmpeg-location", FFMPEG_BIN);
        if (fs.existsSync(COOKIES_FILE)) args.push("--cookies", COOKIES_FILE);
        const url = "ytsearch1:" + query;
        try {
            await runYtDlp([...args, url], 300000);
        } catch (e) {
            const out = e.output || "";
            if (/impersonation|impersonate targets/i.test(out) && args.includes("--cookies")) {
                const noCookies = args.filter((a, i) => a !== "--cookies" && args[i - 1] !== "--cookies");
                await runYtDlp([...noCookies, url], 300000);
            } else if (/Sign in to confirm you'?re not a bot/i.test(out)) {
                await runYtDlp([...args, "--extractor-args", "youtube:player_client=android", url], 300000);
            } else {
                throw e;
            }
        }
        const file = fs.readdirSync(os.tmpdir())
            .filter((f) => f.startsWith("hope-song-" + stamp + ".") && !f.endsWith(".part"))
            .map((f) => path.join(os.tmpdir(), f))[0];
        if (!file || !fs.existsSync(file)) throw new Error("song not found, try another name");
        const size = fs.statSync(file).size;
        if (size > MAX_BYTES) throw new Error("the song is too big (over 16 MB)");
        if (size < 1000) throw new Error("the song did not download, try again in a bit");
        const buffer = fs.readFileSync(file);
        return { buffer, size };
    } catch (e) {
        if (e && /song not found|too big|did not download/.test(e.message || "")) throw e;
        console.log("[song] download failed:", String((e && e.message) || e).slice(-200));
        throw new Error("the song did not download, try again in a bit");
    } finally {
        cleanup();
    }
}

const cmd = B.safe("song", "Download a song as MP3 — Professor: WhatsApp + all bridges (.song wa <name> = WhatsApp only). Usage: .song <song name>", async (sock, msg, sender, args) => {
    const words = (args || []).slice();
    let waOnly = false;
    if (words.length && String(words[0]).toLowerCase() === "wa") {
        waOnly = true;
        words.shift();
    }
    const query = words.join(" ").trim().slice(0, 120);
    if (!query) {
        return B.send(sock, msg, sender,
            "🎵 Usage: .song <song name>\nExample: .song Gumrah Bohemia\n" +
            "Professor: the song goes to WhatsApp and every bridge (Telegram, Discord, PS).\n" +
            ".song wa <song name> sends it to WhatsApp only.");
    }
    const owner = await B.isOwner(sock, msg).catch(() => false);
    const toBridges = owner && !waOnly;
    await sock.sendPresenceUpdate("composing", sender).catch(() => {});
    await B.send(sock, msg, sender, "🎵 Searching for \"" + query + "\", please wait a moment..." +
        (toBridges ? "\nIt will go to WhatsApp and every bridge." : ""));

    let song;
    try {
        song = await downloadSong(query);
    } catch (e) {
        return B.send(sock, msg, sender, "❌ " + String(e.message || "The song did not download, try again in a bit."));
    }

    const lines = [];
    try {
        await sock.sendMessage(sender, {
            audio: song.buffer, mimetype: "audio/mpeg", fileName: query + ".mp3",
        });
        lines.push("📱 WhatsApp: ✅ song sent here");
    } catch (e) {
        lines.push("📱 WhatsApp: ❌ could not send the song here");
    }

    if (toBridges) {
        const results = await bridgeMedia.sendAudioToBridges({
            buffer: song.buffer,
            fileName: query + ".mp3",
            title: query,
            caption: "🎵 " + query,
            durationSec: Math.round(song.size / 16000), // 128K MP3 estimate
        });
        lines.push(bridgeMedia.formatResults(results));
    } else if (!owner && !waOnly) {
        lines.push("Bridges are Professor-only, so the song stayed on WhatsApp.");
    }
    return B.send(sock, msg, sender, "🎵 \"" + query + "\"\n" + lines.join("\n"));
});

cmd._setDownloader = (fn) => { downloaderOverride = fn || null; };
cmd._downloadSong = downloadSong;
module.exports = cmd;

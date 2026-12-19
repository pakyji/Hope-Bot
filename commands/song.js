// .song — download a song as MP3. owner chooses where it goes:
//   .song all <song name> WhatsApp + every bridge
//                         (Telegram .t/.t2/.t3, Discord .d, PS .ps).
//   .song wa <song name>  WhatsApp only.
//   .song <song name>     owner in the MAIN group: bot asks
//                         1 = all bridges, 2 = WhatsApp only,
//                         3 = Telegram only, 4 = Discord only,
//                         5 = PS only (song also lands in WhatsApp).
//                         Any other group: song only, right there,
//                         no prompt and no bridges. Anyone else:
//                         WhatsApp only.
// Same download engine/args as tools.js download_song (bundled yt-dlp
// + QuickJS, MP3 128K, 16 MB cap, cookies + android-client retry),
// but the file is kept so it can also go to the bridges.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const B = require("../utils/bigPack");
const bridgeMedia = require("../utils/bridgeMedia");
const { getMainGroupJid } = require("../utils/mainGroup");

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
            const out = `${String(stdout || "")}\n${String(stderr || "")}`;
            if (err) { const e = new Error(out); e.output = out; return reject(e); }
            resolve(out);
        });
    });
}

// Download one song MP3. Returns { buffer, size } or throws with a
// short English reason. Temp files are always cleaned up.
async function downloadSong(query) {
    if (downloaderOverride) return downloaderOverride(query);
    const stamp = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    const outTpl = path.join(os.tmpdir(), `hope-song-${stamp}.%(ext)s`);
    const cleanup = () => {
        try {
            for (const f of fs.readdirSync(os.tmpdir())) {
                if (f.startsWith(`hope-song-${stamp}.`)) {
                    try { fs.unlinkSync(path.join(os.tmpdir(), f)); } catch (_e) {}
                }
            }
        } catch (_e) {}
    };
    try {
        for (const bin of [YTDLP_BIN, QJS_BIN, FFMPEG_BIN]) {
            try { fs.chmodSync(bin, 0o755); } catch (_e) {}
        }
        const args = [
            "--no-playlist",
            "--no-js-runtimes", "--js-runtimes", `quickjs:${QJS_BIN}`,
            "-x", "--audio-format", "mp3", "--audio-quality", "128K",
            "--max-filesize", "16M",
            "-o", outTpl,
        ];
        if (fs.existsSync(FFMPEG_BIN)) args.push("--ffmpeg-location", FFMPEG_BIN);
        if (fs.existsSync(COOKIES_FILE)) args.push("--cookies", COOKIES_FILE);
        const url = `ytsearch1:${query}`;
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
            .filter((f) => f.startsWith(`hope-song-${stamp}.`) && !f.endsWith(".part"))
            .map((f) => path.join(os.tmpdir(), f))[0]; // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal -- path parts are internal constants, readdir names, or validated by isSafePath/NAME_RE/FILE_RE above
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

// Pending ".song <name>" choice for the owner: key chat|user ->
// { query, expiresAt }. Reply 1 = all bridges, 2 = WhatsApp only.
const PROMPT_LINES = "1 = All bridges\n2 = WhatsApp only\n3 = Telegram only\n4 = Discord only\n5 = PS only";
const CHOICE_TARGETS = {
    "1": ["t", "t2", "t3", "d", "ps"], all: ["t", "t2", "t3", "d", "ps"],
    "2": [], wa: [],
    "3": ["t", "t2", "t3"], telegram: ["t", "t2", "t3"],
    "4": ["d"], discord: ["d"],
    "5": ["ps"], ps: ["ps"],
};
const pendingChoice = new Map();
const CHOICE_TTL_MS = 2 * 60 * 1000;

function choiceKey(msg, sender) {
    return `${String(sender)}|${B.userKey(msg, sender)}`;
}

async function runSong(sock, msg, sender, query, bridgeTargets, owner, target, quiet) {
    await sock.sendPresenceUpdate("composing", sender).catch(() => {});
    if (!quiet) await B.send(sock, msg, sender, `🎵 Searching for "${query}", please wait a moment...`);

    let song;
    try {
        song = await downloadSong(query);
    } catch (e) {
        return B.send(sock, msg, sender, `❌ ${String(e.message || "The song did not download, try again in a bit.")}`);
    }

    const fails = [];
    try {
        await sock.sendMessage(sender, {
            audio: song.buffer, mimetype: "audio/mpeg", fileName: `${query}.mp3`,
        });
    } catch (_e) {
        fails.push("📱 WhatsApp: ❌ could not send here");
    }

    if (bridgeTargets && bridgeTargets.length) {
        const results = await bridgeMedia.sendAudioToBridges({
            targets: bridgeTargets,
            buffer: song.buffer,
            fileName: `${query}.mp3`,
            title: query,
            caption: `🎵 ${query}`,
            durationSec: Math.round(song.size / 16000), // 128K MP3 estimate
        });
        for (const r of results || []) {
            if (!r.ok) fails.push(`${r.label}: ❌ ${r.error || "failed"}`);
        }
    } else if (!owner && target && target !== "wa") {
        fails.push("Bridges are owner-only, so the song stayed on WhatsApp.");
    }
    // Short report only (user order): all good = "Sent 📤",
    // otherwise just the failed bridges.
    if (quiet && !fails.length) return; // other groups: song only
    if (!fails.length) return B.send(sock, msg, sender, "Sent 📤");
    return B.send(sock, msg, sender, (quiet ? "" : "Sent 📤\n") + fails.join("\n"));
}

const cmd = B.safe("song", "Download a song as MP3. Main group: .song <name> then reply 1 = all bridges, 2 = WhatsApp only, 3 = Telegram only, 4 = Discord only, 5 = PS only. Other groups: song only.", async (sock, msg, sender, args) => {
    const words = (args || []).slice();
    let target = null; // "all" | "wa" | null (not chosen)
    if (words.length && ["all", "wa", "telegram", "discord", "ps"].includes(String(words[0]).toLowerCase())) {
        target = String(words[0]).toLowerCase();
        words.shift();
    }
    const query = words.join(" ").trim().slice(0, 120);
    const owner = await B.isOwner(sock, msg).catch(() => false);
    if (!query) {
        return B.send(sock, msg, sender, "🎵 Usage: .song <song name>");
    }
    const mainJid = getMainGroupJid();
    const inMain = Boolean(mainJid) && sender === mainJid;
    const isGroupChat = String(sender).endsWith("@g.us");
    // Prompt only in the main group (or anywhere if no main group
    // is configured yet, legacy behaviour for fresh deploys).
    if (owner && !target && (!mainJid || inMain)) {
        pendingChoice.set(choiceKey(msg, sender), { query, expiresAt: Date.now() + CHOICE_TTL_MS });
        return B.send(sock, msg, sender, `🎵 ${query}\n${PROMPT_LINES}`);
    }
    // Other groups: song only in that group — no prompt, no
    // bridges, even for ".song all". Private chat ".song all"
    // still reaches the bridges.
    const allowed = owner && (!mainJid || !isGroupChat || inMain);
    const bridgeTargets = allowed ? (CHOICE_TARGETS[target] || []) : [];
    const quiet = Boolean(mainJid) && isGroupChat && !inMain;
    return runSong(sock, msg, sender, query, bridgeTargets, owner, target, quiet);
});

// Called from index.js for non-command messages. Returns true when
// the message was consumed as a pending .song choice reply.
cmd.handleChoiceReply = async (sock, msg, sender, text) => {
    const mainJid = getMainGroupJid();
    if (mainJid && String(sender).endsWith("@g.us") && sender !== mainJid) return false;
    const key = choiceKey(msg, sender);
    const pending = pendingChoice.get(key);
    if (!pending) return false;
    if (Date.now() > pending.expiresAt) { pendingChoice.delete(key); return false; }
    const reply = String(text || "").trim().toLowerCase();
    if (reply === "cancel") {
        pendingChoice.delete(key);
        await B.send(sock, msg, sender, "🎵 Song cancelled.");
        return true;
    }
    if (!(reply in CHOICE_TARGETS)) {
        if (reply.length > 20) return false; // normal chat, keep waiting
        await B.send(sock, msg, sender, PROMPT_LINES);
        return true;
    }
    pendingChoice.delete(key);
    await runSong(sock, msg, sender, pending.query, CHOICE_TARGETS[reply], true, reply);
    return true;
};

cmd._setDownloader = (fn) => { downloaderOverride = fn || null; };
cmd._downloadSong = downloadSong;
cmd._pendingChoice = pendingChoice;
module.exports = cmd;

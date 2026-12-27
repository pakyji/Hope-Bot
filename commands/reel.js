// .reel — download a video from its link and send it.
// Instagram / Facebook reels, YouTube videos (incl. Shorts) and TikTok videos.
// YouTube links also send the AUDIO (mp3, or m4a when ffmpeg is missing),
// automatically — so a song link gives both the video and the audio.
// Example: .reel https://www.instagram.com/reel/XXXX/  |  .reel https://www.youtube.com/watch?v=XXXX  |  .reel https://www.tiktok.com/@user/video/XXXX
// Public videos only — private videos need a login and will fail plainly.
const fs = require("node:fs");
const { downloadReel, extractReelUrl, download_song } = require("../tools");
const { chat } = require("../aiCombo");


// Funny captions (user order 2026-12-07: "unlimited random").
// Combinatorial generator: opener x middle x ending = thousands of
// combinations, plus the user's own original line in the mix.
const CAPTION_OPENERS = [
    "Here you go", "Take this", "Catch", "At your service", "There you are",
    "Well, well", "Oh yes", "Here, friend", "Catch it, boss", "Here you go, everyone",
    "Take it", "Off you go", "Your order has arrived", "Delivery is here",
    "Enjoy", "Pick it up", "Handle with care", "Your scene is on",
];
const CAPTION_MIDDLES = [
    "your reel has arrived", "your video is here", "your reel is downloaded",
    "here is your scene", "my labour is done", "your job is done",
    "I pulled the video from the link", "your wish is fulfilled", "your reel is sorted",
    "the video is yours", "the download is complete", "you got your thing",
];
const CAPTION_ENDINGS = [
    "happy now? Or is there more crying to do? 😂",
    "go easy on the wanking — you cannot even download a reel yourself 😂",
    "learn to download it yourself next time 😂",
    "you can pay the fee later 😂",
    "have a little shame — you cannot even do this small job 😂",
    "now let me rest 😂",
    "do not make noise in the group 😂",
    "all this drama for one little reel 😂",
    "you send the link, I do the labour — amazing 😂",
    "your eyes will go bad, cut down a bit 😂",
    "so when is the party? 😂",
    "learn to say thank you sometime 😂",
    "do I have to do this too — what will you do? 😂",
    "the next link costs double 😂",
];
const CAPTION_FIXED = [
    "Here you go — and go easy on the wanking, you cannot even download a reel yourself 😂",
    "Here is your reel. Happy now? Or is there more crying to do? 😂",
];
function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function funnyCaption() {
    if (Math.random() < 0.15) return pick(CAPTION_FIXED);
    return `${pick(CAPTION_OPENERS)}, ${pick(CAPTION_MIDDLES)} — ${pick(CAPTION_ENDINGS)}`;
}

// AI caption (user order 2026-12-07: billions, most funny): a fresh
// one-liner every download, template as instant fallback.
async function aiFunnyCaption() {
    try {
        const out = await Promise.race([
            chat([
                { role: "system", content: "You are Hope Bot, the funniest bot in 🍥 ꜛ𝐇ᴏ̽͢ᴘᴇ 𝐂ᴏ͜͡ᴍᴍᴜɴɪᴛʏꜜ 🤍🪻 WhatsApp group. Someone sent a reel/video link and you downloaded and sent it. Now write ONE short, very funny line in English only to put under that video — friendly roasting, like: 'Here you go — and go easy on the wanking, you cannot even download a reel yourself'. A completely new line every time, never repeat an old one. Give only the line, no explanation, with one emoji at the end." },
                { role: "user", content: `Give me a new funny caption line in English only. Random number: ${Math.floor(Math.random() * 1e9)}` },
            ]),
            new Promise((_, rej) => setTimeout(() => rej(new Error("caption timeout")), 10000)),
        ]);
        const line = String(out || "").trim().split("\n")[0].slice(0, 160);
        if (line.length > 8) return line;
    } catch (e) {
        console.log("[reel] AI caption failed, template used:", e.message);
    }
    return funnyCaption();
}

module.exports = {
    name: "reel",
    description: "Send the video of an Instagram/Facebook reel, YouTube video or TikTok video (YouTube also sends the audio). Usage: .reel <video link>",
    async execute(sock, msg, sender, args) {
        // HARD OFF (owner order 2026-12-27: reels off, command too).
        const REELS_HARD_OFF = true;
        if (REELS_HARD_OFF) {
            if ((args || []).includes("__auto")) return; // auto path: silent
            return await sock.sendMessage(sender, { text: "🎬 Reels are OFF." }, { quoted: msg });
        }
        const url = extractReelUrl((args || []).join(" "));
        if (!url) {
            return await sock.sendMessage(sender, {
                text: "Usage: .reel <video link>\nExample: .reel https://www.instagram.com/reel/XXXX/\nAlso works for YouTube and TikTok video links."
            }, { quoted: msg });
        }
        // YouTube / TikTok get a plain "Video" caption and generic
        // failure notes; IG/FB keep the "Reel" wording.
        const isVideo = /youtu\.?be|tiktok\.com/i.test(url);
        const _isYouTube = /youtu\.?be/i.test(url);
        if (/open\.spotify\.com/i.test(url)) {
            try {
                await sock.sendPresenceUpdate("composing", sender);
                const r = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`);
                const d = await r.json();
                const title = (d && d.title) || "";
                if (!title) throw new Error("no title");
                const res = await download_song({ query: title }, { sock, groupJid: sender });
                if (res && !/bhej diya/.test(res)) {
                    await sock.sendMessage(sender, { text: res }, { quoted: msg });
                }
            } catch (e) {
                console.log("[reel] spotify failed:", e.message);
                await sock.sendMessage(sender, { text: "❌ Spotify song not found, friend." }, { quoted: msg });
            }
            return;
        }

        // Facebook post (photo/text): send image + text only, no video.
        if (/facebook\.com\/(?:share\/p\/|[^/\s]+\/posts\/|photo)/i.test(url)) {
            try {
                await sock.sendPresenceUpdate("composing", sender);
                const { execFile } = require("node:child_process");
                const path = require("node:path");
                const meta = await new Promise((resolve) => {
                    execFile(path.join(__dirname, "..", "yt-dlp"),
                        ["--no-playlist", "--print", "%(title)s\n%(uploader)s\n%(thumbnail)s", "--", url],
                        { timeout: 90000 }, (_err, stdout) => resolve(String(stdout || "")));
                });
                const [title, uploader, thumb] = meta.trim().split("\n");
                const caption = `📘 ${uploader || "Facebook"}\n\n${title || ""}`.trim();
                if (thumb && /^https?:/.test(thumb)) {
                    const ir = await fetch(thumb);
                    const img = Buffer.from(await ir.arrayBuffer());
                    await sock.sendMessage(sender, { image: img, caption }, { quoted: msg });
                } else if (title) {
                    await sock.sendMessage(sender, { text: `${caption}\n\n${url}` }, { quoted: msg });
                } else {
                    throw new Error("no post data");
                }
                try { await sock.sendMessage(sender, { delete: msg.key }); } catch (_e) {}
            } catch (e) {
                console.log("[reel] fb post failed:", e.message);
                await sock.sendMessage(sender, { text: "❌ That Facebook post was not found, friend — it may be private." }, { quoted: msg });
            }
            return;
        }
        let file = null;
        const audioFile = null;
        try {
            await sock.sendPresenceUpdate("composing", sender);
            const out = await downloadReel(url);
            file = out.path;
            let caption = await aiFunnyCaption();
            if (/(?:x|twitter)\.com/i.test(url)) {
                try {
                    const idM = url.match(/status\/(\d+)/);
                    const r = await fetch(`https://cdn.syndication.twimg.com/tweet-result?id=${idM[1]}&lang=en&token=a`, {
                        headers: { "User-Agent": "Mozilla/5.0" },
                    });
                    const d = await r.json();
                    if (d && d.text) {
                        const who = d.user ? `@${d.user.screen_name}` : "";
                        caption = `🐦 ${who}\n\n${d.text.slice(0, 800)}`;
                    }
                } catch (e) { console.log("[reel] x caption failed:", e.message); }
            }
            await sock.sendMessage(sender, {
                video: fs.readFileSync(file),
                mimetype: "video/mp4",
                caption
            });
            // Delete the original link message now that the video (and
            // audio) is up (user order 2026-12-06). Works because the bot
            // is a group admin; if it ever stops being one, this fails
            // silently and the video send is unaffected.
            try {
                await sock.sendMessage(sender, { delete: msg.key });
                console.log("[reel] deleted original link message");
            } catch (_delErr) {
                console.log("[reel] could not delete link message (bot may not be admin)");
            }
        } catch (error) {
            console.error("Reel command error:", error);
            // X text/photo post: no video — send the post text instead.
            if (/(?:x|twitter)\.com/i.test(url)) {
                try {
                    const idM = url.match(/status\/(\d+)/);
                    const r = await fetch(`https://cdn.syndication.twimg.com/tweet-result?id=${idM[1]}&lang=en&token=a`, {
                        headers: { "User-Agent": "Mozilla/5.0" },
                    });
                    const d = await r.json();
                    if (d && (d.text || d.photos)) {
                        const who = d.user ? `@${d.user.screen_name}` : "";
                        const caption = `🐦 ${who}\n\n${d.text || ""}`.trim();
                        const photos = (d.photos || []).map((ph) => ph.url).filter(Boolean);
                        if (photos.length) {
                            for (let i = 0; i < photos.length; i++) {
                                const ir = await fetch(photos[i]);
                                const img = Buffer.from(await ir.arrayBuffer());
                                await sock.sendMessage(sender, {
                                    image: img,
                                    caption: i === 0 ? caption : "",
                                }, { quoted: msg });
                            }
                        } else {
                            await sock.sendMessage(sender, {
                                text: `${caption}\n\n${url}`,
                            }, { quoted: msg });
                        }
                        return;
                    }
                } catch (e) { console.log("[reel] x text fallback failed:", e.message); }
                await sock.sendMessage(sender, {
                    text: "❌ This X post has no video, friend, and no text was found either. Send a link to a post with a video.",
                }, { quoted: msg });
                return;
            }
            // Plain failure note — never invent a server excuse.
            const text = /too big/i.test(error.message)
                ? (isVideo
                    ? "❌ This video is larger than 16MB, so I cannot send it on WhatsApp."
                    : "❌ This reel is larger than 16MB, so I cannot send it on WhatsApp.")
                : /restricted/i.test(error.message)
                    ? "❌ This reel is private/restricted — Instagram only shows it to logged-in users, not to the bot. The bot needs an Instagram login (cookies) for this."
                    : /timed out/i.test(error.message)
                        ? "❌ YouTube is responding slowly — please try again in a little while."
                        : /no video in this post/i.test(error.message)
                            ? "❌ This post has no video at all — it looks like a photo post. Send a link to a reel with a video."
                            : /not a bot|sign in to confirm/i.test(error.message) && isVideo
                        ? "❌ YouTube blocked the bot — it is asking for sign-in, so the video could not be downloaded. Once the bot has a YouTube login (cookies), both video and audio will start working."
                        : (isVideo
                        ? "❌ This video could not be downloaded — it may be private, or the link may be wrong. Try a public video link."
                        : "❌ This reel could not be downloaded — it may be private, or the link may be wrong. Try a public reel link.");
            await sock.sendMessage(sender, { text }, { quoted: msg });
        } finally {
            if (file) { try { fs.unlinkSync(file); } catch (_e) { /* ignore */ } }
            if (audioFile) { try { fs.unlinkSync(audioFile); } catch (_e) { /* ignore */ } }
        }
    }
};

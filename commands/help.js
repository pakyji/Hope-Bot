// .help — List every command file, grouped by category, with total count.
// Usage: .help            -> full grouped list (chunked if long)
//        .help <command>  -> that command's description + usage
// The list is built live from this folder, so new command files show up
// automatically — no menu edits needed. Files are only read as text
// (never require()d), so a broken command can't break .help.
const fs = require("fs");
const path = require("path");
const B = require("../utils/bigPack");

// Category rules, checked in order; first match wins. Explicit names
// first, then prefix/substring rules so future commands group sensibly.
const CATEGORIES = [
    ["🤖 AI & Chat", {
        names: ["ai", "ask", "brainstorm", "character", "coder", "director",
            "documentary", "explain", "explaincode", "fixbug", "generatecode",
            "genimage", "image", "imagine", "mathai", "plot", "rewrite",
            "proofread", "quizai", "research", "screenplay", "story",
            "storyboard", "summarize", "translate", "search", "chat", "gpt",
            "gemini", "vision", "workflow"],
        match: (n) => n.startsWith("ai") || n.includes("gpt"),
    }],
    ["👥 Group & Admin", {
        names: ["admins", "antidelete", "approve", "autojoin", "channel", "deleted",
            "groupinfo", "hidetag", "linkgroup", "pending", "setdesc", "setname", "del",
            "tag", "tagadmin", "tagall", "vv", "welcome", "goodbye", "kick", "add",
            "promote", "demote", "mute", "unmute", "lock", "unlock", "warn",
            "warnings", "clear", "poll", "broadcast", "antilink", "antispam",
            "delete", "revoke", "pin", "unpin", "rules", "filter", "unfilter",
            "report", "resetwarn",
            "keywordreply", "trigger", "triggerlist"],
        match: (n) => n.startsWith("tag") || n.startsWith("anti") ||
            n.startsWith("auto") || n.startsWith("group") ||
            /keyword|trigger|welcome|goodbye/.test(n) ||
            n.startsWith("set") && /name|desc|dp|pic|welcome|goodbye|rules|keyword/.test(n),
    }],
    ["🎬 Media & Download", {
        names: ["call", "facebook", "file", "gif", "instagram", "lyrics", "meme",
            "pinterest", "publicvideo", "qawwali", "qr", "readqr", "reel",
            "setdp", "spotify", "status", "statussave", "statusview", "sticker",
            "removebg", "take", "thumbnail", "tiktok", "toimg", "tourl",
            "tovideo", "tts", "voice",
            "voicezip", "song", "video", "download", "ytmp3", "ytmp4", "play",
            "ytsearch"],
        match: (n) => n.includes("sticker") || n.includes("download") ||
            n.endsWith("dl") || n.startsWith("to") && /img|url|video|mp3|audio|gif/.test(n),
    }],
    ["🕌 Islamic", {
        names: ["99names", "dua", "hadith", "islamicdate", "quran", "tasbih", "azaan", "namaz"],
        match: (n) => /quran|hadith|dua|islam/.test(n),
    }],
    ["💰 Economy & Profile", {
        names: ["achievement", "balance", "buy", "daily", "dailychallenge", "gift",
            "leaderboard", "level", "profile", "rank", "sell", "shop", "work"],
        match: (n) => /coin|wallet|shop|bank/.test(n),
    }],
    ["🎮 Fun & Games", {
        names: ["8ball", "compliment", "fact", "guessnumber", "hangman", "joke",
            "quote", "quiz", "riddle", "rps", "ship", "trivia", "roast",
            "pickup", "flip", "dice", "truth", "dare", "game", "cat", "dog",
            "wouldyourather"],
        match: (n) => /joke|game|fun/.test(n),
    }],
    ["🛠️ Tools & Info", {
        names: ["api", "calc", "commandstats", "commands", "contact",
            "fancytext", "health", "json", "textstyle", "timer",
            "define", "github", "help", "menu", "notes", "npm", "ping",
            "reminder", "schedule", "shorturl", "todo", "weather", "time",
            "owner", "alive", "prefix", "fancy", "style", "ascii", "url",
            "vaporwave", "gennum", "anon", "gta", "hack", "info", "id",
            "wikipedia"],
        match: (n) => /calc|convert|weather|info$/.test(n),
    }],
    ["⚙️ Owner & Settings", {
        names: ["adduser", "backup", "ban", "debug", "eval", "exec", "install",
            "logs", "pluginlist", "pluginreload", "plugins", "quietmode", "t", "t2", "t3", "d", "all", "bschedule", "autotranslate",
            "restart", "restore", "runtime", "setlang", "shutdown", "system", "bridge", "psrelay", "ps",
            "uninstall", "unban", "update"],
        match: (n) => n.startsWith("owner") || n.startsWith("plugin") ||
            n.startsWith("set") && /lang|prefix|mode/.test(n),
    }],
];
const OTHER = "📦 More Commands";

function categoryOf(name) {
    for (const [label, rule] of CATEGORIES) {
        if (rule.names.includes(name) || (rule.match && rule.match(name))) return label;
    }
    return OTHER;
}

// Read command files as text; extract declared name + description if present.
function listCommands() {
    let files = [];
    try {
        files = fs.readdirSync(__dirname).filter((f) => f.endsWith(".js")).sort();
    } catch (e) { /* folder unreadable -> empty list, caller reports it */ }
    const seen = new Set();
    const out = [];
    for (const file of files) {
        let name = file.replace(/\.js$/i, "").toLowerCase();
        let description = "";
        try {
            const src = fs.readFileSync(path.join(__dirname, file), "utf8");
            // The safe() export first — a bare name: match can hit
            // unrelated data objects (e.g. shop items) earlier in the file.
            const declared = src.match(/=\s*B\.safe\(\s*["'`]([\w-]+)["'`]\s*,\s*["'`]([^"'`]*)["'`]/) ||
                src.match(/module\.exports\s*=\s*\{[^}]*?\bname\s*:\s*["'`]([\w-]+)["'`]/s) ||
                src.match(/\bname\s*:\s*["'`]([\w-]+)["'`]/);
            if (declared) {
                name = declared[1].toLowerCase();
                if (declared[2]) description = declared[2].trim();
            }
            if (!description) {
                const d = src.match(/\bdescription\s*:\s*["'`]([^"'`]*)["'`]/);
                if (d) description = d[1].trim();
            }
        } catch (e) { /* unreadable file still counts by filename */ }
        if (seen.has(name)) continue;
        seen.add(name);
        out.push({ name, description, category: categoryOf(name) });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
}

// Split text into <=limit chunks on line boundaries (B.send caps at 6000).
function chunkText(text, limit = 3500) {
    const chunks = [];
    let cur = "";
    for (const line of String(text).split("\n")) {
        const piece = line.length > limit ? line.slice(0, limit) : line;
        if (cur && cur.length + 1 + piece.length > limit) {
            chunks.push(cur);
            cur = piece;
        } else {
            cur = cur ? cur + "\n" + piece : piece;
        }
    }
    if (cur) chunks.push(cur);
    return chunks.length ? chunks : [""];
}

function buildListText(commands, filter) {
    const shown = filter
        ? commands.filter((c) => c.name.includes(filter) || c.category.toLowerCase().includes(filter))
        : commands;
    const groups = new Map();
    for (const c of shown) {
        if (!groups.has(c.category)) groups.set(c.category, []);
        groups.get(c.category).push(c.name);
    }
    const order = [...CATEGORIES.map(([label]) => label), OTHER];
    const lines = [
        "꧁༺ 𝓣𝓱𝓮 𝓢𝔂𝓷𝓭𝓲𝓬𝓪𝓽𝓮 ༻꧂",
        "      𝗛𝗢𝗣𝗘 𝗕𝗢𝗧 — Commands",
        "━━━━━━━━━━━━",
        filter
            ? `🔎 "${filter}" — ${shown.length}/${commands.length} commands found`
            : `📋 Total commands: *${commands.length}*`,
        "",
    ];
    for (const label of order) {
        const names = groups.get(label);
        if (!names || !names.length) continue;
        lines.push(`*${label} (${names.length})*`);
        for (const n of names) lines.push(`• .${n}`);
        lines.push("");
    }
    lines.push("━━━━━━━━━━━━");
    lines.push("💡 Usage: put a dot before the command — like *.ping* or *.tagall hello*");
    lines.push("💡 Command details: *.help <command>* — like *.help tag*");
    lines.push("💡 Works without a dot too: *hope ping*");
    lines.push("     𝓑𝔂 𝓟𝓻𝓸𝓯𝓮𝓼𝓼𝓸𝓻");
    return { text: lines.join("\n"), shown: shown.length };
}

async function sendList(sock, msg, sender, filter) {
    const commands = listCommands();
    if (!commands.length) {
        return B.send(sock, msg, sender, "❌ Commands list not found, please try again.");
    }
    const { text, shown } = buildListText(commands, filter);
    if (filter && !shown) {
        return B.send(sock, msg, sender,
            `🔎 No command found for "${filter}".\nType *.commands* for the full list.`);
    }
    const chunks = chunkText(text);
    for (let i = 0; i < chunks.length; i++) {
        const part = chunks.length > 1 ? `${chunks[i]}\n\n— part ${i + 1}/${chunks.length} —` : chunks[i];
        await B.send(sock, msg, sender, part);
    }
}

const help = B.safe(
    "help",
    "List all commands grouped, or detail of one. Usage: .help [command]",
    async (sock, msg, sender, args) => {
        const wanted = String((args && args[0]) || "").toLowerCase().replace(/^\.+/, "");
        if (!wanted) return sendList(sock, msg, sender, "");
        const commands = listCommands();
        const found = commands.find((c) => c.name === wanted);
        if (!found) {
            const near = commands.filter((c) => c.name.includes(wanted)).map((c) => "." + c.name);
            return B.send(sock, msg, sender,
                `❓ There is no command named *.${wanted}*.` +
                (near.length ? `\nDid you mean: ${near.slice(0, 10).join(", ")}` : "") +
                `\nFull list: *.commands*`);
        }
        const usage = (found.description.match(/Usage:\s*([^.]*)/i) || [])[1];
        const desc = found.description.replace(/\s*Usage:.*$/i, "").trim();
        return B.send(sock, msg, sender,
            `📖 *.${found.name}*\n` +
            `Category: ${found.category}\n` +
            (desc ? `${desc}\n` : "") +
            `Usage: ${usage ? usage.trim() : "." + found.name}\n\n` +
            `Full list: *.commands*`);
    }
);

// Shared with commands.js so both render the exact same list.
help._listCommands = listCommands;
help._sendList = sendList;
help._chunkText = chunkText;
help._buildListText = buildListText;
module.exports = help;

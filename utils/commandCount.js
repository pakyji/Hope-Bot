// commandCount.js — single source of truth for how many commands are
// actually loaded. Counts the top-level command files present in this
// deployment (deduplicated by declared command name), so the menu GIF,
// menu caption and .help total always agree with the live bot — a
// deployment missing some command files shows its real count, never a
// hardcoded number from the repo.
const fs = require("node:fs");
const path = require("node:path");

const COMMANDS_DIR = path.join(__dirname, "..", "commands");
let cache = { at: 0, list: null };

function scanCommands() {
    let files = [];
    try {
        files = fs.readdirSync(COMMANDS_DIR).filter((f) => f.endsWith(".js")).sort();
    } catch (_e) { /* folder unreadable -> empty list, caller reports it */ }
    const seen = new Set();
    const out = [];
    for (const file of files) {
        let name = file.replace(/\.js$/i, "").toLowerCase();
        let description = "";
        try {
            const src = fs.readFileSync(path.join(COMMANDS_DIR, file), "utf8");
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
        } catch (_e) { /* unreadable file still counts by filename */ }
        if (seen.has(name)) continue;
        seen.add(name);
        out.push({ name, description });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
}

function listCommands() {
    const now = Date.now();
    if (!cache.list || now - cache.at > 30000) {
        cache = { at: now, list: scanCommands() };
    }
    return cache.list;
}

function countCommands() {
    return listCommands().length;
}

module.exports = { scanCommands, listCommands, countCommands };

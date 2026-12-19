// json.js — validate + pretty-print / minify JSON.
// Usage: .json <json>            -> validate + formatted (2-space indent)
//        .json min <json>        -> validate + minified one-liner
//        .json check <json>      -> only valid/invalid + summary
//        (reply to a text message) .json  -> JSON from the quoted text
// Code fences (```json ... ```) in quoted text/args are stripped.
// Large formatted output (>3500 chars) is sent as a document (.json file).
const B = require("../utils/bigPack");

function quotedText(msg) {
    const quoted = B.quotedMessage(msg);
    if (!quoted || !quoted.message) return null;
    let content = quoted.message;
    for (let depth = 0; depth < 5 && content && typeof content === "object"; depth++) {
        const wrapKey = ["ephemeralMessage", "viewOnceMessage", "viewOnceMessageV2",
            "viewOnceMessageV2Extension", "documentWithCaptionMessage"]
            .find(k => content[k] && content[k].message);
        if (!wrapKey) break;
        content = content[wrapKey].message;
    }
    if (!content) return null;
    if (typeof content.conversation === "string") return content.conversation;
    if (content.extendedTextMessage && typeof content.extendedTextMessage.text === "string") {
        return content.extendedTextMessage.text;
    }
    const media = content.imageMessage || content.videoMessage || content.documentMessage;
    if (media && typeof media.caption === "string" && media.caption.trim()) return media.caption;
    return null;
}
function stripFences(s) {
    let t = String(s).trim();
    const fence = t.match(/^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i);
    if (fence) t = fence[1].trim();
    return t;
}
function summarize(value) {
    if (value === null) return "type: null";
    if (Array.isArray(value)) return `type: array, items: ${value.length}`;
    if (typeof value === "object") {
        const keys = Object.keys(value);
        return `type: object, keys: ${keys.length}${keys.length ? ` (${keys.slice(0, 10).join(", ")}${keys.length > 10 ? ", …" : ""})` : ""}`;
    }
    return `type: ${typeof value}, value: ${JSON.stringify(value)}`;
}
function depthOf(value, seen) {
    if (!value || typeof value !== "object") return 0;
    seen = seen || new Set();
    if (seen.has(value)) return 0;
    seen.add(value);
    const kids = Array.isArray(value) ? value : Object.values(value);
    return 1 + (kids.length ? Math.max(...kids.map(k => depthOf(k, seen))) : 0);
}
function errorHint(raw, err) {
    const hints = [];
    if (/'[^']*'\s*:/.test(raw) || /:\s*'/.test(raw)) {
        hints.push("Single quotes (') do not work in JSON — use double quotes (\").");
    }
    if (/,\s*[}\]]/.test(raw)) hints.push("There seems to be a trailing comma (,) after the last item — remove it.");
    if (/[{,]\s*[A-Za-z_$][\w$]*\s*:/.test(raw)) {
        hints.push("Keys look unquoted — in JSON every key needs double quotes, like \"name\".");
    }
    if (/\bundefined\b|\bNaN\b|\bInfinity\b/.test(raw)) {
        hints.push("undefined/NaN/Infinity are not valid in JSON.");
    }
    const posM = String(err && err.message).match(/position\s+(\d+)/i);
    let snippet = "";
    if (posM) {
        const pos = Number(posM[1]);
        const start = Math.max(0, pos - 30);
        const around = raw.slice(start, pos + 30).replace(/\n/g, " ");
        snippet = `\nThe problem is around here (position ${pos}):\n…${around}…\n${" ".repeat(Math.min(pos - start + 1, 40))}^`;
    }
    return { hints, snippet };
}

module.exports = B.safe("json",
    "JSON validate/format. Usage: .json <json>, .json min <json>, .json check <json>, or reply to text with .json",
    async (sock, msg, sender, args) => {
        let mode = "pretty";
        let rest = args || [];
        const first = String(rest[0] || "").toLowerCase();
        if (["min", "minify", "compact"].includes(first)) { mode = "min"; rest = rest.slice(1); }
        else if (["check", "validate", "valid"].includes(first)) { mode = "check"; rest = rest.slice(1); }
        else if (["pretty", "format"].includes(first)) { mode = "pretty"; rest = rest.slice(1); }

        let raw = rest.join(" ").trim();
        let source = "args";
        if (!raw) {
            const qt = quotedText(msg);
            if (qt && qt.trim()) { raw = qt.trim(); source = "quoted message"; }
        }
        if (!raw) {
            return B.send(sock, msg, sender,
                "🧾 *JSON Formatter / Validator*\n\n" +
                "• `.json {\"name\":\"Hope\",\"ok\":true}` — validate + formatted\n" +
                "• `.json min { ... }` — minified on one line\n" +
                "• `.json check { ... }` — only check whether it is valid\n" +
                "• Or *reply* to a text message and just type `.json`\n\n" +
                "_Note: JSON typed in the command can change slightly because of spaces (double spaces inside strings) — send large/exact JSON as a quoted message._");
        }
        raw = stripFences(raw);

        let value;
        try {
            value = JSON.parse(raw);
        } catch (e) {
            const { hints, snippet } = errorHint(raw, e);
            return B.send(sock, msg, sender,
                `❌ *Invalid JSON* (${source})\n\nError: ${e.message}${snippet}` +
                (hints.length ? `\n\n💡 ${hints.join("\n💡 ")}` : "") +
                `\n\nInput length: ${raw.length} characters`);
        }

        const summary = summarize(value);
        const depth = depthOf(value);
        if (mode === "check") {
            return B.send(sock, msg, sender,
                `✅ *Valid JSON* (${source})\n• ${summary}\n• Depth: ${depth}\n• Input: ${raw.length} characters`);
        }
        const out = mode === "min" ? JSON.stringify(value) : JSON.stringify(value, null, 2);
        const head = `✅ *Valid JSON* (${source}) — ${summary}, depth ${depth}\n` +
            `${mode === "min" ? "Minified" : "Formatted"}: ${out.length} characters\n\n`;

        if (out.length > 3500) {
            try {
                await sock.sendMessage(sender, {
                    document: Buffer.from(out, "utf8"),
                    mimetype: "application/json",
                    fileName: mode === "min" ? "minified.json" : "formatted.json",
                    caption: `${head.trim()}\nThe output was large, so it was sent as a .json file.`,
                }, { quoted: msg });
                return;
            } catch (_e) {
                // fall through to truncated text below
            }
        }
        const shown = out.length > 3500 ? `${out.slice(0, 3500)}\n… (truncated)` : out;
        return B.send(sock, msg, sender, `${head}\`\`\`\n${shown}\n\`\`\``);
    });

// natural.js — natural-language dispatcher for "gay ..." requests.
//
// When someone writes "gay" + a natural request (NO dot command), this
// routes it deterministically to the right tool or command BEFORE the AI
// chat loop runs — the AI's JSON tool-call path is unreliable, so intent
// keywords decide instead. Anything it cannot route returns null and the
// message falls through to the normal AI chat unchanged.
//
// English + Londonn Urdu keywords. Routing is deliberately simple: keyword
// at the start (or a "<place> ka mausam" / "<query> search karo" shape),
// with a small filler-word list stripped from the edges. No NLP, no
// guessing. Only runs for messages already addressed to the bot
// (maybeAutoReply gates that); this file never decides WHO to answer.

const { runTool, extractReelUrl } = require("./tools");
const imageCommand = require("./commands/image");
const genimageCommand = require("./commands/genimage");
const reelCommand = require("./commands/reel");
const contactCommand = require("./commands/contact");
const { getGroupSettings, setGroupSetting } = require("./utils/settings");

const DEFAULT_WEATHER_PLACE = process.env.WEATHER_PLACE || "London";

// Words that carry no meaning in a request — stripped from the edges of
// arguments ("gay weather kya hai" -> place "London", not "kya hai").
// NOTE: "to" and "in" are deliberately NOT here — "translate to Urdu"
// and "search in London" need them.
const EDGE_FILLER = new Set([
    "kya", "hai", "hain", "karo", "batao", "btao", "dikhao", "please",
    "yaar", "dost", "zara", "mujhe", "kaisa", "kaisi", "ka", "ki",
    "ke", "kar", "do", "de", "bhi", "ab", "aaj", "mein", "main",
    "mausam", "weather",
]);

// Extra leading-only words (a reminder's text can legitimately start with
// "to call mom", so these are only stripped at the front, never the end).
const REMIND_LEADING_EXTRA = new Set(["to", "me", "ko", "that"]);

function words(s) {
    return String(s || "").trim().split(/\s+/).filter(Boolean);
}

function stripLeading(s, extra) {
    const w = words(s);
    while (w.length && (EDGE_FILLER.has(w[0]) || (extra && extra.has(w[0])))) w.shift();
    return w.join(" ");
}

function stripTrailing(s) {
    const w = words(s);
    while (w.length && EDGE_FILLER.has(w[w.length - 1])) w.pop();
    return w.join(" ");
}

function stripEdgeFillers(s) {
    return stripTrailing(stripLeading(s));
}

// Remove the trigger from a message addressed to the bot: the word "gay",
// @-mentions (digits), and stray punctuation. The rest is the request.
function stripTrigger(text) {
    let s = String(text || "").trim();
    s = s.replace(/@\d+/g, " ");          // @ style mentions
    s = s.replace(/\b(?:hope|gay|g)\b/i, " ");       // first whole-word "gay"
    s = s.replace(/[\s,;:!?.-]+/g, " ").trim();
    return s;
}

// Same "to <lang> / in <lang> / <text> to <lang>" parsing as the
// .translate command — duplicated here so the dispatcher does not depend
// on the command module. Target is lowercased; the translate tool
// resolves language names case-insensitively.
function parseTranslateArgs(text) {
    let m = text.match(/^to\s+([A-Za-z]+)\s+(.+)$/i);
    if (m) return { target: m[1].toLowerCase(), text: m[2].trim() };
    m = text.match(/^in\s+([A-Za-z]+)\s+(.+)$/i);
    if (m) return { target: m[1].toLowerCase(), text: m[2].trim() };
    m = text.match(/^(.+?)\s+(?:to|in)\s+([A-Za-z]+)\s*$/i);
    if (m) return { target: m[2].toLowerCase(), text: m[1].trim() };
    return { target: "english", text: String(text || "").trim() };
}

// Pure routing: returns { kind, ... } or null (fall through to AI chat).
// Input is the raw message text; trigger stripping happens here.
function routeNatural(rawText) {
    // Reel links FIRST, from the raw text: stripTrigger() below replaces
    // "." and "?" with spaces, which destroys URLs — so the link must be
    // pulled out before any mangling. IDs are case-sensitive, so never
    // match against the lowercased copy either.
    const rawReelUrl = extractReelUrl(rawText);
    if (rawReelUrl) return { kind: "reel", url: rawReelUrl };

    const stripped = stripTrigger(rawText);
    if (!stripped) return null;

    const t = stripped.toLowerCase();

    // --- generate image: "cat ki image banao" | "image banao cat" |
    // "generate image of cat" — BEFORE plain image routes, so "banao" /
    // "generate" always means create, never stock photo. ---
    // (Non-capturing groups: only the subject is captured.)
    // "bnao" is the common Londonn Urdu spelling (not just "banao") —
    // "eagle ki image bnao" must generate, not fall through to chat.
    const GEN = "(?:banao|bnao|banaao|bnaao|banado|bnado|bana\\s*do|bna\\s*do|generate|generate\\s*karo)";
    const IMG = "(?:image|tasveer|tasweer|photo|pic|picture)";
    let m = t.match(new RegExp(`^${IMG}\\s+${GEN}\\b\\s*(.*)$`));
    if (m) {
        const q = stripEdgeFillers(m[1]);
        // "image banao" with no subject: still a generate request —
        // dispatch asks what to generate instead of stock-searching "banao".
        return { kind: "genimage", query: q };
    }
    m = t.match(new RegExp(`^(.+?)\\s+(?:ki|ka)?\\s*${IMG}\\s+${GEN}\\s*$`));
    if (m) {
        const q = stripEdgeFillers(m[1]);
        if (q) return { kind: "genimage", query: q };
    }
    m = t.match(new RegExp(`^${GEN}\\b\\s*(.+)$`));
    if (m) {
        const q = stripEdgeFillers(m[1]).replace(new RegExp(`^${IMG}\\s+(?:of\\s+)?`), "").trim();
        if (q) return { kind: "genimage", query: q };
    }

    // --- image: "image cat" | "cat ki tasveer" | "show me a picture of cat" ---
    m = t.match(/^(image|tasveer|tasweer|photo|pic|picture)\s+(.+)$/);
    if (m) {
        const q = stripEdgeFillers(m[2]);
        if (q) return { kind: "image", query: q };
    }
    m = t.match(/^(.+?)\s+(ki|ka)\s+(tasveer|tasweer|photo|image|picture)\s*(dikhao|bhejo|do|batao|show|bnao)?$/);
    if (m) {
        const q = stripEdgeFillers(m[1]);
        if (q) return { kind: "image", query: q };
    }
    m = t.match(/^(show|send|bhejo|dikhao)\s+(me\s+)?(a\s+)?(picture|photo|image|tasveer)\s+of\s+(.+)$/);
    if (m) {
        const q = stripEdgeFillers(m[5]);
        if (q) return { kind: "image", query: q };
    }

    // --- weather: "weather London" | "mausam batao" | "Dubai ka mausam" ---
    m = t.match(/^(weather|mausam)\b(.*)$/);
    if (m) {
        const place = stripEdgeFillers(m[2]) || DEFAULT_WEATHER_PLACE;
        return { kind: "weather", place };
    }
    m = t.match(/^(.+?)\s+(ka|ki)\s+mausam\b/);
    if (m) {
        const place = stripEdgeFillers(m[1]);
        if (place) return { kind: "weather", place };
    }
    m = t.match(/^(.+?)\s+ka\s+weather\b/);
    if (m) {
        const place = stripEdgeFillers(m[1]);
        if (place) return { kind: "weather", place };
    }

    // --- translate: "translate hello to urdu" | "tarjuma karo hello" ---
    m = t.match(/^(translate|tarjuma|tarjama)\b(.*)$/);
    if (m) {
        const rest = stripLeading(m[2]); // drops leading "karo" etc.
        if (rest) {
            const p = parseTranslateArgs(rest);
            if (p.text) return { kind: "translate", target: p.target, text: p.text };
        }
    }

    // --- search: "search GTA 6" | "dhoondo GTA 6" | "GTA 6 search karo" ---
    m = t.match(/^(search|dhoondo|dhoondho|google)\b(.*)$/);
    if (m) {
        const q = stripEdgeFillers(m[2]);
        if (q) return { kind: "web_search", query: q };
    }
    m = t.match(/^(.+?)\s+(search|dhoondo|dhoondho)\s+karo\s*$/);
    if (m) {
        const q = stripEdgeFillers(m[1]);
        if (q) return { kind: "web_search", query: q };
    }

    // --- news: "news" | "khabar" | "news cricket" | "news about X" ---
    m = t.match(/^(news|khabar|khabrain|khabrein|khabarain)\b(.*)$/);
    if (m) {
        // "news about SaudiDos" -> topic is "SaudiDos", not "about SaudiDos".
        const topic = stripEdgeFillers(m[2]).replace(/^(about|on|for|regarding)\s+/i, "").trim();
        return { kind: "news", topic };
    }

    // --- wikipedia: "wikipedia GTA" | "wiki Canada" ---
    m = t.match(/^(wiki|wikipedia)\b(.*)$/);
    if (m) {
        const topic = stripEdgeFillers(m[2]);
        if (topic) return { kind: "wikipedia", topic };
    }

    // --- remind: "remind me in 10 minutes call mom" |
    // "yaad dilao 10 minute mein call mom" | "10 minute mein yaad dilao call mom" ---
    m = t.match(/^(remind|remind me|yaad dilao|yaad dila do|yaad dilana|remind karo)\b(.*)$/);
    if (m) {
        const rest = m[2].trim();
        const parsed = parseReminder(rest);
        if (parsed) return parsed;
        if (rest) return { kind: "remind_no_when" };
    }
    m = t.match(/^(\d+)\s*(minutes|minute|mins|min|hours|hour|hrs|hr)\s*(mein|me|main|after|baad)\s+(yaad dilao|yaad dila do|remind(?: me)?)\s+(.+)$/);
    if (m) {
        const unit = /hour|hr/i.test(m[2]) ? "hours" : "minutes";
        const text = stripLeading(m[5], REMIND_LEADING_EXTRA);
        if (text) return { kind: "remind", when: `in ${m[1]} ${unit}`, text };
    }

    // --- time: "time kya hai" | "waqt" | "kitne baje" ---
    if (/^(time|waqt)\b/.test(t) ||
        /\b(kitne baje|kitna time|time kya hai|waqt kya hai|time ho raha|waqt ho raha)\b/.test(t)) {
        return { kind: "time" };
    }

    // --- tag all: "tag all" | "sab ko tag karo" ---
    m = t.match(/tag\s*(all|everyone|sab)\s*(.*)$/);
    if (m) {
        const note = stripEdgeFillers(m[2]);
        return { kind: "tag_all", message: note.length < 200 ? note : "" };
    }
    m = t.match(/sab\s*ko\s*tag\s*(.*)$/) || t.match(/sabko\s*tag\s*(.*)$/);
    if (m) {
        const note = stripEdgeFillers(m[1]);
        return { kind: "tag_all", message: note.length < 200 ? note : "" };
    }

    // --- contact card: "number save" | "contact bhejo" | "apna number do" ---
    if (/\b(number|contact)\b/.test(t) && /\b(save|bhejo|bhej|do|chahiye|card)\b/.test(t)) {
        return { kind: "contact" };
    }

    // --- group info: "group info" | "group ke baare mein batao" ---
    if (/group\s*(info|ke baare|kaisa|details|detail)/.test(t) || /^groupinfo\b/.test(t)) {
        return { kind: "group_info" };
    }


    // --- song: "gaana X" | "song X" | "X gaana bhejo" ---
    m = t.match(/^(gaana|gana|song|music)\b(.*)$/);
    if (m) {
        const q = stripEdgeFillers(m[2]);
        if (q) return { kind: "song", query: q };
        return { kind: "song_no_name" };
    }
    m = t.match(/^(.+?)\s+(gaana|gana|song)\s*(bhejo|bhej do|download karo|chahiye|sunao)?$/);
    if (m) {
        const q = stripEdgeFillers(m[1]);
        if (q) return { kind: "song", query: q };
    }

    // --- voice toggle: "voice on/off" | "voice note wala off karo" ---
    if (/\b(voice|awaz|awaaz)\b/.test(t) && /\b(off|band)\b/.test(t)) {
        return { kind: "voice_toggle", on: false };
    }
    if (/\b(voice|awaz|awaaz)\b/.test(t) && /\b(on|chalu|shuru)\b/.test(t)) {
        return { kind: "voice_toggle", on: true };
    }

    // --- song mp3 suffix: "dillagi mp3" ---
    m = t.match(/^(.+?)\s+mp3\s*$/);
    if (m) {
        const q = stripEdgeFillers(m[1]);
        if (q) return { kind: "song", query: q };
    }

    // --- anti view-once toggle: "antiviewonce off" | "view once band" ---
    if (/anti\s?view\s?once|view\s?once/.test(t) && /\b(off|band)\b/.test(t)) {
        return { kind: "antiviewonce_toggle", on: false };
    }
    if (/anti\s?view\s?once|view\s?once/.test(t) && /\b(on|chalu|shuru)\b/.test(t)) {
        return { kind: "antiviewonce_toggle", on: true };
    }

    // --- image OCR toggle: "ocr off" | "image text off" ---
    if (/\b(ocr|image|tasveer|photo)\b/.test(t) && /\b(off|band)\b/.test(t)) {
        return { kind: "ocr_toggle", on: false };
    }
    if (/\b(ocr|image|tasveer|photo)\b/.test(t) && /\b(on|chalu|shuru)\b/.test(t)) {
        return { kind: "ocr_toggle", on: true };
    }

    // --- voice text toggle: "text off" | "likha hua band karo" ---
    if (/\b(text|likha)\b/.test(t) && /\b(off|band)\b/.test(t)) {
        return { kind: "text_toggle", on: false };
    }
    if (/\b(text|likha)\b/.test(t) && /\b(on|chalu|shuru)\b/.test(t)) {
        return { kind: "text_toggle", on: true };
    }

    return null;
}

// Extract a reminder from free text. Understands "in 10 minutes" and
// "10 minute mein". Returns { kind: "remind", when, text } or null.
function parseReminder(rest) {
    let when = null;
    let text = String(rest || "").trim();
    let m = text.match(/in\s+(\d+)\s*(minutes|minute|mins|min|hours|hour|hrs|hr)/i);
    if (m) {
        when = `in ${m[1]} ${/hour|hr/i.test(m[2]) ? "hours" : "minutes"}`;
        text = text.replace(m[0], " ");
    } else {
        m = text.match(/(\d+)\s*(minutes|minute|mins|min|hours|hour|hrs|hr)\s*(mein|me|main|after|baad)/i);
        if (m) {
            when = `in ${m[1]} ${/hour|hr/i.test(m[2]) ? "hours" : "minutes"}`;
            text = text.replace(m[0], " ");
        }
    }
    if (!when) return null;
    text = stripLeading(text, REMIND_LEADING_EXTRA);
    text = stripTrailing(text);
    if (!text) return null;
    return { kind: "remind", when, text };
}

// A tool result that starts with "I couldn't ..." means the tool failed
// (bad input or network) — fall through to the AI chat instead of
// sending a dead-end error, so the bot can still answer naturally.
function toolFailed(out) {
    return /^I couldn't /i.test(String(out || "").trim());
}

function capTarget(name) {
    const n = String(name || "english");
    return n.charAt(0).toUpperCase() + n.slice(1);
}

// Run a routed request. Returns true when a reply was sent (handled),
// false to fall through to the AI chat. `replyQuoted` is injected from
// autoReply.js (same quoted-reply helper the AI path uses).
async function tryNaturalDispatch(sock, msg, sender, messageText, pushName, replyQuoted) {
    const route = routeNatural(messageText);
    if (!route) return false;
    const ctx = { groupJid: sender, senderName: pushName || "", sock, quotedJid: null };
    try {
        switch (route.kind) {
            case "reel": {
                await reelCommand.execute(sock, msg, sender, [route.url]);
                console.log(`[natural] reel: ${route.url}`);
                return true;
            }
            case "image": {
                await imageCommand.execute(sock, msg, sender, route.query.split(/\s+/));
                console.log(`[natural] image: ${route.query}`);
                return true;
            }
            case "genimage": {
                if (!route.query) {
                    await replyQuoted(sock, msg, sender,
                        "What should I make an image of? Example: gay make an image of an eagle");
                    console.log("[natural] genimage: no subject");
                    return true;
                }
                await genimageCommand.execute(sock, msg, sender, route.query.split(/\s+/));
                console.log(`[natural] genimage: ${route.query}`);
                return true;
            }
            case "remind_no_when": {
                await replyQuoted(sock, msg, sender,
                    "When should I remind you? Tell me a time — example: gay remind me in 10 minutes call mom");
                console.log("[natural] remind: no time given");
                return true;
            }
            case "weather": {
                const out = await runTool("weather", { place: route.place }, ctx);
                if (toolFailed(out)) return false;
                await replyQuoted(sock, msg, sender, `🌤️ ${out}`);
                console.log(`[natural] weather: ${route.place}`);
                return true;
            }
            case "web_search": {
                const out = await runTool("web_search", { query: route.query }, ctx);
                if (toolFailed(out)) return false;
                await replyQuoted(sock, msg, sender, `🔍 ${route.query}\n\n${out}`);
                console.log(`[natural] search: ${route.query}`);
                return true;
            }
            case "wikipedia": {
                const out = await runTool("wikipedia", { query: route.topic }, ctx);
                if (toolFailed(out)) return false;
                await replyQuoted(sock, msg, sender, `📖 ${out}`);
                console.log(`[natural] wikipedia: ${route.topic}`);
                return true;
            }
            case "news": {
                const out = await runTool("news", { query: route.topic || "" }, ctx);
                // NEVER fall through silently: a failed/empty news lookup
                // used to reach the AI chat, which invented excuses
                // ("coffee break", "server waking up"). Answer plainly.
                if (/^I couldn't find any headlines/i.test(out)) {
                    await replyQuoted(sock, msg, sender, route.topic
                        ? `📰 No news found for "${route.topic}".`
                        : "📰 No headlines found right now.");
                } else if (toolFailed(out)) {
                    await replyQuoted(sock, msg, sender, "📰 Could not fetch the news, try again in a bit.");
                } else {
                    await replyQuoted(sock, msg, sender, `📰 ${out}`);
                }
                console.log(`[natural] news: ${route.topic || "(top)"}`);
                return true;
            }
            case "translate": {
                const out = await runTool("translate", { text: route.text, target: route.target }, ctx);
                if (toolFailed(out)) return false;
                await replyQuoted(sock, msg, sender, `🌐 ${capTarget(route.target)}: ${out}`);
                console.log(`[natural] translate to ${route.target}: ${route.text.slice(0, 40)}`);
                return true;
            }
            case "remind": {
                const out = await runTool("set_reminder", { text: route.text, when: route.when }, ctx);
                await replyQuoted(sock, msg, sender, `⏰ ${out}`);
                console.log(`[natural] remind: ${route.when} — ${route.text}`);
                return true;
            }
            case "time": {
                const out = await runTool("get_time", {}, ctx);
                await replyQuoted(sock, msg, sender, `🕐 ${out}`);
                console.log("[natural] time");
                return true;
            }
            case "tag_all": {
                // tag_all already sent the tagged message to the group;
                // confirm briefly, same pattern agent.js uses.
                const out = await runTool("tag_all", { message: route.message || "" }, ctx);
                await replyQuoted(sock, msg, sender, out);
                console.log("[natural] tag_all");
                return true;
            }
            case "contact": {
                await contactCommand.execute(sock, msg, sender);
                console.log("[natural] contact");
                return true;
            }
            case "song_no_name": {
                await replyQuoted(sock, msg, sender,
                    "Which song do you want? Tell me the name — example: gay song Pasoori");
                return true;
            }
            case "song": {
                await replyQuoted(sock, msg, sender, `🎵 Searching for "${route.query}"...`);
                const out = await runTool("download_song", { query: route.query }, ctx);
                if (!/bhej diya|Song sent/i.test(out)) await replyQuoted(sock, msg, sender, out);
                console.log(`[natural] song: ${route.query}`);
                return true;
            }
            case "voice_toggle": {
                setGroupSetting(sender, "voiceReply", route.on);
                await replyQuoted(sock, msg, sender, route.on
                    ? "🎙️ Voice-note replies are ON. Say 'gay' in a voice note and I will reply by voice."
                    : "🔇 Voice-note replies are OFF. You will only get written text now.");
                console.log(`[natural] voice toggle ${route.on ? "on" : "off"} in ${sender}`);
                return true;
            }
            case "text_toggle": {
                setGroupSetting(sender, "voiceText", route.on);
                await replyQuoted(sock, msg, sender, route.on
                    ? "🎙️ Voice-note transcription is ON."
                    : "🔇 Voice-note transcription is OFF. No transcript will be sent.");
                console.log(`[natural] text toggle ${route.on ? "on" : "off"} in ${sender}`);
                return true;
            }
            case "ocr_toggle": {
                setGroupSetting(sender, "ocrText", route.on);
                await replyQuoted(sock, msg, sender, route.on
                    ? "🖼️ Image text is ON. I will send the text written on images."
                    : "🔇 Image text is OFF. No image text will be sent.");
                console.log(`[natural] ocr toggle ${route.on ? "on" : "off"} in ${sender}`);
                return true;
            }
            case "antiviewonce_toggle": {
                setGroupSetting(sender, "antiViewOnce", route.on);
                await replyQuoted(sock, msg, sender, route.on
                    ? "👁️ Anti view-once is ON. I will resend view-once photos/videos as normal media."
                    : "🔇 Anti view-once is OFF. I will not open view-once media.");
                console.log(`[natural] antiviewonce toggle ${route.on ? "on" : "off"} in ${sender}`);
                return true;
            }
            case "group_info": {
                const out = await runTool("get_group_info", {}, ctx);
                await replyQuoted(sock, msg, sender, out);
                console.log("[natural] group_info");
                return true;
            }
        }
    } catch (e) {
        console.error("[natural] dispatch failed:", e.message);
        return false; // fall through to AI chat — never break replies
    }
    return false;
}

// Clean the args of a "gay <command> ..." rewrite in index.js: strip
// question filler words ("gay weather kya hai" -> ".weather London",
// not ".weather kya hai"). Only applies to the four natural commands;
// every other command keeps its args verbatim. Weather with no place
// left defaults to London.
function cleanCommandArgs(command, argsText) {
    const cmd = String(command || "").toLowerCase();
    if (!["weather", "search", "translate", "image", "genimage"].includes(cmd)) {
        return String(argsText || "").trim();
    }
    let s = stripEdgeFillers(argsText);
    if (cmd === "weather" && !s) s = DEFAULT_WEATHER_PLACE;
    return s;
}

module.exports = {
    stripTrigger,
    routeNatural,
    parseTranslateArgs,
    parseReminder,
    tryNaturalDispatch,
    cleanCommandArgs,
};

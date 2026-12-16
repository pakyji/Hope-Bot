// autopoll.js — .autopoll on/off | .autopoll set <question> | <opt1> | <opt2> | .autopoll now | clear
// Stored in bucket('autopoll')[chat] = {chat, enabled, question, options, by, updatedAt}
// and mirrored into group settings (autoPoll / autoPollQuestion / autoPollOptions)
// so whichever integrator route reads it, the config is there.
const B = require("../utils/bigPack");

const MAX_QUESTION = 255; // WhatsApp poll name limit
const MAX_OPTION = 100;
const MIN_OPTIONS = 2;
const MAX_OPTIONS = 12; // WhatsApp poll option limit

function getCfg(sender) {
    const bucket = B.bucket("autopoll");
    if (!bucket[sender] || typeof bucket[sender] !== "object") {
        // Seed from group settings if a previous toggle-only write exists there.
        bucket[sender] = {
            chat: sender,
            enabled: !!B.setting(sender, "autoPoll", false),
            question: B.setting(sender, "autoPollQuestion", "") || "",
            options: B.setting(sender, "autoPollOptions", []) || [],
            by: null,
            updatedAt: null,
        };
    }
    return bucket[sender];
}

function saveCfg(sender, cfg) {
    B.bucket("autopoll")[sender] = cfg;
    B.saveState();
    B.setGroupSetting(sender, "autoPoll", !!cfg.enabled);
    B.setGroupSetting(sender, "autoPollQuestion", cfg.question || "");
    B.setGroupSetting(sender, "autoPollOptions", cfg.options || []);
}

function statusText(cfg) {
    const head = `📊 *Auto-poll:* ${cfg.enabled ? "ON ✅" : "OFF ❌"}`;
    if (!cfg.question || !(cfg.options || []).length) {
        return head + "\nNo poll is set yet.\nSet one: .autopoll set Question? | Option 1 | Option 2";
    }
    const opts = cfg.options.map((o, i) => `${i + 1}. ${o}`).join("\n");
    return `${head}\n\n❓ ${cfg.question}\n${opts}\n\nTo send it now: .autopoll now`;
}

const USAGE = "📊 *Auto-poll*\n" +
    "• .autopoll on/off — auto-poll toggle\n" +
    "• .autopoll set Question? | Option 1 | Option 2 — set the poll (2-12 options)\n" +
    "• .autopoll — view status + the set poll\n" +
    "• .autopoll now — send the set poll now\n" +
    "• .autopoll clear — remove the poll";

module.exports = B.safe("autopoll", "Auto-poll toggle + set. Usage: .autopoll on/off | set <question> | <opt1> | <opt2> | now", async (sock, msg, sender, args) => {
    const cfg = getCfg(sender);
    const sub = String(args[0] || "").toLowerCase();

    if (!args.length || sub === "status") return B.send(sock, msg, sender, statusText(cfg) + "\n\n" + USAGE);
    if (sub === "help") return B.send(sock, msg, sender, USAGE);

    // Everything below changes state (or posts): group admins only, DM allowed.
    if (String(sender).endsWith("@g.us") && !(await B.requireAdmin(sock, msg, sender))) return;

    if (sub === "on" || sub === "off") {
        cfg.enabled = sub === "on";
        cfg.by = B.userKey(msg, sender);
        cfg.updatedAt = Date.now();
        saveCfg(sender, cfg);
        let extra = "";
        if (cfg.enabled && !cfg.question) extra = "\n⚠️ No poll is set yet — set one with .autopoll set Question? | Option 1 | Option 2.";
        return B.send(sock, msg, sender, `📊 Auto-poll turned ${cfg.enabled ? "ON ✅" : "OFF ❌"}.${extra}`);
    }

    if (sub === "clear" || sub === "delete" || sub === "remove") {
        cfg.question = "";
        cfg.options = [];
        cfg.enabled = false;
        cfg.by = B.userKey(msg, sender);
        cfg.updatedAt = Date.now();
        saveCfg(sender, cfg);
        return B.send(sock, msg, sender, "🗑️ Auto-poll cleared (and turned OFF).");
    }

    if (sub === "now" || sub === "send") {
        if (!cfg.question || (cfg.options || []).length < MIN_OPTIONS) {
            return B.send(sock, msg, sender, "❌ Set a poll first: .autopoll set Question? | Option 1 | Option 2");
        }
        await sock.sendMessage(sender, {
            poll: { name: cfg.question, values: cfg.options, selectableCount: 1 },
        });
        return;
    }

    // "set <question> | <options...>" — also accept the bare form without "set".
    const raw = (sub === "set" ? args.slice(1) : args).join(" ").trim();
    if (!raw.includes("|")) return B.send(sock, msg, sender, "❌ Use this format:\n.autopoll set Question? | Option 1 | Option 2\n\n" + USAGE);
    const parts = raw.split("|").map((p) => p.trim()).filter(Boolean);
    const question = parts[0] || "";
    const options = [...new Set(parts.slice(1))];
    if (!question) return B.send(sock, msg, sender, "❌ The question is empty.");
    if (question.length > MAX_QUESTION) return B.send(sock, msg, sender, `❌ The question is too long (${question.length}/${MAX_QUESTION} characters).`);
    if (options.length < MIN_OPTIONS) return B.send(sock, msg, sender, `❌ At least ${MIN_OPTIONS} different options are required. Example: .autopoll set Tea or coffee? | Tea | Coffee`);
    if (options.length > MAX_OPTIONS) return B.send(sock, msg, sender, `❌ A maximum of ${MAX_OPTIONS} options is allowed (you gave ${options.length}).`);
    const longOpt = options.find((o) => o.length > MAX_OPTION);
    if (longOpt) return B.send(sock, msg, sender, `❌ One option is too long (${longOpt.length}/${MAX_OPTION} characters): ${longOpt.slice(0, 60)}…`);

    cfg.question = question;
    cfg.options = options;
    cfg.by = B.userKey(msg, sender);
    cfg.updatedAt = Date.now();
    saveCfg(sender, cfg);
    const stored = getCfg(sender);
    if (stored.question !== question || stored.options.length !== options.length) {
        return B.send(sock, msg, sender, "❌ The poll could not be saved, please try again.");
    }
    const opts = options.map((o, i) => `${i + 1}. ${o}`).join("\n");
    return B.send(sock, msg, sender,
        `✅ Auto-poll set (${cfg.enabled ? "ON ✅" : "currently OFF ❌ — turn it on with .autopoll on"}):\n\n❓ ${question}\n${opts}\n\nTo send it now: .autopoll now`);
});

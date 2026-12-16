// telegramCommand.js — shared WhatsApp command for one Telegram
// bridge account. .t (account 1, commands/telegram.js), .t2
// (account 2, commands/telegram2.js) and .t3 (account 3,
// commands/telegram3.js) are thin wrappers around this;
// .telegram / .telegram2 stay as hidden loader aliases.
//
// Primary mode is a BotFather badge bot (token env per account).
// Group relay needs privacy mode disabled in BotFather
// (/setprivacy -> Disable), otherwise the bot only sees commands
// in groups and normal group messages will not relay.
// Own-account userbot login ("<cmd> login +<number>" / code /
// password / logout, owner-only, private-chat only) stays as
// fallback when no bot token is set; secrets are never echoed.
const B = require("./bigPack");

async function tryDelete(sock, msg, sender) {
    try { await sock.sendMessage(sender, { delete: msg.key }); } catch (e) {}
}

function makeTelegramCommand(name, bridge, label, tokenEnv) {
    const cmd = "." + name;
    const description = label + " bridge (Professor only): " + cmd + " <message> | " + cmd + " chats | " + cmd + " set <number/id> | " + cmd + " login +<number> (private)";
    return B.safe(name, description, async (sock, msg, sender, args) => {
        if (!(await B.requireOwner(sock, msg, sender))) return;
        const sub = String((args && args[0]) || "").toLowerCase();
        const isGroup = String(sender).endsWith("@g.us");
        const st = bridge.status();

        // Login steps carry secrets — private chat only, and the
        // message is deleted right away. Never echoed, never logged.
        if (sub === "login" || sub === "code" || sub === "password" || sub === "logout") {
            await tryDelete(sock, msg, sender);
            if (st.mode === "bot") return B.send(sock, msg, sender, "✈️ " + label + " is in BotFather badge-bot mode — no login needed, the " + tokenEnv + " env connects it.\nUse " + cmd + " chats, " + cmd + " set <number>, then " + cmd + " <message>.");
            if (isGroup) return B.send(sock, msg, sender, "⛔ " + label + " login works in private chat only, never in a group. Message me privately: " + cmd + " login +<number>");
            try {
                if (sub === "login") {
                    const out = await bridge.startLogin((args || []).slice(1).join(" "));
                    return B.send(sock, msg, sender, "✈️ Login code sent to " + out.phoneMasked + (out.viaApp ? " (check your Telegram app)" : "") + ".\nNow send: " + cmd + " code <code>");
                }
                if (sub === "code") {
                    const out = await bridge.submitCode((args || []).slice(1).join(" "));
                    if (out.needPassword) return B.send(sock, msg, sender, "🔐 Two-step verification is on. Now send: " + cmd + " password <your 2FA password>");
                    return B.send(sock, msg, sender, "✈️ " + label + " account connected" + (out.me && out.me.username ? " as @" + out.me.username : "") + " ✅\nChoose a chat: " + cmd + " chats, then " + cmd + " set <number>");
                }
                if (sub === "password") {
                    const out = await bridge.submitPassword((args || []).slice(1).join(" "));
                    return B.send(sock, msg, sender, "✈️ " + label + " account connected" + (out.me && out.me.username ? " as @" + out.me.username : "") + " ✅\nChoose a chat: " + cmd + " chats, then " + cmd + " set <number>");
                }
                await bridge.logoutUserbot();
                return B.send(sock, msg, sender, "✈️ " + label + " account logged out and the local session was removed.");
            } catch (e) {
                return B.send(sock, msg, sender, "❌ " + e.message);
            }
        }

        if (!st.configured) {
            if (st.apiCreds === "partial") return B.send(sock, msg, sender, "✈️ " + label + " API credentials are incomplete: set BOTH " + st.apiIdEnv + " and " + st.apiHashEnv + " env on the deployment (only one is set now), then restart.");
            return B.send(sock, msg, sender, "✈️ " + label + " bridge is built but not configured on the deployment yet.\nBadge bot: create a bot with @BotFather, set " + tokenEnv + " env, add the bot to a Telegram group and disable privacy mode in BotFather (/setprivacy).\nOr own account: set " + st.apiIdEnv + " + " + st.apiHashEnv + " env, then " + cmd + " login +<number> in private chat.");
        }

        if (sub === "status" || !sub) {
            const lines = ["✈️ " + label + " bridge"];
            if (st.mode === "userbot") {
                lines.push("Mode: own account (userbot)");
                lines.push(st.loggedIn
                    ? "Account: connected" + (st.username ? " as @" + st.username : "") + " ✅"
                    : "Account: not logged in yet — " + cmd + " login +<number> in private chat");
                if (st.loginStage) lines.push("Login in progress: waiting for " + (st.loginStage === "code" ? cmd + " code <code>" : cmd + " password <2FA>"));
            } else {
                lines.push("Mode: BotFather bot");
                lines.push("Bot: " + (st.loggedIn ? "connected" + (st.username ? " as @" + st.username : "") + " ✅" : "starting…"));
            }
            lines.push(st.chat ? "Chat: " + st.chat.title + " ✅" : "Chat: none chosen yet — " + cmd + " chats, then " + cmd + " set <number>");
            lines.push("Use: " + cmd + " <message>");
            lines.push("List chats: " + cmd + " chats");
            lines.push("Choose chat: " + cmd + " set <number>");
            return B.send(sock, msg, sender, lines.join("\n"));
        }

        if (sub === "chats" || sub === "list") {
            const chats = await bridge.listChats();
            if (!chats.length) return B.send(sock, msg, sender, st.mode === "userbot"
                ? "✈️ No " + label + " chats found yet. Log in first (" + cmd + " login +<number> in private chat), then try " + cmd + " chats again."
                : "✈️ No " + label + " chats seen yet. Add the bot to a Telegram group, disable privacy mode in BotFather (/setprivacy -> Disable), and send a message there first.");
            const current = await bridge.discoverChat().catch(() => null);
            const lines = chats.map((c, i) =>
                (i + 1) + ". " + c.title + (c.type ? " (" + c.type + ")" : "") + (current && String(current.id) === String(c.id) ? " ✅ current" : ""));
            return B.send(sock, msg, sender, "✈️ " + label + " chats:\n" + lines.join("\n") + "\n\nChoose one: " + cmd + " set <number>");
        }

        if (sub === "set") {
            const selector = (args || []).slice(1).join(" ").trim();
            if (!selector) return B.send(sock, msg, sender, "Usage: " + cmd + " set <number or chat id>\nSee the list: " + cmd + " chats");
            try {
                const ch = await bridge.setChat(selector);
                return B.send(sock, msg, sender, "✈️ " + label + " chat set to " + ch.title + " ✅\nNow " + cmd + " <message> will post there.");
            } catch (e) {
                return B.send(sock, msg, sender, "❌ " + e.message);
            }
        }

        // Send: "<cmd> <message>" or explicit "<cmd> send <message>".
        const text = (sub === "send" ? (args || []).slice(1) : (args || [])).join(" ").trim();
        if (!text) return B.send(sock, msg, sender, "Usage: " + cmd + " <message>");
        try {
            const out = await bridge.sendToTelegram(text);
            return B.send(sock, msg, sender, "✈️ Sent to " + out.chat.title + " ✅");
        } catch (e) {
            return B.send(sock, msg, sender, "❌ " + e.message);
        }
    });
}

module.exports = { makeTelegramCommand };

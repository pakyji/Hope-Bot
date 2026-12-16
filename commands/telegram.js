const B = require("../utils/bigPack");
const bridge = require("../utils/telegramBridge");

// .telegram — Professor only.
// Own-account userbot mode (TELEGRAM_API_ID + TELEGRAM_API_HASH env):
//   .telegram login +<number>   (private chat only, sends login code)
//   .telegram code <code>       (private chat only)
//   .telegram password <2FA>    (private chat only, only if asked)
//   .telegram logout            (private chat only)
// BotFather mode (TELEGRAM_BOT_TOKEN env) keeps working as before.
// Both modes: .telegram <message> | chats | set <number/id> | status
async function tryDelete(sock, msg, sender) {
    try { await sock.sendMessage(sender, { delete: msg.key }); } catch (e) {}
}

module.exports = B.safe("telegram", "Telegram bridge (Professor only): .telegram <message> | .telegram chats | .telegram set <number/id> | .telegram login +<number> (private)", async (sock, msg, sender, args) => {
    if (!(await B.requireOwner(sock, msg, sender))) return;
    const sub = String((args && args[0]) || "").toLowerCase();
    const isGroup = String(sender).endsWith("@g.us");
    const st = bridge.status();

    // Login steps carry secrets — private chat only, and the message is
    // deleted right away. Never echoed, never logged.
    if (sub === "login" || sub === "code" || sub === "password" || sub === "logout") {
        await tryDelete(sock, msg, sender);
        if (isGroup) return B.send(sock, msg, sender, "⛔ Telegram login works in private chat only, never in a group. Message me privately: .telegram login +<number>");
        try {
            if (sub === "login") {
                const out = await bridge.startLogin((args || []).slice(1).join(" "));
                return B.send(sock, msg, sender, "✈️ Login code sent to " + out.phoneMasked + (out.viaApp ? " (check your Telegram app)" : "") + ".\nNow send: .telegram code <code>");
            }
            if (sub === "code") {
                const out = await bridge.submitCode((args || []).slice(1).join(" "));
                if (out.needPassword) return B.send(sock, msg, sender, "🔐 Two-step verification is on. Now send: .telegram password <your 2FA password>");
                return B.send(sock, msg, sender, "✈️ Telegram account connected" + (out.me && out.me.username ? " as @" + out.me.username : "") + " ✅\nChoose a chat: .telegram chats, then .telegram set <number>");
            }
            if (sub === "password") {
                const out = await bridge.submitPassword((args || []).slice(1).join(" "));
                return B.send(sock, msg, sender, "✈️ Telegram account connected" + (out.me && out.me.username ? " as @" + out.me.username : "") + " ✅\nChoose a chat: .telegram chats, then .telegram set <number>");
            }
            await bridge.logoutUserbot();
            return B.send(sock, msg, sender, "✈️ Telegram account logged out and the local session was removed.");
        } catch (e) {
            return B.send(sock, msg, sender, "❌ " + e.message);
        }
    }

    if (!st.configured) {
        return B.send(sock, msg, sender, "✈️ Telegram bridge is built but not configured on the deployment yet.\nOwn account: set TELEGRAM_API_ID + TELEGRAM_API_HASH env (from my.telegram.org), then .telegram login +<number> in private chat.\nOr BotFather bot: set TELEGRAM_BOT_TOKEN env.");
    }

    if (sub === "status" || !sub) {
        const lines = ["✈️ Telegram bridge"];
        if (st.mode === "userbot") {
            lines.push("Mode: own account (userbot)");
            lines.push(st.loggedIn
                ? "Account: connected" + (st.username ? " as @" + st.username : "") + " ✅"
                : "Account: not logged in yet — .telegram login +<number> in private chat");
            if (st.loginStage) lines.push("Login in progress: waiting for " + (st.loginStage === "code" ? ".telegram code <code>" : ".telegram password <2FA>"));
        } else {
            lines.push("Mode: BotFather bot");
            lines.push("Bot: " + (st.loggedIn ? "connected" + (st.username ? " as @" + st.username : "") + " ✅" : "starting…"));
        }
        lines.push(st.chat ? "Chat: " + st.chat.title + " ✅" : "Chat: none chosen yet — .telegram chats, then .telegram set <number>");
        lines.push("Use: .telegram <message>");
        lines.push("List chats: .telegram chats");
        lines.push("Choose chat: .telegram set <number>");
        return B.send(sock, msg, sender, lines.join("\n"));
    }

    if (sub === "chats" || sub === "list") {
        const chats = await bridge.listChats();
        if (!chats.length) return B.send(sock, msg, sender, st.mode === "userbot"
            ? "✈️ No Telegram chats found yet. Log in first (.telegram login +<number> in private chat), then try .telegram chats again."
            : "✈️ No Telegram chats seen yet. Add the bot to a Telegram group and send a message there first.");
        const current = await bridge.discoverChat().catch(() => null);
        const lines = chats.map((c, i) =>
            (i + 1) + ". " + c.title + (c.type ? " (" + c.type + ")" : "") + (current && String(current.id) === String(c.id) ? " ✅ current" : ""));
        return B.send(sock, msg, sender, "✈️ Telegram chats:\n" + lines.join("\n") + "\n\nChoose one: .telegram set <number>");
    }

    if (sub === "set") {
        const selector = (args || []).slice(1).join(" ").trim();
        if (!selector) return B.send(sock, msg, sender, "Usage: .telegram set <number or chat id>\nSee the list: .telegram chats");
        try {
            const ch = await bridge.setChat(selector);
            return B.send(sock, msg, sender, "✈️ Telegram chat set to " + ch.title + " ✅\nNow .telegram <message> will post there.");
        } catch (e) {
            return B.send(sock, msg, sender, "❌ " + e.message);
        }
    }

    const text = (args || []).join(" ").trim();
    try {
        const out = await bridge.sendToTelegram(text);
        return B.send(sock, msg, sender, "✈️ Sent to " + out.chat.title + " ✅");
    } catch (e) {
        return B.send(sock, msg, sender, "❌ " + e.message);
    }
});

const B = require("../utils/bigPack");
const bridge = require("../utils/telegramBridge");
module.exports = B.safe("telegram", "Telegram bridge (Professor only): .telegram <message> | .telegram chats | .telegram set <number/id>", async (sock, msg, sender, args) => {
    if (!(await B.requireOwner(sock, msg, sender))) return;
    const sub = String((args && args[0]) || "").toLowerCase();
    if (!bridge.configured()) return B.send(sock, msg, sender, "✈️ Telegram bridge is built but the token is not set on the deployment yet (TELEGRAM_BOT_TOKEN env). Create a bot with @BotFather on Telegram, set the token, then .telegram <message> will post to Telegram.");

    if (sub === "chats" || sub === "list") {
        const chats = bridge.listChats();
        if (!chats.length) return B.send(sock, msg, sender, "✈️ No Telegram chats seen yet. Add the bot to a Telegram group and send a message there first.");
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
    if (!text) {
        const ch = await bridge.discoverChat().catch(() => null);
        return B.send(sock, msg, sender, ch
            ? "✈️ Telegram connected. Chat: " + ch.title
                + "\nUse: .telegram <message>"
                + "\nList chats: .telegram chats"
                + "\nChoose chat: .telegram set <number>"
            : "✈️ Telegram token is set but no chat chosen yet. Add the bot to a Telegram group, send a message there, then use .telegram chats.");
    }
    try {
        const out = await bridge.sendToTelegram(text);
        return B.send(sock, msg, sender, "✈️ Sent to " + out.chat.title + " ✅");
    } catch (e) {
        return B.send(sock, msg, sender, "❌ " + e.message);
    }
});

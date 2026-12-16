const B = require("../utils/bigPack");
const bridge = require("../utils/discordBridge");
module.exports = B.safe("discord", "Discord bridge (Professor only): .discord <message> | .discord channels | .discord set <number/name>", async (sock, msg, sender, args) => {
    if (!(await B.requireOwner(sock, msg, sender))) return;
    const sub = String((args && args[0]) || "").toLowerCase();
    if (!bridge.configured()) return B.send(sock, msg, sender, "🎮 Discord bridge is built but the token is not set on the deployment yet (DISCORD_TOKEN env). Once it is set, .discord <message> will post to Discord.");

    if (sub === "channels" || sub === "list") {
        const chans = await bridge.listChannels();
        if (!chans.length) return B.send(sock, msg, sender, "🎮 No text channels found. Invite the bot to the server first.");
        const current = await bridge.discoverChannel().catch(() => null);
        const lines = chans.map((c, i) =>
            (i + 1) + ". #" + c.name + (c.guild ? " (" + c.guild + ")" : "") + (current && String(current.id) === String(c.id) ? " ✅ current" : ""));
        return B.send(sock, msg, sender, "🎮 Discord channels:\n" + lines.join("\n") + "\n\nChoose one: .discord set <number>");
    }

    if (sub === "set") {
        if (!(await B.requireOwner(sock, msg, sender))) return;
        const selector = (args || []).slice(1).join(" ").trim();
        if (!selector) return B.send(sock, msg, sender, "Usage: .discord set <number or channel name>\nSee the list: .discord channels");
        try {
            const ch = await bridge.setChannel(selector);
            return B.send(sock, msg, sender, "🎮 Discord channel set to #" + ch.name + (ch.guild ? " (" + ch.guild + ")" : "") + " ✅\nNow .discord <message> will post there.");
        } catch (e) {
            return B.send(sock, msg, sender, "❌ " + e.message);
        }
    }

    const text = (args || []).join(" ").trim();
    if (!text) {
        const ch = await bridge.discoverChannel().catch((e) => null);
        return B.send(sock, msg, sender, ch
            ? "🎮 Discord connected. Channel: #" + ch.name + (ch.guild ? " (" + ch.guild + ")" : "")
                + "\nUse: .discord <message>"
                + "\nList channels: .discord channels"
                + "\nChoose channel: .discord set <number>"
            : "🎮 Discord token is set but no channel found. Invite the bot to the server, or set DISCORD_CHANNEL_ID.");
    }
    const out = await bridge.sendToDiscord(text);
    return B.send(sock, msg, sender, "🎮 Sent to #" + out.channel.name + (out.channel.guild ? " in " + out.channel.guild : "") + " ✅");
});

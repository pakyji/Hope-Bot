// .d — Discord bridge (Professor only). Old .dis / .discord names
// stay as hidden aliases in the loader.
const B = require("../utils/bigPack");
const bridge = require("../utils/discordBridge");
module.exports = B.safe("d", "Discord bridge (Professor only): .d <message> | .d channels | .d set <number/name>", async (sock, msg, sender, args) => {
    if (!(await B.requireOwner(sock, msg, sender))) return;
    const sub = String((args && args[0]) || "").toLowerCase();
    if (!bridge.configured()) return B.send(sock, msg, sender, "🎮 Discord bridge is built but the token is not set on the deployment yet (DISCORD_TOKEN env). Once it is set, .d <message> will post to Discord.");

    if (sub === "channels" || sub === "list") {
        const chans = await bridge.listChannels();
        if (!chans.length) return B.send(sock, msg, sender, "🎮 No text channels found. Invite the bot to the server first.");
        const current = await bridge.discoverChannel().catch(() => null);
        const lines = chans.map((c, i) =>
            (i + 1) + ". #" + c.name + (c.guild ? " (" + c.guild + ")" : "") + (current && String(current.id) === String(c.id) ? " ✅ current" : ""));
        return B.send(sock, msg, sender, "🎮 Discord channels:\n" + lines.join("\n") + "\n\nChoose one: .d set <number>");
    }

    if (sub === "set") {
        if (!(await B.requireOwner(sock, msg, sender))) return;
        const selector = (args || []).slice(1).join(" ").trim();
        if (!selector) return B.send(sock, msg, sender, "Usage: .d set <number or channel name>\nSee the list: .d channels");
        try {
            const ch = await bridge.setChannel(selector);
            return B.send(sock, msg, sender, "🎮 Discord channel set to #" + ch.name + (ch.guild ? " (" + ch.guild + ")" : "") + " ✅\nNow .d <message> will post there.");
        } catch (e) {
            return B.send(sock, msg, sender, "❌ " + e.message);
        }
    }

    const text = (args || []).join(" ").trim();
    if (!text) {
        const ch = await bridge.discoverChannel().catch((e) => null);
        return B.send(sock, msg, sender, ch
            ? "🎮 Discord connected. Channel: #" + ch.name + (ch.guild ? " (" + ch.guild + ")" : "")
                + "\nUse: .d <message>"
                + "\nList channels: .d channels"
                + "\nChoose channel: .d set <number>"
            : "🎮 Discord token is set but no channel found. Invite the bot to the server, or set DISCORD_CHANNEL_ID.");
    }
    const out = await bridge.sendToDiscord(text);
    return B.send(sock, msg, sender, "🎮 Sent to #" + out.channel.name + (out.channel.guild ? " in " + out.channel.guild : "") + " ✅");
});

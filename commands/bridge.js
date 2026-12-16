// .bridge — Professor only: real status of every bridge in one message.
const B = require("../utils/bigPack");
const telegram = require("../utils/telegramBridge");
const discord = require("../utils/discordBridge");
const ps = require("../utils/psBridge");
const { buildBridgeStatus } = require("../utils/bridgeStatus");
let VERSION = "?";
try { VERSION = require("../utils/version.json").version || "?"; } catch (e) {}

module.exports = B.safe("bridge", "Bridge status (Professor only): Telegram .t/.t2, Discord .d, PS .ps + relay. Usage: .bridge", async (sock, msg, sender) => {
    if (!(await B.requireOwner(sock, msg, sender))) return;
    let psState = { configured: ps.psConfigured(), relay: null };
    if (psState.configured) {
        try { psState.relay = (await ps.psRelay("status")).relay; }
        catch (e) { psState.relay = null; } // honest unknown, never guessed
    }
    const text = buildBridgeStatus({
        version: VERSION,
        uptimeSec: process.uptime(),
        telegram1: telegram.account1.status(),
        telegram2: telegram.account2.status(),
        discord: discord.status(),
        ps: psState,
    });
    await B.send(sock, msg, sender, text);
});

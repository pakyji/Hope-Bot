// .setprefix <symbol> — owner only: store a custom command prefix.
// Honest scope: the dispatcher (index.js) currently triggers on "." , ","
// and the configured config prefix only. The custom prefix is stored in
// bigState (botSettings.prefix) so it survives restarts/backups, but it
// starts working only once the dispatcher/config is wired to read it.
const B = require("../utils/bigPack");

// 1-3 symbol characters, no letters/digits/space.
const PREFIX_RE = /^[^\w\s]{1,3}$/u;

module.exports = B.safe(
    "setprefix",
    "Owner only: store custom prefix. Usage: .setprefix ! (dispatcher: . and , always work)",
    async (sock, msg, sender, args) => {
        if (!(await B.requireOwner(sock, msg, sender))) return;
        const store = B.bucket("botSettings");
        const wanted = (args[0] || "").trim();

        if (!wanted) {
            return B.send(sock, msg, sender,
                `🔣 Prefix status:\n` +
                `• Currently active: *.* and *,* (always) + the config prefix\n` +
                `• Stored custom prefix: ${store.prefix ? `*${store.prefix}*` : "(none)"}\n\n` +
                `Usage: .setprefix !  (1-3 symbols, no letters/numbers)`);
        }
        if (wanted === "." || wanted === ",") {
            return B.send(sock, msg, sender,
                `ℹ️ *${wanted}* is already active — "." and "," are always active.`);
        }
        if (!PREFIX_RE.test(wanted)) {
            return B.send(sock, msg, sender,
                "❌ A prefix can only be 1-3 symbols (for example ! # $ ~), no letters, numbers or spaces.");
        }

        store.prefix = wanted;
        B.saveState();
        return B.send(sock, msg, sender,
            `✅ Custom prefix *${wanted}* stored.\n` +
            `ℹ️ To be clear: the dispatcher currently only triggers on *.*, *,* and the config prefix, ` +
            `so *${wanted}* will start working once the dispatcher/config is wired to read this stored prefix. ` +
            `Until then, use . and ,.`);
    }
);

// autopromote.js — .autopromote on/off (admin): auto-promote new members.
const B = require("../utils/bigPack");

module.exports = B.safe("autopromote", "Auto-promote new members on/off (admin). Usage: .autopromote on/off", async (sock, msg, sender, args) => {
    await B.toggleCmd(sock, msg, sender, args, "autoPromote", "⬆️ Auto-promote", true);
});

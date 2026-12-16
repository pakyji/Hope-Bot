// .telegram2 — Professor only, second Telegram badge bot.
// Primary: BotFather bot, TELEGRAM_BOT_TOKEN_2 env. Add the bot to
// a Telegram group and disable privacy mode in BotFather
// (/setprivacy -> Disable) or group messages will not relay.
//   .telegram2 <message> | chats | set <number/id> | status
// Chosen chat is separate from .telegram (utils/telegramChat2.json).
// Fallback own-account userbot (no bot token, same TELEGRAM_API_ID
// + TELEGRAM_API_HASH app credentials as account 1, own session
// utils/telegramSession2.txt): .telegram2 login +<number> / code /
// password / logout, private chat only.
const bridge = require("../utils/telegramBridge");
const { makeTelegramCommand } = require("../utils/telegramCommand");

module.exports = makeTelegramCommand("telegram2", bridge.account2, "Telegram2", "TELEGRAM_BOT_TOKEN_2");

// .telegram — Professor only, first Telegram badge bot.
// Primary: BotFather bot, TELEGRAM_BOT_TOKEN env. Add the bot to a
// Telegram group and disable privacy mode in BotFather
// (/setprivacy -> Disable) or group messages will not relay.
//   .telegram <message> | chats | set <number/id> | status
// Fallback own-account userbot (no bot token, TELEGRAM_API_ID +
// TELEGRAM_API_HASH env): .telegram login +<number> / code /
// password / logout, private chat only.
// Second badge bot: .telegram2 (TELEGRAM_BOT_TOKEN_2 env).
const bridge = require("../utils/telegramBridge");
const { makeTelegramCommand } = require("../utils/telegramCommand");

module.exports = makeTelegramCommand("telegram", bridge.account1, "Telegram", "TELEGRAM_BOT_TOKEN");

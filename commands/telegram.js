// .t — Professor only, first Telegram badge bot.
// Primary: BotFather bot, TELEGRAM_BOT_TOKEN env. Add the bot to a
// Telegram group and disable privacy mode in BotFather
// (/setprivacy -> Disable) or group messages will not relay.
//   .t <message> | chats | set <number/id> | status
// Fallback own-account userbot (no bot token, TELEGRAM_API_ID +
// TELEGRAM_API_HASH env): .t login +<number> / code / password /
// logout, private chat only.
// Second badge bot: .t2 (TELEGRAM_BOT_TOKEN_2 env).
// Old .telegram name stays as a hidden alias in the loader.
const bridge = require("../utils/telegramBridge");
const { makeTelegramCommand } = require("../utils/telegramCommand");

const command = makeTelegramCommand("t", bridge.account1, "Telegram", "TELEGRAM_BOT_TOKEN");
module.exports = { name: "t", description: command.description, execute: command.execute };

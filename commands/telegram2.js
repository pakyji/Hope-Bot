// .t2 — Professor only, second Telegram badge bot.
// Primary: BotFather bot, TELEGRAM_BOT_TOKEN_2 env. Add the bot to
// a Telegram group and disable privacy mode in BotFather
// (/setprivacy -> Disable) or group messages will not relay.
//   .t2 <message> | chats | set <number/id> | status
// Chosen chat is separate from .t (utils/telegramChat2.json).
// Fallback own-account userbot (no bot token, own
// TELEGRAM_API_ID_2 + TELEGRAM_API_HASH_2 app credentials, or
// account 1's pair as fallback when neither _2 value is set;
// own session utils/telegramSession2.txt):
// .t2 login +<number> / code / password / logout, private only.
// Old .telegram2 name stays as a hidden alias in the loader.
const bridge = require("../utils/telegramBridge");
const { makeTelegramCommand } = require("../utils/telegramCommand");

const command = makeTelegramCommand("t2", bridge.account2, "Telegram2", "TELEGRAM_BOT_TOKEN_2");
module.exports = { name: "t2", description: command.description, execute: command.execute };

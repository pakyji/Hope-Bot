// .t3 — Professor only, third Telegram badge bot.
// Primary: BotFather bot, TELEGRAM_BOT_TOKEN_3 env. Add the bot to
// a Telegram group and disable privacy mode in BotFather
// (/setprivacy -> Disable) or group messages will not relay.
//   .t3 <message> | chats | set <number/id> | status
// Chosen chat is separate from .t/.t2 (utils/telegramChat3.json).
// Fallback own-account userbot (no bot token, own
// TELEGRAM_API_ID_3 + TELEGRAM_API_HASH_3 app credentials, or
// account 1's pair as fallback when neither _3 value is set;
// own session utils/telegramSession3.txt, chmod 600, gitignored):
// .t3 login +<number> / code / password / logout, private only.
// Old .telegram3 name stays as a hidden alias in the loader.
const bridge = require("../utils/telegramBridge");
const { makeTelegramCommand } = require("../utils/telegramCommand");

const command = makeTelegramCommand("t3", bridge.account3, "Telegram3", "TELEGRAM_BOT_TOKEN_3");
module.exports = { name: "t3", description: command.description, execute: command.execute };

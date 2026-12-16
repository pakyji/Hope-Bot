<div align="center">

<img src="assets/readme-banner.jpg" alt="Hope Bot" width="720">

# Hope Bot

**Hope Community WhatsApp bot — 234 commands, one session, live in minutes.**

[![Node](https://img.shields.io/badge/Node.js-20%2B-339933?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org)
[![Baileys](https://img.shields.io/badge/Baileys-7.2.1-25D366?style=for-the-badge&logo=whatsapp&logoColor=white)](https://github.com/WhiskeySockets/Baileys)
[![Version](https://img.shields.io/badge/Version-1.1.3-25d366?style=for-the-badge)](#commands) [![Commands](https://img.shields.io/badge/Commands-234-f0b429?style=for-the-badge)](#commands)

### Get your session first

<a href="https://getbotsession.vercel.app/"><img src="https://img.shields.io/badge/GET%20BOT%20SESSION-Scan%20QR%20or%20pairing%20code-25D366?style=for-the-badge&logo=whatsapp&logoColor=white" alt="Get Bot Session"></a>
<a href="https://hopebot.vercel.app/"><img src="https://img.shields.io/badge/HOPEBOT.VERCEL.APP-Session%20site-000000?style=for-the-badge&logo=vercel&logoColor=white" alt="Hope Bot site"></a>

Scan the QR with any WhatsApp number, or use a pairing code. Your `SESSION_ID`
appears on the site and is also sent to your own WhatsApp chat.

</div>

---

## Deploy

> **Recommended:** Bot-Hosting runs Hope Bot 24/7 with no PC needed.

<div align="center">

<a href="https://bot-hosting.net/?aff=professor"><img src="https://img.shields.io/badge/%F0%9F%9A%80%20Deploy%20on%20Bot--Hosting-Recommended-f0b429?style=for-the-badge" alt="Deploy on Bot-Hosting" height="42"></a>

<br><br>

<a href="https://heroku.com/deploy?template=https://github.com/pakyji/Hope-Bot"><img src="https://www.herokucdn.com/deploy/button.svg" alt="Deploy to Heroku" height="34"></a>
&nbsp;
<a href="https://getbotsession.vercel.app/vps.html"><img src="https://img.shields.io/badge/Deploy%20on%20VPS-Guide-2563eb?style=for-the-badge" alt="Deploy on VPS" height="34"></a>
&nbsp;
<a href="https://deploy.workers.cloudflare.com/?url=https://github.com/pakyji/Hope-Bot"><img src="https://deploy.workers.cloudflare.com/button" alt="Deploy to Cloudflare" height="34"></a>

</div>

| Platform | How |
| --- | --- |
| **Bot-Hosting** | Open the button above, create a Node.js deployment, upload this repo, set `SESSION_ID`, start. |
| `TELEGRAM_BOT_TOKEN` | Optional | Telegram badge bot token from @BotFather for `.t`. Add the bot to a Telegram group and disable privacy mode in BotFather (/setprivacy -> Disable), or group messages will not relay |
| `TELEGRAM_BOT_TOKEN_2` | Optional | Second Telegram badge bot token from @BotFather for `.t2` (same privacy-mode note) |
| `TELEGRAM_API_ID` + `TELEGRAM_API_HASH` | Optional | Own-account userbot fallback (from my.t.org), used only when no bot token is set; log in with `.t login +<number>` in private chat |
| `TELEGRAM_API_ID_2` + `TELEGRAM_API_HASH_2` | Optional own API app credentials for the second Telegram account (`.t2` userbot). Set both or neither: when neither is set, account 2 falls back to `TELEGRAM_API_ID` + `TELEGRAM_API_HASH`. |
| `TELEGRAM_BOT_TOKEN_3` / `TELEGRAM_API_ID_3` + `TELEGRAM_API_HASH_3` | Optional | Third Telegram account for `.t3` (badge bot token, or own-account userbot credentials). |
| Telegram relay | Optional | Chosen-chat messages relay to WhatsApp with a sender label: text, links (including hidden links), stickers, photos, video, voice and documents up to 16 MB. |
| Bridge status | Optional | `.bridge` shows the real status of every bridge (Telegram `.t`/`.t2`, Discord `.d`, PS `.ps`) in one message. |
| PS relay | Optional | `.psrelay on/off/status` controls the PS group to WhatsApp auto-relay. |
| Sticker packs | Optional | `.tstickers <t.me/addstickers/<pack>>` downloads a Telegram sticker pack and sends every sticker one by one as a WhatsApp sticker (oversize stickers are compressed to fit, no ZIP). |
| All bridges | Optional | `.all <text>` sends one owner message to every connected bridge (Telegram, Discord and PS) at once. |
| Song on bridges | Optional | `.song <name>` sends the song audio to WhatsApp and every connected bridge (Telegram, Discord and PS). |
| Pin on bridges | Optional | `.pin` pins the quoted message on WhatsApp and every connected bridge that supports pinning. |
| TGS stickers | Optional | Telegram TGS (Lottie) stickers are converted to animated WebP stickers on WhatsApp. |
| Bridge schedules | Optional | `.bschedule` schedules bridge messages for later (owner only). |
| Auto-translate | Optional | `.autotranslate on/off` auto-translates relayed bridge messages into English. |
| Third Telegram | Optional | `.t3` connects a third Telegram account (own session and chosen chat, same login flow as `.t`). |
| Discord / PS media relay | Optional | Discord and PS group media (photos, video, voice, stickers and documents) relay to WhatsApp with a sender label, up to 16 MB. |
| **Heroku** | Use the Heroku button, fill `SESSION_ID` when asked, then turn on the `worker` dyno. |
| **VPS** | Follow the [VPS guide](https://getbotsession.vercel.app/vps.html) — Node.js 20+, PM2 keeps it online. |
| **Cloudflare** | Button included for completeness. Note: Workers cannot hold a long-lived WhatsApp websocket, so run the bot itself on Bot-Hosting, Heroku or a VPS. |

## Quick start

```bash
git clone https://github.com/pakyji/Hope-Bot.git
cd Hope-Bot
npm install
cp .env.example .env   # paste your SESSION_ID inside
npm start
```

No `SESSION_ID` yet? Get one here: **https://getbotsession.vercel.app/**

## Environment

| Variable | Required | What it does |
| --- | --- | --- |
| `SESSION_ID` | Yes | Your WhatsApp session from the session site. Treat it like a password. |
| `OWNER_NUMBER` | Recommended | Your number with country code, no `+`. Used for the contact card and owner checks. |
| `CLEAR_NUMBERS` | Optional | Numbers allowed to use owner-only commands, comma-separated. |
| `NVIDIA_API_KEY` / `GEMINI_API_KEY` | Optional | AI replies, image and voice features. |
| `GROQ_API_KEY` | Optional | Voice-note transcription. |

## Commands

234 commands. Send `.help` in WhatsApp for the full list, `.menu` for the
animated menu, `.help <name>` for one command.

| Category | Examples |
| --- | --- |
| AI & Chat | `.ai` `.ask` `.image` `.translate` `.translatevoice to Urdu <text>` `.vision` |
| Media & Download | `.reel` `.song` `.sticker` `.gifmaker` `.voice` |
| Group & Admin | `.tagall` `.kick` `.welcome` `.antilink` `.antidelete` |
| Fun & Games | `.joke` `.quiz` `.roast` `.8ball` `.rps` |
| Tools & Info | `.weather` `.search` `.calc` `.ping` `.qr` |
| Economy & Levels | `.balance` `.daily` `.shop` `.rank` |
| Plugins (owner) | `.install <gist link>` `.plugins` `.remove <name>` |
| Auto-update (owner) | `.autoupdate on/off` — bot pulls repo updates itself and restarts |
| Backup (owner) | `.backup` `.restore` `.health` `.logs` — settings backup/restore, bot health and log tail |
| Convert | `.pdf2text` `.img2text` `.ocr2` `.voice2text` `.text2voice` — reply to a PDF/image/voice note to convert it |
| Schedule (owner) | `.schedule 10m <message>` `.schedule list` `.schedule cancel <id>` — message sent at the set time |

Talk to it naturally too — call it **hope** in the group and it answers
in English. Example: `hope how are you` or `hope menu`.

## Gist plugins (owner only)

Install extra commands from a GitHub Gist without restarting:

```text
.install https://gist.github.com/user/abc123 hello.js
.plugins
.remove hello
```

The plugin file must be named after its command (`hello.js` = `.hello`),
may only `require("../../utils/bigPack")`, and must pass the safety scan
(allowlisted Gist host, single `.js` file, size cap, banned-capability
scan, load check with rollback). Built-in commands can never be
overwritten or removed. Only the owner can install or remove plugins.

Update notifications are off by default: the bot checks this repo for
new commits silently, and only the owner can announce an update to the
group with `.forceupdate`. Set `UPDATE_NOTIFY=on` to re-enable the
automatic notifications.

## Safety

- **Never share your `SESSION_ID`.** Anyone with it can log in as your WhatsApp.
- Use one `SESSION_ID` in only one place at a time. Two places will disconnect both.
- WhatsApp allows max 4 linked devices per number.
- This is an unofficial Baileys client. Use a secondary number if you can, and
  do not spam — no bot can guarantee against a WhatsApp ban.

## Project layout

```text
commands/   234 command files, one per command
utils/      pairing, protection, menu rendering
assets/     menu videos, GIF pool, fonts
index.js    entry point
agent.js    group AI personality
```

---

<div align="center">

**Hope Bot** · By **Professor** · Hope Community

[Get a session](https://getbotsession.vercel.app/) ·
[Deploy on Bot-Hosting](https://bot-hosting.net/?aff=professor) ·
[VPS guide](https://getbotsession.vercel.app/vps.html)

</div>

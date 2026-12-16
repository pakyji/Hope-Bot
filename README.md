<div align="center">

<img src="assets/readme-banner.jpg" alt="Hope Bot" width="720">

# Hope Bot

**The Syndicate WhatsApp bot — 217 commands, one session, live in minutes.**

[![Node](https://img.shields.io/badge/Node.js-20%2B-339933?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org)
[![Baileys](https://img.shields.io/badge/Baileys-7.2.1-25D366?style=for-the-badge&logo=whatsapp&logoColor=white)](https://github.com/WhiskeySockets/Baileys)
[![Commands](https://img.shields.io/badge/Commands-217-f0b429?style=for-the-badge)](#commands)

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
| `DISCORD_TOKEN` | Optional | WhatsApp ↔ Discord bridge. |
| `SYNDICATE_GROUP_JID` | Optional | Group that receives update notifications. |

Bridges are completely optional. Connect Discord or PS only if you want to;
otherwise Hope Bot runs on WhatsApp alone.

## Commands

217 commands. Send `.help` in WhatsApp for the full list, `.menu` for the
animated menu, `.help <name>` for one command.

| Category | Examples |
| --- | --- |
| AI & Chat | `.ai` `.ask` `.image` `.translate` `.vision` |
| Media & Download | `.reel` `.song` `.sticker` `.gifmaker` `.voice` |
| Group & Admin | `.tagall` `.kick` `.welcome` `.antilink` `.antidelete` |
| Fun & Games | `.joke` `.quiz` `.roast` `.8ball` `.rps` |
| Tools & Info | `.weather` `.search` `.calc` `.ping` `.qr` |
| Economy & Levels | `.balance` `.daily` `.shop` `.rank` |

Talk to it naturally too — call it **hope** in the group and it answers
in English. Example: `hope how are you` or `hope menu`.

## Highlights

- Anti-view-once and anti-delete reveal, in the same chat where it happened
- Auto reel download, auto sticker, voice-note to text, song MP3
- Fresh animated menu every time — anime, Marvel, racing and more styles
- Ban-protection pacing: cooldowns, jitter, reconnect backoff
- Session pairing site with QR + pairing code, multi-visitor

## Safety

- **Never share your `SESSION_ID`.** Anyone with it can log in as your WhatsApp.
- Use one `SESSION_ID` in only one place at a time. Two places will disconnect both.
- WhatsApp allows max 4 linked devices per number.
- This is an unofficial Baileys client. Use a secondary number if you can, and
  do not spam — no bot can guarantee against a WhatsApp ban.

## Project layout

```text
commands/   217 command files, one per command
utils/      pairing, protection, bridges, menu rendering
assets/     menu videos, GIF pool, fonts
index.js    entry point
agent.js    group AI personality
```

---

<div align="center">

**Hope Bot** · By **Professor** · The Syndicate

[Get a session](https://getbotsession.vercel.app/) ·
[Deploy on Bot-Hosting](https://bot-hosting.net/?aff=professor) ·
[VPS guide](https://getbotsession.vercel.app/vps.html)

</div>

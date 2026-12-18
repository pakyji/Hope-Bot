<div align="center">

<img src="assets/banner.webp" alt="Hope Bot" width="640">

# Hope Bot

**WhatsApp bot — 242 commands, one session, live in minutes.**

[![Node](https://img.shields.io/badge/Node.js-20%2B-339933?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org)
[![Baileys](https://img.shields.io/badge/Baileys-7.2.1-25D366?style=for-the-badge&logo=whatsapp&logoColor=white)](https://github.com/WhiskeySockets/Baileys)
[![Version](https://img.shields.io/badge/Version-1.3.3-25d366?style=for-the-badge)](#commands)
[![Commands](https://img.shields.io/badge/Commands-242-f0b429?style=for-the-badge)](#commands)
[![License: MIT](https://img.shields.io/badge/License-MIT-25d366?style=for-the-badge)](LICENSE)

### Get your session first

<a href="https://getbotsession.vercel.app/"><img src="https://img.shields.io/badge/GET%20BOT%20SESSION-Scan%20QR%20or%20pairing%20code-25D366?style=for-the-badge&logo=whatsapp&logoColor=white" alt="Get Bot Session"></a>
<a href="https://hopebot.vercel.app/"><img src="https://img.shields.io/badge/HOPEBOT.VERCEL.APP-Session%20site-000000?style=for-the-badge&logo=vercel&logoColor=white" alt="Hope Bot site"></a>

Scan the QR with any WhatsApp number, or use a pairing code. Your `SESSION_ID`
appears on the site and is also sent to your own WhatsApp chat.

</div>

---

## Deploy

> **Recommended: deploy on Bot-Hosting — get 30% off your first payment
> with this link.** It runs Hope Bot 24/7 with no PC needed.
> (Referral link: you get 30% off your first payment, and the maintainer
> receives a €1 signup credit for each referred account. It costs you
> nothing extra.)

<div align="center">

<a href="https://bot-hosting.net/?aff=professor"><img src="https://img.shields.io/badge/%F0%9F%9A%80%20Deploy%20on%20Bot--Hosting-30%25%20off%20your%20first%20payment-f0b429?style=for-the-badge" alt="Deploy on Bot-Hosting — 30% off your first payment (referral link)" height="52"></a>

<br><br>

<a href="https://me.solare.cc/r/8cdyt8b8"><img src="https://img.shields.io/badge/Deploy%20on%20VPS-Referral%20link-2563eb?style=for-the-badge" alt="Deploy on VPS (referral link)" height="34"></a>
&nbsp;
<a href="https://heroku.com/deploy?template=https://github.com/pakyji/Hope-Bot"><img src="https://www.herokucdn.com/deploy/button.svg" alt="Deploy to Heroku" height="34"></a>
&nbsp;
<a href="https://deploy.workers.cloudflare.com/?url=https://github.com/pakyji/Hope-Bot"><img src="https://deploy.workers.cloudflare.com/button" alt="Deploy to Cloudflare" height="34"></a>

</div>

| Platform | How |
| --- | --- |
| **Bot-Hosting** (recommended) | Open the big button above — [bot-hosting.net/?aff=professor](https://bot-hosting.net/?aff=professor) (referral link, 30% off your first payment) — create a Node.js deployment, upload this repo, set `SESSION_ID`, start. |
| **VPS** | Get a VPS with the [VPS referral link](https://me.solare.cc/r/8cdyt8b8), then Node.js 20+ and PM2 keep the bot online. |
| **Heroku** | Use the Heroku button, fill `SESSION_ID` when asked, then turn on the `worker` dyno. |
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

## Features

- **242 commands** in this repo — AI chat, media downloaders, group admin,
  fun and games, tools, economy and levels, converters, owner tools.
  Send `.help` for the full grouped list and `.menu` for the animated menu
  (the menu style and video change every time you open it).
- **Natural chat** — call it **hope** in the group and it answers in English,
  whatever language the message was written in.
- **Anti-delete** — a deleted message is reposted immediately in the same
  chat, quoted, with the deleter mentioned. **Anti-view-once** reveals
  view-once media automatically.
- **Auto features** — auto-sticker, voice-note transcription, document
  summary, auto-reel download, welcome/goodbye, greetings, anti-link /
  anti-spam / anti-flood / anti-badword protection.
- **Main group** — owner-only `.join <invite link>` and `.setmain` mark one
  group as the main group: bridge relay messages, bot logs and notifications
  go there, and `.song` there asks where to send the song
  (1 = all bridges, 2 = WhatsApp only, 3 = Telegram only, 4 = Discord only,
  5 = PS only). In every other group `.song` sends only the song.
- **Channel posting** — `.channel <text>` posts to your WhatsApp channel.
- **Reminders, screenshots, currency** — `.reminder`, `.screenshot <link>`
  and `.currency` with live exchange rates.
- **Gist plugins** — owner-only `.install <gist link>`, `.plugins`,
  `.remove <name>` with a safety scan; built-in commands cannot be
  overwritten. Automatic update notifications are off by default
  (`.forceupdate` announces manually, `UPDATE_NOTIFY=on` re-enables).

## Bridges (Telegram / Discord / PlayStation)

Only the owner can send through the bridges. Relayed messages keep their
media: text, links (including hidden links), stickers, photos, video,
voice and documents up to 16 MB. Telegram TGS (Lottie) stickers are
converted to animated WebP stickers on WhatsApp.

| Command | What it does |
| --- | --- |
| `.t` / `.t2` / `.t3` | Send to your chosen Telegram chat (three own-account userbots supported) |
| `.tstickers <pack link>` | Send a whole Telegram sticker pack, one sticker at a time (no ZIP) |
| `.d` | Send to your Discord channel |
| `.ps <text>` | Send to the PS group — reply `1` for the first PS account or `2` for the second |
| `.ps 1 <text>` / `.ps 2 <text>` | Shortcuts for the PS sender choice |
| `.pschat on/off/status` | Turn the PS group chat relay on or off |
| `.psrelay on/off/status` | PS group to WhatsApp auto-relay control |
| `.all <text>` | Send one owner message to every connected bridge at once |
| `.bridge` | Real status of every bridge in one message |
| `.autotranslate on/off` | Auto-translate relayed bridge messages into English (default off) |
| `.bschedule` | Schedule bridge messages for later (owner only) |
| `.pin` | Pin the quoted message on WhatsApp and every bridge that supports pinning |
| `.song <name>` | Song audio to WhatsApp and the bridges you choose (see Main group) |

Bridge credentials are set by environment variable name only — see the
table below. Never commit a token, session string or ID to the repo.

## GitHub notifications

Get GitHub activity in your WhatsApp main group. Install the GitHub App
on your repositories (read-only: Metadata, Issues, Pull requests), point
its webhook at your deployment, and set the same secret in both places:

- Webhook URL: `https://<your-deployment>/github-webhook`
- Webhook secret: set `GITHUB_WEBHOOK_SECRET` on your deployment and use
  the same value in the GitHub App. Without it the endpoint stays
  disabled — it is never an open relay. Every delivery is verified with
  GitHub's `X-Hub-Signature-256` HMAC.
- Subscribe to: Issues, Pull requests, Releases, Pushes, Discussions,
  Stars (watch), Forks, Sponsorships and Marketplace purchases.

New/closed/reopened issues and pull requests (including merges),
published releases, pushes, new discussions, new stars and forks land
in the main group (set with `.setmain`) as short English messages with
a link. Sponsorship events (new/cancelled/tier change, private
sponsors stay anonymous) and Marketplace purchases (install, plan
change, uninstall) are announced there too. Owner controls:
`.githubnotify on | off | status | test`.

## Stripe, uptime and session alerts

- **Stripe:** point a Stripe webhook at
  `https://<your-deployment>/stripe-webhook` and set
  `STRIPE_WEBHOOK_SECRET` on your deployment to the signing secret
  Stripe shows you. Payments, payouts, subscriptions, invoices and
  disputes are announced in the main group — amount and currency only,
  never card, bank or customer details. Without the secret the
  endpoint stays disabled.
- **Uptime:** the session site (and your bot health URL when
  `UPTIME_BOT_URL` is set) is checked every 5 minutes. One alert on
  down (after 2 failed checks) and one on recovery — no spam. Set
  `UPTIME_MONITOR=off` to disable.
- **New sessions:** when a SESSION_ID is issued, the main group gets a
  count-only alert (today/total). Numbers and session IDs are never
  included.

## API keys: auto-sync and auto fallback (owner only)

Add AI provider keys from WhatsApp itself — no panel edits, no restarts:

```text
.addkey gemini <key>
.keys
.removekey gemini 1
.setkeygroup
```

- `.addkey <provider> <key>` stores the key encrypted (AES-256-GCM) in your
  Neon database (`DATABASE_URL` + `KEY_SYNC_SECRET`). Linked bots pick it up
  within 5 minutes and add it to their rotation automatically.
- Providers: `nvidia`, `gemini`, `groq`, `openrouter`, `openai`,
  `nararouter`, `bazaarlink`, `experiential`, `cheaperinference`,
  `deepseek`, `meta`.
- **Auto fallback:** if a key fails or hits its limit, the bot tries the
  next key, then the next provider, in this order:
  NVIDIA → Gemini → Groq → OpenRouter → OpenAI → NaraRouter → Meta.
- **Auto test on add:** `.addkey` tests the key against the provider
  first (tiny 1-token request). A definite auth failure (401/403) is
  rejected and not saved. A rate limit (429) means the key is valid, so
  it saves as rate-limited. A network error or 5xx never falsely
  rejects: the key saves as unchecked and health tracking takes over.
- **Key health:** `.keys` shows per-provider counts by status
  (working / rate-limited / dead / unchecked), short hashes and the
  last check time — never key values. Health is stored in Neon and
  updated on every use and startup check.
- **Dead key auto-remove:** a synced key confirmed dead by 3 definite
  auth failures spread over at least 10 minutes is automatically
  removed from Neon, so every linked bot drops it within one sync
  cycle. A provider outage burst never mass-deletes keys. Env keys
  that die stay hash-blocked locally and show in `.keys`.
- `.removekey` removes a key from every linked bot manually.
- **Secret protection:** key messages are never stored or reposted by
  anti-delete (secretGuard), and the bot deletes the key message after
  adding (secretDelete). In a private chat WhatsApp only lets the sender
  delete-for-everyone, so use a **key group**: create a group with only you
  and the bot, make the bot admin, send `.setkeygroup` there, then
  `.addkey` in that group — the bot deletes the key message for everyone.
  Groups with more than 2 members are refused for safety.

## Environment

Set these on your deployment. Names only — never commit real values.

| Variable | Required | What it does |
| --- | --- | --- |
| `SESSION_ID` | Yes | Your WhatsApp session from the session site. Treat it like a password. |
| `OWNER_NUMBER` | Recommended | Your number with country code, no `+`. Owner checks and contact card. |
| `CLEAR_NUMBERS` | Optional | Numbers allowed to use owner-only commands, comma-separated. |
| `BLOCKED_NUMBERS` | Optional | Numbers the bot never replies to, comma-separated. |
| `MAIN_GROUP_JID` / `MAIN_GROUP_JID` | Optional | Main group JID fallback when `.setmain` is not set. |
| `CHANNEL_INVITE` | Optional | WhatsApp channel invite code for `.channel`. |
| `GROUP_INVITE_CODE` | Optional | Group invite code used by auto-rejoin. |
| `DATABASE_URL` | Optional | Neon/Postgres URL for memory and encrypted key sync. |
| `KEY_SYNC_SECRET` | Optional | Secret used to encrypt synced API keys. Keep it private. |
| `NVIDIA_API_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `OPENAI_API_KEY`, `NARAROUTER_API_KEY`, `BAZAARLINK_API_KEY`, `EXPERIENTIAL_API_KEY`, `CHEAPERINFERENCE_API_KEY`, `DEEPSEEK_API_KEY` | Optional | AI provider keys (comma-separated for several keys each). Or add them later with `.addkey`. |
| `AI_API_KEY` / `AI_API_BASE_URL` / `AI_MODEL` | Optional | Meta AI route key, base URL and model. |
| `ELEVENLABS_API_KEY` | Optional | Voice features. |
| `TELEGRAM_API_ID` + `TELEGRAM_API_HASH` (+ `_2`, `_3`) | Optional | Own-account Telegram userbots for `.t` / `.t2` / `.t3`. |
| `TELEGRAM_SESSION` (+ `_2`, `_3`) | Optional | Telegram userbot session strings. Treat like passwords. |
| `TELEGRAM_BOT_TOKEN` (+ `_2`, `_3`) | Optional | Telegram badge-bot tokens from @BotFather (alternative to userbot). |
| `TELEGRAM_CHAT_ID` (+ `_2`, `_3`) | Optional | Chosen Telegram chat for each account. |
| `DISCORD_TOKEN` | Optional | Discord bot token for the `.d` bridge. |
| `DISCORD_CHANNEL_ID` | Optional | Discord channel the bridge reads and posts to. |
| `PS_BRIDGE_URL` + `BRIDGE_SECRET` | Optional | First PlayStation bridge endpoint and shared secret. |
| `PS2_BRIDGE_URL` + `PS2_BRIDGE_SECRET` | Optional | Second PlayStation bridge endpoint and secret. |
| `GITHUB_WEBHOOK_SECRET` | Optional | Secret for the `/github-webhook` endpoint (GitHub notifications). Same value in the GitHub App. |
| `UPDATE_NOTIFY` | Optional | `on` re-enables automatic update notifications (default off). |
| `TIMEZONE` | Optional | IANA timezone for reminders and dates (default `UTC`). |
| `WEATHER_PLACE` | Optional | Default city for weather replies (default `London`). |
| `PORT` | Optional | HTTP port for the session/bridge server. |

## Commands

242 commands in this repo. Send `.help` in WhatsApp for the full list,
`.menu` for the animated menu, `.help <name>` for one command.

| Category | Examples |
| --- | --- |
| AI & Chat | `.ai` `.ask` `.image` `.translate` `.vision` `.debug` |
| Media & Download | `.reel` `.song` `.sticker` `.gifmaker` `.voice` `.ytmp3` |
| Group & Admin | `.tagall` `.kick` `.welcome` `.antilink` `.antidelete` `.setmain` |
| Bridges (owner) | `.t` `.t2` `.t3` `.d` `.ps` `.all` `.bridge` |
| API keys (owner) | `.addkey` `.keys` `.removekey` `.setkeygroup` |
| Fun & Games | `.joke` `.quiz` `.roast` `.8ball` `.rps` |
| Tools & Info | `.weather` `.search` `.calc` `.ping` `.qr` `.currency` `.screenshot` |
| Economy & Levels | `.balance` `.daily` `.shop` `.rank` |
| Convert | `.translatevoice` `.pdf2text` `.img2text` `.ocr2` `.voice2text` `.text2voice` |
| Plugins (owner) | `.install <gist link>` `.plugins` `.remove <name>` |
| Owner | `.autoupdate` `.forceupdate` `.backup` `.restore` `.health` `.logs` `.schedule` |

## Owner-only and security notes

- Owner-only means the deployer: the number in `OWNER_NUMBER` /
  `CLEAR_NUMBERS`. Bridges, key commands, plugins, channel posting and
  update commands are owner-only.
- **Never share your `SESSION_ID`, Telegram session, Discord token or API
  keys.** Anyone with them can act as you. This repo contains no real
  numbers, group IDs, invite links or secrets — everything personal is
  set through environment variables on your own deployment.
- Use one `SESSION_ID` in only one place at a time. Two places will
  disconnect both. WhatsApp allows max 4 linked devices per number.
- This is an unofficial Baileys client. Use a secondary number if you can,
  and do not spam — no bot can guarantee against a WhatsApp ban.

## Project layout

```text
commands/   242 command files, one per command
utils/      bridges, key sync, secret guard, protection, menu rendering
assets/     menu videos, GIF pool, fonts
index.js    entry point
agent.js    group AI personality
aiCombo.js  multi-provider AI routing with key rotation and fallback
```

## Support Hope Bot

Hope Bot is free and open source. If it saves you time, you can support
development and hosting through GitHub Sponsors — tiers start at $1/month,
with a $500/month goal to cover hosting and keep the bot online 24/7.

[![Sponsor on GitHub](https://img.shields.io/badge/Sponsor_on-GitHub-ea4aaa?style=for-the-badge&logo=githubsponsors&logoColor=white)](https://github.com/sponsors/pakyji)

## License

The code is released under the [MIT License](LICENSE). You can use, modify
and deploy it, including commercially — just keep the copyright and license
notice in your copy.


---

<div align="center">

**Hope Bot** · the community

[Get a session](https://getbotsession.vercel.app/) ·
[Deploy on Bot-Hosting — 30% off your first payment](https://bot-hosting.net/?aff=professor) ·
[VPS referral](https://me.solare.cc/r/8cdyt8b8)

</div>

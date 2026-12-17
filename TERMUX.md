# Running the community bot on Termux (phone, free, 24/7)

The bot runs on your phone inside Termux (Ubuntu via proot-distro, the same
setup you use for Muse). No browser, no approval popups — once it is running
it stays connected to WhatsApp and replies in the community group instantly.

## 1. Get the code on your phone

Download the zip and extract it in Termux, for example:

```bash
cd ~
unzip community-bot-termux.zip -d community-bot
cd community-bot
```

## 2. Install Node and dependencies

Inside Ubuntu in Termux (`proot-distro login ubuntu --shared-home`):

```bash
node --version   # needs Node 20 or newer
npm install
```

## 3. Create the `.env` file

In the bot folder, create a file named `.env` with these lines (no quotes
needed, no `+` in the number):

```bash
AI_API_KEY=your-meta-api-key-here
AI_API_BASE_URL=https://api.meta.ai/v1/chat/completions
AI_MODEL=muse-spark-1.3
AUTO_REPLY=true
AUTO_REPLY_GROUPS=the community
OWNER_NUMBER=39xxxxxxxxxx
```

- `AI_API_KEY` — your Meta API key. Never share this file or commit it.
- `OWNER_NUMBER` — your WhatsApp number in international format, no `+`.
  Only needed for the first-run pairing code.

## 4. Start the bot

```bash
npm start
```

On first run it prints a pairing code in the logs. On your phone:
WhatsApp → Linked Devices → Link a Device → Link with phone number
instead → enter the code. The bot then logs in.

The session is saved in `auth_info/` (never share or delete this folder).
After pairing once, restarts do not need a new code.

## 5. Keep it running in the background

```bash
termux-wake-lock
nohup npm start > bot.log 2>&1 &
```

Check the logs with `tail -f bot.log`. To stop it: `pkill -f "node index.js"`.

Note: the bot only runs while your phone is on and Termux is alive. If the
phone restarts, run step 4 again (no new pairing needed).

## What auto-reply does

- Only replies in groups listed in `AUTO_REPLY_GROUPS` (default: `the community`).
- Answers any topic as Hope Bot — short, natural replies, Londonn Urdu when the
  message is Londonn Urdu. - Never makes promises or commitments, never agrees to rota changes in the
  group, never shares private details. Ignores the bot's own messages and
  simple acknowledgements like "ok".
- Toggle it with `AUTO_REPLY=true/false` in `.env` or `config.json` →
  `autoReply.enabled`.

## Troubleshooting

- `AI_API_KEY is not set` in the logs → auto-reply stays silent; check `.env`.
- Pairing code never appears → check `OWNER_NUMBER` is set and has no `+`.
- Bot logs out / asks to pair again → the phone was offline too long or
  `auth_info/` was deleted; re-pair from the logs.
- `node: command not found` → install Node inside Ubuntu first.

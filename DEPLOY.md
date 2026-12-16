# Deploying Hope Community bot (Baileys) on Render

The bot runs as a Render **background worker** so it stays connected to
WhatsApp 24/7 and replies in the Hope Community group without a browser.

## What auto-reply does

- Only replies in groups listed in `AUTO_REPLY_GROUPS` (default: `Hope Community`).
- Answers any topic with the Hope Bot persona — short, natural replies, Roman Urdu
  when the message is Roman Urdu. - Never makes promises or commitments, never agrees to rota changes in the
  group, never shares private details (phone numbers, etc.), ignores the
  bot's own messages and simple acknowledgements like "ok".
- Toggle it with `AUTO_REPLY=true/false` or `config.json` → `autoReply.enabled`.

## Required env vars (set in the Render dashboard, never in code)

| Var | What it is |
|---|---|
| `AI_API_KEY` | API key for the chat API. Free option: Groq — create a key at https://console.groq.com (no credit card), it works with the default base URL + model. |
| `OWNER_NUMBER` | Your WhatsApp number in international format, no `+` (e.g. `15550101234...`). Needed only for the first-run pairing code. |
| `AI_API_BASE_URL` | Default `https://api.groq.com/openai/v1/chat/completions` (already in render.yaml). |
| `AI_MODEL` | Default `openai/gpt-oss-20b` (already in render.yaml). |
| `AUTO_REPLY` | `true` to switch auto-reply on (already in render.yaml). |
| `AUTO_REPLY_GROUPS` | Group names or JIDs, comma-separated (default `Hope Community`). |
| `SESSION_DIR` | `/var/data/auth_info` (already in render.yaml). |

## Deploy steps

1. Push this repo to GitHub (branch `main`).
2. In Render: **New + → Blueprint**, pick the `pakyji/Hope-Bot` repo.
   (Or **New + → Background Worker** and copy the settings from `render.yaml`.)
3. Set the secret env vars in the dashboard: `AI_API_KEY` and `OWNER_NUMBER`.
   A background worker needs a paid plan (Starter or higher) — free tier
   cannot run workers.
4. Deploy. On first run the bot has no session, so watch the logs: it prints
   a pairing code. On your phone: WhatsApp → Linked Devices → Link a Device
   → Link with phone number instead → enter the code. The bot then logs in.
5. The session is stored on the persistent disk (`/var/data/auth_info`), so
   it survives redeploys and restarts. If the session ever expires, repeat
   step 4 — a fresh pairing code appears in the logs.

## Group allow-list: name vs JID

- Matching is by group JID first (exact), otherwise by group name (normalized,
  so decorative characters in the group subject still match "Hope Community").
- The bot logs `[auto-reply] Active in group "<name>" (<jid>)` the first time
  it sees an allowed group — copy that JID into `AUTO_REPLY_GROUPS` if you
  want exact matching.

## Running locally

```bash
npm install
AI_API_KEY=... AUTO_REPLY=true node index.js
```

On first run it prints a pairing code (needs `OWNER_NUMBER` or
`config.bot.ownerNumber` set). Session files go to `auth_info/` (gitignored).

## Troubleshooting

- `AI_API_KEY is not set` in the logs → auto-reply stays silent; set the key
  and redeploy/restart.
- Pairing code never appears → check `OWNER_NUMBER` is set and has no `+`.
- Bot logs out / asks to pair again → the disk may not be attached (free
  tier) or the phone was offline too long; re-pair from the logs.
- Message fails to send once → Baileys retries on reconnect; check the logs
  for `[auto-reply] API error` (key/model) vs connection errors.

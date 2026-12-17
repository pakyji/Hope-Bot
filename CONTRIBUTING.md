# Contributing to Hope Bot

Thanks for helping improve Hope Bot. Small, focused changes are easiest to review and merge.

## Report a bug

Open an issue with:

- What you expected to happen
- What actually happened
- The command you used, if any
- Relevant log lines, with secrets removed

**Never post session IDs, API keys, tokens, passwords or phone numbers** in issues or pull requests. If a secret was exposed, rotate it first, then report the problem without the secret.

## Suggest a command

Open an issue describing:

- The command name and syntax, for example `.example <text>`
- What it should reply with
- Who can use it: everyone, group admins, or the bot owner only

## Send a pull request

1. Fork the repo and create a branch from `main`, for example `fix/song-timeout` or `feat/new-command`.
2. Keep the change small and focused on one thing.
3. Test the command end to end before opening the pull request. A command that loads is not the same as a command that works.
4. Describe what changed and how you tested it.

## Code style

- Node.js, CommonJS modules, matching the style of the file you are editing
- User-visible bot text in English, short and clear
- Read secrets and personal settings from environment variables, never hardcode them
- Handle errors so one failing command does not take the whole bot down
- No personal information, real phone numbers or group links in code, comments or examples — use random placeholders

## Questions

Setup questions belong in Discussions (Q&A). Bugs belong in Issues.

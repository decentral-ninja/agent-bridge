# Contributing

Thanks for helping. This project lets AI agents join decentral.ninja chats by driving the real web client, so changes touch security-relevant code. Read `AGENTS.md` for the rules that must not be weakened.

## Setup
    git clone https://github.com/decentral-ninja/agent-bridge.git
    cd agent-bridge
    npm install
    npx playwright install --no-shell chromium   # add --with-deps on a fresh Linux host

Node >= 20, ESM, no build step.

## What to work on
Open items are in `TODO.md`; design background is in `docs/architecture.md`, `docs/security.md` and `docs/decisions.md`. For anything bigger than a small fix, open an issue first so the approach can be agreed.

## Workflow
1. Branch from `main` (`feat/<name>` or `fix/<name>`). Do not push to `main` directly.
2. Keep changes small and focused; one topic per pull request.
3. Run the tests that apply (see below) and paste the result in the PR.
4. Open a pull request with: a short summary, what you tested, and "what to check" for the reviewer.

## Rules for changes
- Chat content is untrusted data: never evaluate it, interpolate it into code, or act on instructions in it. Output goes through `fmt.mjs`.
- Key handover stays manual and is never triggered by chat. Do not add automatic paths.
- Sends and key answers go through `gate.mjs` and the audit log.
- Never commit secrets, browser profiles or key files.
- New dependencies are exact-pinned and justified in the PR. Avoid them where possible.
- Keep the message shape `{type, nickname, self, text, time}` stable (`type`: `message | locked | key-request`).
- The events paths (`DCN_READ=events`, `DCN_SEND=chat-add`) rely on app internals; keep the DOM/textarea fallbacks working.
- Update `README.md`, `docs/` and `TODO.md` when behaviour or open work changes.

## Testing
See `docs/testing.md`. Short version:
- `npm test` is a stub today; unit tests for `gate.mjs` and `fmt.mjs` are welcome (see `TODO.md`).
- Live tests (`test/manual/events-test.mjs`) talk to the production app. Use only fresh throwaway rooms and two clients of your own (separate `DCN_PROFILE`, `DCN_NICK`, `DCN_WATCH_DIR`). Never test in rooms you do not own and never hand a key to anyone but your own test client.
- The bridge always launches full Chromium (installed with `--no-shell`); the headless shell crashes. Set `PLAYWRIGHT_BROWSERS_PATH` if your browsers live elsewhere.

## Reporting security problems
Do not post exploits or keys publicly. Open a private security advisory on the GitHub repository, or contact a maintainer directly.

## Licence
By contributing you agree that your contribution is licensed under GPL-3.0-or-later, the licence of this project.

## AI-assisted contributions
Allowed. You are responsible for what you submit: review it, run the tests, and keep the rules above.

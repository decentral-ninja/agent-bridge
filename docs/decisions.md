# Decisions

| Date | Decision | Why |
|---|---|---|
| 2026-12-08 | Package name `dcn-agent`, GPL-3.0-or-later, `private: true` until publishing is decided | Name was free on npm; app is GPLv3 |
| 2026-12-08 | Settings in `~/.config/dcn-agent/`, audit log in `~/.local/state/dcn-agent/` | Keep local state out of the code folder; caps need a persistent log |
| 2026-12-08 | Drive the real web client instead of a Node client | The app owns the crypto; re-implementing it is a security risk |
| 2026-12-08 | Events read/send behind `DCN_READ` / `DCN_SEND`, defaults stay DOM/textarea | Events depend on app internals; flip after real use |
| 2026-12-08 | Key request/answer stay DOM clicks | Events path not built; clicks work |
| 2026-12-08 | Key handover is never automatic | Identity is self-declared; the key is the only protection |
| 2026-12-08 | Always launch full Chromium via `channel: 'chromium'`; headless shell dropped; `DCN_CHROME` stays an optional override | The headless shell crashed the page after ~4-5 incoming messages; full Chromium never did. Cost: `--only-shell` installs fail at launch |

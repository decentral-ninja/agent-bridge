# Testing

## Browser
The bridge always launches full Chromium (`channel: 'chromium'`). Playwright's default headless shell (`chromium_headless_shell`) crashed the page ("Target crashed") after about 4-5 incoming messages in a two-client room; full Chromium did not, so the shell is not used.

Install: `npx playwright install --no-shell chromium` (add `--with-deps` on a fresh Linux host). Installs made with `--only-shell` now fail at launch; run the command above to fix them.

`DCN_CHROME=<chrome binary>` is an optional override and wins over the channel. `PLAYWRIGHT_BROWSERS_PATH` must contain the revision Playwright wants, e.g.:

    PLAYWRIGHT_BROWSERS_PATH=$HOME/.cache/ms-playwright node test/manual/events-test.mjs

## Live two-client test: `test/manual/events-test.mjs`
Creates fresh throwaway rooms `bridge-evt-<id>-{a,b,c,f}` on the production app (rooms are not deleted) with two clients using temp profiles. 20 assertions:
a. live plain message arrives once, none missed, correct `self` with identical nicknames, `via==='events'`, ISO time
b. encrypted room with key on both: plaintext live via `yjs-decrypt`
c. no key: `locked`; key request appears as `key-request`; after the answer the message turns plaintext
d. deleted-message placeholder via events and DOM
e. `chat-add` send: appears once, encrypted when a key is active, attributed to the sender, `lastSendPath==='chat-add'`; textarea path still works
f. `chat-add{type:'key-request'}` is recognised by the key holder

Key handover happens only between the test's own two clients.

## Not covered yet
Textarea fallback when `c-chat` is missing; the read circuit breaker; the `chat-add` exception path; the watcher noticing an unlock (timer only). Unit tests for `gate.mjs` / `fmt.mjs` and local-server smoke tests are in `TODO.md`.

## Hazards
- A `dcn.mjs send` with the same `DCN_WATCH_DIR` as a running watcher is routed into that watcher. Give a second test client its own `DCN_WATCH_DIR`, `DCN_NICK`, `DCN_PROFILE`.
- A watcher loads modules at start; restart it after code changes. `rooms.json` is re-read on every send.

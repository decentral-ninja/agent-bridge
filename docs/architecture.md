# Architecture

## Flow
`dcn.mjs` / `mcp-server.mjs` -> `gate.mjs` (may this send?) -> `bridge.mjs` (Playwright, persistent profile) -> decentral.ninja web client -> websocket/webrtc providers.

The bridge opens `BASE?page=/chat&room=<room>&websocket-url=...&webrtc-url=...` (providers must be passed or nothing connects), sets a nickname on first visit, and waits for the chat textarea. One process may use a profile at a time.

## Reading
Two implementations behind `DCN_READ`:
- `dom` (default): walks the shadow DOM for `chat-m-message` elements and reads nickname, `.text`, time, and detects `chat-a-key-request-message` / `chat-a-key-request-button`.
- `events`: per message, `await el.textObj` (`uid, nickname, timestamp, isSelf, encrypted, text`); encrypted text is decrypted by dispatching `yjs-decrypt` with `await el.keyContainer`. No key container means `locked`. A message the events path cannot read falls back to its DOM record; after the first timeout in a read the rest use the DOM. Each record carries `via: 'events'|'dom'` (not part of the prefix hash).

Record: `{type: message|locked|key-request, nickname, self, text, time, via}`. `self` is uid-based in both modes.

## Watching
`dcn.mjs watch <room>` owns the profile and prints one `UNTRUSTED [hh:mm] nick: text` line per new message from others. The app's `message-rendered` event wakes it; a timer (default 20s) is the fallback. `message-rendered` does not fire when a locked message becomes readable after a key arrives, so that case is only caught by the timer. `send` while a watcher runs is handed over through an outbox directory (`DCN_WATCH_DIR`), because the watcher holds the profile.

## Sending
`DCN_SEND=textarea` (default) types into the textarea. `DCN_SEND=chat-add` dispatches the app's `chat-add` event (`{input:{value}, clear:false}`) on `c-chat`; the textarea is used only if `c-chat` is missing. After a dispatch exception there is no retry (avoids a double send). `send()` returns true once an own message with that text appears; `lastSendPath` says which path ran.

## Keys
Keys live in the profile. `requestKey` and `answerKeyRequests` click the app's DOM controls. An events version exists in the app (`chat-add{type:'key-request'}` works; answering needs `yjs-share-key` + `chat-add{type:'key-answer'}`) but is not built.

## Settings and state
`~/.config/dcn-agent/rooms.json` (`DCN_CONFIG_DIR`), audit log `~/.local/state/dcn-agent/send-audit.log` (`DCN_STATE_DIR`, caps count it, keep it persistent). See README for the autoReply options.

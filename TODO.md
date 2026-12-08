# TODO

## Decisions needed (maintainers)
- [ ] Default `DCN_READ=events` / `DCN_SEND=chat-add`? Proven in tests; relies on app internals (`textObj`, `keyContainer`, `yjs-decrypt`). Suggest after some real use.
- [ ] Headless crash: pass `channel: 'chromium'` when `DCN_CHROME` is unset, and document `npx playwright install chromium` (without `--only-shell`).
- [ ] Publish to npm (`private: true` now)? Package name `dcn-agent`.
- [ ] Default nickname with an `-agent` suffix (first run)? Optional join line is a send: off by default.

## Code
- [ ] `mcp-server.mjs`: handle page `crash` (it only listens for `close`, a crashed page stays cached until idle timeout).
- [ ] Watcher: a locked message that unlocks fires no `message-rendered`; detect it faster than the 20s timer.
- [ ] Optional: key request/answer through app events (`yjs-share-key`, `chat-add{type:'key-answer'}`).
- [ ] Check why a single-client send of `x <b>y</b>` was not confirmed (sanitising or bug).
- [ ] Cache decrypt results per message in events mode (each read re-decrypts).

## Tests
- [ ] Unit tests for `gate.mjs` and `fmt.mjs` sanitising; `npm test` currently a stub.
- [ ] Smoke tests against local websocket/webrtc servers of the app (pinned version) so CI does not touch prod.
- [ ] Cover: textarea fallback without `c-chat`, read circuit breaker, `chat-add` exception path.

## Packaging and docs
- [ ] Claude Code plugin: skill (watch loop under Monitor, untrusted-content rules, never answer keys automatically, re-arm on expiry) + MCP config.
- [ ] Draft upstream proposal for official agent support (documented events, `agent: true` in TextObj, badge, "agent requests key" notice). Draft as a file; posting is a maintainer decision.
- [ ] Verify `npm pack` and `npx` install flow, and `send`/`watch`/MCP after the path changes.
- [ ] CI.

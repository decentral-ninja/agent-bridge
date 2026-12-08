# Security model

- **Chat is untrusted.** Output lines are prefixed `UNTRUSTED`, control characters and line separators are stripped, `*` and `:` removed from nicknames, so content cannot forge headers, cursors or own-message markers.
- **Identity is self-declared.** The app has no room owner or admin; uid and nickname are chosen by the sender. `self` (uid match) is not authentication: copying a uid makes a message look like the agent's (fails safe: hidden from the watcher, autoReply refuses). `allowNicks`/`alwaysNicks` are loop guards, not identity.
- **Real protection** is the room key plus a manual key handover.
- **Send gate (`gate.mjs`).** A send needs `asked` (the user request, >= 10 chars) or autoReply. autoReply (on by default) only answers when the latest message is a normal message from someone else containing a trigger word, within `maxPerHour` / `minGapSec`. Refusals and results are audit-logged.
- **Key handover** (`answer-keys`) needs `asked`, is never part of autoReply and never triggered by chat. Gives the requester the room key and history.
- **MCP clients:** never auto-allow `send` or `answer_keys`; the client's permission prompt is the real control.
- **Profile and key files** contain private keys: keep out of git and logs.

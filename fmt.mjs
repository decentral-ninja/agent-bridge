// Shared chat formatting/sanitising (used by mcp-server.mjs and dcn.mjs watch).
import { createHash } from 'node:crypto'

// sanitising: chat content must never forge header, cursor or own-message lines
const CTRL = /[\x00-\x1f\x7f\u0085\u2028\u2029]/g
export const clean = s => String(s ?? '').replace(CTRL, ' ').replace(/cursor=/gi, 'cursor:')
export const cleanNick = s => clean(s).replace(/[*:]/g, '').trim() || '?'
export const hhmm = s => { const d = new Date(s); return isNaN(d) ? clean(s).slice(0, 20) || '??:??' : d.toTimeString().slice(0, 5) }

// cursor = "<count>.<hash of type+nick+text of the first <count> messages>": changes if any earlier message
// (e.g. a locked one that got decrypted) changes
export const prefixHash = (list, c) => {
  const h = createHash('sha1')
  for (let i = 0; i < c; i++) h.update(`${list[i].type}|${list[i].nickname}|${list[i].text}\n`)
  return h.digest('hex').slice(0, 8)
}
export const cursorOf = list => `${list.length}.${prefixHash(list, list.length)}`
export const line = m => {
  const t = `[${hhmm(m.time)}] ${cleanNick(m.nickname)}${m.self ? '*' : ''}:`
  if (m.type === 'locked') return `${t} <locked: key needed>`
  if (m.type === 'key-request') return `${t} <requests room key>`
  return `${t} ${clean(m.text).trim()}`
}
export const isPlaceholder = m => (!m.nickname || m.nickname === 'Ninja Bob') && m.type === 'message' && /^Start a conversation by entering your message below!?$/.test((m.text ?? '').trim())

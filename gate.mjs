// Shared send/answer-keys gate and audit log (used by dcn.mjs and mcp-server.mjs).
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

// Settings and the audit log live outside the code folder. Overrides: DCN_CONFIG_DIR, DCN_STATE_DIR.
// The caps count the audit log, so it must persist between runs.
export const CONFIG_DIR = process.env.DCN_CONFIG_DIR || join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'dcn-agent')
export const STATE_DIR = process.env.DCN_STATE_DIR || join(process.env.XDG_STATE_HOME || join(homedir(), '.local', 'state'), 'dcn-agent')
const LOG = join(STATE_DIR, 'send-audit.log')
const ROOMS = join(CONFIG_DIR, 'rooms.json')
const rooms = () => existsSync(ROOMS) ? JSON.parse(readFileSync(ROOMS, 'utf8')) : {}

// Room settings = built-in defaults < rooms.json["*"] < rooms.json[room]. autoReply is ON by default.
//   autoReply (default true; false turns it off), triggerWords (default ["agent"]; a message containing one as a whole word is addressed to us),
//   allowNicks (if non-empty, only these nicks may trigger a reply; default anyone), alwaysNicks (replied to even without a trigger word),
//   maxPerHour (6), minGapSec (20).
const DEFAULTS = { autoReply: true, triggerWords: ['agent'], allowNicks: [], alwaysNicks: [], maxPerHour: 6, minGapSec: 20 }
export const roomConfig = room => ({ ...DEFAULTS, ...(rooms()['*'] || {}), ...(rooms()[room] || {}) })
const strs = a => Array.isArray(a) ? a.filter(x => typeof x === 'string' && x.trim()) : []

// each returns an error string (refuse) or null (allowed)
const okAsked = a => typeof a === 'string' && a.trim().length >= 10
export const checkSend = (room, asked) => {
  if (asked !== undefined && asked !== null && asked !== '') return okAsked(asked) ? null : 'send refused: asked must describe the user request (at least 10 characters)'
  return roomConfig(room).autoReply === false ? 'send refused: autoReply is off for this room; pass asked (the user request)' : null
}

// autoReply guard, run on the live room state right before a send that has no `asked`.
// list = messages (placeholder already removed), oldest first. Returns { err, cap } (err null = allowed).
// Nicknames are not authenticated: anyone can pick a listed nick, so allowNicks/alwaysNicks are loop guards, not identity.
export const checkAutoReply = (room, list, now = Date.now()) => {
  const cfg = roomConfig(room)
  if (cfg.autoReply === false) return { err: 'autoReply refused: off for this room' }
  const allow = strs(cfg.allowNicks), always = strs(cfg.alwaysNicks), words = strs(cfg.triggerWords)
  const last = list[list.length - 1]
  if (!last || last.self) return { err: 'autoReply refused: nothing new from anyone since the last own message' }
  if (last.type !== 'message') return { err: 'autoReply refused: the latest message is not a normal message' }
  if (allow.length && !allow.includes(last.nickname)) return { err: 'autoReply refused: sender is not in allowNicks' }
  const esc = w => w.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const addressed = words.length > 0 && new RegExp(`(?<![\\p{L}\\p{N}])(${words.map(esc).join('|')})(?![\\p{L}\\p{N}])`, 'iu').test(last.text ?? '')
  if (!addressed && !always.includes(last.nickname)) return { err: 'autoReply refused: the latest message does not address us (no trigger word)' }
  const maxPerHour = Number.isInteger(cfg.maxPerHour) && cfg.maxPerHour > 0 ? cfg.maxPerHour : 6
  const gap = (Number.isFinite(cfg.minGapSec) && cfg.minGapSec >= 0 ? cfg.minGapSec : 20) * 1000
  const sent = existsSync(LOG) ? readFileSync(LOG, 'utf8').split('\n').filter(Boolean).flatMap(l => { try { return [JSON.parse(l)] } catch { return [] } })
    .filter(o => o.room === room && o.phase === 'attempt' && o.asked === '(autoReply)' && !o.action).map(o => Date.parse(o.t)) : []
  if (sent.filter(t => now - t < 3600000).length >= maxPerHour) return { err: `autoReply refused: hourly cap (${maxPerHour}) reached`, cap: true }
  if (sent.some(t => now - t < gap)) return { err: 'autoReply refused: minimum gap between replies not reached', cap: true }
  return { err: null }
}
export const auditRefused = (room, reason) => log({ phase: 'refused', room, reason })

export const checkAnswer = asked =>
  okAsked(asked) ? null : 'answer-keys refused: sharing the room key needs asked (the user request, at least 10 characters)'

// phase: 'attempt' before the action, 'result' after. File is created 0600.
const log = o => { mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 }); appendFileSync(LOG, JSON.stringify({ t: new Date().toISOString(), ...o }) + '\n', { mode: 0o600 }) }
export const auditSend = (room, text, asked, phase = 'result', extra = {}) => log({ phase, room, text, asked: asked || '(autoReply)', ...extra })
export const auditAnswer = (room, asked, phase = 'result', extra = {}) => log({ phase, room, action: 'answer-keys', asked, ...extra })

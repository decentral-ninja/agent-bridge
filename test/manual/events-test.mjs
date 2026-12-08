// Two-client test for DCN_READ=events / DCN_SEND=chat-add. Throwaway rooms on prod (never deleted).
// RUN: DCN_CHROME=$HOME/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome PLAYWRIGHT_BROWSERS_PATH=$HOME/.cache/ms-playwright node events-test.mjs
import { open } from '../../bridge.mjs'
import { mkdtempSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const tmp = mkdtempSync(join(here, 'prof-'))
const rid = Math.random().toString(36).slice(2, 8)
const results = []
const rec = (id, name, ok, ev) => { results.push({ id, name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${name}${ev ? ' | ' + ev : ''}`) }
const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/
const viaEv = l => l.length > 0 && l.every(m => m.via === 'events' && (m.time === null || ISO.test(m.time)))
const viaEvT = l => l.length > 0 && l.every(m => m.via === 'events' && ISO.test(m.time))
let lastPath = null
const sleep = ms => new Promise(r => setTimeout(r, ms))
const rd = async (c, mode) => { process.env.DCN_READ = mode; try { return await c.read() } finally { delete process.env.DCN_READ } }
const snd = async (c, mode, text) => { process.env.DCN_SEND = mode; try { const r = await c.send(text); lastPath = c.lastSendPath; return r } finally { delete process.env.DCN_SEND } }
const until = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await sleep(500) } return null }
const brief = l => l.map(m => `${m.type}:${m.nickname}${m.self ? '*' : ''}:${(m.text ?? '∅').slice(0, 30)}`)
const norm = l => l.map(m => ({ type: m.type, nickname: m.nickname, self: m.self, text: (m.text ?? '').trim() }))
const same = (a, b) => JSON.stringify(norm(a)) === JSON.stringify(norm(b))
// page-side tap: collects { ts, uid } for each message-rendered event
const tap = c => c.page.evaluate(() => { window.__ev = []; document.addEventListener('message-rendered', e => { const m = e.detail.message; window.__ev.push((m.getAttribute('timestamp') || '?') + '/' + (m.getAttribute('uid') || '?') + '/' + m.getAttribute('class')) }, true) })
const evs = c => c.page.evaluate(() => window.__ev)
const chatEl = c => c.page.evaluateHandle(() => { const f = r => { for (const e of r.querySelectorAll('*')) { if (e.tagName === 'C-CHAT') return e; const x = e.shadowRoot && f(e.shadowRoot); if (x) return x } return null }; return f(document) })
const lastTextObj = (c, i = -1) => c.page.evaluate(async idx => {
  const els = []; const walk = (r, n) => { for (const e of r.querySelectorAll('*')) { if (e.tagName === 'CHAT-M-MESSAGE' && !n) els.push(e); if (e.shadowRoot) walk(e.shadowRoot, n || e.tagName === 'CHAT-M-MESSAGE') } }
  walk(document, false)
  const e = els.at(idx); if (!e) return null
  const t = await e.textObj
  return { uid: t.uid, timestamp: t.timestamp, encrypted: !!t.encrypted, isSelf: t.isSelf, deleted: !!t.deleted, nickname: t.nickname }
}, i)
const newKey = (c, active) => c.page.evaluate(async active => {
  const el = (() => { const f = r => { for (const e of r.querySelectorAll('*')) { if (e.tagName === 'C-CHAT') return e; const x = e.shadowRoot && f(e.shadowRoot); if (x) return x } return null }; return f(document) })()
  return new Promise(resolve => el.dispatchEvent(new CustomEvent('yjs-set-new-key', { detail: { resolve, setActiveRoomDefaultKey: active }, bubbles: true, composed: true })))
}, active)
const setKey = (c, keyContainer) => c.page.evaluate(async kc => {
  const el = (() => { const f = r => { for (const e of r.querySelectorAll('*')) { if (e.tagName === 'C-CHAT') return e; const x = e.shadowRoot && f(e.shadowRoot); if (x) return x } return null }; return f(document) })()
  const r = await new Promise(resolve => el.dispatchEvent(new CustomEvent('yjs-set-key', { detail: { resolve, keyContainer: kc, setActiveRoomDefaultKey: true }, bubbles: true, composed: true })))
  return !r.error
}, keyContainer)

const clients = []
const mk = async (room, nick, name) => { const c = await open(room, { nickname: nick, profile: join(tmp, name) }); clients.push(c); return c }

try {
  // ---------- a: live plain message, identical nicknames
  const R1 = `bridge-evt-${rid}-a`
  const A = await mk(R1, 'same-nick', 'A'), B = await mk(R1, 'same-nick', 'B')
  await tap(A); await tap(B)
  const msgs = ['a1 hello', 'a2 world', 'a3 amp & "q" 3', 'a4 line', 'a5 end']
  for (const t of msgs) { await B.send(t) }
  await until(async () => (await rd(A, 'events')).filter(m => msgs.includes(m.text)).length >= msgs.length)
  const aEv = (await rd(A, 'events')).filter(m => /^a\d /.test(m.text ?? '')), aDom = (await rd(A, 'dom')).filter(m => /^a\d /.test(m.text ?? ''))
  const bEv = (await rd(B, 'events')).filter(m => /^a\d /.test(m.text ?? ''))
  const aEvents = await evs(A)
  const dupe = aEvents.length !== new Set(aEvents).size
  rec('a', 'plain live: 5 msgs from B arrive at A once, in order, none missed, all via events with ISO time', aEv.length === 5 && viaEvT(aEv) && viaEvT(bEv) && aEv.every((m, i) => m.text === msgs[i]), brief(aEv).join(' || '))
  rec('a', 'self correct with identical nicknames (A: self=false, B: self=true, events)', aEv.every(m => !m.self) && bEv.length === 5 && bEv.every(m => m.self), `A self:${aEv.map(m => m.self)} B self:${bEv.map(m => m.self)}`)
  console.log('INFO dom-mode self flags: '+`DOM A self:${aDom.map(m => m.self)} B self:${(await rd(B, 'dom')).filter(m => /^a\d /.test(m.text ?? '')).map(m => m.self)} (info only)`)
  rec('a', 'events vs dom text/type/nick equal (except self if dom differs)', JSON.stringify(norm(aEv).map(m => [m.type, m.nickname, m.text])) === JSON.stringify(norm(aDom).map(m => [m.type, m.nickname, m.text])), `events=${brief(aEv).join('|')} dom=${brief(aDom).join('|')}`)
  rec('a', 'message-rendered fired exactly once per message (no duplicate timestamp/uid)', !dupe, `events seen: ${aEvents.length}, unique ${new Set(aEvents).size}`)

  // ---------- b: encrypted room, key on both
  const R2 = `bridge-evt-${rid}-b`
  const A2 = await mk(R2, 'agent-A', 'A2'), B2 = await mk(R2, 'tester-B', 'B2')
  await tap(A2); await tap(B2)
  const k = await newKey(A2, true)
  const kcont = k.newKey || k.keyContainers
  const okSet = k.error ? false : await setKey(B2, k.newKey)
  await sleep(1500)
  await A2.send('b1 secret from A')
  const gotB = await until(async () => (await rd(B2, 'events')).find(m => m.text === 'b1 secret from A'))
  const bList = await rd(B2, 'events'), bDom = await rd(B2, 'dom')
  const to = await lastTextObj(A2)
  rec('b', 'key created on A, set on B (events yjs-set-new-key/yjs-set-key), message encrypted', !k.error && okSet && to?.encrypted === true, `keyErr=${!!k.error} setOnB=${okSet} encrypted=${to?.encrypted}`)
  rec('b', 'plaintext arrives live at B via yjs-decrypt (events)', !!gotB && gotB.via === 'events' && ISO.test(gotB.time) && gotB.type === 'message' && !gotB.self, brief(bList).join(' || '))
  rec('b', 'events == dom on encrypted room', same(bList.filter(m => m.text === 'b1 secret from A'), bDom.filter(m => m.text === 'b1 secret from A')), `dom=${brief(bDom).join('|')}`)

  // ---------- c: A has key, C does not
  const R3 = `bridge-evt-${rid}-c`
  const A3 = await mk(R3, 'agent-A', 'A3'), C3 = await mk(R3, 'tester-C', 'C3')
  await tap(A3); await tap(C3)
  await newKey(A3, true); await sleep(1500)
  await A3.send('c1 locked until key')
  const lock = await until(async () => { const l = await rd(C3, 'events'); return l.find(m => m.type === 'locked') ? l : null })
  const lockDom = await rd(C3, 'dom')
  rec('c', 'no key: C sees type=locked (events), same as dom', !!lock && lock.some(m => m.type === 'locked' && m.text === null && m.via === 'events' && ISO.test(m.time)) && lockDom.some(m => m.type === 'locked'), `events=${brief(lock || [])} dom=${brief(lockDom)}`)
  const asked = await C3.requestKey()
  await until(async () => (await rd(A3, 'events')).some(m => m.type === 'key-request'), 30000)
  const aSees = await rd(A3, 'events'), aSeesDom = await rd(A3, 'dom')
  rec('c', 'key-request message appears at A (type key-request, events and dom)', asked && aSees.some(m => m.type === 'key-request') && aSeesDom.some(m => m.type === 'key-request'), `events=${brief(aSees)} dom=${brief(aSeesDom)}`)
  const beforeHash = JSON.stringify(norm(await rd(C3, 'events')))
  await C3.page.evaluate(() => { window.__ren = 0; document.addEventListener('message-rendered', () => window.__ren++, true) })
  const ans = await A3.answerKeyRequests()
  const unl = await until(async () => (await rd(C3, 'events')).find(m => m.text === 'c1 locked until key'), 45000)
  const afterHash = JSON.stringify(norm(await rd(C3, 'events')))
  const ren = await C3.page.evaluate(() => window.__ren)
  rec('c', 'after A answers (test clients only) C message becomes plaintext, list changes (watcher prefix hash path)', !!unl && unl.via === 'events' && unl.type === 'message' && beforeHash !== afterHash, `answered=${JSON.stringify(ans)} after=${brief(await rd(C3, 'events')).join(' || ')} renderEvents=${ren}`)
  rec('c', 'events == dom after unlock', same((await rd(C3, 'events')).filter(m => m.text === 'c1 locked until key'), (await rd(C3, 'dom')).filter(m => m.text === 'c1 locked until key')), '')

  // ---------- d: deleted
  await A3.send('d1 to be deleted')
  await until(async () => (await rd(C3, 'events')).find(m => m.text === 'd1 to be deleted'))
  const t = await lastTextObj(A3)
  const evBefore = (await rd(C3, 'events')).length
  await A3.page.evaluate(async d => {
    const f = r => { for (const e of r.querySelectorAll('*')) { if (e.tagName === 'C-CHAT') return e; const x = e.shadowRoot && f(e.shadowRoot); if (x) return x } return null }
    f(document).dispatchEvent(new CustomEvent('chat-delete', { detail: d, bubbles: true, composed: true }))
  }, { uid: t.uid, timestamp: t.timestamp })
  let sawDel = null, sawDelDom = null
  for (let i = 0; i < 12 && !(sawDel && sawDelDom); i++) {
    const e = await rd(C3, 'events'), d = await rd(C3, 'dom')
    if (!sawDel && e.some(m => m.text === 'Message got deleted!' && m.via === 'events')) sawDel = brief(e)
    if (!sawDelDom && d.some(m => m.text === 'Message got deleted!')) sawDelDom = brief(d)
    await sleep(250)
  }
  await sleep(4500)
  const gone = (await rd(C3, 'events')).length < evBefore
  rec('d', 'deleted message shows "Message got deleted!" with via=events (and in dom)', !!sawDel && !!sawDelDom, `events=${sawDel ? 'saw placeholder' : 'no placeholder seen'} dom=${sawDelDom ? 'saw placeholder' : 'no placeholder seen'}; element removed after ~3s: ${gone}`)

  // ---------- e: chat-add send
  const sent1 = await snd(A2, 'chat-add', 'e1 via chat-add encrypted')
  const gotE = await until(async () => (await rd(B2, 'events')).find(m => m.text === 'e1 via chat-add encrypted'))
  const eo = await lastTextObj(A2)
  const aOwn = (await rd(A2, 'events')).find(m => m.text === 'e1 via chat-add encrypted')
  rec('e', 'chat-add send returns true, appears at A as own (self), encrypted when key active', sent1 === true && lastPath === 'chat-add' && aOwn?.via === 'events' && aOwn.self && eo.encrypted === true, `send=${sent1} path=${lastPath} encrypted=${eo.encrypted} Aself=${aOwn?.self}`)
  rec('e', 'B sees it decrypted, attributed to A (nick agent-A), self=false', !!gotE && gotE.nickname === 'agent-A' && gotE.self === false, JSON.stringify(gotE))
  const sentPlain = await snd(A, 'chat-add', 'e2 via chat-add plain')
  const gotP = await until(async () => (await rd(B, 'events')).find(m => m.text === 'e2 via chat-add plain'))
  const po = await lastTextObj(A)
  rec('e', 'chat-add send in plain room works, not encrypted', sentPlain === true && lastPath === 'chat-add' && !!gotP && po.encrypted === false, `send=${sentPlain} encrypted=${po.encrypted}`)
  const sentTa = await snd(A2, 'textarea', 'e3 via textarea')
  const gotT = await until(async () => (await rd(B2, 'dom')).find(m => m.text === 'e3 via textarea'))
  rec('e', 'textarea send still works (default path)', sentTa === true && lastPath === 'textarea' && !!gotT, `send=${sentTa} path=${lastPath}`)
  // textarea clear check: chat-add must not leave text in the real textarea
  const taVal = await A2.page.evaluate(() => document.querySelector('textarea')?.value ?? '')
  rec('e', 'chat-add leaves textarea untouched', taVal.length === 0, `textarea value len=${taVal.length} (info)`)
  // dedupe check: count e1 occurrences
  const cnt = (await rd(B2, 'events')).filter(m => m.text === 'e1 via chat-add encrypted').length
  rec('e', 'chat-add message delivered exactly once', cnt === 1, `count=${cnt}`)

  // ---------- f: key request via events instead of DOM clicks
  const R4 = `bridge-evt-${rid}-f`
  const A4 = await mk(R4, 'agent-A', 'A4'), D4 = await mk(R4, 'tester-D', 'D4')
  await newKey(A4, true); await sleep(1500)
  await A4.send('f1 locked for D')
  await until(async () => (await rd(D4, 'events')).some(m => m.type === 'locked'))
  const fr = await D4.page.evaluate(async () => {
    const f = (r, tag) => { for (const e of r.querySelectorAll('*')) { if (e.tagName === tag) return e; const x = e.shadowRoot && f(e.shadowRoot, tag); if (x) return x } return null }
    const els = []; const walk = (r, n) => { for (const e of r.querySelectorAll('*')) { if (e.tagName === 'CHAT-M-MESSAGE' && !n) els.push(e); if (e.shadowRoot) walk(e.shadowRoot, n || e.tagName === 'CHAT-M-MESSAGE') } }
    walk(document, false)
    for (const e of els) {
      const t = await e.textObj
      if (!t.encrypted) continue
      f(document, 'C-CHAT').dispatchEvent(new CustomEvent('chat-add', { detail: { type: 'key-request', noDefaultEncryption: true, key: { public: t.encrypted.public, ...t.encrypted.key }, replyToTextObj: t }, bubbles: true, cancelable: true, composed: true }))
      return true
    }
    return false
  })
  const fok = await until(async () => (await rd(A4, 'events')).some(m => m.type === 'key-request'), 30000)
  rec('f', 'key request via chat-add{type:key-request} event is recognised by A as key-request', fr && !!fok, `dispatched=${fr} A sees=${brief(await rd(A4, 'events'))}`)
  const ans4 = await A4.answerKeyRequests()
  const unl4 = await until(async () => (await rd(D4, 'events')).find(m => m.text === 'f1 locked for D'), 45000)
  rec('f', 'answer via existing DOM click unlocks D (answer via events NOT implemented: needs yjs-share-key + chat-add key-answer; DOM click kept)', !!unl4, `answered=${JSON.stringify(ans4)}`)
} catch (e) {
  console.log('ERROR', e.stack)
  results.push({ id: 'x', name: 'exception', ok: false })
} finally {
  for (const c of clients) await c.close().catch(() => {})
  console.log(`rooms: bridge-evt-${rid}-{a,b,c,f} (kept)`)
  console.log(`${results.filter(r => r.ok).length}/${results.length} passed`)
  process.exit(results.every(r => r.ok) ? 0 : 1)
}

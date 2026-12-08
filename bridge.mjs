// DCN agent bridge: drives the real decentral.ninja client in a persistent browser profile.
// Keys/identity live in the profile dir, so the agent keeps its identity across runs.
import { chromium } from 'playwright'

const CHROME = process.env.DCN_CHROME || undefined // optional override binary; default is Playwright's full Chromium (npx playwright install --no-shell chromium)
const WS = process.env.DCN_WS || 'wss://heroku.decentral.ninja/?keep-alive=432000000,wss://websocket.peerweb.site/?keep-alive=432000000,wss://websocket-two.peerweb.site/?keep-alive=432000000'
const RTC = process.env.DCN_RTC || 'wss://webrtc-two.peerweb.site,wss://webrtc.peerweb.site'
const BASE = process.env.DCN_BASE || 'https://decentral.ninja/'

// channel 'chromium' = full Chromium, not the headless shell (which crashes the page after a few incoming messages); DCN_CHROME, when set, is used instead
export const openContext = (profile = process.env.HOME + '/.cache/dcn-agent-profile', { headless = true } = {}) =>
  chromium.launchPersistentContext(profile, { headless, ...(CHROME ? { executablePath: CHROME } : { channel: 'chromium' }), args: process.env.DCN_NO_SANDBOX === '1' ? ['--no-sandbox'] : [], viewport: { width: 1000, height: 800 } })
    .catch(e => { throw !CHROME && /Executable doesn't exist/.test(e.message) ? new Error(e.message + '\nInstall full Chromium: npx playwright install --no-shell chromium', { cause: e }) : e })

// pass `context` to reuse an open browser context (one page per room, close() then closes only that page)
export async function open (room, { nickname = 'agent-claude', profile, headless = true, context } = {}) {
  const ctx = context || await openContext(profile, { headless })
  const page = context ? await ctx.newPage() : (ctx.pages()[0] || await ctx.newPage())
  await page.goto(`${BASE}?page=/chat&room=${encodeURIComponent(room)}&websocket-url=${encodeURIComponent(WS)}&webrtc-url=${encodeURIComponent(RTC)}`, { waitUntil: 'networkidle' })
  // first visit of a profile shows a nickname dialog
  const nick = page.locator('input[type=text]:visible').first()
  await nick.waitFor({ timeout: 8000 }).catch(() => {})
  if (await page.getByText('Change your nickname').isVisible().catch(() => false)) {
    await nick.fill(nickname)
    await nick.press('Enter')
    await page.waitForTimeout(1000)
  }
  await page.locator('textarea:visible').first().waitFor({ timeout: 20000 })
  const api = {
    page,
    close: () => context ? page.close() : ctx.close(),
    // returns decrypted messages as rendered by the app, oldest first
    // DCN_READ=dom (default): scrape what the app rendered. DCN_READ=events: ask the app's own message objects
    // (textObj via the chat-m-message element, decrypt via its 'yjs-decrypt' event); self is uid-based there.
    // Any single message the events path cannot read falls back to the DOM record for that message.
    read: () => page.evaluate(async mode => {
      const els = []
      const walk = (root, nested) => { for (const e of root.querySelectorAll('*')) {
        if (e.tagName === 'CHAT-M-MESSAGE' && !nested) els.push(e)
        if (e.shadowRoot) walk(e.shadowRoot, nested || e.tagName === 'CHAT-M-MESSAGE') } }
      walk(document, false)
      const find = (r, sel) => { const f = x => x.querySelector(sel) || [...x.querySelectorAll('*')].map(y => y.shadowRoot && f(y.shadowRoot)).find(Boolean); return f(r) }
      const domRecord = e => {
        const r = e.shadowRoot || e
        const q = s => r.querySelector(s)
        const type = find(r, 'chat-a-key-request-message') ? 'key-request' : find(r, 'chat-a-key-request-button') ? 'locked' : 'message'
        return {
          type,
          nickname: q('chat-a-nick-name')?.getAttribute('nickname') ?? null,
          self: q('chat-a-nick-name')?.hasAttribute('self') ?? false,
          text: q('.text')?.innerText ?? null,
          time: q('time')?.textContent ?? null,
          via: 'dom'
        }
      }
      // circuit breaker: after the first timeout in this read, the remaining messages go straight to the DOM path
      let broken = false
      const limit = (p, ms) => { if (broken) throw new Error('events path disabled for this read'); return Promise.race([p, new Promise((resolve, reject) => setTimeout(() => { broken = true; reject(new Error('timeout')) }, ms))]) }
      const eventRecord = async e => {
        const t = await limit(e.textObj, 3000)
        if (!t || typeof t !== 'object') throw new Error('no textObj')
        if (t.deleted) return { type: 'message', nickname: null, self: false, text: 'Message got deleted!', time: null, via: 'events' }
        const nick = t.updatedNickname ?? t.nickname ?? null
        if (nick !== null && typeof nick !== 'string') throw new Error('bad nickname')
        const rec = { type: 'message', nickname: nick, self: !!t.isSelf, text: typeof t.text === 'string' ? t.text : null, time: t.timestamp ? new Date(t.timestamp).toISOString() : null, via: 'events' }
        if (t.type === 'key-request') { rec.type = 'key-request'; return rec }
        if (t.encrypted) {
          rec.type = 'locked'
          const key = await limit(e.keyContainer, 3000)
          if (key) {
            const { decrypted } = await limit(new Promise(resolve => e.dispatchEvent(new CustomEvent('yjs-decrypt', { detail: { resolve, encrypted: t.encrypted, key, uid: t.uid }, bubbles: true, cancelable: true, composed: true }))), 5000)
            if (decrypted && !decrypted.error && typeof decrypted.text === 'string') {
              rec.type = 'message'
              try { const o = JSON.parse(decrypted.text); rec.text = typeof o?.text === 'string' ? o.text : decrypted.text } catch { rec.text = decrypted.text }
            }
          }
          if (rec.type === 'locked') rec.text = null
        }
        return rec
      }
      return Promise.all(els.map(async e => {
        if (mode === 'events') { try { return await eventRecord(e) } catch {} }
        return domRecord(e)
      }))
    }, process.env.DCN_READ === 'events' ? 'events' : 'dom'),
    // calls cb() whenever the app renders a message (its own 'message-rendered' event: new, synced or decrypted ones);
    // cb only signals, re-read with read(). Fires for history on load too.
    onMessageRendered: async cb => {
      await page.exposeFunction('__dcnRendered', () => { try { cb() } catch {} })
      await page.evaluate(() => document.addEventListener('message-rendered', () => window.__dcnRendered(), true))
    },
    // ask the room for the key of the first locked (undecryptable) message; a key holder must answer
    requestKey: async () => {
      const btn = page.locator('chat-a-key-request-button')
      if (!await btn.count()) return false
      await btn.first().dispatchEvent('click')
      return true
    },
    // key holder only: answer pending key requests (hands over the room key, so only on explicit ask).
    // Skips requests posted by this client itself; optional nick = answer only that requester.
    // Re-counts after every click and stops if the pending count does not drop. Returns { count, nicks }.
    answerKeyRequests: async ({ nick } = {}) => {
      const sel = page.locator('chat-a-key-request-message:not([answered])')
      const infos = async () => {
        const n = await sel.count(), out = []
        for (let i = 0; i < n; i++) out.push(await sel.nth(i).evaluate(el => {
          let n = el
          while (n && n.tagName !== 'CHAT-M-MESSAGE') n = n.parentNode instanceof ShadowRoot ? n.parentNode.host : n.parentNode
          const nn = (n?.shadowRoot || n)?.querySelector('chat-a-nick-name')
          return { nick: nn?.getAttribute('nickname') ?? null, self: nn?.hasAttribute('self') ?? false }
        }).catch(() => null))
        return out
      }
      const nicks = []
      for (let guard = 0; guard < 20; guard++) {
        const list = await infos()
        const idx = list.findIndex(x => x && !x.self && (!nick || x.nick === nick))
        if (idx < 0) break
        await sel.nth(idx).dispatchEvent('click')
        await page.waitForTimeout(1500)
        if ((await infos()).length >= list.length) break // count did not drop
        nicks.push(list[idx].nick)
      }
      return { count: nicks.length, nicks }
    },
    // key handling: keys live in the profile; import a key file Jerry exported from his client (download icon in key dialog)
    importKey: async file => {
      await page.getByText('No active key').first().click({ force: true }).catch(() => page.getByText('Select a key').first().click({ force: true }))
      await page.waitForTimeout(2500)
      const fc = page.waitForEvent('filechooser')
      await page.getByText('Upload key textfile').first().click({ force: true })
      await (await fc).setFiles(file)
      await page.waitForTimeout(4000)
      await page.getByText('close', { exact: true }).first().click({ force: true }).catch(() => {})
      await page.waitForTimeout(2000)
    },
    // returns true once an own message with this text shows up (waits up to ~5s)
    // DCN_SEND=textarea (default): type into the textarea. DCN_SEND=chat-add: dispatch the app's 'chat-add' event on its
    // chat controller (as the input does); textarea is used only if no c-chat exists (nothing was dispatched);
    // an exception during dispatch returns false without resending. api.lastSendPath says which path ran.
    send: async text => {
      const own = async () => (await api.read()).filter(m => m.self && (m.text ?? '').trim() === text.trim()).length
      const before = await own()
      let sent = false
      api.lastSendPath = 'textarea'
      if (process.env.DCN_SEND === 'chat-add') {
        // false = no c-chat found, nothing dispatched -> textarea; an exception is unknown state -> never resend
        let r
        try {
          r = await page.evaluate(t => {
            const find = root => { for (const e of root.querySelectorAll('*')) { if (e.tagName === 'C-CHAT') return e; const r = e.shadowRoot && find(e.shadowRoot); if (r) return r } return null }
            const el = find(document)
            if (!el) return false
            el.dispatchEvent(new CustomEvent('chat-add', { detail: { input: { value: t }, clear: false }, bubbles: true, cancelable: true, composed: true }))
            return true
          }, text)
        } catch { api.lastSendPath = 'chat-add'; return false }
        if (r === true) { sent = true; api.lastSendPath = 'chat-add' }
      }
      if (!sent) {
        const ta = page.locator('textarea:visible').first()
        await ta.click()
        await ta.fill(text)
        await page.keyboard.press('Enter')
      }
      for (let i = 0; i < 10; i++) { await page.waitForTimeout(500); if (await own() > before) return true }
      return false
    }
  }
  return api
}

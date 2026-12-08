#!/usr/bin/env node
// Prints each new line of the watch event log (counts only, no chat text). Run under Claude Code's Monitor tool.
import { closeSync, existsSync, mkdirSync, openSync, readSync, statSync, watchFile, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const file = join(process.env.DCN_WATCH_DIR || join(homedir(), '.cache', 'dcn-watch'), 'events.log')
mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
if (!existsSync(file)) writeFileSync(file, '', { mode: 0o600 })
let pos = statSync(file).size, buf = ''
const pump = () => {
  const size = statSync(file).size
  if (size < pos) pos = 0
  if (size === pos) return
  const fd = openSync(file, 'r'), b = Buffer.alloc(size - pos)
  readSync(fd, b, 0, b.length, pos); closeSync(fd)
  pos = size; buf += b.toString('utf8')
  const lines = buf.split('\n'); buf = lines.pop()
  for (const l of lines) if (l) console.log(l)
}
watchFile(file, { interval: 1000 }, pump)

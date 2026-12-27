import { chromium } from 'playwright-core'
import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'

export async function executable() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH
  if (existsSync(chromium.executablePath())) return chromium.executablePath()
  const cache = path.join(homedir(), '.cache/ms-playwright')
  const folders = await readdir(cache).catch(() => [])
  for (const dir of folders.reverse()) {
    const binary = path.join(cache, dir, 'chrome-headless-shell-linux64/chrome-headless-shell')
    if (existsSync(binary)) return binary
  }
  return ['/usr/bin/chromium', '/usr/bin/google-chrome'].find(existsSync)
}

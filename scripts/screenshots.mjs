import { chromium } from 'playwright-core'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { executable } from './chromium.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const runtime = await mkdtemp(path.join(tmpdir(), 'viewer-shots-'))
const cli = path.join(root, 'plugins/codex-context/dist/context.cjs')
const env = {
  ...process.env,
  CODEX_HOME: path.join(runtime, 'empty'),
  CODEX_CONTEXT_RUNTIME: path.join(runtime, 'server'),
}
delete env.CODEX_THREAD_ID
const run = (...args) =>
  execFileSync(process.execPath, [cli, ...args, '--demo'], { env, encoding: 'utf8', timeout: 15000 })
let browser
try {
  await mkdir(path.join(root, 'docs'), { recursive: true })
  browser = await chromium.launch({ headless: true, executablePath: await executable() })
  const { url } = JSON.parse(run('open', '--no-open', '--port', '0', '--json'))
  for (const [name, width, height, theme] of [
    ['context', 1520, 1334, 'light'],
    ['overview', 1520, 1134, 'dark'],
    ['panel', 1080, 788, 'light'],
    ['fleet', 1520, 1290, 'light'],
    ['browser', 1450, 880, 'light'],
    ['activity', 1450, 1114, 'dark'],
  ]) {
    const dest = new URL(url)
    const query = new URLSearchParams(dest.hash.slice(1))
    if (query.get('session') !== 'example-0') throw Error('Expected demo URL')
    if (name === 'overview') query.delete('session')
    if (['panel', 'fleet'].includes(name)) query.set('tab', name)
    dest.hash = query.toString()
    const page = await browser.newPage({
      viewport: { width, height },
      colorScheme: theme,
      locale: 'zh-CN',
      reducedMotion: 'reduce',
    })
    await page.goto(dest.toString())
    await page.locator('.demo-tag').waitFor()
    await page
      .locator(name === 'overview' ? '.session-card' : name === 'fleet' ? '.agent-node' : '#browser')
      .first()
      .waitFor()
    if (name === 'context') {
      await page.locator('#timeline').getByRole('button', { name: '总览' }).click()
      await page.locator('.category-name').last().click()
    }
    if (name === 'panel') {
      await page.locator('.category-name').nth(5).click()
    }
    if (name === 'browser') {
      await page.locator('.category-name').last().click()
      await page.locator('.item-button').filter({ hasText: 'apply_patch' }).first().click()
      await page.locator('.item-detail pre').first().waitFor()
      await page.locator('.browser-scroll').evaluate((el) => el.scrollTo(0, 330))
      await page.locator('#timeline').getByRole('button', { name: '增量' }).click()
      await page.locator('.main-context').evaluate((el) => el.scrollIntoView({ block: 'start' }))
    }
    if (name === 'activity') {
      await page.locator('#files .chips button').filter({ hasText: '写入' }).click()
      await page.locator('#files .fold-title').first().click()
      await page.locator('#files .body-view pre').first().waitFor()
      await page.locator('#commands .chips button').filter({ hasText: '失败' }).click()
      await page.locator('.command-line .fold-title').first().click()
      await page.locator('.command-body .body-view pre').first().waitFor()
      await page.locator('.activity-grid').evaluate((el) => el.scrollIntoView({ block: 'start' }))
    }
    await page.mouse.move(0, 0)
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(200)
    if ((await page.locator('.demo-tag').innerText()) !== '演示') throw Error('Expected synthetic data')
    await page.screenshot({ path: path.join(root, 'docs', name + '.png'), animations: 'disabled' })
    console.log('docs/' + name + '.png')
    await page.close()
  }
} finally {
  await browser?.close()
  try {
    run('stop')
  } catch {}
  await rm(runtime, { recursive: true, force: true })
}

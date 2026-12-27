import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { executable } from './chromium.mjs'
import { mkdtemp, writeFile, readFile, appendFile, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { request } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'

const root = fileURLToPath(new URL('..', import.meta.url))
const cli = path.join(root, 'plugins/codex-context/dist/context.cjs')
const runtime = await mkdtemp(path.join(tmpdir(), 'context-e2e-'))
const env = {
  ...process.env,
  CODEX_HOME: path.join(runtime, 'codex'),
  CODEX_CONTEXT_RUNTIME: path.join(runtime, 'server'),
}
delete env.CODEX_THREAD_ID
const run = (...args) =>
  execFileSync(process.execPath, [cli, ...args], { env, encoding: 'utf8', timeout: 20000 }).trim()
let browser
const failures = []
const start = (...extra) => JSON.parse(run('open', '--no-open', '--port', '0', '--json', ...extra))
async function checkBoundaries(url) {
  const { origin, hash } = new URL(url)
  const token = new URLSearchParams(hash.slice(1)).get('key')
  const headers = { authorization: 'Bearer ' + token }
  const read = (route, extra = {}) => fetch(origin + route, { headers: { ...headers, ...extra } })
  assert.equal((await fetch(origin + '/api/catalog')).status, 401)
  assert.equal((await read('/api/catalog', { origin: 'https://example.invalid' })).status, 403)
  assert.equal((await read('/api/stop')).status, 404)
  assert.equal((await read('/api/sessions/missing')).status, 404)
  assert.equal((await read('/api/sessions/example-0/body?id=abc')).status, 404)
  assert.equal((await read('/api/catalog', { authorization: 'Bearer wrong' })).status, 401)
  assert.equal((await read('/api/ping')).status, 200)
  const staticPage = await fetch(origin)
  assert.equal(staticPage.headers.get('cache-control'), 'no-store')
  assert.match(staticPage.headers.get('content-security-policy'), /connect-src 'self'/)
  assert.equal((await staticPage.text()).includes(token), false)
  assert.equal(
    await new Promise((ok, fail) => {
      const req = request(origin + '/api/ping', { headers: { ...headers, Host: 'example.invalid' } }, (res) => {
        res.resume()
        ok(res.statusCode)
      })
      req.on('error', fail)
      req.end()
    }),
    403,
  )
}
async function pageAt(url, width = 1440, height = 950) {
  const page = await browser.newPage({ viewport: { width, height }, colorScheme: 'light' })
  page.setDefaultTimeout(5000)
  page.on('pageerror', (e) => failures.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') failures.push(m.text().slice(0, 100))
  })
  page.on('request', (req) => {
    if (!req.url().startsWith(new URL(url).origin + '/') && !req.url().startsWith('data:'))
      failures.push('External request')
  })
  await page.goto(url)
  await page.waitForFunction(() => !location.hash.includes('key='))
  return page
}
const button = (el, name) => el.getByRole('button', { name, exact: true })
async function fit(page) {
  await page.evaluate(() => document.fonts.ready)
  const over = await page.evaluate(() =>
    Array.from(
      document.querySelectorAll(
        'main,.panel,.stage,.overview-filters,.content,.sidebar,.topbar,.browser-filter,.plot,.command-list,.top-title,.panel-actions,.facts-grid,.composition-key,.category-name,.fact,.session-card,.tabs,.agent-node,.feed-grid,.overview-top',
      ),
    )
      .filter((el) => el.scrollWidth > el.clientWidth + 3)
      .slice(0, 18)
      .map((el) => [el.className, el.scrollWidth, el.clientWidth]),
  )
  assert.deepEqual(over, [], 'overflow at ' + page.viewportSize().width + ': ' + JSON.stringify(over))
}
async function exercise(url) {
  const p = await pageAt(url)
  const ctx = p.locator('#browser'),
    timeline = p.locator('#timeline')
  await ctx.waitFor()
  assert.equal(await ctx.locator('.category-name').count(), 7)
  await fit(p)
  await button(timeline, '总览').click()
  assert.equal(await timeline.locator('.column').count(), 56)
  await timeline.locator('.column').nth(13).hover()
  await p.waitForFunction(() => document.querySelector('.browser-summary').textContent.includes('#14'))
  await p.mouse.move(0, 0)
  await p.waitForFunction(() => document.querySelector('.browser-summary').textContent.includes('下一次'))
  await timeline.locator('.column').nth(33).click()
  await p.mouse.move(0, 0)
  await p.waitForFunction(() => document.querySelector('.browser-summary').textContent.includes('#34'))
  assert.equal(await ctx.locator('.category.expanded').count(), 1)
  await button(timeline, '轮次').click()
  assert.equal(await timeline.locator('.column').count(), 7)
  await button(timeline, '步骤').click()
  await button(timeline, '增量').click()
  await button(timeline, '自适应').click()
  await timeline.locator('select').selectOption('cache')
  await button(timeline, 'DNA').click()
  assert.equal(await button(timeline, '总览').getAttribute('aria-pressed'), 'false')
  await timeline.locator('.chart').press('Home')
  assert.equal(await ctx.locator('select').first().inputValue(), '1')
  await timeline.locator('.chart').press('End')
  assert.equal(await ctx.locator('select').first().inputValue(), '56')
  await timeline.locator('.chart').press('Escape')
  assert.equal(await ctx.locator('select').first().inputValue(), '')
  await timeline.locator('.highlights button').filter({ hasText: '最大回落' }).click()
  await p.waitForFunction(() => document.querySelector('.browser-summary').textContent.includes('#35'))
  await ctx.locator('select').first().selectOption('35')
  await button(ctx, '增量').click()
  assert.ok((await ctx.locator('.category-name').count()) > 0)
  await button(ctx, '比前轮').click()
  await button(ctx, '全量').click()
  await ctx.locator('select').first().selectOption('')
  if ((await ctx.locator('.category-name').last().getAttribute('aria-expanded')) !== 'true')
    await ctx.locator('.category-name').last().click()
  await ctx.locator('.item-button').first().click()
  await ctx.locator('.item-detail pre').first().waitFor()
  assert.equal(await ctx.locator('.detail-block').count(), 2)
  await button(ctx, 'Markdown').first().click()
  await ctx.locator('.markdown').first().waitFor()
  await ctx.locator('.item-line button[title="查看详情"]').first().click()
  await p.locator('dialog .body-view').first().waitFor()
  await p.keyboard.press('Escape')
  await button(ctx, 'DNA').click()
  await ctx.locator('.dna-strip').waitFor()
  await ctx.getByRole('textbox').fill('output')
  await delay(400)
  await ctx.locator('.item-button').first().waitFor()
  await ctx.getByRole('textbox').fill('')
  await delay(250)
  await ctx.locator('.browser-strip .icon-btn').click()
  await ctx.locator('.treemap button').first().click()
  await p.locator('dialog').waitFor()
  await p.keyboard.press('Escape')
  await button(ctx, 'DNA').click()
  await button(p.locator('.jump-links'), '事件').click()
  await p.locator('#events .chips button').filter({ hasText: '压缩' }).click()
  assert.equal(await p.locator('#events .event-row').count(), 1)
  await p.locator('#events .step-link').click()
  await p.mouse.move(0, 0)
  await p.waitForFunction(() => document.querySelector('.browser-summary').textContent.includes('#35'))
  await p.locator('#files .chips button').filter({ hasText: '写入' }).click()
  await p.locator('#files .fold-title').first().click()
  await p.locator('#files .body-view pre').first().waitFor()
  assert.ok((await p.locator('#files .file-path').first().innerText()).includes('/'))
  await p.locator('#commands .chips button').filter({ hasText: '失败' }).click()
  assert.ok((await p.locator('#commands .command-line').count()) > 0)
  await p.locator('#commands .command-line .fold-title').first().click()
  await p.locator('#commands .command-body pre').first().waitFor()
  await p.locator('.programs button').first().click()
  assert.ok(await p.locator('#commands input').inputValue())
  await button(p.locator('.tabs'), '会话记录').click()
  await p.locator('.item-button').first().waitFor()
  await button(p.locator('.tabs'), '编队').click()
  await p.locator('.agent-node').first().waitFor()
  assert.equal(await p.locator('.agent-node').count(), 5)
  assert.ok((await p.locator('.agent-node .strip span').first().boundingBox()).height > 0)
  await p.locator('.agent-node>button:first-child').nth(1).click()
  await p.locator('.jobs .fold-title').first().click()
  await p.locator('.jobs .job').first().waitFor()
  await p.locator('.feed-list button').first().click()
  await p.locator('.feed-detail .body-view').waitFor()
  await fit(p)
  await button(p.locator('.tabs'), '上下文').click()
  await button(p.locator('.tabs'), '精简面板').click()
  await p.locator('.recent-bars button').first().click()
  await p.waitForFunction(() => document.querySelector('.browser-summary').textContent.includes('#49'))
  assert.equal(await p.locator('.sidebar').count(), 0)
  assert.equal(await p.locator('.quick-agents .scroll button').count(), 5)
  await button(p.locator('.recent'), '完整仪表板').click()
  await p.locator('.session-stats').waitFor()
  await button(p.locator('.topbar'), '导出统计').click()
  const [file] = await Promise.all([
    p.waitForEvent('download'),
    p.locator('.export button').filter({ hasText: 'JSON' }).click(),
  ])
  const bytes = await readFile(await file.path(), 'utf8')
  assert.equal(JSON.parse(bytes).steps, 56)
  assert.equal(
    Object.values(JSON.parse(bytes).estimatedParts).reduce((a, b) => a + b, 0),
    JSON.parse(bytes).estimatedContext,
  )
  assert.ok(!bytes.includes('atlas-web'))
  for (const type of ['CSV', 'Markdown']) {
    const [download] = await Promise.all([
      p.waitForEvent('download'),
      p.locator('.export button').filter({ hasText: type }).click(),
    ])
    const text = await readFile(await download.path(), 'utf8')
    assert.ok(text.length > 80)
    assert.ok(!text.includes('atlas-web') && !text.includes('pnpm build'))
    if (type === 'CSV') assert.equal(text.split('\r\n').length, 57)
  }
  await p.keyboard.press('Escape')
  await p.keyboard.press('Control+k')
  await p.locator('dialog input').first().fill('example-2')
  await p.keyboard.press('Enter')
  await p.waitForFunction(() => location.hash.includes('example-2'))
  await p.locator('#timeline').waitFor()
  await button(p.locator('.sidebar'), '上下文洞察').click()
  await p.locator('.overview').waitFor()
  await button(p.locator('.overview-bar'), '全部').click()
  assert.equal(await p.locator('.session-card').count(), 18)
  await button(p.locator('.overview-filters'), '分组').click()
  assert.equal(await p.locator('.workspace-group').count(), 4)
  await p.locator('.group-header').first().click()
  assert.ok((await p.locator('.session-card').count()) < 18)
  await button(p.locator('.overview-filters'), '分组').click()
  await button(p.locator('.overview-bar'), '今天').click()
  assert.ok((await p.locator('.session-card').count()) < 18)
  await p.locator('.heat-grid button.l4').last().click()
  await p.locator('.selected-filters button').first().click()
  await button(p.locator('.overview-bar'), '全部').click()
  await p.locator('.ranking button').first().click()
  await p.locator('.selected-filters button').first().click()
  await p.locator('.overview-filters input').fill('atlas-api')
  assert.ok((await p.locator('.session-card').count()) < 10)
  await p.locator('.overview-filters input').fill('')
  await fit(p)
  await button(p.locator('.topbar'), '设置').click()
  await button(p.locator('dialog'), '深色').click()
  await button(p.locator('dialog'), 'English').click()
  await button(p.locator('dialog'), 'Done').click()
  await p.reload()
  await p.getByRole('heading', { name: 'Context insights' }).waitFor()
  assert.equal(await p.locator('html').getAttribute('data-theme'), 'dark')
  await p.locator('.session-card').first().click()
  await p.locator('#timeline').waitFor()
  await fit(p)
  await p.close()
}
async function mobile(url) {
  const p = await pageAt(url, 390, 844)
  await p.locator('#browser').waitFor()
  for (const width of [320, 390, 768, 960, 1120, 1280, 1920]) {
    await p.setViewportSize({ width, height: 840 })
    await delay(90)
    await fit(p)
  }
  await p.setViewportSize({ width: 390, height: 840 })
  await button(p.locator('.tabs'), '精简面板').click()
  await p.locator('.recent-bars').waitFor()
  await fit(p)
  await button(p.locator('.topbar'), '完整仪表板').click()
  await button(p.locator('.tabs'), '编队').click()
  await p.locator('.agent-node').first().waitFor()
  await fit(p)
  await button(p.locator('.topbar'), '打开侧栏').click()
  await button(p.locator('.sidebar'), '上下文洞察').click()
  await p.locator('.session-card').first().waitFor()
  await fit(p)
  await p.close()
}
async function liveFile() {
  const dir = path.join(env.CODEX_HOME, 'sessions')
  await mkdir(dir, { recursive: true })
  const file = path.join(dir, 'local.jsonl')
  const row = (type, payload) => JSON.stringify({ type, payload, timestamp: new Date().toISOString() }) + '\n'
  const item = (role, text) =>
    row('response_item', { type: 'message', role, content: [{ type: 'input_text', text }] })
  const payload =
    '# Hello\n<script>window.bad=true</script>\n![img](https://example.invalid/no)\n[link](https://example.invalid/test)\n' +
    'body '.repeat(50) +
    'find-this-tail'
  await writeFile(
    file,
    row('session_meta', { id: 'local', cwd: '/local/test' }) +
      row('event_msg', { type: 'task_started' }) +
      item('user', payload),
  )
  const connection = start('--session', 'local')
  const p = await pageAt(connection.url, 1280)
  await p.locator('#browser').waitFor()
  await p.locator('.category-name').nth(2).click()
  await p.locator('.item-button').first().click()
  await button(p.locator('#browser'), 'Markdown').first().click()
  await p.locator('.markdown').waitFor()
  assert.equal(await p.locator('.markdown img,.markdown a,.markdown script').count(), 0)
  assert.equal(await p.evaluate(() => window.bad), undefined)
  await appendFile(
    file,
    item('assistant', 'OK') +
      row('event_msg', {
        type: 'token_count',
        info: {
          last_token_usage: { input_tokens: 83, output_tokens: 5, total_tokens: 88 },
          total_token_usage: { total_tokens: 88 },
          model_context_window: 128000,
        },
      }),
  )
  await p.waitForFunction(
    () =>
      document.querySelector('.counters strong') &&
      document.querySelectorAll('.counters strong')[1].innerText === '1',
    null,
    { timeout: 11000 },
  )
  assert.equal(JSON.parse(run('summary', '--json', '--session', 'local')).usage.total, 88)
  await button(p.locator('.tabs'), '会话记录').click()
  const search = p.locator('.content input')
  await search.fill('find-this-tail')
  await p.waitForFunction(
    () =>
      document.querySelectorAll('.item-button').length === 1 &&
      document.querySelector('.item-button').textContent.includes('Hello'),
  )
  await search.fill('not-in-the-session')
  await p.locator('.content .empty').filter({ hasText: '没有匹配' }).waitFor()
  await p.close()
}
try {
  browser = await chromium.launch({ executablePath: await executable(), headless: true })
  const connection = start('--demo')
  assert.equal(start('--demo').pid, connection.pid)
  await checkBoundaries(connection.url)
  console.log('✓ Service reuse, authentication, origin, Host and no-store checks')
  await exercise(connection.url)
  console.log('✓ Timeline, context browser, activity, fleet, export, settings, filters')
  await mobile(connection.url)
  console.log('✓ Responsive layout from 320 to 1920px')
  await liveFile()
  console.log('✓ JSONL live update, inert Markdown and CLI agreement')
  assert.deepEqual(failures, [])
} finally {
  await browser?.close()
  for (const flags of [['--demo'], []]) {
    try {
      run('stop', ...flags)
    } catch {}
  }
  await rm(runtime, { recursive: true, force: true })
}

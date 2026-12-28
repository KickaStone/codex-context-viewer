// Package an allowlist. Never recursively zip a working directory or Codex home.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmod, copyFile, lstat, mkdir, mkdtemp, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('../', import.meta.url))
process.chdir(root)
const { name, version } = JSON.parse(await readFile('package.json', 'utf8'))
const plugin = 'plugins/codex-context/'
const manifest = JSON.parse(await readFile(plugin + 'plugin.json', 'utf8'))
if (manifest.version !== version) throw Error('Update plugin and package versions together')
const prefix = name + '-' + version
const output = path.resolve('release')
const files = [
  'package.json',
  'package-lock.json',
  'README.md',
  'README.en.md',
  'LICENSE',
  'NOTICE',
  '.gitignore',
  '.prettierrc',
  'tsconfig.json',
  '.agents/plugins/marketplace.json',
  'docs/measurement.md',
  ...['context', 'panel', 'browser', 'activity', 'fleet', 'overview'].map((name) => 'docs/' + name + '.png'),
  ...[
    'plugin.json',
    'assets/icon.svg',
    'LICENSE',
    'NOTICE',
    'THIRD_PARTY_LICENSES.txt',
    'skills/context/SKILL.md',
    'skills/context/agents/openai.yaml',
    'dist/app.js',
    'dist/app.css',
    'dist/context.cjs',
    'dist/worker.cjs',
    'dist/index.html',
    'dist/icon.svg',
  ].map((file) => plugin + file),
]
for (const dir of ['src/core', 'src/client', 'src/server', 'src/upstream', 'scripts', 'tests']) {
  for (const name of await readdir(dir))
    if (/^[\w.-]+\.(?:tsx?|mjs|html|css)$/.test(name)) files.push(dir + '/' + name)
}
const stage = await mkdtemp(path.join(tmpdir(), 'codex-context-release-'))
const date = new Date(Number(process.env.SOURCE_DATE_EPOCH ?? 1798329600) * 1000)
try {
  for (const file of files.sort()) {
    if (!(await lstat(file)).isFile()) throw Error('Unexpected file ' + file)
    if (!file.endsWith('.png')) {
      const text = await readFile(file, 'utf8')
      if (
        /key=[\w-]{43}\b/.test(text) ||
        text.includes(homedir() + path.sep) ||
        (process.env.CODEX_THREAD_ID && text.includes(process.env.CODEX_THREAD_ID))
      )
        throw Error('Local data marker in ' + file)
    }
    const dest = path.join(stage, prefix, file)
    await mkdir(path.dirname(dest), { recursive: true })
    await copyFile(file, dest)
    await chmod(dest, file.endsWith('context.cjs') ? 0o755 : 0o644)
    await utimes(dest, date, date)
  }
  const zip = prefix + '.zip'
  const bundle = path.join(stage, zip)
  execFileSync('zip', ['-X', '-q', bundle, '-@'], {
    cwd: stage,
    input: files.map((f) => prefix + '/' + f + '\n').join(''),
    env: { ...process.env, TZ: 'UTC' },
  })
  await mkdir(output, { recursive: true })
  const content = await readFile(bundle)
  const hash = createHash('sha256').update(content).digest('hex')
  await writeFile(path.join(output, zip), content)
  await writeFile(path.join(output, zip + '.sha256'), hash + '  ' + zip + '\n')
  console.log('release/' + zip + ' · ' + files.length + ' files · ' + content.byteLength + ' bytes')
} finally {
  await rm(stage, { recursive: true, force: true })
}

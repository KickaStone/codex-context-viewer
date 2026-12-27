import { build } from 'esbuild'
import { mkdir, copyFile, writeFile, readFile, readdir, chmod } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
process.chdir(fileURLToPath(new URL('..', import.meta.url)))
const plugin = 'plugins/codex-context'
const outdir = plugin + '/dist'
await mkdir(outdir, { recursive: true })
const common = { bundle: true, legalComments: 'eof', metafile: true, logLevel: 'warning', charset: 'utf8' }
const server = { ...common, platform: 'node', target: 'node22.15', format: 'cjs' }
const results = await Promise.all([
  build({
    ...server,
    entryPoints: ['src/server/cli.ts'],
    outfile: outdir + '/context.cjs',
    banner: { js: '#!/usr/bin/env node' },
  }),
  build({ ...server, entryPoints: ['src/server/worker.ts'], outfile: outdir + '/worker.cjs' }),
  build({
    ...common,
    entryPoints: ['src/client/main.tsx'],
    target: 'es2022',
    minify: true,
    platform: 'browser',
    jsx: 'automatic',
    outfile: outdir + '/app.js',
    define: { 'process.env.NODE_ENV': '"production"' },
  }),
])
await chmod(outdir + '/context.cjs', 0o755)
await copyFile('src/client/index.html', outdir + '/index.html')
await copyFile(plugin + '/assets/icon.svg', outdir + '/icon.svg')
for (const f of ['LICENSE', 'NOTICE']) await copyFile(f, plugin + '/' + f)
const packages = new Set()
for (const result of results)
  for (const output of Object.values(result.metafile.outputs)) {
    for (const [file, info] of Object.entries(output.inputs)) {
      const match = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(file)
      if (info.bytesInOutput > 0 && match) packages.add(match[1])
    }
  }
const licenses = []
for (const dir of [...packages].sort()) {
  const files = await readdir(dir)
  const { name, version } = JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8'))
  const names = files.filter((s) => /^(?:licen[cs]e|copying|notice)(?:$|[.-])/i.test(s))
  if (!names.length) throw Error('Missing license: ' + name)
  for (const file of names)
    licenses.push([name + ' ' + version, await readFile(path.join(dir, file), 'utf8')].join('\n'))
}
await writeFile(plugin + '/THIRD_PARTY_LICENSES.txt', licenses.join('\n\n-----\n\n'))
console.log('Built ' + outdir + ' (' + licenses.length + ' third-party notices)')

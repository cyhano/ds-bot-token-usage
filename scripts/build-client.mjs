import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const OUTPUT = join(ROOT, 'client.js')
const PACKAGE_NAME = '@local/ds-bot-token-usage'
const HEADER = `// Generated from src/client by \`npm run build\` (scripts/build-client.mjs). Do not edit by hand.\n`

export async function bundleClient() {
  const result = await build({
    absWorkingDir: ROOT,
    entryPoints: ['src/client/index.js'],
    bundle: true,
    format: 'cjs',
    platform: 'browser',
    target: 'es2022',
    external: ['react'],
    treeShaking: true,
    charset: 'utf8',
    write: false,
    logLevel: 'silent',
  })
  if (result.warnings.length > 0) throw new Error(`esbuild warnings:\n${result.warnings.map(warning => warning.text).join('\n')}`)
  if (result.outputFiles.length !== 1) throw new Error(`bundleClient expected 1 output file, got ${result.outputFiles.length}`)
  return [
    HEADER.trimEnd(),
    'window.__ModuleLoader__.load({',
    `  id: '${PACKAGE_NAME}',`,
    '  factory: (require) => {',
    '    const module = { exports: {} }',
    result.outputFiles[0].text.trimEnd(),
    "    return Object.defineProperty({ ...module.exports }, Symbol.toStringTag, { value: 'Module' })",
    '  },',
    '})',
    '',
  ].join('\n')
}

const check = process.argv.includes('--check')
const bundle = await bundleClient()
if (check) {
  let current = ''
  try { current = readFileSync(OUTPUT, 'utf8') } catch {}
  if (current !== bundle) {
    console.error('client.js is out of date; run `npm run build`')
    process.exit(1)
  }
  console.log('client.js is up to date')
} else {
  writeFileSync(OUTPUT, bundle)
  console.log(`wrote client.js (${Buffer.byteLength(bundle)} bytes)`)
}

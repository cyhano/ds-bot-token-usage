import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { apply, inject, name, resolveDataDir } from '../src/host/plugin.js'

test('the host entry declares its contract and resolves the data directory from DSH_HOME', () => {
  assert.equal(name, 'ds-bot-token-usage')
  assert.deepEqual(inject, ['webServer'])
  assert.equal(resolveDataDir({ DSH_HOME: '/tmp/custom-dsh' }), '/tmp/custom-dsh/token-usage')
  assert.equal(resolveDataDir({ DSH_HOME: '   ' }).endsWith('/.dsh/token-usage'), true)
  assert.equal(resolveDataDir({}).endsWith('/.dsh/token-usage'), true)
})

test('apply provides the usage service and registers the authenticated view route on the web server', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'dsu-plugin-'))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = home
  t.after(() => {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
    rmSync(home, { recursive: true, force: true })
  })
  const provided = new Map()
  const routes = []
  const effects = []
  let connectionScoped
  const ctx = {
    logger: { warn() {} },
    effect(fn) { const dispose = fn(); effects.push(dispose); return dispose },
    on() { return () => {} },
    provide(key, value) { provided.set(key, value) },
    get(key) {
      if (key === 'llm') return { listProviders: () => [{ id: 'p', name: 'Provider P' }], listModels: async () => [{ id: 'm', name: 'Model M' }] }
      return undefined
    },
    inject(deps, callback) {
      assert.deepEqual(deps, ['webServer', 'connection'])
      connectionScoped = { effect(fn) { const dispose = fn(); effects.push(dispose); return dispose }, webServer: { register(route) { routes.push(route); return () => {} } } }
      callback(connectionScoped)
    },
  }
  apply(ctx, {})
  assert.equal(typeof provided.get('tokenUsage').view, 'function')
  assert.equal(routes.length, 1)
  assert.equal(routes[0].path, '/api/token-usage/view')
  assert.equal(routes[0].kind, 'exact')
  let status, body
  await routes[0].handler({ method: 'GET', url: '/api/token-usage/view?timeZone=UTC' }, { writeHead(s) { status = s }, end(p) { body = p } })
  assert.equal(status, 200)
  const view = JSON.parse(body)
  assert.deepEqual(Object.keys(view).sort(), ['kinds', 'models', 'now', 'owners', 'rows', 'scanning'])
  for (const dispose of effects.reverse()) await dispose?.()
})

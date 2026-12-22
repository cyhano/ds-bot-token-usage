import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { installUsage } from '../src/host/service.js'
import { createViewRoute, normalizeTimeZone, VIEW_PATH } from '../src/host/route.js'
import { buildUsageView, shortSessionId } from '../src/host/view.js'

const T0 = Date.UTC(2026, 11, 22, 3, 0)

function makeHarness(t, { sessions = [], observe, listSessions, liveTitles, catalog = [], now } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'dsu-service-'))
  const listeners = new Map()
  const effects = []
  const ctx = {
    effect(fn) { const d = fn(); effects.push(d); return d },
    on(name, fn) { listeners.set(name, fn); return () => listeners.delete(name) },
    get(name) {
      if (name === 'sessionTitle') return liveTitles === undefined ? undefined : { get: session => liveTitles.get(session.id) }
      if (name === 'sessions') return { get: id => sessions.find(s => s.id === id && s.live === true) }
      if (name === 'sessionPersistence') return { list: async () => sessions.filter(s => s.live !== true && typeof s.revision === 'string').map(s => ({ header: { id: s.id }, revision: s.revision })) }
      return undefined
    },
    logger: { warn() {} },
  }
  let clock = now ?? T0
  const rt = {
    ctx,
    home,
    config: { usageViewWaitMs: 50 },
    warn() {},
    now: () => clock,
    listSessions: listSessions ?? (async () => sessions.map(s => ({ sessionId: s.id, live: s.live === true, updatedAt: s.updatedAt ?? T0, origin: s.origin, parentSessionId: s.parentSessionId }))),
    observeSession: observe ?? (async (id) => {
      const s = sessions.find(item => item.id === id)
      if (!s) { const error = new Error('missing'); error.code = 'session/not-found'; throw error }
      return { source: s.live ? 'live' : 'prepared', revision: s.revision, cursor: s.events.at(-1)?.seq ?? -1, events: s.events, [Symbol.dispose]() {} }
    }),
    cachedCatalog: () => catalog,
  }
  const usage = installUsage(rt)
  t.after(async () => {
    for (const dispose of effects.reverse()) await dispose?.()
    rmSync(home, { recursive: true, force: true })
  })
  return { usage, rt, setNow: value => { clock = value }, listeners, home }
}

const header = (provider, model) => ({ type: 'request/header', data: { header: { config: { provider, model } } } })
const msg = (turn, step, usage, time) => ({ type: 'assistant/message', seq: 0, time, data: { turn, step, usage, stream: [] } })
const withSeq = events => events.map((event, index) => ({ ...event, seq: index + 1 }))
const totals = view => view.rows.reduce((sum, row) => ({ input: sum.input + row[4], cacheRead: sum.cacheRead + row[5], cacheWrite: sum.cacheWrite + row[6], output: sum.output + row[7], calls: sum.calls + row[8] }), { input: 0, cacheRead: 0, cacheWrite: 0, output: 0, calls: 0 })

test('usageView aggregates Sessions by owner, model, kind and wall-clock hour', async (t) => {
  const eventsA = withSeq([header('deepseek', 'v4-flash'), { type: 'session/title', data: { title: 'Fix bug' } }, msg(1, 0, { inputTokens: 10, cacheReadTokens: 5, cacheWriteTokens: 2, outputTokens: 3 }, T0 + 1)])
  const eventsB = withSeq([header('deepseek', 'v4-pro'), msg(1, 0, { inputTokens: 100, outputTokens: 40, calls: 2 }, T0 + 2)])
  const { usage } = makeHarness(t, { sessions: [{ id: 'session-aaaa', live: true, events: eventsA }, { id: 'session-bbbb', events: eventsB, revision: 'r1' }] })
  const view = await usage.usageView({ timeZone: 'Asia/Shanghai' })
  assert.equal(view.scanning, false)
  assert.equal(view.now, '2026-12-22 11')
  assert.equal(view.owners.length, 2)
  assert.deepEqual(view.owners.find(owner => owner.id === 'session-aaaa'), { key: 'session-aaaa', kind: 'session', id: 'session-aaaa', name: 'Fix bug' })
  assert.deepEqual(view.models.map(model => model.key).sort(), ['deepseek/v4-flash', 'deepseek/v4-pro'])
  assert.deepEqual(totals(view), { input: 110, cacheRead: 5, cacheWrite: 2, output: 43, calls: 3 })
  assert.equal(view.rows.every(row => row[0] === '2026-12-22 11'), true)
})

test('incremental turn/end sync reads only new events and keeps exact parity', async (t) => {
  const events = withSeq([header('p', 'm'), msg(1, 0, { inputTokens: 10, outputTokens: 2 }, T0)])
  const session = { id: 's1', live: true, events }
  const { usage, listeners } = makeHarness(t, { sessions: [session] })
  let view = await usage.usageView({ timeZone: 'UTC' })
  assert.equal(totals(view).input, 10)
  session.events = withSeq([...events, msg(2, 0, { inputTokens: 7, outputTokens: 1 }, T0 + 1000)])
  const onEvent = listeners.get('session/event')
  assert.equal(typeof onEvent, 'function')
  onEvent(session, { type: 'turn/end' })
  await new Promise(resolve => setTimeout(resolve, 400))
  view = await usage.usageView({ timeZone: 'UTC' })
  assert.deepEqual(totals(view), { input: 17, cacheRead: 0, cacheWrite: 0, output: 3, calls: 2 })
})

test('cold Sessions are sealed by revision and skipped until the revision changes', async (t) => {
  let reads = 0
  const session = { id: 'cold', events: withSeq([header('p', 'm'), msg(1, 0, { inputTokens: 4, outputTokens: 1 }, T0)]), revision: 'rev-1' }
  const { usage, setNow } = makeHarness(t, {
    sessions: [session],
    observe: async () => { reads += 1; return { source: 'prepared', revision: session.revision, cursor: session.events.at(-1).seq, events: session.events, [Symbol.dispose]() {} } },
  })
  await usage.usageView({ timeZone: 'UTC' })
  assert.equal(reads, 1)
  setNow(T0 + 10_000)
  await usage.usageView({ timeZone: 'UTC' })
  assert.equal(reads, 1)
  session.events = withSeq([...session.events, msg(2, 0, { inputTokens: 6, outputTokens: 2 }, T0 + 20)])
  session.revision = 'rev-2'
  setNow(T0 + 20_000)
  const view = await usage.usageView({ timeZone: 'UTC' })
  assert.equal(reads, 2)
  assert.deepEqual(totals(view), { input: 10, cacheRead: 0, cacheWrite: 0, output: 3, calls: 2 })
})

test('auxiliary llm streams are metered live once and excluded Session turns are not double counted', async (t) => {
  const { usage, listeners } = makeHarness(t, { sessions: [] })
  const onStream = listeners.get('llm/stream')
  const options = { provider: 'p', model: 'm', purpose: 'session-title', sessionId: 's1', messages: [] }
  const chunks = [{ type: 'text-delta', text: 'x' }, { type: 'usage', usage: { inputTokens: 9, outputTokens: 3 } }, { type: 'finish', reason: 'stop' }]
  const out = []
  for await (const chunk of onStream(options, async function* () { yield* chunks })) out.push(chunk)
  assert.equal(out.length, 3)
  const passthrough = { provider: 'p', model: 'm', sessionId: 's1', messages: [] }
  const sentinel = { untouched: true }
  assert.equal(onStream(passthrough, () => sentinel), sentinel)
  const view = await usage.usageView({ timeZone: 'UTC' })
  assert.equal(view.kinds.includes('session-title'), true)
  assert.equal(view.owners.some(owner => owner.id === 's1'), true)
  assert.equal(totals(view).calls, 1)
})

test('a corrupt or missing Session does not stop others and is remembered per revision', async (t) => {
  const good = { id: 'good', events: withSeq([header('p', 'm'), msg(1, 0, { inputTokens: 3, outputTokens: 1 }, T0)]), revision: 'g1' }
  let corruptReads = 0
  const { usage, setNow } = makeHarness(t, {
    sessions: [{ id: 'bad', events: [], revision: 'b1' }, good],
    observe: async (id) => {
      if (id === 'bad') { corruptReads += 1; const error = new Error('corrupt'); error.code = 'SESSION_QUERY_CORRUPT_SESSION'; throw error }
      return { source: 'prepared', revision: good.revision, cursor: good.events.at(-1).seq, events: good.events, [Symbol.dispose]() {} }
    },
  })
  const view = await usage.usageView({ timeZone: 'UTC' })
  assert.equal(totals(view).input, 3)
  assert.equal(corruptReads, 1)
  setNow(T0 + 10_000)
  await usage.usageView({ timeZone: 'UTC' })
  assert.equal(corruptReads, 1)
})

test('view deduplicates models, keeps deleted owners and shortens untitled ids', () => {
  const hourOf = () => '2026-12-22 11'
  const view = buildUsageView({
    groups: [
      { session: 'session-1234567890', provider: 'p', model: 'm', kind: 'turn', slot: 1, input: 2, cacheRead: 1, cacheWrite: 0, output: 1, calls: 1 },
      { session: 'session-1234567890', provider: 'p', model: 'm', kind: 'turn', slot: 1, input: 3, cacheRead: 1, cacheWrite: 0, output: 2, calls: 1 },
      { session: '', provider: 'p', model: 'm', kind: 'session-title', slot: 1, input: 1, cacheRead: 0, cacheWrite: 0, output: 1, calls: 1 },
    ],
    hourOf,
    nowMs: T0,
    scanning: false,
    sessionTitle: () => '',
    isKnown: () => false,
    modelOf: () => ({ name: 'Model M', providerName: 'Provider' }),
  })
  assert.equal(view.models.length, 1)
  assert.deepEqual(view.models[0], { key: 'p/m', provider: 'p', model: 'm', name: 'Model M', providerName: 'Provider' })
  assert.equal(view.owners[0].name, '12345678')
  assert.equal(view.owners[0].deleted, true)
  assert.equal(view.owners[1].kind, 'other')
  assert.equal(view.rows.length, 2)
  assert.equal(view.rows.find(row => row[3] === view.kinds.indexOf('turn'))[4], 5)
  assert.equal(shortSessionId('abc'), 'abc')
})

test('the HTTP route validates time zones, methods and reports failures', async () => {
  assert.equal(normalizeTimeZone('Asia/Shanghai'), 'Asia/Shanghai')
  assert.equal(normalizeTimeZone('UTC'), 'UTC')
  assert.equal(normalizeTimeZone('Not/AZone'), undefined)
  assert.equal(normalizeTimeZone('a'.repeat(65)), undefined)
  assert.equal(normalizeTimeZone(42), undefined)
  let seen
  const route = createViewRoute({ view: async (options) => { seen = options; return { owners: [], models: [], kinds: [], rows: [], now: '2026-12-22 11', scanning: false } } })
  assert.equal(route.path, VIEW_PATH)
  assert.equal(route.kind, 'exact')
  const call = async (method, url) => {
    let status, headers, body
    await route.handler({ method, url }, { writeHead(s, h) { status = s; headers = h }, end(payload) { body = payload } })
    return { status, headers, body: body ? JSON.parse(body) : undefined }
  }
  let result = await call('GET', '/api/token-usage/view?timeZone=Asia%2FShanghai')
  assert.equal(result.status, 200)
  assert.deepEqual(seen, { timeZone: 'Asia/Shanghai' })
  assert.equal(result.headers['cache-control'], 'no-store')
  result = await call('GET', '/api/token-usage/view?timeZone=bad%20zone')
  assert.deepEqual(seen, {})
  assert.equal(result.status, 200)
  result = await call('POST', '/api/token-usage/view')
  assert.equal(result.status, 405)
  assert.equal(result.headers.allow, 'GET')
  const failing = createViewRoute({ view: async () => { throw new Error('boom') } })
  let status, body
  await failing.handler({ method: 'GET', url: '/api/token-usage/view' }, { writeHead(s) { status = s }, end(p) { body = p } })
  assert.equal(status, 500)
  assert.equal(JSON.parse(body).error.code, 'token-usage/view-failed')
})

test('a fork that loses its parent title clears the stored title for cold views', async (t) => {
  const parentEvents = withSeq([header('p', 'm'), { type: 'session/title', data: { title: 'Parent title' } }, msg(1, 0, { inputTokens: 4, outputTokens: 1 }, T0)])
  const forkEvents = withSeq([...parentEvents, { type: 'session/end-seed', data: { inherited: true } }])
  let forkEventsNow = forkEvents
  let revision = 'f1'
  const session = { id: 'fork', events: forkEvents, revision: 'f1' }
  const { usage, setNow } = makeHarness(t, {
    sessions: [session],
    observe: async () => ({ source: 'prepared', revision, cursor: forkEventsNow.at(-1).seq, events: forkEventsNow, [Symbol.dispose]() {} }),
  })
  await usage.usageView({ timeZone: 'UTC' })
  forkEventsNow = withSeq([...forkEvents, msg(2, 0, { inputTokens: 6, outputTokens: 2 }, T0 + 10)])
  revision = 'f2'
  session.revision = 'f2'
  setNow(T0 + 10_000)
  const view = await usage.usageView({ timeZone: 'UTC' })
  assert.equal(totals(view).input, 6)
  const owner = view.owners.find(entry => entry.id === 'fork')
  assert.equal(owner.name, 'fork')
  assert.equal(view.owners.length, 1)
})

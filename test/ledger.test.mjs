import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { sqliteLedger, hourKeys, cacheState, sealFields } from '../src/host/ledger.js'

const HOUR = 3_600_000

function openBook(t) {
  const home = mkdtempSync(join(tmpdir(), 'dsu-ledger-'))
  const path = join(home, 'usage.sqlite')
  const ledger = sqliteLedger(DatabaseSync, path)
  const db = new DatabaseSync(path)
  t.after(() => { db.close(); ledger.close(); rmSync(home, { recursive: true, force: true }) })
  return { ledger, db, path }
}

function expectedSlots(db) {
  return db.prepare('SELECT session, provider, model, kind, time / 900000 AS slot, SUM(input) AS input, SUM(cache_read) AS cacheRead, SUM(cache_write) AS cacheWrite, SUM(output) AS output, SUM(calls) AS calls FROM calls GROUP BY session, provider, model, kind, time / 900000 ORDER BY session, provider, model, kind, slot').all().map(row => ({ ...row }))
}

const callRow = (key, extra = {}) => ({ key, session: 's', time: 0, provider: 'p', model: 'm', kind: 'turn', input: 10, cacheRead: 2, cacheWrite: 3, output: 4, ...extra })
const callMark = { through: 1, fold: { provider: 'p', model: 'm' }, sealed: false }

test('live inserts, replacements and commits keep the grouped slots consistent', (t) => {
  const { ledger, db } = openBook(t)
  ledger.add(callRow('one'))
  ledger.add(callRow('two'))
  assert.deepEqual(ledger.groups(), expectedSlots(db))
  ledger.add(callRow('one', { time: HOUR, session: 'other', provider: 'q', model: 'n', kind: 'compaction', input: 20, cacheRead: 7, cacheWrite: 8, output: 9 }))
  assert.deepEqual(ledger.groups(), expectedSlots(db))
  ledger.add(callRow('two', { output: 0 }))
  ledger.commit('s', { rows: [callRow('s#1:0:0'), callRow('s#1:1:0', { time: HOUR, output: 6 })], mark: callMark, title: 'First chat' })
  assert.deepEqual(ledger.groups(), expectedSlots(db))
  assert.equal(ledger.titles().get('s'), 'First chat')
  ledger.commit('r', { rows: [callRow('r#1:0:0', { session: 'r' }), callRow('r#1:1:0', { session: 'r', time: HOUR, input: 20 })], mark: callMark })
  ledger.commit('r', { rows: [callRow('r#2:0:0', { session: 'r', input: 50 })], reset: true, mark: callMark })
  assert.deepEqual(ledger.groups(), expectedSlots(db))
  assert.equal(ledger.groups().filter(row => row.session === 'r').reduce((sum, row) => sum + row.input, 0), 50)
  assert.equal(ledger.groups().filter(row => row.session === 's' && row.kind === 'turn').reduce((sum, row) => sum + row.input, 0), 30)
  ledger.commitBatch([{ session: 'b', rows: [callRow('b#1:0:0', { calls: 3 })], reset: false, mark: callMark }, { session: 'c', rows: [callRow('c#1:0:0')], reset: false, mark: callMark }])
  assert.deepEqual(ledger.groups(), expectedSlots(db))
})

test('a failed commit rolls back rows and marks', (t) => {
  const { ledger, db } = openBook(t)
  ledger.add(callRow('live'))
  assert.throws(() => ledger.commit('s', { rows: [callRow('bad', { model: null })], mark: callMark }))
  assert.equal(ledger.mark('s'), undefined)
  assert.deepEqual(ledger.groups(), expectedSlots(db))
})

test('marks round-trip and prune', (t) => {
  const { ledger } = openBook(t)
  ledger.commit('a', { rows: [], mark: { through: 4, fold: { provider: 'p', model: 'm', retry: null }, ...sealFields({ listed: null, revision: 'rev-1' }) } })
  ledger.commit('b', { rows: [], mark: { through: 2, fold: {}, sealed: false, listed: null, revision: null } })
  assert.equal(ledger.mark('a').revision, 'rev-1')
  assert.equal(ledger.mark('a').sealed, true)
  assert.equal(cacheState(ledger.mark('a'), undefined, { listed: null, revision: 'rev-1' }), 'hit')
  assert.equal(cacheState(ledger.mark('a'), undefined, { listed: null, revision: 'rev-2' }), 'miss')
  ledger.pruneMarks(['b'])
  assert.equal(ledger.mark('b'), undefined)
  assert.deepEqual([...ledger.marks().keys()], ['a'])
  ledger.deleteMark('a')
  assert.equal(ledger.mark('a'), undefined)
})

test('a stale schema is rebuilt from the calls table', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'dsu-migrate-'))
  const path = join(home, 'usage.sqlite')
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const first = sqliteLedger(DatabaseSync, path)
  first.add(callRow('kept'))
  first.close()
  const raw = new DatabaseSync(path)
  raw.exec('DROP TRIGGER calls_insert; DROP TRIGGER calls_delete; DROP TRIGGER calls_replace; DROP TABLE call_slots; PRAGMA user_version = 4;')
  raw.close()
  const rebuilt = sqliteLedger(DatabaseSync, path)
  t.after(() => rebuilt.close())
  assert.equal(rebuilt.groups().length, 1)
  assert.equal(rebuilt.groups()[0].input, 10)
})

test('hourKeys maps epoch milliseconds into wall-clock hour buckets per time zone', () => {
  const t = Date.UTC(2026, 11, 22, 3, 15)
  assert.equal(hourKeys('UTC')(t), '2026-12-22 03')
  assert.equal(hourKeys('Asia/Shanghai')(t), '2026-12-22 11')
  assert.equal(hourKeys('Invalid/Zone')(t).length, 13)
})

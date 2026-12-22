import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RANGES, bucketsOf, spanOf, summarize } from '../src/shared/usage-data.js'

const todayRange = RANGES.find(range => range.id === '1d')
const row = (hour, input, output = 0, calls = 1) => [hour, 0, 0, 0, input, 0, 0, output, calls]

test('the 1 day range is labeled today and only covers today in the browser time zone', () => {
  assert.equal(todayRange.id, '1d')
  assert.equal(todayRange.today, true)
  assert.equal(RANGES.some(range => range.id === '24h'), false)
})

test('today buckets run from local midnight to the current hour only', () => {
  const now = '2026-12-22 13'
  const buckets = bucketsOf(todayRange, now)
  assert.equal(buckets.length, 28)
  assert.equal(buckets[14].key, '2026-12-22 00')
  assert.equal(buckets.at(-1).key, '2026-12-22 13')
  const span = spanOf(todayRange, now)
  assert.equal(span.from, '2026-12-22 00')
  assert.equal(span.to, now)
  assert.equal(span.before, '2026-12-21 00')
  assert.equal(span.previousTo, '2026-12-21 13')
  assert.deepEqual(span.buckets.map(bucket => bucket.key), buckets.slice(14).map(bucket => bucket.key))
})

test('a range at local midnight has a single bucket and compares with the first hour of yesterday', () => {
  const span = spanOf(todayRange, '2026-12-22 00')
  assert.equal(span.buckets.length, 1)
  assert.equal(span.buckets[0].key, '2026-12-22 00')
  assert.equal(span.previousTo, '2026-12-21 00')
})

test('today totals exclude yesterday and the comparison only counts elapsed hours of yesterday', () => {
  const view = {
    now: '2026-12-22 13',
    rows: [
      row('2026-12-21 05', 1000),
      row('2026-12-21 13', 200),
      row('2026-12-21 14', 3000),
      row('2026-12-22 00', 10, 2, 1),
      row('2026-12-22 12', 20, 3, 2),
      row('2026-12-22 13', 30, 4, 1),
    ],
  }
  const result = summarize(view, todayRange)
  assert.equal(result.buckets.length, 14)
  assert.equal(result.total.total, 10 + 2 + 20 + 3 + 30 + 4)
  assert.equal(result.total.input, 10 + 20 + 30)
  assert.equal(result.total.output, 2 + 3 + 4)
  assert.equal(result.total.calls, 1 + 2 + 1)
  assert.equal(result.previous, 1200)
  assert.equal(result.buckets[0].sum.total, 12)
  assert.equal(result.buckets[12].sum.total, 23)
  assert.equal(result.buckets[13].sum.total, 34)
  assert.equal(result.buckets.reduce((sum, bucket) => sum + bucket.sum.total, 0), result.total.total)
})

test('a quiet day still reports zero totals and an empty chart', () => {
  const result = summarize({ now: '2026-12-22 13', rows: [row('2026-12-21 03', 500), row('2026-12-21 20', 900)] }, todayRange)
  assert.equal(result.total.total, 0)
  assert.equal(result.previous, 500)
  assert.equal(result.buckets.length, 14)
})

test('the other preset ranges keep their rolling windows', () => {
  const seven = RANGES.find(range => range.id === '7d')
  const span = spanOf(seven, '2026-12-22 13')
  assert.equal(span.buckets.length, 7)
  assert.equal(span.buckets.at(-1).key, '2026-12-22')
  assert.equal(span.from, '2026-12-16 00')
  const result = summarize({ now: '2026-12-22 13', rows: [row('2026-12-15 23', 50), row('2026-12-16 00', 10), row('2026-12-22 13', 20)] }, seven)
  assert.equal(result.total.total, 30)
  assert.equal(result.previous, 50)
})

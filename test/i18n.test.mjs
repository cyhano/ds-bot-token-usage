import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { en, kindLabel, zh } from '../src/client/i18n.js'

test('client dictionaries cover the same keys and keep placeholders', () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort())
  for (const [key, value] of Object.entries(zh)) {
    assert.equal(typeof value, 'string', key)
    assert.ok(value.length > 0, key)
    const expected = [...key.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort()
    const actual = [...value.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort()
    assert.deepEqual(actual, expected, key)
  }
  assert.equal(en['sidebar.label'], 'Token usage')
  assert.equal(zh['sidebar.label'], 'Token 用量')
})

test('every literal translation key used by the client exists in the dictionaries', () => {
  const files = ['usage-chart.js', 'usage-rows.js', 'usage-heat.js', 'usage-span-picker.js', 'usage-ui.js', 'usage-page.js', 'index.js']
  const missing = []
  for (const file of files) {
    const source = readFileSync(new URL(`../src/client/${file}`, import.meta.url), 'utf8')
    for (const match of source.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'/g)) {
      const key = match[1]
      if (!Object.hasOwn(zh, key)) missing.push(`${file}: ${key}`)
    }
  }
  assert.deepEqual(missing, [])
})

test('usage purposes map to localized labels with an Other fallback', () => {
  assert.equal(kindLabel('turn'), 'Conversation turns')
  assert.equal(kindLabel('auto-review'), 'Auto review')
  assert.equal(kindLabel('some-new-purpose'), 'Other')
})

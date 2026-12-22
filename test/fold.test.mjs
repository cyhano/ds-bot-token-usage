import assert from 'node:assert/strict'
import { test } from 'node:test'
import { foldCalls, usageChunk, tokensOf } from '../src/host/fold.js'

const header = (provider, model) => ({ type: 'request/header', data: { header: { config: { provider, model } }, reason: 'change' } })
const message = (turn, step, usage, time = 0) => ({ type: 'assistant/message', time, data: { turn, step, message: { role: 'assistant', content: [] }, stream: [], usage } })
const streamed = (type, turn, step, usage, time = 0) => ({ type, time, data: { turn, step, stream: [{ type: 'chunk', chunk: { type: 'usage', usage } }] } })
const usage = (inputTokens, outputTokens, cacheReadTokens = 0) => ({ inputTokens, outputTokens, cacheReadTokens })
const tokens = row => [row.model, row.input, row.cacheRead, row.output]

test('each billed attempt is one row on the model its request named', () => {
  const { rows, state } = foldCalls([
    header('deepseek', 'v4-flash'),
    streamed('assistant/attempt', 1, 0, usage(10, 0)),
    { type: 'llm/retry-started', data: { turn: 1, step: 0 } },
    message(1, 0, usage(20, 3, 5)),
    streamed('assistant/message', 1, 1, usage(30, 1)),
    message(1, 1, usage(30, 4, 2)),
    header('deepseek', 'v4-pro'),
    streamed('assistant/message', 2, 0, usage(7, 7)),
    message(2, 1, undefined),
  ])
  assert.deepEqual(rows.map(tokens), [['v4-flash', 10, 0, 0], ['v4-flash', 20, 5, 3], ['v4-flash', 30, 2, 4], ['v4-pro', 7, 0, 7]])
  assert.deepEqual(state, { provider: 'deepseek', model: 'v4-pro', retry: { turn: 1, step: 0, count: 1 }, title: '' })
})

test('a fold continues from the previous state', () => {
  const first = foldCalls([header('p', 'm'), streamed('assistant/attempt', 3, 2, usage(1, 0)), { type: 'llm/retry-started', data: { turn: 3, step: 2 } }])
  const { rows } = foldCalls([message(3, 2, usage(2, 2))], first.state)
  assert.deepEqual(rows.map(row => [row.key, ...tokens(row)]), [['3:2:1', 'm', 2, 0, 2]])
})

test('a fork drops calls inherited from the parent and keeps its own title', () => {
  const { rows, reset, state } = foldCalls([
    header('p', 'm'),
    { type: 'session/title', data: { title: 'parent title' } },
    message(1, 0, usage(100, 100)),
    { type: 'session/end-seed', data: { inherited: true } },
    { type: 'session/title', data: { title: 'fork title' } },
    message(2, 0, usage(1, 1)),
  ])
  assert.equal(reset, true)
  assert.equal(state.title, 'fork title')
  assert.deepEqual(rows.map(tokens), [['m', 1, 0, 1]])
})

test('local agent usage.calls and legacy cumulative stream steps are preserved', () => {
  const withCalls = foldCalls([header('local-claude-code', 'sonnet'), message(1, 0, { inputTokens: 120_000, cacheReadTokens: 4_800_000, cacheWriteTokens: 80_000, outputTokens: 15_000, calls: 24 }, 1000)])
  assert.equal(withCalls.rows.length, 1)
  const { input, cacheRead, cacheWrite, output, calls } = withCalls.rows[0]
  assert.deepEqual({ input, cacheRead, cacheWrite, output, calls }, { input: 120_000, cacheRead: 4_800_000, cacheWrite: 80_000, output: 15_000, calls: 24 })
  const legacy = foldCalls([header('local-codex-cli', 'gpt-5'), {
    type: 'assistant/message', time: 2000, data: {
      turn: 1, step: 0, usage: { inputTokens: 45_000, cacheReadTokens: 120_000, outputTokens: 900 },
      stream: [
        { type: 'chunk', chunk: { type: 'usage', usage: { inputTokens: 15_000, cacheReadTokens: 30_000, outputTokens: 200 } } },
        { type: 'chunk', chunk: { type: 'usage', usage: { inputTokens: 30_000, cacheReadTokens: 70_000, outputTokens: 500 } } },
        { type: 'chunk', chunk: { type: 'usage', usage: { inputTokens: 30_000, cacheReadTokens: 70_000, outputTokens: 500 } } },
        { type: 'chunk', chunk: { type: 'usage', usage: { inputTokens: 45_000, cacheReadTokens: 120_000, outputTokens: 900 } } },
      ],
    },
  }])
  assert.equal(legacy.rows[0].calls, 3)
  const anthropic = foldCalls([header('anthropic', 'claude-sonnet'), {
    type: 'assistant/message', time: 3000, data: {
      turn: 1, step: 0, usage: { inputTokens: 10_000, outputTokens: 400 },
      stream: [{ type: 'chunk', chunk: { type: 'usage', usage: { inputTokens: 10_000, outputTokens: 0 } } }, { type: 'chunk', chunk: { type: 'usage', usage: { inputTokens: 10_000, outputTokens: 400 } } }],
    },
  }])
  assert.equal(anthropic.rows[0].calls, 1)
})

test('usageChunk returns the last usage chunk and ignores malformed streams', () => {
  assert.equal(usageChunk(null), undefined)
  assert.equal(usageChunk([{ type: 'chunk', chunk: { type: 'usage', usage: { inputTokens: 1 } } }, { type: 'chunk', chunk: { type: 'usage', usage: { inputTokens: 2 } } }]).inputTokens, 2)
  assert.deepEqual(tokensOf({ inputTokens: -5, outputTokens: 1.5, calls: 0 }), { input: 0, cacheRead: 0, cacheWrite: 0, output: 0, calls: 1 })
})

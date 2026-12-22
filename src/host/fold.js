export const count = value => (Number.isSafeInteger(value) && value > 0 ? value : 0)
export const callCount = value => (Number.isSafeInteger(value) && value > 0 ? value : 1)

export const tokensOf = (usage, calls) => ({
  input: count(usage.inputTokens),
  cacheRead: count(usage.cacheReadTokens),
  cacheWrite: count(usage.cacheWriteTokens),
  output: count(usage.outputTokens),
  calls: callCount(calls ?? usage.calls),
})

export function usageChunk(stream) {
  if (!Array.isArray(stream)) return undefined
  for (let index = stream.length - 1; index >= 0; index -= 1) {
    const record = stream[index]
    if (record?.type === 'chunk' && record.chunk?.type === 'usage') return record.chunk.usage
  }
  return undefined
}

export const isLocalAgentRoute = route => typeof route === 'string' && route.startsWith('local-')

function streamCallCount(stream, provider) {
  if (!Array.isArray(stream) || !isLocalAgentRoute(provider)) return 1
  let steps = 0
  let prevTotal = 0
  for (const record of stream) {
    if (record?.type !== 'chunk' || record.chunk?.type !== 'usage' || record.chunk.usage === null || typeof record.chunk.usage !== 'object') continue
    const u = record.chunk.usage
    const total = count(u.inputTokens) + count(u.cacheReadTokens) + count(u.cacheWriteTokens) + count(u.outputTokens)
    if (total > prevTotal) {
      steps += 1
      prevTotal = total
    }
  }
  return steps > 0 ? steps : 1
}

export function foldCalls(events, from = {}) {
  const state = { provider: from.provider ?? '', model: from.model ?? '', retry: from.retry ?? null, title: from.title ?? '' }
  const rows = new Map()
  let reset = false
  for (const event of events) {
    const data = event?.data ?? {}
    switch (event?.type) {
      case 'request/header': {
        const config = data.header?.config
        if (config?.provider && config?.model) Object.assign(state, { provider: config.provider, model: config.model })
        break
      }
      case 'request/context':
        if (data.provider && data.model) Object.assign(state, { provider: data.provider, model: data.model })
        break
      case 'session/title':
        if (typeof data.title === 'string' && data.title.trim() !== '') state.title = data.title
        break
      case 'llm/retry-started':
        state.retry = state.retry?.turn === data.turn && state.retry.step === data.step
          ? { ...state.retry, count: state.retry.count + 1 }
          : { turn: data.turn, step: data.step, count: 1 }
        break
      case 'session/end-seed':
        if (data.inherited === true) {
          rows.clear()
          state.title = ''
          reset = true
        }
        break
      case 'assistant/message':
      case 'assistant/attempt': {
        const usage = (event.type === 'assistant/message' ? data.usage : undefined) ?? usageChunk(data.stream)
        if (usage === undefined || usage === null) break
        const attempt = state.retry?.turn === data.turn && state.retry.step === data.step ? state.retry.count : 0
        const key = `${data.turn}:${data.step}:${attempt}`
        const calls = Number.isSafeInteger(usage.calls) && usage.calls > 0
          ? usage.calls
          : streamCallCount(data.stream, state.provider)
        rows.set(key, { key, time: Number.isFinite(event.time) ? event.time : 0, provider: state.provider, model: state.model, ...tokensOf(usage, calls) })
        break
      }
      default:
        break
    }
  }
  return { rows: [...rows.values()], state, reset }
}

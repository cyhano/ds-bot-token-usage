import { SLOT_MS } from './ledger-constants.js'
import { count } from './fold.js'

export function shortSessionId(sessionId) {
  if (typeof sessionId !== 'string') return ''
  return sessionId.replace(/^session-/, '').slice(0, 8)
}

export function buildUsageView({ groups, hourOf, nowMs, scanning, sessionTitle, isKnown, modelOf }) {
  const owners = []
  const ownerIndex = new Map()
  const models = []
  const modelIndex = new Map()
  const kinds = []
  const kindIndex = new Map()
  const ownerOf = (sessionId) => {
    const key = sessionId || 'other'
    if (!ownerIndex.has(key)) {
      ownerIndex.set(key, owners.length)
      const title = sessionTitle(sessionId)
      const name = title || (sessionId ? shortSessionId(sessionId) : 'Other')
      owners.push({ key, kind: sessionId ? 'session' : 'other', ...(sessionId ? { id: sessionId } : {}), name, ...(sessionId && !isKnown(sessionId) ? { deleted: true } : {}) })
    }
    return ownerIndex.get(key)
  }
  const modelOfIndex = (provider, model) => {
    const key = `${provider}/${model}`
    if (!modelIndex.has(key)) {
      modelIndex.set(key, models.length)
      const meta = modelOf(provider, model) ?? {}
      models.push({ key, provider, model, name: meta.name ?? model, ...(meta.providerName ? { providerName: meta.providerName } : {}) })
    }
    return modelIndex.get(key)
  }
  const kindOf = (kind) => {
    if (!kindIndex.has(kind)) {
      kindIndex.set(kind, kinds.length)
      kinds.push(kind)
    }
    return kindIndex.get(kind)
  }
  const buckets = new Map()
  for (const group of groups) {
    const row = [hourOf(group.slot * SLOT_MS), ownerOf(group.session), modelOfIndex(group.provider, group.model), kindOf(group.kind)]
    const id = row.join('\n')
    const bucket = buckets.get(id) ?? [...row, 0, 0, 0, 0, 0]
    bucket[4] += count(group.input)
    bucket[5] += count(group.cacheRead)
    bucket[6] += count(group.cacheWrite)
    bucket[7] += count(group.output)
    bucket[8] += count(group.calls)
    buckets.set(id, bucket)
  }
  return {
    owners,
    models,
    kinds,
    rows: [...buckets.values()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)),
    now: hourOf(nowMs),
    scanning: scanning === true,
  }
}

import { writeFileSync } from 'node:fs'

const DAY = 86_400_000
const NOW_HOUR = 11
const START_MS = Date.UTC(2024, 11, 1)
const TODAY = '2026-12-28'
const TODAY_MS = Date.UTC(2026, 11, 28)

const pad = value => String(value).padStart(2, '0')
const dayKey = ms => new Date(ms).toISOString().slice(0, 10)
const hourKeyOf = ms => `${dayKey(ms)} ${pad(new Date(ms).getUTCHours())}`

function createRng(seed) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6D2B79F5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const rng = createRng(0x51a7c0de)
const jitter = spread => 1 - spread + rng() * spread * 2
const pick = list => list[Math.floor(rng() * list.length)]

const sessions = [
  { id: '7c4e8a21-3b6d-4f0e-9d2a-51c8e3a7b1f4', name: '重构插件加载流程' },
  { id: 'b2f91d08-6a4c-4e7b-8f3d-2c1a9e6b4d70', name: '修复 DSH 0.4 兼容性' },
  { id: 'e5a3c7f2-1d8b-4a6c-b0e9-7f4d2b8a1c36', name: 'Token 用量面板样式调整' },
  { id: '3d8f2b71-9c4e-4a2f-8e6d-c5b1a7f3d904', name: '优化会话扫描性能' },
  { id: 'f1c6e9a4-2b7d-4d3e-a5c8-8e2b6f1a9d53', name: '给 README 补截图' },
  { id: '9a2d5f83-7e1c-4b9a-8c4f-6d3e1b7a2c80', name: '排查 SQLite 账本迁移' },
  { id: 'c4e7b1f9-5a3d-4c8e-9b2f-1d6a8e4c7b25', name: '多模型计费规则调研' },
  { id: '6b8e3c1d-4f2a-4e9b-a7d5-9c1f6b3e8a42', name: '用量周报脚本' },
]

const models = [
  { provider: 'deepseek', model: 'deepseek-v4', name: 'DeepSeek-V4', providerName: 'DeepSeek', share: 0.40, per: { input: 4600, cacheRead: 88000, cacheWrite: 1700, output: 640 } },
  { provider: 'anthropic', model: 'claude-sonnet-4-5', name: 'Claude Sonnet 4.5', providerName: 'Anthropic', share: 0.25, per: { input: 5200, cacheRead: 78000, cacheWrite: 2400, output: 780 } },
  { provider: 'openai', model: 'gpt-5.2-codex', name: 'GPT-5.2 Codex', providerName: 'OpenAI', share: 0.16, per: { input: 3800, cacheRead: 60000, cacheWrite: 1200, output: 560 } },
  { provider: 'google', model: 'gemini-3-pro', name: 'Gemini 3 Pro', providerName: 'Google', share: 0.11, per: { input: 3400, cacheRead: 36000, cacheWrite: 900, output: 520 } },
  { provider: 'zhipu', model: 'glm-5.3', name: 'GLM-5.3', providerName: 'Zhipu', share: 0.08, per: { input: 2600, cacheRead: 28000, cacheWrite: 700, output: 420 } },
]

const kinds = ['turn', 'compaction', 'handoff', 'session-title', 'btw', 'other']
const kindIndex = new Map(kinds.map((kind, index) => [kind, index]))
const OTHER = sessions.length
const rows = new Map()

function addTokens(hour, owner, model, kind, tokens) {
  const key = `${hour}\n${owner}\n${model}\n${kind}`
  let row = rows.get(key)
  if (!row) {
    row = [hour, owner, model, kindIndex.get(kind), 0, 0, 0, 0, 0]
    rows.set(key, row)
  }
  row[4] += tokens.input
  row[5] += tokens.cacheRead
  row[6] += tokens.cacheWrite
  row[7] += tokens.output
  row[8] += tokens.calls
}

function metered(calls, per, spread = 0.18) {
  return {
    input: Math.round(calls * per.input * jitter(spread)),
    cacheRead: Math.round(calls * per.cacheRead * jitter(spread)),
    cacheWrite: Math.round(calls * per.cacheWrite * jitter(spread * 1.5)),
    output: Math.round(calls * per.output * jitter(spread * 1.3)),
    calls,
  }
}

const HOUR_WEIGHTS = [0.030, 0.024, 0.014, 0.008, 0.006, 0.010, 0.022, 0.048, 0.076, 0.094, 0.096, 0.088, 0.056, 0.042, 0.054, 0.068, 0.074, 0.068, 0.052, 0.042, 0.045, 0.050, 0.042, 0.032]
const TOTAL_WEIGHT = HOUR_WEIGHTS.reduce((sum, value) => sum + value, 0)

const HOLIDAYS = {
  '2026-01-01': 0.35,
  '2026-02-16': 0.25, '2026-02-17': 0.2, '2026-02-18': 0.25, '2026-02-19': 0.3, '2026-02-20': 0.4, '2026-02-21': 0.5, '2026-02-22': 0.5,
  '2026-04-04': 0.55, '2026-04-05': 0.5, '2026-04-06': 0.6,
  '2026-05-01': 0.25, '2026-05-02': 0.35, '2026-05-03': 0.4, '2026-05-04': 0.5, '2026-05-05': 0.55,
  '2026-06-19': 0.55,
  '2026-09-25': 0.6, '2026-09-26': 0.55, '2026-09-27': 0.55,
  '2026-10-01': 0.15, '2026-10-02': 0.2, '2026-10-03': 0.25, '2026-10-04': 0.25, '2026-10-05': 0.3, '2026-10-06': 0.35, '2026-10-07': 0.45,
  '2026-12-25': 0.55,
}

function dayCalls(ms, index, total) {
  const date = new Date(ms)
  const dow = date.getUTCDay()
  const iso = dayKey(ms)
  const progress = index / (total - 1)
  let factor = 0.34 + 0.66 * progress ** 1.15
  if (index >= total - 30) factor *= 1.04 + ((index - (total - 30)) / 29) * 0.1
  if (dow === 0 || dow === 6) factor *= 0.88
  if (dow === 1) factor *= 1.03
  if (dow === 5) factor *= 0.97
  if (HOLIDAYS[iso] !== undefined) factor *= HOLIDAYS[iso]
  if (iso >= '2026-08-24' && iso <= '2026-08-28') factor *= 0.12
  return 880 * factor * jitter(0.14)
}

function dayOff(ms, index, total) {
  const date = new Date(ms)
  const dow = date.getUTCDay()
  const iso = dayKey(ms)
  if (iso === TODAY) return false
  if (index >= total - 14) return false
  if (HOLIDAYS[iso] !== undefined) return iso === '2026-10-01' || iso === '2026-10-02' || iso === '2026-02-17'
  if (iso >= '2026-08-25' && iso <= '2026-08-27') return true
  if (dow === 0) return rng() < 0.72
  if (dow === 6) return rng() < 0.6
  return rng() < 0.2
}

function activeSessionsOf() {
  const chosen = []
  while (chosen.length < 3) {
    const index = Math.floor(rng() * sessions.length)
    if (!chosen.includes(index)) chosen.push(index)
  }
  return chosen
}

function addDailyExtras(hour, active, callsDay) {
  const owner = pick(active)
  const model = Math.floor(rng() * models.length)
  const titleCalls = Math.max(1, Math.round((callsDay / 900) * (2 + rng() * 3)))
  addTokens(hour, OTHER, 0, 'session-title', {
    input: titleCalls * 900,
    cacheRead: 0,
    cacheWrite: 0,
    output: titleCalls * 90,
    calls: titleCalls,
  })
  const miscCalls = Math.max(1, Math.round((callsDay / 900) * (2 + rng() * 4)))
  addTokens(hour, OTHER, 0, 'other', {
    input: miscCalls * 1600,
    cacheRead: miscCalls * 6000,
    cacheWrite: 0,
    output: miscCalls * 210,
    calls: miscCalls,
  })
  if (rng() < 0.62) {
    const calls = 1 + Math.floor(rng() * 4)
    addTokens(hour, owner, model, 'compaction', metered(calls, {
      input: 9000,
      cacheRead: models[model].per.cacheRead,
      cacheWrite: 1600,
      output: 2400,
    }))
  }
  if (rng() < 0.32) {
    const calls = 1 + Math.floor(rng() * 2)
    addTokens(hour, owner, model, 'handoff', metered(calls, models[model].per))
  }
  if (rng() < 0.45) {
    const sideModel = 1
    const calls = 2 + Math.floor(rng() * 5)
    addTokens(hour, owner, sideModel, 'btw', metered(calls, models[sideModel].per))
  }
}

function generateDetailed(ms, callsDay) {
  const iso = dayKey(ms)
  const active = activeSessionsOf()
  const maxHour = iso === TODAY ? NOW_HOUR : 23
  for (let hour = 0; hour <= maxHour; hour += 1) {
    const hourMs = ms + hour * 3_600_000
    const key = hourKeyOf(hourMs)
    const hourCalls = Math.max(1, Math.round(callsDay * HOUR_WEIGHTS[hour] / TOTAL_WEIGHT))
    const weights = models.map(model => model.share * jitter(0.22))
    const weightSum = weights.reduce((sum, value) => sum + value, 0)
    let remaining = hourCalls
    models.forEach((model, index) => {
      const calls = index === models.length - 1
        ? remaining
        : Math.min(remaining, Math.max(0, Math.round(hourCalls * weights[index] / weightSum)))
      remaining -= calls
      if (calls <= 0) return
      const owner = active[Math.floor(rng() * active.length)]
      addTokens(key, owner, index, 'turn', metered(calls, model.per))
    })
  }
  addDailyExtras(`${iso} 10`, active, callsDay)
}

function generateDaily(ms, callsDay) {
  const iso = dayKey(ms)
  const active = activeSessionsOf()
  const hour = `${iso} 12`
  models.forEach((model, index) => {
    const calls = Math.max(1, Math.round(callsDay * model.share * jitter(0.16)))
    const owner = active[Math.floor(rng() * active.length)]
    addTokens(hour, owner, index, 'turn', metered(calls, model.per, 0.14))
  })
  addDailyExtras(`${iso} 10`, active, callsDay)
}

const totalDays = Math.round((TODAY_MS - START_MS) / DAY) + 1
const detailedFrom = TODAY_MS - 6 * DAY
for (let index = 0; index < totalDays; index += 1) {
  const ms = START_MS + index * DAY
  if (dayOff(ms, index, totalDays)) continue
  const callsDay = dayCalls(ms, index, totalDays)
  if (ms >= detailedFrom) generateDetailed(ms, callsDay)
  else generateDaily(ms, callsDay)
}

const view = {
  owners: [
    ...sessions.map(session => ({ key: session.id, kind: 'session', id: session.id, name: session.name })),
    { key: 'other', kind: 'other', name: 'Other' },
  ],
  models: models.map(model => ({
    key: `${model.provider}/${model.model}`,
    provider: model.provider,
    model: model.model,
    name: model.name,
    providerName: model.providerName,
  })),
  kinds,
  rows: [...rows.values()].sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0)),
  now: `${TODAY} ${pad(NOW_HOUR)}`,
  scanning: false,
}

const payload = JSON.stringify(view)
if (process.argv[2]) writeFileSync(process.argv[2], payload)
else process.stdout.write(payload)

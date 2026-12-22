// Adapted from DS-Bot 0.4.15 src/client/usage-page.js (Apache-2.0, see LICENSE and NOTICE).
import { createElement as h, startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { INKS, isHex } from '../shared/inks.js'
import { HOUR, MODEL, OWNER, RANGES, hourMs, spanRange, summarize, tokensOf } from '../shared/usage-data.js'
import { getSnapshot, kindLabel, subscribe, t } from './i18n.js'
import { CalendarIcon } from './icons.js'
import { Chart, Stats } from './usage-chart.js'
import { Heat, Skeleton } from './usage-heat.js'
import { ListCard, ModelColorSwatches, Profile, Row, modelCardAside } from './usage-rows.js'
import { SpanPicker } from './usage-span-picker.js'
import { MODEL_INKS, PARTS, SESSION_INKS, TOP_SERIES, Tabs, inkTitle, ModelGlyph, addMonths, focusOf, monthOf, ownerFace, partLabel, rangeLabel, soften, spanText, tickOf, titleOf } from './usage-ui.js'

const COLOR_KEY = 'ds-bot-token-usage:model-colors'

export function readModelColors() {
  try {
    const raw = localStorage.getItem(COLOR_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out = {}
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'string' && (isHex(value) || Object.hasOwn(INKS, value))) out[key] = value
    }
    return out
  } catch {
    return {}
  }
}

function writeModelColors(colors) {
  try {
    if (Object.keys(colors).length === 0) localStorage.removeItem(COLOR_KEY)
    else localStorage.setItem(COLOR_KEY, JSON.stringify(colors))
  } catch {}
}

export async function fetchUsageView(signal) {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const url = new URL(`api/token-usage/view?timeZone=${encodeURIComponent(timeZone ?? '')}`, document.baseURI)
  const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store', headers: { accept: 'application/json' }, signal })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const value = await response.json()
  if (!value || !Array.isArray(value.owners) || !Array.isArray(value.models) || !Array.isArray(value.rows) || !Array.isArray(value.kinds) || typeof value.now !== 'string') {
    throw new Error('invalid payload')
  }
  return value
}

function useUsageView() {
  const [view, setView] = useState(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  useEffect(() => {
    let stopped = false
    let timer
    let controller
    const schedule = (ms) => {
      clearTimeout(timer)
      if (stopped || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) return
      timer = setTimeout(load, ms)
    }
    const load = async () => {
      controller?.abort()
      controller = new AbortController()
      try {
        const value = await fetchUsageView(controller.signal)
        if (stopped) return
        startTransition(() => setView(value))
        setError('')
        schedule(value.scanning ? 3000 : 20000)
      } catch (failure) {
        if (stopped || failure?.name === 'AbortError') return
        setError(failure?.message ?? String(failure))
        schedule(10000)
      }
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') clearTimeout(timer)
      else if (!stopped) void load()
    }
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)
    void load()
    return () => {
      stopped = true
      clearTimeout(timer)
      controller?.abort()
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [reload])
  return { view, error, retry: useCallback(() => setReload(n => n + 1), []) }
}

export function UsagePage() {
  const { view, error, retry } = useUsageView()
  const [focusId, setFocusId] = useState(null)
  const [rangeId, setRangeId] = useState('7d')
  const [span, setSpan] = useState(null)
  const [picking, setPicking] = useState(false)
  const [by, setBy] = useState('bot')
  const [editingColors, setEditingColors] = useState(false)
  const [modelColors, setModelColors] = useState(readModelColors)
  const root = useRef(null)
  const focus = focusOf(focusId)
  const canEditColors = true
  const localeRevision = getSnapshot()?.revision ?? 0
  const showColorEditor = editingColors && canEditColors

  useEffect(() => { root.current?.scrollIntoView?.({ block: 'start' }) }, [focusId])

  const setModelColor = (modelKey, color) => {
    setModelColors(prev => {
      const next = { ...prev }
      if (color) next[modelKey] = color
      else delete next[modelKey]
      writeModelColors(next)
      return next
    })
  }
  const resetModelColors = () => {
    setModelColors({})
    writeModelColors({})
  }

  const today = view?.now.slice(0, 10)
  const range = rangeId === 'custom' && span
    ? { ...spanRange(span.from, span.to), ends: span.to >= today }
    : RANGES.find(item => item.id === rangeId)
  const shaped = useMemo(() => {
    if (!view) return null
    const faces = view.owners.map((owner, index) => ownerFace(owner, index))
    const lifetime = new Map()
    for (const row of view.rows) lifetime.set(row[MODEL], (lifetime.get(row[MODEL]) ?? 0) + tokensOf(row))
    const autoInk = new Map([...lifetime].sort((a, b) => b[1] - a[1]).map(([model], rank) => [model, MODEL_INKS[rank % MODEL_INKS.length]]))
    const models = view.models.map((model, at) => {
      const name = model.name || model.model || t('Unknown model')
      const defaultInk = autoInk.get(at) ?? MODEL_INKS[at % MODEL_INKS.length]
      const custom = modelColors[model.key]
      const paint = isHex(custom) ? custom
        : custom && Object.hasOwn(INKS, custom) ? `var(--bt-ink-${custom})`
        : autoInk.has(at) ? `var(--bt-ink-${defaultInk})` : 'var(--bt-us-rest)'
      return {
        kind: 'model',
        key: model.key,
        name,
        sub: model.providerName ?? model.provider,
        defaultInk,
        custom: custom && (isHex(custom) || Object.hasOwn(INKS, custom)) ? custom : null,
        paint,
        glyph: size => h(ModelGlyph, { name, model: model.model, provider: model.provider, providerName: model.providerName, paint, size }),
      }
    })
    const ownerAt = focus?.kind === 'owner' ? view.owners.findIndex(owner => owner.key === focus.key) : -1
    const modelAt = focus?.kind === 'model' ? view.models.findIndex(model => model.key === focus.key) : -1
    const isSession = at => view.owners[at]?.kind === 'session'
    const all = summarize(view, range, undefined, row => (by === 'bot' ? (isSession(row[OWNER]) ? `o${row[OWNER]}` : 'rest') : `m${row[MODEL]}`))
    const keep = ownerAt >= 0 ? row => row[OWNER] === ownerAt : modelAt >= 0 ? row => row[MODEL] === modelAt : () => true
    const face = ownerAt >= 0 ? faces[ownerAt] : modelAt >= 0 ? models[modelAt] : null
    const part = face ? summarize(view, range, keep) : all
    const activeDays = new Set()
    let first = view.now
    for (const row of view.rows) {
      if (row[HOUR] < first) first = row[HOUR]
      if (keep(row) && tokensOf(row) > 0) activeDays.add(row[HOUR].slice(0, 10))
    }
    const oldest = Math.min(monthOf(hourMs(first)), addMonths(monthOf(hourMs(view.now)), -12))
    const ranked = map => [...map].filter(([, sum]) => sum.total > 0).sort((a, b) => b[1].total - a[1].total)
    let series
    if (face) {
      series = [{ key: 'all', name: face.name, fill: soften(face.paint) }]
    } else {
      if (by === 'bot') {
        const sessions = ranked(all.owners).filter(([at]) => isSession(at))
        series = sessions.slice(0, TOP_SERIES).map(([at]) => ({ key: `o${at}`, name: faces[at].name, paint: faces[at].paint, pick: { kind: 'owner', key: view.owners[at].key } }))
        if (sessions.length > TOP_SERIES) series.push({ key: 'more', name: t('More sessions'), paint: 'var(--bt-us-more)' })
        if (ranked(all.owners).some(([at]) => !isSession(at))) series.push({ key: 'rest', name: t('Other'), paint: 'var(--bt-us-rest)' })
      } else {
        const used = ranked(all.models)
        series = used.slice(0, TOP_SERIES).map(([at]) => ({ key: `m${at}`, name: models[at].name, paint: models[at].paint, pick: { kind: 'model', key: view.models[at].key } }))
        if (used.length > TOP_SERIES) series.push({ key: 'more', name: t('More models'), paint: 'var(--bt-us-more)' })
      }
      const repeats = new Map()
      for (const entry of series) {
        const seen = repeats.get(entry.paint) ?? 0
        repeats.set(entry.paint, seen + 1)
        entry.fill = soften(entry.paint, [1, 0.6, 0.36][seen % 3])
      }
    }
    const tipSeries = face ? PARTS.map(([key, strength]) => ({ key, name: partLabel(key), fill: soften(face.paint, strength) })) : series
    const fillOf = new Map(series.map(entry => [entry.key, entry.fill]))
    const shownKeys = new Set(series.map(entry => entry.key))
    const columns = part.buckets.map((bucket) => {
      const parts = face
        ? [['all', bucket.sum.total]]
        : series.map(entry => [entry.key, entry.key === 'more'
          ? [...bucket.stacks].filter(([key]) => key !== 'rest' && !shownKeys.has(key)).reduce((sum, [, value]) => sum + value, 0)
          : bucket.stacks.get(entry.key) ?? 0])
      const tip = face ? PARTS.map(([key]) => [key, bucket.sum[key]]) : parts
      return { key: bucket.key, tick: tickOf(range, bucket), title: titleOf(range, bucket), total: bucket.sum.total, parts, tip }
    })
    return { faces, models, ownerAt, modelAt, face, all, part, series, tipSeries, fillOf, columns, ranked, isSession, activeDays, oldest }
  }, [view, rangeId, span, by, focusId, modelColors, localeRevision])

  if (!view) {
    return error
      ? h('div', { className: 'bt-us', role: 'alert' }, h('div', { className: 'bt-error', style: { padding: 0 } }, `${t('Could not load token usage.')} ${error}`), h('button', { type: 'button', className: 'bt-us-back', onClick: retry, style: { marginTop: 8 } }, t('Retry')))
      : h('div', { className: 'bt-us', 'aria-busy': true }, h(Skeleton))
  }
  if (view.rows.length === 0) {
    return h('div', { className: 'bt-us', 'data-tour': 'usage-tabs' },
      error ? h('div', { className: 'bt-error', role: 'alert' }, error) : null,
      h('div', { className: 'bt-us-empty' },
        h('svg', { width: 56, height: 56, viewBox: '0 0 36 36', fill: 'none', 'aria-hidden': true },
          h('g', { strokeLinecap: 'round', strokeLinejoin: 'round' },
            h('path', { d: 'M7.5 26.5a12 12 0 0 1 21-8', stroke: 'var(--bt-accent)', strokeWidth: 2.6 }),
            h('path', { d: 'M13 25.5v-5.2M18.2 25.5v-9.4M23.4 25.5v-3.6', stroke: 'var(--bt-accent)', strokeWidth: 2.8 }))),
        h('b', null, view.scanning ? t('Reading your chats…') : t('No usage yet.')),
        h('span', null, t('Token usage shows up here after a model is called.'))))
  }
  const { faces, models, ownerAt, modelAt, face, all, part, series, tipSeries, fillOf, columns, ranked, isSession, activeDays, oldest } = shaped
  const pick = next => setFocusId(`${next.kind}:${next.key}`)
  const chooseRange = (id) => {
    if (id !== 'custom') {
      setRangeId(id)
      setPicking(false)
      return
    }
    if (span) setRangeId('custom')
    setPicking(open => !open)
  }
  const pickSpan = (from, to) => {
    setSpan({ from, to })
    setRangeId('custom')
    setPicking(false)
  }
  const rangeOptions = [
    ...RANGES.map(item => [item.id, rangeLabel(item.id)]),
    ['custom', rangeId === 'custom' && span ? spanText(span.from, span.to) : t('Custom'), CalendarIcon],
  ]
  const whole = part.total.total
  const ownerRow = ([at, sum], index, total = whole) => h(Row, {
    key: `o${at}`, kind: faces[at].kind, glyph: faces[at].glyph(32), name: faces[at].name, sub: faces[at].sub, sum, whole: total, index,
    fill: face ? soften(face.paint, 0.8) : fillOf.get(`o${at}`) ?? soften(faces[at].paint),
    onClick: () => pick({ kind: 'owner', key: view.owners[at].key }),
  })
  const modelRow = ([at, sum], index) => h(Row, {
    key: `m${at}`, kind: 'model', glyph: models[at].glyph(32), name: models[at].name, sub: models[at].sub, sum, whole, index,
    fill: face ? soften(face.paint, 0.8) : fillOf.get(`m${at}`) ?? soften(models[at].paint),
    onClick: showColorEditor ? undefined : () => pick({ kind: 'model', key: view.models[at].key }),
    extra: showColorEditor ? h(ModelColorSwatches, {
      value: models[at].custom,
      defaultInk: models[at].defaultInk,
      onPick: (color) => setModelColor(view.models[at].key, color),
    }) : null,
  })
  const hasCustomModelColors = Object.keys(modelColors).length > 0
  const aside = count => modelCardAside({ canEditColors, count, showColorEditor, hasCustomModelColors, onReset: resetModelColors, onToggle: () => setEditingColors(open => !open) })
  const nothing = h('div', { className: 'bt-us-none' }, t('Nothing in this range.'))

  let body
  if (face) {
    const kinds = ranked(part.kinds)
    const usedModels = ranked(part.models)
    const owners = ranked(part.owners)
    body = [
      h(Profile, { key: 'profile', face, range, share: all.total.total > 0 ? whole / all.total.total : 0, onBack: () => setFocusId(null) }),
      h('div', { key: 'sheet', className: 'bt-us-sheet' },
        h(Stats, { key: 'stats', range, total: part.total, previous: part.previous }),
        h(Chart, { key: 'chart', range, columns, series, tipSeries, onPick: pick }),
        h('div', { key: 'pair', className: 'bt-us-pair' },
          ownerAt >= 0
            ? h(ListCard, { title: t('Models'), count: usedModels.length, index: 2 }, usedModels.length > 0 ? usedModels.map(modelRow) : nothing)
            : h(ListCard, { title: t('Who used it'), count: owners.length, index: 2 }, owners.length > 0 ? owners.map((entry, index) => ownerRow(entry, index)) : nothing),
          h(ListCard, { title: t('What for'), index: 3 },
            kinds.length > 0
              ? kinds.map(([at, sum], index) => h(Row, { key: at, name: kindLabel(view.kinds[at]), sum, whole, index, fill: soften(face.paint, 0.8) }))
              : nothing)),
        h(Heat, { key: 'heat', view, ownerAt, modelAt, paint: face.paint, index: 4 })),
    ]
  } else {
    const owners = ranked(all.owners)
    const sessions = owners.filter(([at]) => isSession(at))
    const rest = owners.filter(([at]) => !isSession(at))
    const usedModels = ranked(all.models)
    body = [
      h('div', { key: 'sheet', className: 'bt-us-sheet' },
        h(Stats, { key: 'stats', range, total: all.total, previous: all.previous }),
        h(Chart, { key: 'chart', range, columns, series, tipSeries, by, onBy: setBy, onPick: pick }),
        h('div', { key: 'pair', className: 'bt-us-pair' },
          h(ListCard, { title: t('Sessions'), count: sessions.length, index: 2 },
            owners.length > 0 ? null : nothing,
            sessions.map((entry, index) => ownerRow(entry, index)),
            sessions.length > 0 && rest.length > 0 ? h('div', { className: 'bt-us-split', role: 'separator' }) : null,
            rest.map((entry, index) => ownerRow(entry, sessions.length + index))),
          h(ListCard, { title: t('Models'), count: usedModels.length, aside: aside(usedModels.length), index: 3 }, usedModels.length > 0 ? usedModels.map(modelRow) : nothing)),
        h(Heat, { key: 'heat', view, ownerAt: -1, modelAt: -1, paint: 'var(--bt-accent)', index: 4 })),
    ]
  }

  return h('div', { ref: root, className: 'bt-us', key: focusId ?? 'all' },
    h('div', { className: 'bt-us-top', 'data-tour': 'usage-tabs' },
      h('div', { className: 'bt-us-tab-wrap' }, h('div', { className: 'bt-us-tab-box' }, h(Tabs, { label: t('Time range'), value: rangeId, onChange: chooseRange, options: rangeOptions }))),
      view.scanning ? h('span', { className: 'bt-us-note', role: 'status' }, t('Still reading older chats; totals may grow.')) : null,
      picking ? h(SpanPicker, { span, today, oldest, active: activeDays, onPick: pickSpan, onClose: () => setPicking(false) }) : null),
    !face && by === 'bot' ? h(SessionInkLegend) : null,
    error ? h('div', { className: 'bt-error', role: 'alert', style: { padding: 0 } }, error) : null,
    body)
}

function SessionInkLegend() {
  return h('div', { className: 'bt-us-ink-legend', 'aria-label': t('Session colors') }, SESSION_INKS.map(ink => h('span', { key: ink, className: 'bt-us-ink-chip' }, h('i', { style: { background: `var(--bt-ink-${ink})` } }), inkTitle(ink))))
}

export function UsageRoot() {
  const [, setRevision] = useState(0)
  useEffect(() => subscribe(() => setRevision(n => n + 1)), [])
  return h('div', { className: 'bt-us-page' }, h('div', { className: 'bt-us-page-content' }, h(UsagePage)))
}

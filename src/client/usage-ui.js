// Adapted from DS-Bot 0.4.15 src/client/usage-page.js (Apache-2.0, see LICENSE and NOTICE).
import { createElement as h, useLayoutEffect, useRef, useState } from 'react'
import { ChatsIcon, GaugeIcon } from './icons.js'
import { dateLocale, reducedMotion, t } from './i18n.js'
import { ProviderLogo, matchProviderId } from './provider-logos.js'
import { DAY_MS, HOUR_MS, dayKey, hourMs, percent } from '../shared/usage-data.js'

export const HEAT_WEEKS = 53
export const TOP_SERIES = 7
export const RING_R = 42
export const RING = 2 * Math.PI * RING_R
export const MODEL_INKS = ['deepseek', 'tangerine', 'green', 'violet', 'sky', 'rose', 'yellow', 'cyan', 'magenta', 'brown']
export const PARTS = [['output', 1], ['input', 0.6], ['cacheRead', 0.32]]

export const rangeLabel = id => ({ '24h': t('24 hours'), '7d': t('7 days'), '30d': t('30 days'), '12w': t('12 weeks'), '12m': t('12 months') })[id]
export const unitLabel = unit => ({ hour: t('Per hour'), day: t('Per day'), week: t('Per week'), month: t('Per month') })[unit]
export const partLabel = part => ({ output: t('Output'), input: t('Input'), cacheRead: t('Cache hit') })[part]

export const soften = (paint, strength = 1) => {
  const mix = color => `color-mix(in srgb, ${color} ${Math.round(88 * strength)}%, var(--bt-card))`
  return paint.startsWith('linear-gradient(') ? paint.replace(/#[0-9a-f]{6}/gi, mix) : mix(paint)
}

const numberCache = new Map()
export const full = (count) => {
  const locale = dateLocale()
  let fmt = numberCache.get(locale)
  if (!fmt) { fmt = new Intl.NumberFormat(locale); numberCache.set(locale, fmt) }
  return fmt.format(Math.round(count))
}
export const hitRate = sum => percent(sum.cacheRead, sum.input + sum.cacheRead)

const dateCache = new Map()
export const dates = (options) => {
  const locale = dateLocale()
  const key = `${locale}|${JSON.stringify(options)}`
  let fmt = dateCache.get(key)
  if (!fmt) { fmt = new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...options }); dateCache.set(key, fmt) }
  return fmt
}
const hourText = ms => `${String(new Date(ms).getUTCHours()).padStart(2, '0')}:00`
export const yearOf = ms => new Date(ms).getUTCFullYear()
export function spanText(from, to) {
  const start = hourMs(from)
  const end = hourMs(to)
  const year = new Date().getFullYear()
  const format = dates(yearOf(start) !== year || yearOf(end) !== year ? { year: 'numeric', month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric' })
  return from === to ? format.format(start) : `${format.format(start)} – ${format.format(end)}`
}
export const daysText = count => (count === 1 ? t('1 day') : t('{count} days', { count }))
export const lastText = range => (range.from ? spanText(range.from, range.to) : t('Last {range}', { range: rangeLabel(range.id) }))
export function compareText(range) {
  if (!range.from) return t('Compared with the {range} before', { range: rangeLabel(range.id) })
  return range.days === 1 ? t('Compared with the day before') : t('Compared with the {count} days before', { count: range.days })
}
export function tickOf(range, bucket) {
  if (range.unit === 'hour') {
    return range.days > 1 && new Date(bucket.start).getUTCHours() === 0 ? dates({ month: 'numeric', day: 'numeric' }).format(bucket.start) : hourText(bucket.start)
  }
  if (range.unit === 'month') return dates({ month: 'short' }).format(bucket.start)
  return dates({ month: 'numeric', day: 'numeric' }).format(bucket.start)
}
export function titleOf(range, bucket) {
  if (range.unit === 'hour') return `${dates({ month: 'short', day: 'numeric' }).format(bucket.start)} ${hourText(bucket.start)}–${hourText(bucket.start + HOUR_MS)}`
  if (range.unit === 'day') return dates({ month: 'long', day: 'numeric', weekday: 'short' }).format(bucket.start)
  if (range.unit === 'week') return spanText(dayKey(bucket.start), dayKey((bucket.end ?? bucket.start + 7 * DAY_MS) - DAY_MS))
  if (bucket.end && (new Date(bucket.start).getUTCDate() !== 1 || new Date(bucket.end).getUTCDate() !== 1)) return spanText(dayKey(bucket.start), dayKey(bucket.end - DAY_MS))
  return dates({ year: 'numeric', month: 'long' }).format(bucket.start)
}
export function useTween(value, rangeKey) {
  const instant = reducedMotion() || typeof requestAnimationFrame !== 'function'
  const [shown, setShown] = useState(() => (instant ? value : 0))
  const from = useRef(instant ? value : 0)
  const key = useRef(rangeKey)
  useLayoutEffect(() => {
    if (key.current !== rangeKey || reducedMotion() || typeof requestAnimationFrame !== 'function' || from.current === value) {
      key.current = rangeKey
      from.current = value
      setShown(value)
      return undefined
    }
    const begin = from.current
    const started = performance.now()
    let active = true
    let frame
    const step = (now) => {
      if (!active) return
      const progress = Math.min(1, Math.max(0, (now - started) / 650))
      from.current = begin + (value - begin) * (1 - (1 - progress) ** 3)
      setShown(from.current)
      if (progress < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => { active = false; cancelAnimationFrame(frame) }
  }, [value, rangeKey])
  return shown
}

export const glyphBox = (size, icon) => h('span', { className: 'bt-us-glyph', style: { width: size, height: size } }, h(icon))
export function ModelGlyph({ name, model, provider, providerName, paint, size }) {
  const providerId = matchProviderId({ provider, providerName, model, name, prefer: 'model' })
  const logo = providerId ? h(ProviderLogo, { provider, providerName, model, name, prefer: 'model', size: Math.round(size * 0.62) }) : null
  const style = logo
    ? { width: size, height: size, background: 'var(--bt-hover)', color: 'var(--bt-ink)', boxShadow: 'inset 0 0 0 .5px var(--bt-line-2)' }
    : { width: size, height: size, fontSize: Math.round(size * 0.42), background: `color-mix(in srgb, ${paint} 20%, var(--bt-card))`, color: `color-mix(in srgb, ${paint} 72%, var(--bt-ink))` }
  return h('span', {
    className: 'bt-us-model',
    'data-provider': providerId ?? undefined,
    'aria-hidden': true,
    style,
  }, logo ?? (name.match(/[\p{L}\p{N}]/u)?.[0] ?? '?').toUpperCase())
}

export const SESSION_INKS = ['deepseek', 'sky', 'green', 'violet', 'tangerine', 'rose', 'cyan', 'yellow', 'magenta', 'brown']
export const inkTitle = ink => ({ deepseek: 'DeepSeek', tangerine: t('Tangerine'), green: t('Green'), violet: t('Violet'), sky: t('Sky'), rose: t('Rose'), yellow: t('Yellow'), cyan: t('Cyan'), magenta: t('Magenta'), brown: t('Brown') })[ink] ?? ink

export function ownerFace(owner, index = 0) {
  if (owner.kind === 'session') {
    return {
      kind: 'session',
      name: owner.name || t('Untitled session'),
      sub: owner.deleted ? t('Deleted') : '',
      paint: `var(--bt-ink-${SESSION_INKS[((index % SESSION_INKS.length) + SESSION_INKS.length) % SESSION_INKS.length]})`,
      glyph: size => glyphBox(size, ChatsIcon),
    }
  }
  return { kind: 'other', name: t('Other'), sub: '', paint: 'var(--bt-us-rest)', glyph: size => glyphBox(size, GaugeIcon) }
}

export function kindLabel(kind) {
  const labels = {
    turn: t('Conversation turns'),
    chat: t('Conversation turns'),
    compaction: t('Compaction and handoff'),
    image: t('Image reading'),
    memory: t('Memory'),
    'session-title': t('Titles'),
    btw: t('Side chat'),
    side: t('Side chat'),
    other: t('Other'),
  }
  return labels[kind] ?? kind
}

export function Tabs({ label, value, options, onChange }) {
  return h('div', { className: 'bt-us-tabs', role: 'group', 'aria-label': label },
    options.map(([id, text, icon]) => h('button', { key: id, type: 'button', 'aria-pressed': value === id, onClick: () => onChange(id) }, icon ? h(icon) : null, text)))
}

export const monthOf = ms => Date.UTC(yearOf(ms), new Date(ms).getUTCMonth(), 1)
export const addMonths = (ms, count) => Date.UTC(yearOf(ms), new Date(ms).getUTCMonth() + count, 1)
export const focusOf = id => (typeof id !== 'string' ? null
  : id.startsWith('model:') ? { kind: 'model', key: id.slice('model:'.length) }
  : id.startsWith('owner:') ? { kind: 'owner', key: id.slice('owner:'.length) }
  : null)

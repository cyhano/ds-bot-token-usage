// Adapted from DS-Bot 0.4.15 src/client/usage-page.js (Apache-2.0, see LICENSE and NOTICE).
import { createElement as h, useState } from 'react'
import { compact, percent } from '../shared/usage-data.js'
import { t } from './i18n.js'
import { Tabs, compareText, full, hitRate, lastText, unitLabel, useTween } from './usage-ui.js'

export function Stats({ range, total, previous }) {
  const rangeKey = `${range.id}:${range.from ?? ''}:${range.to ?? ''}`
  const shown = useTween(total.total, rangeKey)
  const change = previous > 0 ? Math.round(((total.total - previous) / previous) * 100) : null
  const cell = (label, value) => h('div', { className: 'bt-us-stat' }, h('span', { className: 'bt-us-stat-label' }, label), h('span', { className: 'bt-us-stat-value' }, value))
  return h('section', { className: 'bt-us-stats', style: { '--i': 0 } },
    h('div', { className: 'bt-us-stat bt-us-stat-main' },
      h('div', { className: 'bt-us-stat-head' },
        h('span', { className: 'bt-us-stat-label' }, lastText(range)),
        change === null ? null : h('span', { className: 'bt-us-delta', title: compareText(range) },
          `${change >= 0 ? '↑' : '↓'} ${Math.abs(change)}%`)),
      h('span', { className: 'bt-us-stat-value' }, compact(shown), h('small', null, t('tokens')))),
    cell(t('Cache hit rate'), `${hitRate(total)}%`),
    cell(t('Output'), compact(total.output)),
    cell(t('Calls'), full(total.calls)))
}

function tickVisible(range, at, count) {
  if (range.today) {
    if (at % range.stride === 0) return true
    const lastMarked = Math.floor((count - 1) / range.stride) * range.stride
    return at === count - 1 && at - lastMarked >= 3
  }
  return (range.from ? at : count - 1 - at) % range.stride === 0
}

function niceTop(max) {
  if (!(max > 0)) return 1
  const step = 10 ** Math.floor(Math.log10(max))
  return [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map(scale => scale * step).find(value => value >= max)
}

export function Chart({ range, columns, series, tipSeries, by, onBy, onPick }) {
  const [hover, setHover] = useState(null)
  const [hoverKey, setHoverKey] = useState(null)
  const top = niceTop(Math.max(0, ...columns.map(column => column.total)))
  const count = columns.length
  const fillOf = new Map(series.map(entry => [entry.key, entry.fill]))
  const tipOf = new Map(tipSeries.map(entry => [entry.key, entry]))
  const activeSeries = hoverKey && series.some(entry => entry.key === hoverKey) ? hoverKey : null
  const tip = hover === null ? null : columns[hover]
  const tipRows = tip ? tip.tip.filter(([, value]) => value > 0).sort((a, b) => b[1] - a[1]) : []
  const showShare = tipRows.length > 1 && (tip?.total ?? 0) > 0
  const tipSide = hover !== null && hover >= count / 2
    ? { right: `calc(${((count - hover) / count) * 100}% + 8px)` }
    : { left: `calc(${((hover + 1) / count) * 100}% + 8px)` }
  return h('section', { className: 'bt-us-card bt-us-chart', style: { '--i': 1 } },
    h('div', { className: 'bt-us-card-head' },
      h('h3', null, t('Tokens over time'), h('span', null, unitLabel(range.unit))),
      onBy ? h(Tabs, { label: t('Group usage by'), value: by, onChange: onBy, options: [['bot', t('By session')], ['model', t('By model')]] }) : null),
    h('div', { className: 'bt-us-chart-body' },
      h('div', {
        className: 'bt-us-plot',
        'data-hover': hover === null ? undefined : '',
        'data-series-hover': activeSeries ? '' : undefined,
        onMouseLeave: () => setHover(null),
      },
        [1, 0.5].map(level => h('div', { key: level, className: 'bt-us-grid', style: { bottom: `${level * 100}%` } }, h('span', null, compact(top * level)))),
        h('div', { className: 'bt-us-grid bt-us-base', style: { bottom: 0 } }, h('span', null, '0')),
        h('div', { className: 'bt-us-cols' },
          columns.map((column, at) => h('div', {
            key: `${range.from ? `${range.from}~${range.to}` : range.id}:${column.key}`, className: 'bt-us-col', 'data-on': hover === at ? '' : undefined, onMouseEnter: () => setHover(at),
            tabIndex: 0, role: 'img', 'aria-label': `${column.title}: ${t('{count} tokens', { count: full(column.total) })}${column.tip.filter(([, value]) => value > 0).map(([key, value]) => `, ${tipOf.get(key)?.name ?? key} ${full(value)}`).join('')}`,
            onFocus: () => setHover(at), onBlur: () => setHover(prev => (prev === at ? null : prev)),
          }, column.total > 0
            ? h('div', { className: 'bt-us-stack', style: { height: `${(column.total / top) * 100}%`, '--i': at } },
                column.parts.map(([key, value]) => (value > 0 ? h('i', {
                  key,
                  'data-series': key,
                  'data-match': activeSeries === key ? '' : undefined,
                  style: { flexGrow: value, background: fillOf.get(key) },
                }) : null)))
            : h('div', { className: 'bt-us-stub' })))),
        tip ? h('div', { className: 'bt-us-tip', style: tipSide },
          h('div', { className: 'bt-us-tip-title' }, tip.title),
          h('div', { className: 'bt-us-tip-total' }, t('{count} tokens', { count: full(tip.total) })),
          tipRows.map(([key, value]) => h('div', { key, className: 'bt-us-tip-row' },
            h('i', { className: 'bt-us-dot', style: { background: tipOf.get(key)?.fill } }),
            h('span', null, tipOf.get(key)?.name),
            h('b', null, compact(value)),
            showShare ? h('small', { className: 'bt-us-tip-share' }, `${percent(value, tip.total)}%`) : null))) : null),
      h('div', { className: 'bt-us-ticks', 'aria-hidden': true },
        columns.map((column, at) => h('span', { key: column.key, 'data-now': at === count - 1 && range.ends !== false ? '' : undefined },
          tickVisible(range, at, count) ? column.tick : '')))),
    series.length > 1 || series[0]?.pick ? h('div', { className: 'bt-us-legend', onMouseLeave: () => setHoverKey(null) },
      series.map(entry => h(entry.pick ? 'button' : 'span', {
        key: entry.key,
        className: 'bt-us-key',
        'data-series': entry.key,
        'data-on': activeSeries === entry.key ? '' : undefined,
        'data-dim': activeSeries && activeSeries !== entry.key ? '' : undefined,
        onMouseEnter: () => setHoverKey(entry.key),
        onMouseLeave: () => setHoverKey(prev => (prev === entry.key ? null : prev)),
        ...(entry.pick ? {
          type: 'button',
          onClick: () => onPick(entry.pick),
          onFocus: () => setHoverKey(entry.key),
          onBlur: () => setHoverKey(prev => (prev === entry.key ? null : prev)),
        } : {}),
      }, h('i', { className: 'bt-us-dot', style: { background: entry.fill } }), entry.name))) : null)
}

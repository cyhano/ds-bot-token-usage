// Adapted from DS-Bot 0.4.15 src/client/usage-page.js (Apache-2.0, see LICENSE and NOTICE).
import { createElement as h, useEffect, useMemo, useRef, useState } from 'react'
import { DAY_MS, HOUR, MODEL, OWNER, dayKey, hourMs, mondayOf, tokensOf } from '../shared/usage-data.js'
import { t } from './i18n.js'
import { HEAT_WEEKS, dates, full, soften } from './usage-ui.js'

const HEAT_LEVELS = [0.3, 0.52, 0.76, 1]

export function Heat({ view, ownerAt, modelAt, paint, index }) {
  const [hover, setHover] = useState(null)
  const activeCell = useRef(null)
  const { today, daily, months, gridData, active } = useMemo(() => {
    const day = hourMs(`${view.now.slice(0, 10)} 00`)
    const first = mondayOf(day) - (HEAT_WEEKS - 1) * 7 * DAY_MS
    const from = dayKey(first)
    const map = new Map()
    for (const row of view.rows) {
      if (ownerAt >= 0 ? row[OWNER] !== ownerAt : modelAt >= 0 && row[MODEL] !== modelAt) continue
      const k = row[HOUR].slice(0, 10)
      if (k >= from) map.set(k, (map.get(k) ?? 0) + tokensOf(row))
    }
    const peak = Math.max(0, ...map.values())
    const monthLabels = []
    const items = []
    for (let week = 0; week < HEAT_WEEKS; week += 1) {
      const monday = first + week * 7 * DAY_MS
      if (week > 0 && new Date(monday).getUTCMonth() !== new Date(monday - 7 * DAY_MS).getUTCMonth()) {
        monthLabels.push(h('span', { key: week, style: { gridColumn: week + 1 } }, dates({ month: 'short' }).format(monday)))
      }
      for (let d = 0; d < 7; d += 1) {
        const ms = monday + d * DAY_MS
        const value = map.get(dayKey(ms)) ?? 0
        const level = value > 0 ? Math.max(1, Math.ceil(4 * Math.sqrt(value / peak))) : 0
        items.push({ ms, week, day: d, level })
      }
    }
    const count = [...map.values()].filter(value => value > 0).length
    return { today: day, daily: map, months: monthLabels, gridData: items, active: count }
  }, [view.now, view.rows, ownerAt, modelAt])
  useEffect(() => {
    if (activeCell.current) {
      activeCell.current.removeAttribute('data-on')
      activeCell.current = null
    }
    setHover(null)
  }, [gridData])
  const cells = useMemo(() => gridData.map(({ ms, week, level }, cellIndex) => h('span', {
    key: ms, className: 'bt-us-cell', style: { '--w': week },
    'data-heat-i': ms > today ? undefined : cellIndex,
    'data-future': ms > today ? '' : undefined, 'data-today': ms === today ? '' : undefined,
  }, level > 0 ? h('i', { style: { background: soften(paint, HEAT_LEVELS[level - 1]) } }) : null)), [gridData, today, paint])
  const focusCell = (event) => {
    const cell = event.target?.closest?.('[data-heat-i]')
    if (!cell) return
    const item = gridData[Number(cell.getAttribute('data-heat-i'))]
    if (item) setHoverCell(cell, item)
  }
  const setHoverCell = (node, item) => {
    if (activeCell.current && activeCell.current !== node) activeCell.current.removeAttribute('data-on')
    activeCell.current = node
    if (node) node.setAttribute('data-on', '')
    setHover(prev => (prev?.ms === item?.ms ? prev : item))
  }
  const onGridOver = (event) => {
    const cell = event.target?.closest?.('[data-heat-i]')
    if (!cell) return
    const item = gridData[Number(cell.getAttribute('data-heat-i'))]
    if (item) setHoverCell(cell, item)
  }
  const tipSide = hover ? {
    ...(hover.week >= HEAT_WEEKS / 2
      ? { right: `calc(${((HEAT_WEEKS - hover.week) / HEAT_WEEKS) * 100}% + 8px)` }
      : { left: `calc(${((hover.week + 1) / HEAT_WEEKS) * 100}% + 8px)` }),
    ...(hover.day < 4
      ? { top: `calc(${(hover.day / 7) * 100}% - 2px)` }
      : { top: 'auto', bottom: `calc(${((6 - hover.day) / 7) * 100}% - 2px)` }),
  } : null
  const summary = active === 1 ? t('Active on 1 day in the last year') : t('Active on {count} days in the last year', { count: active })
  return h('section', { className: 'bt-us-card bt-us-heat', style: { '--i': index } },
    h('div', { className: 'bt-us-card-head' }, h('h3', null, t('Activity')), h('span', { className: 'bt-us-head-note' }, summary)),
    h('div', { className: 'bt-us-heat-months', 'aria-hidden': true }, months),
    h('div', { className: 'bt-us-heat-plot', onMouseLeave: () => setHoverCell(null, null) },
      h('div', { className: 'bt-us-heat-grid', role: 'group', 'aria-label': summary, onMouseOver: onGridOver, onFocus: focusCell }, cells),
      hover ? h('div', { className: 'bt-us-tip bt-us-heat-tip', style: tipSide },
        h('div', { className: 'bt-us-tip-title' }, dates({ month: 'long', day: 'numeric', weekday: 'short' }).format(hover.ms)),
        h('div', { className: 'bt-us-tip-total' }, t('{count} tokens', { count: full(daily.get(dayKey(hover.ms)) ?? 0) }))) : null),
    h('div', { className: 'bt-us-heat-scale', 'aria-hidden': true }, t('Light'),
      HEAT_LEVELS.map(level => h('span', { key: level, className: 'bt-us-cell' }, h('i', { style: { background: soften(paint, level) } }))),
      t('Heavy')),
    h('table', { className: 'bt-us-sr-only' },
      h('caption', null, summary),
      h('tbody', null, gridData.filter(({ ms, level }) => ms <= today && level > 0).map(({ ms }) => h('tr', { key: ms },
        h('th', { scope: 'row' }, dates({ month: 'long', day: 'numeric', weekday: 'short' }).format(ms)),
        h('td', null, t('{count} tokens', { count: full(daily.get(dayKey(ms)) ?? 0) })))))))
}

export function Skeleton() {
  return h('div', { className: 'bt-us-skel-wrap', 'aria-hidden': true },
    h('div', { className: 'bt-us-skel', style: { height: 32, width: 320, borderRadius: 999 } }),
    h('div', { className: 'bt-us-sheet bt-us-skel-sheet' },
      h('div', { className: 'bt-us-skel', style: { height: 94 } }),
      h('div', { className: 'bt-us-skel', style: { height: 318 } }),
      h('div', { className: 'bt-us-pair' },
        h('div', { className: 'bt-us-skel', style: { height: 200 } }),
        h('div', { className: 'bt-us-skel', style: { height: 200 } }))))
}

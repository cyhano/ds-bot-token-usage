// Adapted from DS-Bot 0.4.15 src/client/usage-page.js (Apache-2.0, see LICENSE and NOTICE).
import { createElement as h, useEffect, useMemo, useRef, useState } from 'react'
import { DAY_MS, dayKey, hourMs } from '../shared/usage-data.js'
import { language, t } from './i18n.js'
import { ChevronLeftIcon, ChevronRightIcon } from './icons.js'
import { addMonths, dates, daysText, monthOf, spanText, yearOf } from './usage-ui.js'

const YEAR_FIRST_LOCALES = new Set(['zh', 'zh-TW', 'ja', 'ko'])

export function SpanPicker({ span, today, oldest, active, onPick, onClose }) {
  const box = useRef(null)
  const todayMs = hourMs(today)
  const thisMonth = monthOf(todayMs)
  const thisYear = yearOf(todayMs)
  const minYear = Math.min(yearOf(oldest), thisYear - 5)
  const minMonth = Date.UTC(minYear, 0, 1)
  const clampRight = ms => Math.min(thisMonth, Math.max(addMonths(minMonth, 1), ms))
  const [right, setRight] = useState(() => clampRight(monthOf(hourMs(span?.to ?? today))))
  const [anchor, setAnchor] = useState(null)
  const [hover, setHover] = useState(null)
  useEffect(() => {
    const onDown = (event) => {
      if (!box.current?.contains(event.target)) onClose()
    }
    window.addEventListener('mousedown', onDown)
    const onKey = (event) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])
  const [low, high] = anchor ? [anchor, hover ?? anchor].sort() : span ? [span.from, span.to] : [null, null]
  const press = (key) => {
    if (!anchor) {
      setAnchor(key)
      return
    }
    const [from, to] = [anchor, key].sort()
    onPick(from, to)
  }
  const weekdays = useMemo(() => Array.from({ length: 7 }, (_, at) => dates({ weekday: 'narrow' }).format(Date.UTC(2024, 0, 1 + at))), [])
  const years = useMemo(() => Array.from({ length: thisYear - minYear + 1 }, (_, i) => minYear + i), [minYear, thisYear])
  const monthNames = useMemo(() => Array.from({ length: 12 }, (_, m) => dates({ month: 'short' }).format(Date.UTC(2024, m, 1))), [])
  const yearFirst = YEAR_FIRST_LOCALES.has(language())
  const pickYearMonth = (year, monthIndex, side) => {
    const target = Date.UTC(year, monthIndex, 1)
    setRight(clampRight(side === 'left' ? addMonths(target, 1) : target))
  }
  const month = (start, side) => {
    const startYear = yearOf(start)
    const startMonth = new Date(start).getUTCMonth()
    const length = new Date(addMonths(start, 1) - DAY_MS).getUTCDate()
    const lead = (new Date(start).getUTCDay() + 6) % 7
    const cells = Array.from({ length: lead }, (_, at) => h('span', { key: `b${at}` }))
    for (let day = 1; day <= length; day += 1) {
      const ms = start + (day - 1) * DAY_MS
      const key = dayKey(ms)
      const weekday = (lead + day - 1) % 7
      const flag = on => (on ? '' : undefined)
      cells.push(h('button', {
        key, type: 'button', className: 'bt-us-day', disabled: ms > todayMs,
        'aria-label': dates({ year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' }).format(ms),
        'aria-pressed': key === low || key === high,
        'data-in': flag(low !== null && key >= low && key <= high), 'data-start': flag(key === low), 'data-end': flag(key === high),
        'data-l': flag(weekday === 0 || day === 1), 'data-r': flag(weekday === 6 || day === length),
        'data-today': flag(key === today), 'data-has': flag(active.has(key)),
        onMouseEnter: () => setHover(key), onClick: () => press(key),
      }, h('b', null, day)))
    }
    const maxForSide = side === 'left' ? addMonths(thisMonth, -1) : thisMonth
    const minForSide = side === 'left' ? minMonth : addMonths(minMonth, 1)
    const nav = side === 'left'
      ? h('button', { type: 'button', className: 'bt-us-month-nav', 'data-side': 'left', 'aria-label': t('Previous month'), disabled: start <= minMonth, onClick: () => setRight(clampRight(addMonths(right, -1))) }, h(ChevronLeftIcon))
      : h('button', { type: 'button', className: 'bt-us-month-nav', 'data-side': 'right', 'aria-label': t('Next month'), disabled: start >= thisMonth, onClick: () => setRight(clampRight(addMonths(right, 1))) }, h(ChevronRightIcon))
    const monthSelect = h('select', {
      key: 'm', className: 'bt-us-select', 'aria-label': t('Month'), value: startMonth,
      onChange: event => pickYearMonth(startYear, Number(event.target.value), side),
    }, monthNames.map((label, m) => {
      const candidate = Date.UTC(startYear, m, 1)
      return h('option', { key: m, value: m, disabled: candidate > maxForSide || candidate < minForSide }, label)
    }))
    const yearSelect = h('select', {
      key: 'y', className: 'bt-us-select', 'aria-label': t('Year'), value: startYear,
      onChange: event => pickYearMonth(Number(event.target.value), startMonth, side),
    }, years.map(y => h('option', { key: y, value: y }, dates({ year: 'numeric' }).format(Date.UTC(y, 0, 15)))))
    return h('div', { key: start, className: 'bt-us-month' },
      h('div', { className: 'bt-us-month-head' },
        nav,
        h('div', { className: 'bt-us-ym' }, yearFirst ? [yearSelect, monthSelect] : [monthSelect, yearSelect])),
      h('div', { className: 'bt-us-weekdays', 'aria-hidden': true }, weekdays.map((name, at) => h('span', { key: at }, name))),
      h('div', { className: 'bt-us-days', onMouseLeave: () => setHover(null) }, cells))
  }
  const shortcuts = [
    ['month', t('This month'), dayKey(thisMonth), today],
    ['last', t('Last month'), dayKey(addMonths(thisMonth, -1)), dayKey(thisMonth - DAY_MS)],
    ['year', t('This year'), `${today.slice(0, 4)}-01-01`, today],
  ]
  const count = low === null ? 0 : Math.round((hourMs(high) - hourMs(low)) / DAY_MS) + 1
  return h('div', { ref: box, className: 'bt-us-pick', role: 'dialog', 'aria-label': t('Custom range') },
    h('div', { className: 'bt-us-pick-quick' },
      shortcuts.map(([id, label, from, to]) => h('button', {
        key: id, type: 'button', 'aria-pressed': span?.from === from && span?.to === to, onClick: () => onPick(from, to),
      }, label))),
    h('div', { className: 'bt-us-pick-months' }, month(addMonths(right, -1), 'left'), month(right, 'right')),
    h('div', { className: 'bt-us-pick-foot', role: 'status' },
      h('span', null, anchor ? t('Pick the last day') : t('Pick the first day')),
      low === null ? null : h('span', null, h('b', null, spanText(low, high)), ` · ${daysText(count)}`)))
}

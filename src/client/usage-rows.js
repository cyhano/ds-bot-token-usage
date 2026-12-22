// Adapted from DS-Bot 0.4.15 src/client/usage-page.js (Apache-2.0, see LICENSE and NOTICE).
import { createElement as h } from 'react'
import { INKS, isHex } from '../shared/inks.js'
import { compact, percent } from '../shared/usage-data.js'
import { t } from './i18n.js'
import { PaletteIcon } from './icons.js'
import { MODEL_INKS, RING, RING_R, full, inkTitle, rangeLabel, spanText } from './usage-ui.js'

export function ModelColorSwatches({ value, defaultInk, onPick }) {
  const customHex = isHex(value) ? value : null
  const pickerHex = customHex ?? (INKS[value]?.[0] ?? INKS[defaultInk]?.[0] ?? INKS.deepseek[0])
  return h('div', { className: 'bt-us-swatches', role: 'group', 'aria-label': t('Model colors') },
    h('button', {
      type: 'button',
      className: 'bt-swatch bt-swatch-default bt-us-swatch',
      title: t('Default'),
      'aria-label': t('Default'),
      'aria-pressed': !value,
      onClick: () => onPick(null),
    }),
    MODEL_INKS.map(ink => h('button', {
      key: ink,
      type: 'button',
      className: 'bt-swatch bt-us-swatch',
      title: inkTitle(ink),
      'aria-label': inkTitle(ink),
      'aria-pressed': value === ink,
      style: { background: `var(--bt-ink-${ink})` },
      onClick: () => onPick(ink),
    })),
    h('label', { className: 'bt-swatch bt-swatch-custom bt-us-swatch', title: t('Custom color'), 'data-on': Boolean(customHex) },
      h('input', {
        type: 'color',
        value: pickerHex,
        'aria-label': t('Custom color'),
        onChange: event => onPick(event.target.value, { debounce: true }),
      })))
}

export function Row({ kind, glyph, name, sub, sum, whole, fill, index, onClick, extra }) {
  const width = whole > 0 ? Math.max(sum.total > 0 ? 2 : 0, (sum.total / whole) * 100) : 0
  return h(onClick ? 'button' : 'div', {
    className: extra ? 'bt-us-row bt-us-row-edit' : 'bt-us-row', 'data-kind': kind, style: { '--i': index },
    title: extra ? undefined : t('{tokens} tokens · {calls} calls', { tokens: full(sum.total), calls: full(sum.calls) }),
    ...(onClick ? { type: 'button', onClick } : {}),
  },
  glyph ? h('span', { className: 'bt-us-row-glyph' }, glyph) : null,
  h('span', { className: 'bt-us-row-body' },
    h('span', { className: 'bt-us-row-line' },
      h('span', { className: 'bt-us-row-name' }, name),
      sub ? h('span', { className: 'bt-us-row-sub' }, sub) : null),
    h('span', { className: 'bt-us-track' }, h('span', { style: { width: `${width}%`, background: fill } })),
    extra ?? null),
  h('span', { className: 'bt-us-row-num' }, h('b', null, compact(sum.total)), h('small', null, `${percent(sum.total, whole)}%`)))
}

export function ListCard({ title, count, aside, index, children }) {
  return h('section', { className: 'bt-us-card', style: { '--i': index } },
    h('div', { className: 'bt-us-card-head' },
      h('h3', null, title, count === undefined ? null : h('span', null, count)),
      aside ?? null),
    h('div', { className: 'bt-us-rows' }, children))
}

export function Profile({ face, share, range, onBack }) {
  const arc = Math.max(0, Math.min(1, share)) * RING
  return h('section', { className: 'bt-us-profile' },
    h('span', { className: 'bt-us-ring' },
      h('svg', { viewBox: '0 0 96 96', 'aria-hidden': true },
        face.stops ? h('defs', null, h('linearGradient', { id: 'bt-us-ring-paint', x1: 0, y1: 1, x2: 1, y2: 0 },
          face.stops.map(([offset, color]) => h('stop', { key: offset, offset, stopColor: color })))) : null,
        h('circle', { className: 'bt-us-ring-track', cx: 48, cy: 48, r: RING_R }),
        arc > 0 ? h('circle', { className: 'bt-us-ring-arc', cx: 48, cy: 48, r: RING_R, style: { stroke: face.stops ? 'url(#bt-us-ring-paint)' : face.paint, strokeDasharray: `${arc} ${RING}` } }) : null),
      h('span', { className: 'bt-us-ring-face' }, face.glyph(64))),
    h('div', { className: 'bt-us-profile-copy' },
      h('button', { type: 'button', className: 'bt-us-back', onClick: onBack }, h('span', { 'aria-hidden': true }, '←'), t('All usage')),
      h('h3', null, face.name),
      face.sub ? h('span', { className: 'bt-us-profile-sub' }, face.sub) : null,
      h('span', { className: 'bt-us-profile-share' }, range.from
        ? t('{share}% of all usage from {span}', { share: percent(share, 1), span: spanText(range.from, range.to) })
        : range.today
          ? t('{share}% of all usage today', { share: percent(share, 1) })
          : t('{share}% of all usage in the last {range}', { share: percent(share, 1), range: rangeLabel(range.id) }))))
}

export function modelCardAside({ canEditColors, count, showColorEditor, hasCustomModelColors, onReset, onToggle }) {
  if (!canEditColors || count <= 0) return null
  return h('div', { className: 'bt-us-card-tools' },
    showColorEditor && hasCustomModelColors
      ? h('button', { type: 'button', className: 'bt-us-card-reset', onClick: onReset }, t('Reset'))
      : null,
    h('button', {
      type: 'button',
      className: 'bt-us-card-btn',
      title: t('Model colors'),
      'aria-label': t('Model colors'),
      'aria-pressed': showColorEditor,
      onClick: onToggle,
    }, h(PaletteIcon)))
}

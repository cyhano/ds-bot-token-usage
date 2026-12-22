// Adapted from DS-Bot 0.4.15 src/client/index.js (Apache-2.0, see LICENSE and NOTICE).
import { createElement as h } from 'react'
import { NS, bindLocale, en, zh } from './i18n.js'
import { GaugeIcon } from './icons.js'
import { PROVIDER_LOGO_CSS } from './provider-logos.js'
import { USAGE_CSS } from './usage-css.js'
import { UsageRoot } from './usage-page.js'

export const name = 'ds-bot-token-usage'
export const inject = ['slots', 'locale']

const STYLE_ID = 'dsu-usage-style'
const PANEL_ID = 'ds-bot-token-usage'

function SidebarUsageIcon({ size }) {
  return h(GaugeIcon, { size: size ?? 16 })
}

export function apply(ctx) {
  ctx.effect(() => {
    const unbind = bindLocale(ctx.locale)
    const unregister = ctx.locale.register(NS, { zh, en })
    return () => {
      unregister?.()
      unbind?.()
    }
  })
  ctx.effect(() => {
    if (typeof document === 'undefined') return () => {}
    document.getElementById(STYLE_ID)?.remove()
    const style = document.createElement('style')
    style.id = STYLE_ID
    style.setAttribute('data-dsu-style', '')
    style.textContent = `${USAGE_CSS}\n${PROVIDER_LOGO_CSS}`
    document.head.appendChild(style)
    return () => style.remove()
  })
  ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: PANEL_ID,
    locale: NS,
  }, UsageRoot))
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: PANEL_ID,
    order: 50,
    locale: NS,
    label: () => ctx.locale.bind(NS)('sidebar.label'),
  }, SidebarUsageIcon))
}

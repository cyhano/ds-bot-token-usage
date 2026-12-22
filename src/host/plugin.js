import { homedir } from 'node:os'
import { resolve, join } from 'node:path'
import { installUsage } from './service.js'
import { createViewRoute } from './route.js'

export const name = 'ds-bot-token-usage'
export const inject = ['webServer']

export function resolveDataDir(env = process.env) {
  const configured = typeof env.DSH_HOME === 'string' && env.DSH_HOME.trim() !== '' ? env.DSH_HOME.trim() : join(homedir(), '.dsh')
  return join(resolve(configured), 'token-usage')
}

function createCatalog(ctx) {
  let entries = []
  let refreshing
  let lastRefresh = 0
  const refresh = () => {
    if (refreshing !== undefined) return refreshing
    const llm = ctx.get?.('llm') ?? ctx.llm
    if (typeof llm?.listProviders !== 'function' || Date.now() - lastRefresh < 60_000) return Promise.resolve()
    refreshing = (async () => {
      const providers = llm.listProviders()
      const names = new Map(providers.map(provider => [provider.id, provider.name]))
      const next = []
      for (const provider of providers) {
        if (typeof llm.listModels !== 'function') break
        try {
          const models = await llm.listModels(provider.id)
          for (const model of models) {
            next.push({ ref: `${provider.id}/${model.id}`, name: model.name, providerName: names.get(provider.id) ?? provider.name })
          }
        } catch {}
      }
      if (next.length > 0) {
        entries = next
        lastRefresh = Date.now()
      }
    })().catch(() => {}).finally(() => { refreshing = undefined })
    return refreshing
  }
  return {
    refresh,
    list() {
      void refresh()
      return entries
    },
  }
}

export function apply(ctx, config = {}) {
  const home = resolveDataDir()
  const catalog = createCatalog(ctx)
  const logger = ctx.logger ?? console
  const rt = {
    ctx,
    home,
    config,
    warn: (template, ...args) => logger.warn?.(template, ...args),
    cachedCatalog: () => catalog.list(),
    refreshCatalog: () => catalog.refresh(),
  }
  const usage = installUsage(rt)
  ctx.provide?.('tokenUsage', { view: options => usage.usageView(options) })
  ctx.inject(['webServer', 'connection'], (webCtx) => {
    webCtx.effect(() => webCtx.webServer.register(createViewRoute({
      view: options => usage.usageView(options),
    })), 'token-usage: view route')
  })
}

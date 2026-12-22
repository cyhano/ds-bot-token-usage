import { randomUUID } from 'node:crypto'
import { mkdir, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { WAL_CHECKPOINT_INTERVAL_MS, PAGE_TIMEOUT_MS, SCAN_TIMEOUT_MS, SCAN_SLICE_MS, VIEW_WAIT_MS, RESCAN_AFTER_MS, DEFAULT_SCAN_PARALLEL } from './ledger-constants.js'
import { sqliteLedger, memoryLedger, sealFields, cacheState, sealChanged, hourKeys } from './ledger.js'
import { tokensOf, foldCalls } from './fold.js'
import { runScan } from './scan.js'
import { buildUsageView } from './view.js'

const TRACKED_SESSION_IDS_MAX = 512
const UNREADABLE_MAX = 2_000

function serviceOf(ctx, name) {
  try {
    const found = ctx.get?.(name)
    if (found !== undefined) return found
  } catch {}
  try {
    return ctx[name]
  } catch {
    return undefined
  }
}

export function installUsage(rt) {
  const { ctx } = rt
  const home = rt.home
  const config = rt.config ?? {}
  const warn = rt.warn ?? ((...args) => ctx.logger?.warn?.(...args))
  const now = rt.now ?? (() => Date.now())
  const path = join(home, 'usage.sqlite')

  const optionalService = name => serviceOf(ctx, name)
  let ledger
  let opening
  let disposed = false
  let scanAbort
  const early = []
  const TURN_SYNC_DELAY_MS = 250
  const turnSyncDelayMs = config.usageTurnSyncDelayMs ?? TURN_SYNC_DELAY_MS
  const turnSyncTimers = new Map()
  const turnSyncing = new Set()
  const turnSyncPending = new Set()
  const turnSyncAbort = new AbortController()
  const activeMeters = new Set()
  const unreadable = new Set()
  const corruptRevisions = new Map()

  function openLedger() {
    if (disposed) return Promise.resolve(memoryLedger())
    if (ledger !== undefined) return Promise.resolve(ledger)
    const job = opening ??= (async () => {
      let DatabaseSync
      try {
        ({ DatabaseSync } = await import('node:sqlite'))
        if (disposed) return memoryLedger()
        await mkdir(home, { recursive: true })
        if (disposed) return memoryLedger()
      } catch (error) {
        warn('token-usage: usage is kept in memory only: %s', error)
        return memoryLedger()
      }
      const damaged = error => /malformed|not a database|corrupt/i.test(String(error?.message ?? error))
      for (const fresh of [false, true]) {
        if (disposed) return memoryLedger()
        try {
          if (fresh) {
            await unlink(path).catch(() => {})
            if (disposed) return memoryLedger()
          }
          return sqliteLedger(DatabaseSync, path)
        } catch (error) {
          if (fresh || !damaged(error)) {
            warn('token-usage: usage is kept in memory only: %s', error)
            return memoryLedger()
          }
        }
      }
      return memoryLedger()
    })().then((opened) => {
      if (disposed || opening !== job) {
        opened.close()
        return memoryLedger()
      }
      for (const row of early.splice(0)) opened.add(row)
      return ledger = opened
    })
    return job
  }

  const trackBounded = (set, id) => {
    if (set.has(id)) return
    if (set.size >= TRACKED_SESSION_IDS_MAX) {
      const oldest = set.values().next().value
      if (oldest !== undefined) set.delete(oldest)
    }
    set.add(id)
  }
  const rememberUnreadable = (sessionId) => trackBounded(unreadable, sessionId)
  const rememberCorruptRevision = (sessionId, revision) => {
    if (typeof revision !== 'string' || revision === '') return
    if (corruptRevisions.has(sessionId)) corruptRevisions.delete(sessionId)
    else if (corruptRevisions.size >= UNREADABLE_MAX) corruptRevisions.delete(corruptRevisions.keys().next().value)
    corruptRevisions.set(sessionId, revision)
  }

  ctx.effect(() => {
    const timer = setInterval(() => {
      if (!disposed && scanning === undefined && ledger !== undefined) ledger.checkpoint?.({ truncate: true })
    }, WAL_CHECKPOINT_INTERVAL_MS)
    timer.unref?.()
    return () => {
      clearInterval(timer)
      for (const meter of activeMeters) meter.flush(ledger)
      activeMeters.clear()
      disposed = true
      for (const t of turnSyncTimers.values()) clearTimeout(t)
      turnSyncTimers.clear()
      turnSyncing.clear()
      turnSyncPending.clear()
      turnSyncAbort.abort()
      scanAbort?.abort()
      scanAbort = undefined
      const pending = opening
      opening = undefined
      ledger?.close()
      ledger = undefined
      early.length = 0
      unreadable.clear()
      corruptRevisions.clear()
      return pending?.then(() => {
        ledger?.close()
        ledger = undefined
      }, () => {})
    }
  }, 'token-usage: ledger')

  let listed = new Set()
  let scanning
  let scannedAt = 0

  const scanParallel = Math.max(1, Number.isSafeInteger(config.usageScanParallel) && config.usageScanParallel > 0 ? config.usageScanParallel : DEFAULT_SCAN_PARALLEL)
  const scanTimeoutMs = Number.isSafeInteger(config.usageScanTimeoutMs) && config.usageScanTimeoutMs > 0 ? config.usageScanTimeoutMs : SCAN_TIMEOUT_MS
  const scanSliceMs = Number.isSafeInteger(config.usageScanSliceMs) && config.usageScanSliceMs > 0 ? config.usageScanSliceMs : SCAN_SLICE_MS
  const viewWaitMs = Number.isSafeInteger(config.usageViewWaitMs) && config.usageViewWaitMs >= 0 ? config.usageViewWaitMs : VIEW_WAIT_MS
  const rescanAfterMs = Number.isSafeInteger(config.usageRescanAfterMs) && config.usageRescanAfterMs >= 0 ? config.usageRescanAfterMs : RESCAN_AFTER_MS

  function commitFolded(book, sessionId, events, from, through, mark, seal, fullReset, enqueue) {
    const fold = foldCalls(events, fullReset ? {} : mark?.fold)
    const title = fold.state.title || undefined
    const entry = {
      session: sessionId,
      rows: fold.rows.map(row => ({ ...row, key: `${sessionId}#${row.key}`, session: sessionId, kind: 'turn' })),
      reset: fullReset || fold.reset,
      mark: { through, fold: fold.state, ...sealFields(seal) },
      ...(title === undefined ? {} : { title }),
    }
    if (enqueue) enqueue(entry)
    else book.commit(sessionId, entry)
  }

  function sliceFromEvents(allEvents, from) {
    if (from < 0) return { events: allEvents, fullReset: false }
    const direct = allEvents[from + 1]
    if (direct?.seq === from + 1) return { events: allEvents.slice(from + 1), fullReset: false }
    const tail = allEvents.filter(event => event.seq > from)
    if (tail.length === 0 || tail[0].seq === from + 1) return { events: tail, fullReset: false }
    return { events: allEvents, fullReset: true }
  }

  async function scanSession(book, sessionId, seal, signal, cachedMark, enqueue) {
    if (disposed || book !== ledger) return
    const mark = cachedMark !== undefined ? cachedMark : book.mark(sessionId)
    const stateHit = cacheState(mark, undefined, seal)
    const write = (entry) => {
      if (enqueue) enqueue({ session: sessionId, ...entry })
      else book.commit(sessionId, entry)
    }
    if (stateHit === 'hit') return
    if (stateHit === 'backfill') {
      write({ rows: [], reset: false, mark: { ...mark, ...sealFields(seal) } })
      return
    }
    const from = mark?.through ?? -1
    const observe = rt.observeSession ?? ((sessionId, options) => optionalService('sessionQuery')?.observeSession?.(sessionId, options))
    const readSignal = AbortSignal.any([signal, AbortSignal.timeout(PAGE_TIMEOUT_MS)])
    const obs = await observe(sessionId, { projectionMode: 'none', signal: readSignal })
    try {
      if (disposed || book !== ledger || signal?.aborted) return
      const raw = obs?.events
      const events = Array.isArray(raw) ? raw : []
      const through = Number.isSafeInteger(obs?.cursor) ? obs.cursor : (events.at(-1)?.seq ?? -1)
      const obsRevision = typeof obs?.revision === 'string' && obs.revision !== '' ? obs.revision : null
      const effectiveSeal = obs?.source === 'live'
        ? undefined
        : seal !== undefined
          ? { ...seal, revision: obsRevision ?? seal.revision }
          : obsRevision !== null
            ? { listed: null, revision: obsRevision }
            : undefined
      if (through < 0) {
        if (mark !== undefined && mark.through >= 0) {
          write({ rows: [], reset: true, mark: { through: -1, fold: {}, ...sealFields(effectiveSeal) } })
        } else if (effectiveSeal !== undefined && (mark === undefined || sealChanged(mark, effectiveSeal))) {
          write({ rows: [], reset: false, mark: { through: -1, fold: mark?.fold ?? {}, ...sealFields(effectiveSeal) } })
        }
        return
      }
      const revisionChanged = mark !== undefined
        && mark.revision !== null
        && effectiveSeal?.revision !== null
        && effectiveSeal?.revision !== undefined
        && mark.revision !== effectiveSeal.revision
      if (through === from && !revisionChanged) {
        if (mark === undefined || sealChanged(mark, effectiveSeal)) {
          write({ rows: [], reset: false, mark: { through, fold: mark?.fold ?? {}, ...sealFields(effectiveSeal) } })
        }
        return
      }
      if (through < from || revisionChanged) {
        commitFolded(book, sessionId, events, from, through, mark, effectiveSeal, true, enqueue)
        return
      }
      const { events: tail, fullReset } = sliceFromEvents(events, from)
      commitFolded(book, sessionId, tail, from, through, mark, effectiveSeal, fullReset, enqueue)
    } finally {
      obs?.[Symbol.dispose]?.()
    }
  }

  /**
   * @param {{ timeZone?: string }} [options]
   */
  async function usageView({ timeZone } = {}) {
    if (!disposed) {
      const job = runScan(scanContext)
      let timer
      await Promise.race([job, new Promise((resolve) => { timer = setTimeout(resolve, viewWaitMs) })])
      clearTimeout(timer)
    }
    const opened = disposed ? memoryLedger() : await openLedger()
    const book = (disposed || opened !== ledger) ? memoryLedger() : opened
    const hourOf = hourKeys(typeof timeZone === 'string' && timeZone !== '' ? timeZone : undefined)
    const storedTitles = book.titles()
    const liveTitles = rt.titleOf ?? (id => optionalService('sessionTitle')?.get?.(optionalService('sessions')?.get?.(id))?.title)
    const catalog = rt.cachedCatalog ? (rt.cachedCatalog() ?? []) : []
    const catalogByRef = new Map(catalog.filter(entry => entry?.ref).map(entry => [entry.ref, entry]))
    const titles = new Map()
    for (const [sessionId, title] of storedTitles) titles.set(sessionId, title)
    for (const id of listed) {
      let live
      try { live = liveTitles(id) } catch {}
      if (typeof live === 'string' && live.trim() !== '') titles.set(id, live)
    }
    return buildUsageView({
      groups: book.groups(),
      hourOf,
      nowMs: now(),
      scanning: scanning !== undefined,
      sessionTitle: id => titles.get(id) ?? '',
      isKnown: id => listed.has(id) || optionalService('sessions')?.get?.(id) !== undefined,
      modelOf: (provider, model) => {
        const ref = `${provider}/${model}`
        const entry = catalogByRef.get(ref)
        return { name: entry?.name ?? model, providerName: entry?.providerName }
      },
    })
  }

  const record = ({ sessionId, kind, provider, model, usage }) => {
    if (disposed) return
    const row = { key: `live:${randomUUID()}`, session: sessionId ?? '', time: now(), provider: provider ?? '', model: model ?? '', kind, ...tokensOf(usage) }
    if (ledger !== undefined) {
      try {
        ledger.add(row)
      } catch (error) { warn('token-usage: could not record a call: %s', error) }
      return
    }
    early.push(row)
    void openLedger().catch(() => {})
  }

  const counted = new WeakSet()
  ctx.on('llm/stream', (options, next) => {
    if (disposed) return next()
    const logicalSessionId = options?.sessionId
    if (logicalSessionId !== undefined && options?.purpose === undefined) return next()
    return (async function* meter() {
      let usage
      let flushed = false
      const entry = {
        flush(target) {
          if (flushed || usage === undefined) return
          flushed = true
          const row = { key: `live:${randomUUID()}`, session: logicalSessionId ?? '', time: now(), provider: options?.provider ?? '', model: options?.model ?? '', kind: options?.purpose ?? 'other', ...tokensOf(usage) }
          try { target?.add(row) } catch (error) { warn('token-usage: could not record a call: %s', error) }
        },
      }
      activeMeters.add(entry)
      try {
        for await (const chunk of next()) {
          if (chunk?.type === 'usage' && chunk.usage && typeof chunk.usage === 'object' && !counted.has(chunk)) {
            counted.add(chunk)
            usage = chunk.usage
          }
          yield chunk
        }
      } finally {
        activeMeters.delete(entry)
        if (!flushed && usage !== undefined) {
          flushed = true
          record({ sessionId: logicalSessionId, kind: options?.purpose ?? 'other', provider: options?.provider, model: options?.model, usage })
        }
      }
    })()
  })

  const scheduleTurnSync = (sessionId) => {
    if (disposed || typeof sessionId !== 'string' || sessionId === '') return
    const hasReader = typeof rt.observeSession === 'function' || typeof optionalService('sessionQuery')?.observeSession === 'function'
    if (!hasReader) return
    if (unreadable.has(sessionId)) return
    if (turnSyncing.has(sessionId)) {
      turnSyncPending.add(sessionId)
      return
    }
    const existing = turnSyncTimers.get(sessionId)
    if (existing !== undefined) clearTimeout(existing)
    const run = async () => {
      turnSyncTimers.delete(sessionId)
      if (disposed || scanning !== undefined || unreadable.has(sessionId)) return
      if (turnSyncing.has(sessionId)) {
        turnSyncPending.add(sessionId)
        return
      }
      turnSyncing.add(sessionId)
      try {
        const book = await openLedger().catch(() => undefined)
        if (disposed || scanning !== undefined || book === undefined || book !== ledger) return
        const signal = AbortSignal.any([AbortSignal.timeout(PAGE_TIMEOUT_MS), turnSyncAbort.signal])
        await scanSession(book, sessionId, undefined, signal)
      } catch {
      } finally {
        turnSyncing.delete(sessionId)
        if (!disposed && turnSyncPending.delete(sessionId)) scheduleTurnSync(sessionId)
      }
    }
    const timer = setTimeout(() => { void run() }, turnSyncDelayMs)
    timer.unref?.()
    turnSyncTimers.set(sessionId, timer)
  }
  ctx.on?.('session/event', (session, event) => {
    if (typeof session?.id !== 'string' || session.id === '') return
    if (event?.type !== 'turn/end') return
    if (session.origin === 'subagent' || session.header?.origin === 'subagent') return
    scheduleTurnSync(session.id)
  })

  const scanContext = {
    get ledger() { return ledger },
    get disposed() { return disposed },
    get scanning() { return scanning },
    set scanning(value) { scanning = value },
    openLedger, scanSession, optionalService, warn, now, rt,
    listed: () => listed,
    setListed: value => { listed = value },
    rememberUnreadable, rememberCorruptRevision, unreadable, corruptRevisions,
    scanParallel, scanTimeoutMs, scanSliceMs, rescanAfterMs,
    get scanAbort() { return scanAbort },
    set scanAbort(value) { scanAbort = value },
    get scannedAt() { return scannedAt },
    set scannedAt(value) { scannedAt = value },
  }
  return {
    scan: () => runScan(scanContext),
    usageView,
    record,
    checkpoint: opts => (disposed ? undefined : ledger?.checkpoint?.(opts)),
    get disposed() { return disposed },
  }
}

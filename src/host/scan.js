// Adapted from DS-Bot 0.4.15 src/host/usage.js (Apache-2.0, see LICENSE and NOTICE).
import { COMMIT_BATCH_SIZE, COMMIT_BATCH_MS } from './ledger-constants.js'
import { eachLimited, cacheState, sealFields, isNotFoundError, isCorruptError, yieldToEventLoop } from './ledger.js'

export function runScan(s) {
  const { openLedger, scanSession, optionalService, warn, now, scanParallel, scanTimeoutMs, scanSliceMs, rescanAfterMs, rt } = s
  const { disposed } = s
  const scan = () => {
    if (disposed) return Promise.resolve()
    if (s.scanning !== undefined) return s.scanning
    if (now() - s.scannedAt < rescanAfterMs) return Promise.resolve()
    const abort = new AbortController()
    s.scanAbort = abort
    const job = (async () => {
      const book = await openLedger()
      if (disposed || book !== s.ledger) return
      const signal = AbortSignal.any([AbortSignal.timeout(scanTimeoutMs), abort.signal])
      const persistence = optionalService('sessionPersistence')
      const liveSessions = optionalService('sessions')
      const query = optionalService('sessionQuery')
      let items = []
      let listSucceeded = false
      let persistedSnapshots = []
      let persistenceSucceeded = false
      const listTask = typeof rt.listSessions === 'function'
        ? rt.listSessions(signal).then((records) => { items = records ?? []; listSucceeded = true }, (error) => { if (!disposed && !abort.signal.aborted) warn('token-usage: could not list sessions: %s', error) })
        : typeof query?.listSessions === 'function'
          ? query.listSessions(signal).then((records) => {
            items = (records ?? []).map(record => {
              const header = record?.header ?? {}
              const id = header.id ?? record?.id
              const live = record?.live === true || liveSessions?.get?.(id) !== undefined
              return {
                sessionId: id,
                live,
                updatedAt: Math.max(header.createdAt ?? 0, header.updatedAt ?? 0),
                origin: header.origin,
                parentSessionId: header.parentSession,
              }
            }).filter(item => typeof item.sessionId === 'string' && item.sessionId !== '')
            listSucceeded = true
          }, (error) => { if (!disposed && !abort.signal.aborted) warn('token-usage: could not list sessions: %s', error) })
          : Promise.resolve()
      const persistenceTask = typeof persistence?.list === 'function'
        ? persistence.list({ signal }).then((snaps) => {
          persistedSnapshots = Array.isArray(snaps) ? snaps : []
          persistenceSucceeded = true
        }, () => {})
        : Promise.resolve()
      await Promise.all([listTask, persistenceTask])
      if (disposed || book !== s.ledger) return
      if (listSucceeded) {
        s.setListed(new Set(items.map(item => item.sessionId)))
      }
      const persistedRevisions = new Map()
      const persistedIds = new Set()
      for (const snap of persistedSnapshots) {
        const id = snap?.header?.id
        if (typeof id !== 'string' || id === '') continue
        persistedIds.add(id)
        if (typeof snap.revision === 'string' && snap.revision !== '') persistedRevisions.set(id, snap.revision)
      }
      const isLive = item => item?.live === true || liveSessions?.get?.(item?.sessionId) !== undefined
      const sealOf = (item) => {
        if (isLive(item)) return undefined
        const revision = persistedRevisions.get(item.sessionId) ?? null
        return revision !== null ? { listed: null, revision } : undefined
      }
      const itemById = new Map()
      const targetOrder = []
      const targetSet = new Set()
      const sortedItems = [...items].sort((left, right) => (right?.updatedAt ?? 0) - (left?.updatedAt ?? 0))
      const liveTargets = []
      const coldTargets = []
      for (const item of sortedItems) {
        if (!item?.sessionId || targetSet.has(item.sessionId)) continue
        itemById.set(item.sessionId, item)
        targetSet.add(item.sessionId)
        if (isLive(item)) liveTargets.push(item.sessionId)
        else coldTargets.push(item.sessionId)
      }
      targetOrder.push(...liveTargets, ...coldTargets)
      const existingMarks = book.marks()
      if (!signal.aborted && listSucceeded && (typeof persistence?.list !== 'function' || persistenceSucceeded)) {
        const staleMarks = []
        for (const sessionId of existingMarks.keys()) {
          if (targetSet.has(sessionId)) continue
          if (persistenceSucceeded && persistedIds.has(sessionId)) continue
          if (liveSessions?.get?.(sessionId) !== undefined) continue
          staleMarks.push(sessionId)
          s.unreadable.delete(sessionId)
          s.corruptRevisions.delete(sessionId)
        }
        if (staleMarks.length > 0) book.pruneMarks(staleMarks)
      }
      const pending = []
      const backfill = []
      let sliceStart = performance.now()
      for (const sessionId of targetOrder) {
        if (disposed || book !== s.ledger || signal.aborted) break
        if (performance.now() - sliceStart >= scanSliceMs) {
          await yieldToEventLoop()
          sliceStart = performance.now()
          if (disposed || book !== s.ledger || signal.aborted) break
        }
        const item = itemById.get(sessionId)
        const seal = sealOf(item)
        const mark = existingMarks.get(sessionId)
        const stateHit = cacheState(mark, undefined, seal)
        if (stateHit === 'hit') continue
        if (stateHit === 'backfill') {
          backfill.push([sessionId, { ...mark, ...sealFields(seal) }])
          continue
        }
        if (seal?.revision !== null && seal?.revision !== undefined && s.corruptRevisions.get(sessionId) === seal.revision) continue
        pending.push({ sessionId, seal, mark })
      }
      if (disposed || book !== s.ledger) return
      if (backfill.length > 0) book.backfillMarks(backfill)

      let cut = 0
      const failed = []
      const pendingCommits = []
      let lastFlushAt = performance.now()
      const flushCommits = () => {
        if (disposed || book !== s.ledger || pendingCommits.length === 0) return
        const batch = pendingCommits.splice(0)
        book.commitBatch(batch)
        lastFlushAt = performance.now()
      }
      const maybeFlushCommits = () => {
        if (pendingCommits.length >= COMMIT_BATCH_SIZE || performance.now() - lastFlushAt >= COMMIT_BATCH_MS) flushCommits()
      }
      try {
        await eachLimited(pending, scanParallel, async ({ sessionId, seal, mark }) => {
          if (disposed || book !== s.ledger) return
          if (signal.aborted) {
            cut += 1
            return
          }
          try {
            await scanSession(book, sessionId, seal, signal, mark, entry => pendingCommits.push(entry))
            if (disposed || book !== s.ledger) return
            s.unreadable.delete(sessionId)
            s.corruptRevisions.delete(sessionId)
          } catch (error) {
            if (disposed || book !== s.ledger) return
            if (signal.aborted) {
              cut += 1
              return
            }
            if (isNotFoundError(error)) {
              book.deleteMark(sessionId)
              s.unreadable.delete(sessionId)
              s.corruptRevisions.delete(sessionId)
              return
            }
            if (isCorruptError(error) && seal?.revision) s.rememberCorruptRevision(sessionId, seal.revision)
            if (s.unreadable.has(sessionId)) return
            s.rememberUnreadable(sessionId)
            failed.push([sessionId, error])
            return
          }
          maybeFlushCommits()
        }, scanSliceMs)
      } finally {
        flushCommits()
      }
      if (disposed || book !== s.ledger) return
      const missed = failed.length + cut
      if (missed > 0) {
        warn('token-usage: could not read %d Session%s%s%s', missed, missed === 1 ? '' : 's',
          cut > 0 ? ' before the scan ran out of time' : '',
          failed.length > 0 ? `: ${failed.map(([sessionId]) => sessionId).join(', ')} (first error: ${failed[0][1]})` : '')
      }
    })().catch((error) => {
      if (!disposed) warn('token-usage: scan failed: %s', error)
    }).finally(() => {
      if (!disposed) s.scannedAt = now()
      if (s.scanAbort === abort) s.scanAbort = undefined
      s.scanning = undefined
    })
    s.scanning = job
    return job
  }
  return scan()
}

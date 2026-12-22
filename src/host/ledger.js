import { checkpointWal } from './wal.js'
import { memoryLedger } from './memory-ledger.js'
import { SLOT_MS, LEDGER_VERSION, WAL_BUSY_TIMEOUT_MS, WAL_AUTOCHECKPOINT_PAGES, WAL_JOURNAL_SIZE_LIMIT } from './ledger-constants.js'
import { callCount } from './fold.js'

export function addTo(groups, row) {
  const slot = Math.floor(row.time / SLOT_MS)
  const id = `${row.session}\n${row.provider}\n${row.model}\n${row.kind}\n${slot}`
  const group = groups.get(id) ?? { session: row.session, provider: row.provider, model: row.model, kind: row.kind, slot, input: 0, cacheRead: 0, cacheWrite: 0, output: 0, calls: 0 }
  group.input += row.input
  group.cacheRead += row.cacheRead
  group.cacheWrite += row.cacheWrite
  group.output += row.output
  group.calls += row.calls ?? 1
  groups.set(id, group)
}

export const sealFields = seal => ({ sealed: seal !== undefined, listed: seal?.listed ?? null, revision: seal?.revision ?? null })

export function sealChanged(mark, seal) {
  const next = sealFields(seal)
  return mark.sealed !== next.sealed || mark.listed !== next.listed || mark.revision !== next.revision
}

export function cacheState(mark, asOfSeq, seal) {
  if (mark === undefined) return 'miss'
  if (seal !== undefined) {
    if (!mark.sealed) return 'miss'
    if (seal.revision !== null && seal.revision !== undefined) {
      if (mark.revision === seal.revision) return 'hit'
      if (seal.listed !== null && seal.listed !== undefined && mark.listed === seal.listed && mark.revision === null) return 'backfill'
      return 'miss'
    }
    if (seal.listed !== null && seal.listed !== undefined) return mark.listed === seal.listed ? 'hit' : 'miss'
    return 'miss'
  }
  if (!mark.sealed && Number.isSafeInteger(asOfSeq) && asOfSeq === mark.through) return 'hit'
  return 'miss'
}

export function sqliteLedger(DatabaseSync, path) {
  const db = new DatabaseSync(path)
  try {
    db.exec(`PRAGMA busy_timeout = ${WAL_BUSY_TIMEOUT_MS}`)
    db.exec('PRAGMA journal_mode = WAL')
    db.exec('PRAGMA synchronous = FULL')
    db.exec(`PRAGMA wal_autocheckpoint = ${WAL_AUTOCHECKPOINT_PAGES}`)
    db.exec(`PRAGMA journal_size_limit = ${WAL_JOURNAL_SIZE_LIMIT}`)
    const version = db.prepare('PRAGMA user_version').get().user_version
    const tableColumns = name => db.prepare(`PRAGMA table_info(${name})`).all().map(col => col.name)
    const needsRebuild = version !== LEDGER_VERSION || !tableColumns('calls').includes('calls') || !tableColumns('marks').includes('revision') || !tableColumns('titles').includes('title')
    if (needsRebuild) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const hasCalls = tableColumns('calls').length > 0
        if (hasCalls && !tableColumns('calls').includes('calls')) db.exec('ALTER TABLE calls ADD COLUMN calls INTEGER NOT NULL DEFAULT 1')
        const hasMarks = tableColumns('marks').length > 0
        if (hasMarks && !tableColumns('marks').includes('listed')) db.exec('ALTER TABLE marks ADD COLUMN listed INTEGER')
        if (hasMarks && !tableColumns('marks').includes('revision')) db.exec('ALTER TABLE marks ADD COLUMN revision TEXT')
        db.exec(`
          DROP TRIGGER IF EXISTS calls_insert;
          DROP TRIGGER IF EXISTS calls_delete;
          DROP TRIGGER IF EXISTS calls_replace;
          DROP TABLE IF EXISTS call_slots;
          CREATE TABLE IF NOT EXISTS calls (key TEXT PRIMARY KEY, session TEXT NOT NULL, time INTEGER NOT NULL, provider TEXT NOT NULL, model TEXT NOT NULL, kind TEXT NOT NULL, live INTEGER NOT NULL, input INTEGER NOT NULL, cache_read INTEGER NOT NULL, cache_write INTEGER NOT NULL, output INTEGER NOT NULL, calls INTEGER NOT NULL DEFAULT 1);
          CREATE INDEX IF NOT EXISTS calls_session ON calls (session);
          CREATE TABLE IF NOT EXISTS marks (session TEXT PRIMARY KEY, through INTEGER NOT NULL, fold TEXT NOT NULL, sealed INTEGER NOT NULL, listed INTEGER, revision TEXT);
          CREATE TABLE IF NOT EXISTS titles (session TEXT PRIMARY KEY, title TEXT NOT NULL);
          CREATE TABLE call_slots (session TEXT NOT NULL, provider TEXT NOT NULL, model TEXT NOT NULL, kind TEXT NOT NULL, slot INTEGER NOT NULL, input INTEGER NOT NULL, cache_read INTEGER NOT NULL, cache_write INTEGER NOT NULL, output INTEGER NOT NULL, calls INTEGER NOT NULL, PRIMARY KEY (session, provider, model, kind, slot)) WITHOUT ROWID;
          INSERT INTO call_slots SELECT session, provider, model, kind, time / ${SLOT_MS}, SUM(input), SUM(cache_read), SUM(cache_write), SUM(output), SUM(calls) FROM calls GROUP BY session, provider, model, kind, time / ${SLOT_MS};
          CREATE TRIGGER calls_insert AFTER INSERT ON calls BEGIN
            INSERT INTO call_slots VALUES (new.session, new.provider, new.model, new.kind, new.time / ${SLOT_MS}, new.input, new.cache_read, new.cache_write, new.output, new.calls)
            ON CONFLICT (session, provider, model, kind, slot) DO UPDATE SET
              input = input + excluded.input, cache_read = cache_read + excluded.cache_read,
              cache_write = cache_write + excluded.cache_write, output = output + excluded.output, calls = calls + excluded.calls;
          END;
          CREATE TRIGGER calls_delete AFTER DELETE ON calls BEGIN
            UPDATE call_slots SET input = call_slots.input - old.input, cache_read = call_slots.cache_read - old.cache_read,
              cache_write = call_slots.cache_write - old.cache_write, output = call_slots.output - old.output, calls = call_slots.calls - old.calls
              WHERE call_slots.session = old.session AND call_slots.provider = old.provider AND call_slots.model = old.model AND call_slots.kind = old.kind AND slot = old.time / ${SLOT_MS};
            DELETE FROM call_slots WHERE (session, provider, model, kind, slot) = (old.session, old.provider, old.model, old.kind, old.time / ${SLOT_MS}) AND calls <= 0;
          END;
          CREATE TRIGGER calls_replace BEFORE INSERT ON calls WHEN EXISTS (SELECT 1 FROM calls WHERE key = new.key) BEGIN
            UPDATE call_slots SET input = call_slots.input - (SELECT input FROM calls WHERE key = new.key), cache_read = call_slots.cache_read - (SELECT cache_read FROM calls WHERE key = new.key),
              cache_write = call_slots.cache_write - (SELECT cache_write FROM calls WHERE key = new.key), output = call_slots.output - (SELECT output FROM calls WHERE key = new.key), calls = call_slots.calls - (SELECT calls FROM calls WHERE key = new.key)
              WHERE call_slots.session = (SELECT session FROM calls WHERE key = new.key) AND call_slots.provider = (SELECT provider FROM calls WHERE key = new.key) AND call_slots.model = (SELECT model FROM calls WHERE key = new.key) AND call_slots.kind = (SELECT kind FROM calls WHERE key = new.key) AND slot = (SELECT time / ${SLOT_MS} FROM calls WHERE key = new.key);
            DELETE FROM call_slots WHERE (session, provider, model, kind, slot) = (SELECT session, provider, model, kind, time / ${SLOT_MS} FROM calls WHERE key = new.key) AND calls <= 0;
          END;
          PRAGMA user_version = ${LEDGER_VERSION};`)
        db.exec('COMMIT')
      } catch (error) {
        try { db.exec('ROLLBACK') } catch {}
        throw error
      }
    }
    const put = db.prepare('INSERT OR REPLACE INTO calls (key, session, time, provider, model, kind, live, input, cache_read, cache_write, output, calls) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    const dropLogged = db.prepare('DELETE FROM calls WHERE session = ? AND live = 0')
    const getMark = db.prepare('SELECT through, fold, sealed, listed, revision FROM marks WHERE session = ?')
    const allMarks = db.prepare('SELECT session, through, fold, sealed, listed, revision FROM marks')
    const setMark = db.prepare('INSERT OR REPLACE INTO marks (session, through, fold, sealed, listed, revision) VALUES (?, ?, ?, ?, ?, ?)')
    const delMark = db.prepare('DELETE FROM marks WHERE session = ?')
    const allTitles = db.prepare('SELECT session, title FROM titles')
    const putTitle = db.prepare('INSERT OR REPLACE INTO titles (session, title) VALUES (?, ?)')
    const grouped = db.prepare('SELECT session, provider, model, kind, slot, input, cache_read AS cacheRead, cache_write AS cacheWrite, output, calls FROM call_slots ORDER BY session, provider, model, kind, slot')
    const insert = (row, live) => put.run(row.key, row.session, row.time, row.provider, row.model, row.kind, live ? 1 : 0, row.input, row.cacheRead, row.cacheWrite, row.output, callCount(row.calls))
    const decodeMark = row => ({ through: row.through, fold: JSON.parse(row.fold), sealed: row.sealed === 1, listed: row.listed ?? null, revision: row.revision ?? null })
    const walPath = `${path}-wal`
    checkpointWal(db, { walPath })
    return {
      mark(session) {
        const row = getMark.get(session)
        return row === undefined ? undefined : decodeMark(row)
      },
      marks: () => new Map(allMarks.all().map(row => [row.session, decodeMark(row)])),
      deleteMark: session => { delMark.run(session) },
      pruneMarks(sessions) {
        if (sessions.length === 0) return
        db.exec('BEGIN IMMEDIATE')
        try {
          for (const session of sessions) delMark.run(session)
          db.exec('COMMIT')
        } catch (error) {
          try { db.exec('ROLLBACK') } catch {}
          throw error
        }
      },
      backfillMarks(entries) {
        if (entries.length === 0) return
        db.exec('BEGIN IMMEDIATE')
        try {
          for (const [session, mark] of entries) {
            setMark.run(session, mark.through, JSON.stringify(mark.fold), mark.sealed ? 1 : 0, mark.listed ?? null, mark.revision ?? null)
          }
          db.exec('COMMIT')
        } catch (error) {
          try { db.exec('ROLLBACK') } catch {}
          throw error
        }
      },
      commit(session, { rows, reset, mark, title }) {
        db.exec('BEGIN IMMEDIATE')
        try {
          if (reset) dropLogged.run(session)
          for (const row of rows) insert(row, false)
          setMark.run(session, mark.through, JSON.stringify(mark.fold), mark.sealed ? 1 : 0, mark.listed ?? null, mark.revision ?? null)
          if (typeof title === 'string' && title !== '') putTitle.run(session, title)
          db.exec('COMMIT')
        } catch (error) {
          try { db.exec('ROLLBACK') } catch {}
          throw error
        }
      },
      commitBatch(entries) {
        if (entries.length === 0) return
        db.exec('BEGIN IMMEDIATE')
        try {
          for (const { session, rows, reset, mark, title } of entries) {
            if (reset) dropLogged.run(session)
            for (const row of rows) insert(row, false)
            setMark.run(session, mark.through, JSON.stringify(mark.fold), mark.sealed ? 1 : 0, mark.listed ?? null, mark.revision ?? null)
            if (typeof title === 'string' && title !== '') putTitle.run(session, title)
          }
          db.exec('COMMIT')
        } catch (error) {
          try { db.exec('ROLLBACK') } catch {}
          throw error
        }
      },
      add: row => insert(row, true),
      titles: () => new Map(allTitles.all().map(row => [row.session, row.title])),
      setTitle: (session, title) => putTitle.run(session, title),
      groups: () => grouped.all().map(row => ({ ...row, slot: Number(row.slot) })),
      checkpoint: opts => checkpointWal(db, { walPath, ...opts }),
      close: () => {
        checkpointWal(db, { closing: true })
        db.close()
      },
    }
  } catch (error) {
    db.close()
    throw error
  }
}

export function hourKeys(timeZone) {
  let format
  try {
    format = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
  } catch {
    format = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
  }
  const cache = new Map()
  return (time) => {
    const slot = Math.floor(time / SLOT_MS)
    let key = cache.get(slot)
    if (key === undefined) {
      const part = Object.fromEntries(format.formatToParts(new Date(slot * SLOT_MS)).map(({ type, value }) => [type, value]))
      key = `${part.year}-${part.month}-${part.day} ${part.hour}`
      cache.set(slot, key)
    }
    return key
  }
}

export const yieldToEventLoop = () => new Promise((resolve) => {
  if (typeof setImmediate === 'function') setImmediate(resolve)
  else setTimeout(resolve, 0)
})

export const isNotFoundError = error => error?.code === 'session/not-found'
  || error?.code === 'SESSION_QUERY_SESSION_NOT_FOUND'
  || error?.name === 'SessionPersistenceNotFoundError'

export const isCorruptError = error => error?.code === 'SESSION_QUERY_CORRUPT_SESSION'
  || error?.name === 'SessionPersistenceCorruptionError'
  || (error?.code === 'subagent/catalog-diagnostic' && error?.details?.reason === 'corrupt')

export async function eachLimited(items, limit, work, sliceMs) {
  let next = 0
  let sliceStart = performance.now()
  const lane = async () => {
    for (;;) {
      if (next >= items.length) return
      if (performance.now() - sliceStart >= sliceMs) {
        await yieldToEventLoop()
        sliceStart = performance.now()
      }
      if (next >= items.length) return
      const item = items[next]
      next += 1
      await work(item)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane))
}

export { memoryLedger }

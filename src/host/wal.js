import { statSync } from 'node:fs'
import { WAL_BUSY_TIMEOUT_MS, WAL_TRUNCATE_PAGES } from './ledger-constants.js'

/**
 * @param {any} db
 * @param {{ truncate?: boolean, closing?: boolean, truncateAtPages?: number, walPath?: string }} [options]
 */
export function checkpointWal(db, { truncate = false, closing = false, truncateAtPages = WAL_TRUNCATE_PAGES, walPath } = {}) {
  if (db === undefined || db === null) return undefined
  try {
    if (closing) {
      try { db.exec('PRAGMA busy_timeout = 0') } catch {}
      try {
        const res = db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get()
        if (res?.busy === 0) return res
      } catch {}
      try {
        return db.prepare('PRAGMA wal_checkpoint(PASSIVE)').get()
      } catch {
        return undefined
      }
    }
    const passive = db.prepare('PRAGMA wal_checkpoint(PASSIVE)').get()
    const walOversized = () => {
      if (typeof walPath !== 'string' || walPath === '') return false
      try {
        return statSync(walPath).size >= truncateAtPages * 4096
      } catch {
        return false
      }
    }
    const shouldTruncate = truncate || (passive?.busy === 0 && (Number(passive?.log ?? 0) >= truncateAtPages || walOversized()))
    if (!shouldTruncate) return passive
    try {
      db.exec('PRAGMA busy_timeout = 0')
      return db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get() ?? passive
    } catch {
      return passive
    } finally {
      try { db.exec(`PRAGMA busy_timeout = ${WAL_BUSY_TIMEOUT_MS}`) } catch {}
    }
  } catch {
    return undefined
  }
}

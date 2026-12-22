import { addTo } from './ledger.js'

export function memoryLedger() {
  const calls = new Map()
  const marks = new Map()
  const titles = new Map()
  return {
    mark: session => marks.get(session),
    marks: () => new Map(marks),
    deleteMark: session => { marks.delete(session) },
    pruneMarks(sessions) {
      for (const session of sessions) marks.delete(session)
    },
    backfillMarks(entries) {
      for (const [session, mark] of entries) marks.set(session, mark)
    },
    commit(session, { rows, reset, mark, title }) {
      if (reset) for (const [key, row] of calls) if (row.session === session && !row.live) calls.delete(key)
      for (const row of rows) calls.set(row.key, row)
      marks.set(session, mark)
      if (typeof title === 'string' && title !== '') titles.set(session, title)
    },
    commitBatch(entries) {
      for (const entry of entries) this.commit(entry.session, entry)
    },
    add: row => calls.set(row.key, { ...row, live: true }),
    titles: () => new Map(titles),
    setTitle: (session, title) => titles.set(session, title),
    groups() {
      const groups = new Map()
      for (const row of calls.values()) addTo(groups, row)
      return [...groups.values()]
    },
    checkpoint() { return undefined },
    close() {},
  }
}

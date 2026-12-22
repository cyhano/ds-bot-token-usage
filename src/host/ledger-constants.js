import { availableParallelism, cpus } from 'node:os'

export const SLOT_MS = 15 * 60_000
export const LEDGER_VERSION = 5
export const WAL_BUSY_TIMEOUT_MS = 5000
export const WAL_AUTOCHECKPOINT_PAGES = 250
export const WAL_TRUNCATE_PAGES = 250
export const WAL_JOURNAL_SIZE_LIMIT = WAL_TRUNCATE_PAGES * 4096
export const WAL_CHECKPOINT_INTERVAL_MS = 10 * 60_000
export const WAL_CHECKPOINT_WRITES = 50
export const PAGE_TIMEOUT_MS = 20_000
export const SCAN_TIMEOUT_MS = 180_000
export const SCAN_SLICE_MS = 12
export const COMMIT_BATCH_SIZE = 32
export const COMMIT_BATCH_MS = 200
export const VIEW_WAIT_MS = 2_000
export const RESCAN_AFTER_MS = 5_000
export const SEAL_AFTER_MS = 60_000
export const DEFAULT_SCAN_PARALLEL = Math.max(4, Math.min(8, Math.floor((typeof availableParallelism === 'function' ? availableParallelism() : cpus().length) / 2) || 4))

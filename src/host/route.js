export const VIEW_PATH = '/api/token-usage/view'

const TIME_ZONE_MAX = 64
const TIME_ZONE_PATTERN = /^[A-Za-z0-9_+\-/]+$/

export function normalizeTimeZone(raw) {
  if (typeof raw !== 'string') return undefined
  const value = raw.trim()
  if (value === '' || value.length > TIME_ZONE_MAX || !TIME_ZONE_PATTERN.test(value)) return undefined
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: value }).format(0)
    return value
  } catch {
    return undefined
  }
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  res.end(payload)
}

export function createViewRoute({ view }) {
  return {
    kind: 'exact',
    path: VIEW_PATH,
    handler: async (req, res) => {
      if (req.method !== 'GET') {
        res.writeHead(405, { allow: 'GET' })
        res.end()
        return
      }
      try {
        const url = new URL(req.url ?? VIEW_PATH, 'http://localhost')
        const timeZone = normalizeTimeZone(url.searchParams.get('timeZone') ?? undefined)
        const payload = await view(timeZone === undefined ? {} : { timeZone })
        sendJson(res, 200, payload)
      } catch (error) {
        sendJson(res, 500, { error: { code: 'token-usage/view-failed', message: error?.message ?? String(error) } })
      }
    },
  }
}

// The database records TWD per 1 unit of the expense currency.
// The upstream TWD table is the reciprocal: currency units per 1 TWD.
const RATE_URLS = [
  'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/twd.json',
  'https://latest.currency-api.pages.dev/v1/currencies/twd.json',
]
const CACHE_MS = 15 * 60 * 1000
const REQUEST_TIMEOUT_MS = 5000

const positiveNumber = value => (typeof value === 'number' || typeof value === 'string')
  && String(value).trim() !== '' && Number.isFinite(Number(value)) && Number(value) > 0

// 1 was the erroneous default for every supported foreign currency. Treat
// such records as needing verification, rather than silently rewriting them.
export function isValidExpenseRate(currency, value) {
  if (!currency || currency === 'TWD') return true
  return positiveNumber(value) && Number(value) !== 1
}

export function storedExpenseRate(expense) {
  if (!expense.currency || expense.currency === 'TWD') return 1
  return isValidExpenseRate(expense.currency, expense.exchange_rate)
    ? Number(expense.exchange_rate)
    : NaN
}

export function hasUnverifiedExpenseRate(expense) {
  return !Number.isFinite(storedExpenseRate(expense))
}

// Separate instances allow deterministic tests without a network or shared cache.
export function createExchangeRateClient(fetchImpl = (...args) => fetch(...args), now = Date.now) {
  const cache = new Map()
  const pending = new Map()

  async function fetchRate(code) {
    for (const url of RATE_URLS) {
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
      try {
        const response = await fetchImpl(url, { signal: controller.signal })
        if (!response.ok) continue
        const data = await response.json()
        const value = data?.twd?.[code.toLowerCase()]
        if (typeof value !== 'number' || !isValidExpenseRate(code, value)) continue
        // Cache only validated quotes; do not use an expired quote if every
        // source fails (the user can enter a verified rate manually).
        cache.set(code, { value, at: now() })
        return value
      } catch {
        // Try the mirror on network failure, timeout or invalid JSON.
      } finally {
        clearTimeout(timeout)
      }
    }
    throw new Error('Exchange rate unavailable')
  }

  return async function getDisplayRate(currency) {
    const code = (currency || 'TWD').toUpperCase()
    if (code === 'TWD') return 1
    const hit = cache.get(code)
    if (hit && now() - hit.at < CACHE_MS) return hit.value
    if (!pending.has(code)) {
      pending.set(code, fetchRate(code).finally(() => pending.delete(code)))
    }
    return pending.get(code)
  }
}

export const getDisplayRate = createExchangeRateClient()

export function toExpenseRate(displayRate) {
  if (!positiveNumber(displayRate)) throw new Error('Invalid exchange rate')
  return (1 / Number(displayRate)).toFixed(6)
}

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  createExchangeRateClient,
  hasUnverifiedExpenseRate,
  isValidExpenseRate,
  storedExpenseRate,
  toExpenseRate,
} from './exchangeRates.js'

const response = rates => ({ ok: true, json: async () => ({ twd: rates }) })

test('TWD is 1 and requires no upstream request', async () => {
  let calls = 0
  const getRate = createExchangeRateClient(async () => { calls++ })
  assert.equal(await getRate('TWD'), 1)
  assert.equal(calls, 0)
})

test('JPY conversion has the correct direction for expenses and display', async () => {
  const getRate = createExchangeRateClient(async () => response({ jpy: 4.8 }))
  const displayRate = await getRate('JPY')
  const expenseRate = Number(toExpenseRate(displayRate))
  assert.ok(Math.abs(10000 * expenseRate - 2083.33) < 0.01)
  assert.ok(Math.abs(10000 * expenseRate * displayRate - 10000) < 0.03)
})

test('fetch falls back on HTTP failure, network failure, malformed and invalid rates', async () => {
  for (const first of [
    async () => ({ ok: false }),
    async () => { throw new Error('network error') },
    async () => ({ ok: true, json: async () => { throw new Error('invalid JSON') } }),
    async () => response({}),
    async () => response({ jpy: 0 }),
    async () => response({ jpy: 1 }),
    async () => response({ jpy: '4.8' }),
  ]) {
    const urls = []
    const getRate = createExchangeRateClient(async url => {
      urls.push(url)
      return urls.length === 1 ? first() : response({ jpy: 4.8 })
    })
    assert.equal(await getRate('JPY'), 4.8)
    assert.equal(urls.length, 2)
    assert.notEqual(urls[0], urls[1])
  }
})

test('all sources failing rejects, never returns 1 or caches a failed result', async () => {
  let calls = 0
  const getRate = createExchangeRateClient(async () => {
    calls++
    return calls < 3 ? response({ jpy: 1 }) : response({ jpy: 4.8 })
  })
  await assert.rejects(getRate('JPY'), /unavailable/)
  assert.equal(await getRate('JPY'), 4.8)
  assert.equal(calls, 3)
})

test('concurrent requests share the rate fetch and short-lived cache; expired rates are not used on failure', async () => {
  let time = 0
  let calls = 0
  let success = true
  const getRate = createExchangeRateClient(async () => {
    calls++
    return success ? response({ jpy: 4.8 }) : response({})
  }, () => time)
  assert.deepEqual(await Promise.all([getRate('JPY'), getRate('JPY')]), [4.8, 4.8])
  assert.equal(await getRate('JPY'), 4.8)
  assert.equal(calls, 1)
  success = false
  time += 16 * 60 * 1000
  await assert.rejects(getRate('JPY'), /unavailable/)
  assert.equal(calls, 3)
})

test('manual foreign rates must be positive finite numbers and not 1:1', () => {
  for (const value of [undefined, null, '', ' ', '1', 1, 0, '0', -1, 'abc', '0.2.3', Infinity, NaN, true]) {
    assert.equal(isValidExpenseRate('JPY', value), false)
  }
  assert.equal(isValidExpenseRate('JPY', '0.208333'), true)
  assert.equal(isValidExpenseRate('KRW', '0.0224'), true)
  assert.equal(isValidExpenseRate('USD', '32.4'), true)
  assert.equal(isValidExpenseRate('TWD', 1), true)
})

test('historical wrong or missing foreign rates are flagged but valid saved/manual rates remain unchanged', () => {
  assert.equal(hasUnverifiedExpenseRate({ currency: 'JPY', exchange_rate: 1 }), true)
  assert.equal(hasUnverifiedExpenseRate({ currency: 'JPY', exchange_rate: null }), true)
  assert.equal(hasUnverifiedExpenseRate({ currency: 'JPY', exchange_rate: '0.195' }), false)
  assert.equal(storedExpenseRate({ currency: 'JPY', exchange_rate: '0.195' }), 0.195)
  assert.equal(storedExpenseRate({ currency: 'TWD', exchange_rate: 1 }), 1)
  assert.equal(storedExpenseRate({ currency: null, exchange_rate: null }), 1)
  assert.ok(Number.isNaN(storedExpenseRate({ currency: 'USD', exchange_rate: 1 })))
})

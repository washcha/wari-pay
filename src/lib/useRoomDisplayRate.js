import { useEffect, useState } from 'react'
import { getDisplayRate } from './exchangeRates'

export default function useRoomDisplayRate(currency = 'TWD') {
  const code = currency || 'TWD'
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState(null)

  useEffect(() => {
    if (code === 'TWD') return
    let active = true
    getDisplayRate(code).then(
      rate => { if (active) setResult({ code, attempt, rate, failed: false }) },
      () => { if (active) setResult({ code, attempt, rate: null, failed: true }) },
    )
    return () => { active = false }
  }, [code, attempt])

  const current = result?.code === code && result?.attempt === attempt ? result : null
  return {
    rate: code === 'TWD' ? 1 : current?.rate ?? null,
    failed: code !== 'TWD' && !!current?.failed,
    retry: () => setAttempt(value => value + 1),
  }
}

import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'

export function useOrderId(): string | null {
  const [params] = useSearchParams()
  return useMemo(() => {
    const raw = params.get('order')?.trim()
    return raw ? raw : null
  }, [params])
}

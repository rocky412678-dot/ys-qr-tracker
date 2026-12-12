/** 数値化（空文字・不正値は null） */
export function toMoney(value: unknown): number | null {
  if (value === '' || value == null) return null
  const n = typeof value === 'number' ? value : Number(String(value).replace(/,/g, ''))
  return Number.isFinite(n) ? n : null
}

export function formatYen(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—'
  return `¥${Math.round(value).toLocaleString('ja-JP')}`
}

export function formatYenDelta(value: number): string {
  const abs = formatYen(Math.abs(value))
  return value >= 0 ? `+${abs}` : `-${abs.replace('¥', '¥')}`
}

export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value == null || !Number.isFinite(value)) return '—'
  return `${value.toFixed(digits)}%`
}

export function calcThroughput(revenue: number, tvc: number): {
  throughput: number
  rate: number
} {
  const throughput = revenue - tvc
  const rate = revenue > 0 ? (throughput / revenue) * 100 : 0
  return { throughput, rate }
}

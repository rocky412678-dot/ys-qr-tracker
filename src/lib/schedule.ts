/** 日付ユーティリティ（Asia/Tokyo・予実ガント／逆算プレビュー用） */

const TOKYO = 'Asia/Tokyo'

export function parseDateOnly(value: string | undefined | null): Date | null {
  const raw = (value ?? '').trim()
  if (!raw) return null
  const m = raw.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/)
  if (m) {
    const y = Number(m[1])
    const mo = Number(m[2])
    const d = Number(m[3])
    const dt = new Date(Date.UTC(y, mo - 1, d))
    if (
      dt.getUTCFullYear() === y &&
      dt.getUTCMonth() === mo - 1 &&
      dt.getUTCDate() === d
    ) {
      return dt
    }
    return null
  }
  const dt = new Date(raw)
  if (Number.isNaN(dt.getTime())) return null
  return new Date(
    Date.UTC(dt.getFullYear(), dt.getMonth(), dt.getDate()),
  )
}

export function formatMd(value: string | undefined | null): string {
  const dt = parseDateOnly(value)
  if (!dt) return '—'
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const d = String(dt.getUTCDate()).padStart(2, '0')
  return `${m}/${d}`
}

export function formatYmdSlash(dt: Date): string {
  const y = dt.getUTCFullYear()
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const d = String(dt.getUTCDate()).padStart(2, '0')
  return `${y}/${m}/${d}`
}

export function formatYmdDash(dt: Date): string {
  const y = dt.getUTCFullYear()
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const d = String(dt.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function todayTokyoDate(): Date {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TOKYO,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const y = Number(parts.find((p) => p.type === 'year')?.value)
  const m = Number(parts.find((p) => p.type === 'month')?.value)
  const d = Number(parts.find((p) => p.type === 'day')?.value)
  return new Date(Date.UTC(y, m - 1, d))
}

export function addCalendarDays(dt: Date, days: number): Date {
  const next = new Date(dt.getTime())
  next.setUTCDate(next.getUTCDate() + days)
  return next
}

export function isWeekend(dt: Date): boolean {
  const day = dt.getUTCDay()
  return day === 0 || day === 6
}

/** 営業日を加算（土日スキップ）。days=0 なら同日。 */
export function addBusinessDays(dt: Date, days: number): Date {
  if (days === 0) return new Date(dt.getTime())
  const step = days > 0 ? 1 : -1
  let remaining = Math.abs(days)
  let cursor = new Date(dt.getTime())
  while (remaining > 0) {
    cursor = addCalendarDays(cursor, step)
    if (!isWeekend(cursor)) remaining -= 1
  }
  return cursor
}

/** 希望納期からバッファ営業日を引いた社内完成目標 */
export function internalTargetFromDeadline(
  deadline: string,
  bufferDays: number,
): Date | null {
  const base = parseDateOnly(deadline)
  if (!base) return null
  const buf = Math.max(0, Math.floor(bufferDays) || 0)
  return addBusinessDays(base, -buf)
}

export interface PreviewStep {
  stepNo: number
  name: string
  start: string
  end: string
}

/**
 * 必要工程を社内完成目標から逆算して等分（各工程最低1営業日）。
 * 手動工数指定時は hours 比率で日数を配分。
 */
export function buildBackwardSchedulePreview(args: {
  deadline: string
  bufferDays: number
  steps: Array<{ stepNo: number; name: string; hours?: number | null }>
  planningMode: '自動比率' | '工数指定'
}): { steps: PreviewStep[]; firstStart: string | null; lateAtRegistration: boolean } {
  const target = internalTargetFromDeadline(args.deadline, args.bufferDays)
  if (!target || args.steps.length === 0) {
    return { steps: [], firstStart: null, lateAtRegistration: false }
  }

  const weights = args.steps.map((s) => {
    if (args.planningMode === '工数指定') {
      const h = s.hours != null && Number.isFinite(s.hours) ? Number(s.hours) : 0
      return Math.max(1, h > 0 ? Math.ceil(h / 8) : 1)
    }
    return 1
  })

  const result: PreviewStep[] = []
  let endCursor = target
  for (let i = args.steps.length - 1; i >= 0; i -= 1) {
    const days = weights[i]
    const end = endCursor
    const start = addBusinessDays(end, -(days - 1))
    result.unshift({
      stepNo: args.steps[i].stepNo,
      name: args.steps[i].name,
      start: formatYmdSlash(start),
      end: formatYmdSlash(end),
    })
    endCursor = addBusinessDays(start, -1)
  }

  const firstStart = result[0]?.start ?? null
  const today = todayTokyoDate()
  const firstDt = parseDateOnly(firstStart)
  const lateAtRegistration = Boolean(firstDt && firstDt.getTime() < today.getTime())

  return { steps: result, firstStart, lateAtRegistration }
}

export function daysBetweenInclusive(start: Date, end: Date): number {
  const ms = end.getTime() - start.getTime()
  return Math.floor(ms / 86_400_000) + 1
}

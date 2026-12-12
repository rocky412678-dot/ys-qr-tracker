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

/** 開始〜終了の営業日数（両端含む）。終了が前なら 0。 */
export function countBusinessDaysInclusive(start: Date, end: Date): number {
  if (end.getTime() < start.getTime()) return 0
  let count = 0
  let cursor = new Date(start.getTime())
  while (cursor.getTime() <= end.getTime()) {
    if (!isWeekend(cursor)) count += 1
    cursor = addCalendarDays(cursor, 1)
  }
  return count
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

/** 難易度ごとの材料手配日数デフォルト */
export function defaultMaterialLeadDays(difficulty: string): number {
  if (difficulty === '特急') return 1
  if (difficulty === '難しい') return 5
  return 3 // 簡単 / 普通 / その他
}

export interface PreviewStep {
  stepNo: number
  name: string
  start: string
  end: string
}

function distributeDays(total: number, count: number): number[] {
  if (count <= 0) return []
  const base = Math.max(1, Math.floor(total / count))
  const days = Array.from({ length: count }, () => base)
  let used = base * count
  let i = 0
  while (used < total) {
    days[i % count] += 1
    used += 1
    i += 1
  }
  // total が count 未満のときも最低1日ずつ（超過は late 側で判定）
  if (total < count) {
    return Array.from({ length: count }, () => 1)
  }
  return days
}

/**
 * 必要工程の逆算／順算プレビュー。
 * 自動比率: Step3 は materialLeadDays、Step4–10 は手配＋バッファ後の製造窓を分割。
 * 工数指定: 従来どおり工数比率（Step3 は materialLeadDays があれば優先）。
 */
export function buildBackwardSchedulePreview(args: {
  deadline: string
  bufferDays: number
  materialLeadDays?: number
  orderDate?: string
  steps: Array<{ stepNo: number; name: string; hours?: number | null }>
  planningMode: '自動比率' | '工数指定'
}): { steps: PreviewStep[]; firstStart: string | null; lateAtRegistration: boolean } {
  const deadlineDt = parseDateOnly(args.deadline)
  if (!deadlineDt || args.steps.length === 0) {
    return { steps: [], firstStart: null, lateAtRegistration: false }
  }

  const buffer = Math.max(0, Math.floor(args.bufferDays) || 0)
  const materialLead = Math.max(
    0,
    Math.floor(args.materialLeadDays ?? 0) || 0,
  )
  const orderDt = parseDateOnly(args.orderDate) ?? todayTokyoDate()
  const mfgEnd = addBusinessDays(deadlineDt, -buffer)
  const required = [...args.steps].sort((a, b) => a.stepNo - b.stepNo)

  if (args.planningMode === '工数指定') {
    const weights = required.map((s) => {
      if (s.stepNo === 3 && materialLead > 0) {
        return Math.max(1, materialLead)
      }
      const h = s.hours != null && Number.isFinite(s.hours) ? Number(s.hours) : 0
      return Math.max(1, h > 0 ? Math.ceil(h / 8) : 1)
    })
    const result: PreviewStep[] = []
    let endCursor = mfgEnd
    for (let i = required.length - 1; i >= 0; i -= 1) {
      const days = weights[i]
      const end = endCursor
      const start = addBusinessDays(end, -(days - 1))
      result.unshift({
        stepNo: required[i].stepNo,
        name: required[i].name,
        start: formatYmdSlash(start),
        end: formatYmdSlash(end),
      })
      endCursor = addBusinessDays(start, -1)
    }
    const firstStart = result[0]?.start ?? null
    const firstDt = parseDateOnly(firstStart)
    const lateAtRegistration = Boolean(
      firstDt && firstDt.getTime() < orderDt.getTime(),
    )
    return { steps: result, firstStart, lateAtRegistration }
  }

  // 自動比率: 受注日（orderDate）から順算。Step3=材料日数、4–10=製造窓分割
  const preMfg = required.filter((s) => s.stepNo < 4)
  const mfgSteps = required.filter((s) => s.stepNo >= 4 && s.stepNo <= 10)
  const result: PreviewStep[] = []
  let cursor = new Date(orderDt.getTime())
  // 週末開始なら翌営業日へ
  if (isWeekend(cursor)) {
    cursor = addBusinessDays(cursor, 1)
  }

  for (const step of preMfg) {
    const days =
      step.stepNo === 3
        ? Math.max(1, materialLead || 1)
        : 1
    const start = cursor
    const end = addBusinessDays(start, days - 1)
    result.push({
      stepNo: step.stepNo,
      name: step.name,
      start: formatYmdSlash(start),
      end: formatYmdSlash(end),
    })
    cursor = addBusinessDays(end, 1)
  }

  const mfgStart = cursor
  const available = countBusinessDaysInclusive(mfgStart, mfgEnd)
  const n = mfgSteps.length
  let lateAtRegistration = false

  if (n > 0) {
    if (available < n || mfgEnd.getTime() < mfgStart.getTime()) {
      lateAtRegistration = true
    }
    const dayParts = distributeDays(Math.max(available, n), n)
    let mfgCursor = mfgStart
    for (let i = 0; i < mfgSteps.length; i += 1) {
      const days = dayParts[i]
      const start = mfgCursor
      const end = addBusinessDays(start, days - 1)
      result.push({
        stepNo: mfgSteps[i].stepNo,
        name: mfgSteps[i].name,
        start: formatYmdSlash(start),
        end: formatYmdSlash(end),
      })
      mfgCursor = addBusinessDays(end, 1)
    }
    const lastEnd = parseDateOnly(result[result.length - 1]?.end)
    if (lastEnd && lastEnd.getTime() > mfgEnd.getTime()) {
      lateAtRegistration = true
    }
  } else if (result.length > 0) {
    const lastPre = parseDateOnly(result[result.length - 1]?.end)
    if (lastPre && lastPre.getTime() > mfgEnd.getTime()) {
      lateAtRegistration = true
    }
  }

  // 最低必要営業日が納期窓に収まらない場合も警告
  const procurementDays = preMfg.some((s) => s.stepNo === 3)
    ? Math.max(1, materialLead || 1)
    : 0
  const earlyDays = preMfg.filter((s) => s.stepNo !== 3).length
  const minNeeded = earlyDays + procurementDays + n + buffer
  const windowDays = countBusinessDaysInclusive(orderDt, deadlineDt)
  if (windowDays < minNeeded) {
    lateAtRegistration = true
  }

  const firstStart = result[0]?.start ?? null
  return { steps: result, firstStart, lateAtRegistration }
}

export function daysBetweenInclusive(start: Date, end: Date): number {
  const ms = end.getTime() - start.getTime()
  return Math.floor(ms / 86_400_000) + 1
}

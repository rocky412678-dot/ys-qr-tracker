import { useMemo } from 'react'
import type { ScheduleStep } from '../api/types'
import {
  addCalendarDays,
  formatMd,
  parseDateOnly,
  todayTokyoDate,
} from '../lib/schedule'

export interface PlanVsActualGanttProps {
  steps: ScheduleStep[]
  deadline?: string
  serverDate?: string
}

function collectDates(steps: ScheduleStep[], deadline?: string): Date[] {
  const out: Date[] = []
  const push = (v?: string) => {
    const d = parseDateOnly(v)
    if (d) out.push(d)
  }
  for (const s of steps) {
    push(s.baselineStart)
    push(s.baselineEnd)
    push(s.currentStart)
    push(s.currentEnd)
    push(s.actualStart)
    push(s.actualEnd)
  }
  push(deadline)
  return out
}

function pct(rangeStart: Date, rangeEnd: Date, value: Date): number {
  const span = Math.max(1, rangeEnd.getTime() - rangeStart.getTime())
  return ((value.getTime() - rangeStart.getTime()) / span) * 100
}

function barStyle(
  rangeStart: Date,
  rangeEnd: Date,
  startRaw: string,
  endRaw: string,
): { left: string; width: string } | null {
  const start = parseDateOnly(startRaw)
  const end = parseDateOnly(endRaw)
  if (!start || !end) return null
  const left = pct(rangeStart, rangeEnd, start)
  const right = pct(rangeStart, rangeEnd, addCalendarDays(end, 1))
  const width = Math.max(1.2, right - left)
  return { left: `${left}%`, width: `${width}%` }
}

function variancePill(step: ScheduleStep): {
  className: string
  label: string
} {
  if (!step.actualStart && (step.status === '未着手' || !step.status)) {
    return { className: 'gantt-pill gantt-pill--idle', label: '未着手' }
  }
  const v = step.varianceDays
  if (v == null || !Number.isFinite(v) || v === 0) {
    if (step.isOverdue) {
      return { className: 'gantt-pill gantt-pill--late', label: '遅延' }
    }
    return { className: 'gantt-pill gantt-pill--ok', label: '予定通り' }
  }
  if (v > 0) {
    return {
      className: 'gantt-pill gantt-pill--late',
      label: `+${v}日遅延`,
    }
  }
  return {
    className: 'gantt-pill gantt-pill--early',
    label: `${v}日前倒し`,
  }
}

function actualTone(step: ScheduleStep): string {
  const status = step.status || '未着手'
  if (status === '未着手') return 'gantt-bar--muted'
  if (status === '判断待ち') return 'gantt-bar--amber'
  if (step.isOverdue || (step.varianceDays != null && step.varianceDays > 0)) {
    return 'gantt-bar--late'
  }
  return 'gantt-bar--ontrack'
}

function actualEndFor(step: ScheduleStep, serverDate?: string): string {
  const status = step.status || ''
  if (
    !step.actualEnd &&
    (status === '進行中' || status === '判断待ち') &&
    serverDate
  ) {
    return serverDate
  }
  return step.actualEnd
}

export function PlanVsActualGantt({
  steps,
  deadline,
  serverDate,
}: PlanVsActualGanttProps) {
  const range = useMemo(() => {
    const dates = collectDates(steps, deadline)
    const today = parseDateOnly(serverDate) ?? todayTokyoDate()
    dates.push(today)
    if (dates.length === 0) return null
    let min = dates[0]
    let max = dates[0]
    for (const d of dates) {
      if (d.getTime() < min.getTime()) min = d
      if (d.getTime() > max.getTime()) max = d
    }
    // 余白を少し足す
    min = addCalendarDays(min, -1)
    max = addCalendarDays(max, 1)
    return { start: min, end: max }
  }, [steps, deadline, serverDate])

  const todayPct = useMemo(() => {
    if (!range) return null
    const today = parseDateOnly(serverDate) ?? todayTokyoDate()
    return pct(range.start, range.end, today)
  }, [range, serverDate])

  if (steps.length === 0) {
    return <p className="muted tiny">予実データがありません。</p>
  }

  if (!range) {
    return <p className="muted tiny">日程が未設定です。</p>
  }

  return (
    <div className="gantt">
      <div className="gantt__desktop">
        {steps.map((step) => {
          const baseline = barStyle(
            range.start,
            range.end,
            step.baselineStart,
            step.baselineEnd,
          )
          const shifted =
            step.currentEnd &&
            step.baselineEnd &&
            step.currentEnd !== step.baselineEnd
          const current = shifted
            ? barStyle(
                range.start,
                range.end,
                step.currentStart || step.baselineStart,
                step.currentEnd,
              )
            : null
          const actEnd = actualEndFor(step, serverDate)
          const actual = barStyle(
            range.start,
            range.end,
            step.actualStart,
            actEnd,
          )
          const pill = variancePill(step)
          const planStart = step.currentStart || step.baselineStart
          const planEnd = step.currentEnd || step.baselineEnd
          return (
            <div key={step.stepNo} className="gantt-row">
              <div className="gantt-row__label">
                <strong>
                  {step.stepNo}. {step.name}
                </strong>
                {step.owner ? (
                  <span className="muted tiny">{step.owner}</span>
                ) : null}
              </div>
              <div className="gantt-row__track-wrap">
                <div className="gantt-track" aria-hidden>
                  {todayPct != null ? (
                    <span
                      className="gantt-today"
                      style={{ left: `${todayPct}%` }}
                      title="今日"
                    />
                  ) : null}
                  <div className="gantt-lane">
                    {baseline ? (
                      <span
                        className="gantt-bar gantt-bar--baseline"
                        style={baseline}
                      />
                    ) : null}
                    {current ? (
                      <span
                        className="gantt-bar gantt-bar--current"
                        style={current}
                      />
                    ) : null}
                  </div>
                  <div className="gantt-lane">
                    {actual ? (
                      <span
                        className={`gantt-bar ${actualTone(step)}`}
                        style={actual}
                      />
                    ) : (
                      <span className="gantt-lane__empty muted tiny">
                        実績なし
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div className="gantt-row__meta">
                <div className="gantt-meta-line">
                  計画: {formatMd(planStart)}〜{formatMd(planEnd)}
                </div>
                <div className="gantt-meta-line">
                  実績: {formatMd(step.actualStart)}〜
                  {formatMd(actEnd || step.actualEnd)}
                </div>
                <span className={pill.className}>{pill.label}</span>
              </div>
            </div>
          )
        })}
        <div className="gantt-legend muted tiny">
          <span>
            上段: 当初計画
            {steps.some(
              (s) => s.currentEnd && s.baselineEnd && s.currentEnd !== s.baselineEnd,
            )
              ? '（破線=現行）'
              : ''}
          </span>
          <span>下段: 実績</span>
          <span className="gantt-legend__today">｜ 今日</span>
        </div>
      </div>

      <div className="gantt__mobile">
        {steps.map((step) => {
          const pill = variancePill(step)
          const planStart = step.currentStart || step.baselineStart
          const planEnd = step.currentEnd || step.baselineEnd
          const actEnd = actualEndFor(step, serverDate)
          return (
            <article key={`m-${step.stepNo}`} className="gantt-mobile-card">
              <header>
                <strong>
                  {step.stepNo}. {step.name}
                </strong>
                <span className={pill.className}>{pill.label}</span>
              </header>
              <p>
                計画: {formatMd(planStart)}〜{formatMd(planEnd)}
              </p>
              <p>
                実績: {formatMd(step.actualStart)}〜
                {formatMd(actEnd || step.actualEnd)}
              </p>
              {step.owner ? (
                <p className="muted tiny">担当: {step.owner}</p>
              ) : null}
            </article>
          )
        })}
      </div>
    </div>
  )
}

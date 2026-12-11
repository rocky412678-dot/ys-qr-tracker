import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  fetchInternalOrder,
  fetchShopBoard,
  formatDeadline,
  updateProcess,
} from '../api/client'
import type {
  ProcessHandoff,
  ScheduleStep,
  ShopCapacitySummaryItem,
  ShopDispatchJob,
} from '../api/types'
import { DEFAULT_HOLD_REASONS } from '../api/types'
import { PinGate } from '../components/PinGate'
import { ScheduleReviewModal } from '../components/ScheduleReviewModal'
import {
  ErrorState,
  LoadingState,
  PageShell,
} from '../components/StateMessage'
import { COMPANY_NAME } from '../constants/processes'
import { formatPersonName } from '../lib/personName'
import { clearSavedPin, getSavedPin, isPinVerified } from '../lib/pin'

const DEFAULT_STEP = 6
const MAIN_STEPS = new Set([3, 4, 5, 6, 7, 8, 9])

const STEP_PREFERRED_OWNERS: Record<number, readonly string[]> = {
  1: ['塩田 清信', '山本 敬雄', '山脇 利幸', '佐野'],
  2: ['佐野', '森', '砂田 智幸', '西山 美恵', '福岡'],
  3: ['斉藤 由樹', '山脇 利幸', '伊藤'],
  4: ['山脇 利幸', '斉藤 由樹', '伊藤'],
  5: ['矢野', '大西 房雄', '秋山', '塩崎 良一', '高橋 泰弘', '片桐', '外注'],
  6: ['伊藤', '斉藤 由樹', '山脇 利幸'],
  7: ['横山 茂久', '森', '片桐', '外注'],
  8: ['浜田', '藤岡', '外注'],
  9: ['行天 治', '塩田 清信', '山脇 利幸'],
  10: ['藤岡', '行天 治', '塩田 清信', '佐野'],
}

type ActionStatus = '進行中' | '完了' | '判断待ち'

function loadBarClass(percent: number): string {
  if (percent >= 100) return 'load-bar__fill load-bar__fill--red'
  if (percent >= 70) return 'load-bar__fill load-bar__fill--amber'
  return 'load-bar__fill load-bar__fill--green'
}

function splitStaffOptions(
  stepNo: number,
  staffList: string[],
  currentOwner: string,
): { preferred: string[]; others: string[] } {
  const preferredOrder = STEP_PREFERRED_OWNERS[stepNo] ?? []
  const pool = new Set(staffList)
  if (currentOwner) pool.add(currentOwner)
  for (const name of preferredOrder) pool.add(name)

  const preferred = preferredOrder.filter((name) => pool.has(name))
  const preferredSet = new Set(preferred)
  const others = [...pool]
    .filter((name) => !preferredSet.has(name))
    .sort((a, b) => a.localeCompare(b, 'ja'))

  return { preferred, others }
}

function ensureHoldReasonOrder(reasons: string[]): string[] {
  const first = '急ぎ案件割り込み（優先変更）'
  const rest = reasons.filter((r) => r !== first)
  return [first, ...rest]
}

function statusPill(job: ShopDispatchJob): {
  className: string
  label: string
} {
  if (job.isOverdue) {
    return {
      className: 'shop-pill shop-pill--overdue',
      label: '🚨 予定超過（遅延）',
    }
  }
  if (job.lane === 'paused') {
    return {
      className: 'shop-pill shop-pill--paused',
      label: '🔴 中断・割り込み停止',
    }
  }
  if (job.lane === 'active') {
    return {
      className: 'shop-pill shop-pill--active',
      label: '🟢 作業中',
    }
  }
  return {
    className: 'shop-pill shop-pill--released',
    label: '🟡 前工程完了・着手可',
  }
}

function parseStepParam(raw: string | null): number {
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 1 || n > 10) return DEFAULT_STEP
  return Math.floor(n)
}

export function ShopDispatchPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const selectedStep = parseStepParam(searchParams.get('step'))

  const [stations, setStations] = useState<ShopCapacitySummaryItem[]>([])
  const [staffList, setStaffList] = useState<string[]>([])
  const [holdReasons, setHoldReasons] = useState<string[]>([
    ...DEFAULT_HOLD_REASONS,
  ])
  const [serverDate, setServerDate] = useState('')
  const [needsReviewCount, setNeedsReviewCount] = useState(0)
  const [reviewTarget, setReviewTarget] = useState<ShopDispatchJob | null>(null)
  const [reviewSteps, setReviewSteps] = useState<ScheduleStep[]>([])
  const [showAllSteps, setShowAllSteps] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [needPin, setNeedPin] = useState(false)
  const [pendingAction, setPendingAction] = useState<null | {
    job: ShopDispatchJob
    status: ActionStatus
    owner: string
    memo: string
  }>(null)

  const [ownersByOrder, setOwnersByOrder] = useState<Record<string, string>>(
    {},
  )
  const [holdJobId, setHoldJobId] = useState<string | null>(null)
  const [holdReason, setHoldReason] = useState('急ぎ案件割り込み（優先変更）')
  const [holdNote, setHoldNote] = useState('')
  const [savingOrderId, setSavingOrderId] = useState('')
  const [saveError, setSaveError] = useState('')
  const [handoffMessage, setHandoffMessage] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await fetchShopBoard()
      setStations(data.capacitySummary)
      setStaffList(data.staffList)
      setHoldReasons(
        ensureHoldReasonOrder(
          data.holdReasons.length > 0
            ? data.holdReasons
            : [...DEFAULT_HOLD_REASONS],
        ),
      )
      setServerDate(data.serverDate)
      setNeedsReviewCount(data.needsReviewCount ?? 0)
      setOwnersByOrder((prev) => {
        const next = { ...prev }
        for (const st of data.capacitySummary) {
          for (const job of st.dispatchQueue) {
            if (next[job.orderId] == null && job.owner) {
              next[job.orderId] = job.owner
            }
          }
        }
        return next
      })
    } catch (err) {
      setStations([])
      setError(
        err instanceof Error ? err.message : '差し立てボードの取得に失敗しました',
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (!searchParams.get('step')) {
      setSearchParams({ step: String(DEFAULT_STEP) }, { replace: true })
    }
  }, [searchParams, setSearchParams])

  const visibleStations = useMemo(() => {
    const sorted = [...stations].sort((a, b) => a.stepNo - b.stepNo)
    if (showAllSteps) return sorted
    return sorted.filter((s) => MAIN_STEPS.has(s.stepNo))
  }, [stations, showAllSteps])

  const selectedStation =
    stations.find((s) => s.stepNo === selectedStep) ??
    stations.find((s) => s.stepNo === DEFAULT_STEP) ??
    null

  const selectStep = (stepNo: number) => {
    setSearchParams({ step: String(stepNo) })
    setHoldJobId(null)
    setSaveError('')
  }

  const openScheduleReview = async (job: ShopDispatchJob) => {
    setReviewTarget(job)
    const fallback: ScheduleStep[] = [
      {
        stepNo: job.stepNo ?? selectedStep,
        name: selectedStation?.name || `工程${job.stepNo ?? selectedStep}`,
        baselineStart: job.baselineStart || job.scheduledStart || '',
        baselineEnd: job.baselineEnd || job.scheduledEnd || '',
        currentStart: job.scheduledStart || '',
        currentEnd: job.scheduledEnd || '',
        actualStart: job.startedAt || '',
        actualEnd: '',
        owner: job.owner || '',
        status: job.status || '未着手',
        hours: job.hours,
      },
    ]
    setReviewSteps(fallback)
    try {
      const data = await fetchInternalOrder(job.orderId)
      if (data.scheduleSteps && data.scheduleSteps.length > 0) {
        setReviewSteps(data.scheduleSteps)
      } else if (data.order.scheduleSteps && data.order.scheduleSteps.length > 0) {
        setReviewSteps(data.order.scheduleSteps)
      }
    } catch {
      // fallback のまま
    }
  }

  const runProcessUpdate = async (
    job: ShopDispatchJob,
    status: ActionStatus,
    owner: string,
    memo: string,
  ) => {
    const pin = getSavedPin()
    if (!pin || !isPinVerified()) {
      setPendingAction({ job, status, owner, memo })
      setNeedPin(true)
      return
    }
    if (!owner.trim()) {
      setSaveError('担当者を選択してください')
      return
    }

    setSavingOrderId(job.orderId)
    setSaveError('')
    setHandoffMessage('')
    try {
      const result = await updateProcess({
        pin,
        orderId: job.orderId,
        stepNo: job.stepNo ?? selectedStep,
        status,
        owner: owner.trim(),
        memo: memo.trim(),
      })
      setHoldJobId(null)
      setHoldNote('')
      if (status === '完了') {
        const handoff = result.handoff as ProcessHandoff | undefined
        if (handoff?.nextStepName) {
          const next = `「${handoff.nextStepName}（担当：${formatPersonName(handoff.owner) || '未設定'}）」`
          setHandoffMessage(
            handoff.emailed
              ? `✅ 完了登録しました。次工程${next}へ着手通知メールを送信しました。`
              : `✅ 完了登録しました。次は${next}です。`,
          )
        } else {
          setHandoffMessage('✅ 完了登録しました。')
        }
      }
      await load()
    } catch (err) {
      const message =
        err instanceof Error ? err.message : '更新に失敗しました'
      setSaveError(message)
      if (message.includes('PIN') || message.includes('認証')) {
        clearSavedPin()
        setPendingAction({ job, status, owner, memo })
        setNeedPin(true)
      }
    } finally {
      setSavingOrderId('')
    }
  }

  if (needPin) {
    return (
      <PinGate
        onVerified={() => {
          setNeedPin(false)
          const action = pendingAction
          setPendingAction(null)
          if (action) {
            void runProcessUpdate(
              action.job,
              action.status,
              action.owner,
              action.memo,
            )
          }
        }}
      />
    )
  }

  const pct = selectedStation
    ? Math.max(0, Math.min(selectedStation.loadPercent, 140))
    : 0

  return (
    <PageShell>
      <div className="office-page shop-page">
        <header className="page-header">
          <p className="company">{COMPANY_NAME}</p>
          <h1>🏭 工程別 差し立てボード</h1>
          <p className="muted">
            リーダー用・ライブ能力と本日の差し立て順位
            {serverDate ? `（基準日 ${serverDate}）` : ''}
          </p>
          <div className="toolbar shop-toolbar">
            <Link className="btn btn-ghost btn-sm" to="/">
              案件一覧へ
            </Link>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void load()}
              disabled={loading}
            >
              🔄 最新に更新
            </button>
          </div>
        </header>

        {handoffMessage ? (
          <div className="handoff-banner" role="status">
            <p>{handoffMessage}</p>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setHandoffMessage('')}
            >
              閉じる
            </button>
          </div>
        ) : null}

        {needsReviewCount > 0 ? (
          <div className="shop-review-banner" role="status">
            <div>
              <p className="shop-review-banner__title">
                ⚠ 要確認の案件が {needsReviewCount} 件あります
              </p>
              <p className="muted tiny">
                難しい／特急などで自動配分された工程を確認し、確定してください。
              </p>
            </div>
            {selectedStation?.dispatchQueue.find((j) => j.needsReview) ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  const job =
                    selectedStation.dispatchQueue.find((j) => j.needsReview) ??
                    null
                  if (job) void openScheduleReview(job)
                }}
              >
                🗓 工程調整を開く
              </button>
            ) : null}
          </div>
        ) : null}

        {saveError ? <p className="form-error">{saveError}</p> : null}

        <section className="office-card">
          <div className="list-head">
            <h2 className="section-title">工程ステーション</h2>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setShowAllSteps((v) => !v)}
            >
              {showAllSteps ? '製造工程(3〜9)のみ' : '全10工程を表示'}
            </button>
          </div>

          {loading && stations.length === 0 ? <LoadingState /> : null}
          {error ? (
            <ErrorState message={error} onRetry={() => void load()} />
          ) : null}

          <div className="shop-station-tabs" role="tablist">
            {visibleStations.map((st) => {
              const on = st.stepNo === selectedStep
              return (
                <button
                  key={st.stepNo}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  className={
                    on
                      ? 'shop-station-tab shop-station-tab--on'
                      : 'shop-station-tab'
                  }
                  onClick={() => selectStep(st.stepNo)}
                >
                  <span className="shop-station-tab__name">{st.name}</span>
                  <span className="shop-station-tab__dots">
                    {st.overdueCount > 0 ? (
                      <span className="shop-dot shop-dot--overdue">
                        🔴遅延 {st.overdueCount}
                      </span>
                    ) : null}
                    <span className="shop-dot shop-dot--active">
                      🟢作業中 {st.activeJobs.length}
                    </span>
                    <span className="shop-dot shop-dot--ready">
                      🟡着手可 {st.releasedJobs.length}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
        </section>

        {selectedStation ? (
          <>
            <section className="office-card shop-capacity">
              <div className="list-head">
                <h2 className="section-title">{selectedStation.name}</h2>
                {selectedStation.hasWorkshopCalendar ? (
                  <span className="badge badge--done">
                    📅 専用カレンダー同期中
                  </span>
                ) : null}
              </div>

              <p className="shop-load-label">
                総残負荷（上流含む）: {selectedStation.queuedHours}h / 週間能力{' '}
                {selectedStation.weeklyCapacity}h ({selectedStation.loadPercent}
                %)
              </p>
              <div
                className="load-bar"
                aria-label={`負荷 ${selectedStation.loadPercent}%`}
              >
                <div
                  className={loadBarClass(selectedStation.loadPercent)}
                  style={{ width: `${Math.min(pct, 100)}%` }}
                />
              </div>

              <div className="shop-kpi-grid">
                <article className="shop-kpi">
                  <p className="shop-kpi__label">今この工程にある負荷</p>
                  <p className="shop-kpi__value">
                    {selectedStation.readyHours}h
                  </p>
                  <p className="muted tiny">作業中＋停止＋着手可</p>
                </article>
                <article className="shop-kpi">
                  <p className="shop-kpi__label">今週の残り空き能力</p>
                  <p className="shop-kpi__value">
                    {selectedStation.remainingThisWeek}h
                  </p>
                </article>
                <article className="shop-kpi">
                  <p className="shop-kpi__label">
                    新規案件の着手目安（営業回答用）
                  </p>
                  <p className="shop-kpi__value shop-kpi__value--sm">
                    {selectedStation.earliestStartDate || '—'}〜
                  </p>
                  <p className="muted tiny">
                    約{selectedStation.waitBusinessDays}営業日待ち
                  </p>
                </article>
                <article className="shop-kpi">
                  <p className="shop-kpi__label">予定超過 / 割り込み停止</p>
                  <p className="shop-kpi__value shop-kpi__value--sm">
                    {selectedStation.overdueCount}件 /{' '}
                    {selectedStation.interruptCount}件
                  </p>
                </article>
              </div>
            </section>

            <section className="office-card">
              <h2 className="section-title">
                本日の差し立て順位リスト（優先順）
              </h2>
              {selectedStation.dispatchQueue.length === 0 ? (
                <p className="muted">いま差し立て対象の案件はありません。</p>
              ) : (
                <ul className="shop-dispatch-list">
                  {selectedStation.dispatchQueue.map((job, index) => {
                    const rank = job.priorityRank || index + 1
                    const pill = statusPill(job)
                    const ownerValue =
                      ownersByOrder[job.orderId] ?? job.owner ?? ''
                    const staffOpts = splitStaffOptions(
                      job.stepNo ?? selectedStep,
                      staffList,
                      ownerValue,
                    )
                    const saving = savingOrderId === job.orderId
                    const holding = holdJobId === job.orderId
                    const overdueDays =
                      job.isOverdue && job.daysToStepDue != null
                        ? Math.abs(job.daysToStepDue)
                        : null
                    return (
                      <li key={`${job.orderId}-${rank}`} className="shop-card">
                        <div className="shop-card__head">
                          <span className="shop-rank">#{rank}</span>
                          <span className={pill.className}>{pill.label}</span>
                        </div>

                        <div className="shop-card__body">
                          <p className="shop-card__order">
                            <Link
                              to={`/internal?order=${encodeURIComponent(job.orderId)}`}
                            >
                              {job.orderId}
                            </Link>
                            {job.drawingNo ? (
                              <span className="muted">
                                {' '}
                                / 図番 {job.drawingNo}
                              </span>
                            ) : null}
                          </p>
                          <div className="order-badges">
                            {job.difficulty ? (
                              <span className="badge badge--idle">
                                難易度 {job.difficulty}
                              </span>
                            ) : null}
                            {job.needsReview ? (
                              <span className="badge badge--hold">⚠ 要確認</span>
                            ) : null}
                            {job.isLateAtStart ? (
                              <span className="badge badge--danger">
                                🚨 開始遅れ
                              </span>
                            ) : null}
                          </div>
                          <p>
                            <strong>{job.customer}</strong>
                          </p>
                          <p className="muted">{job.product}</p>
                          <p
                            className={
                              job.isOverdue
                                ? 'shop-schedule shop-schedule--overdue'
                                : 'shop-schedule'
                            }
                          >
                            現行予定: {job.scheduledStart || '—'}〜
                            {job.scheduledEnd || '—'}
                            {overdueDays != null ? (
                              <span> {overdueDays}日超過</span>
                            ) : null}
                          </p>
                          {job.baselineEnd &&
                          job.scheduledEnd &&
                          job.baselineEnd !== job.scheduledEnd ? (
                            <p className="muted tiny shop-baseline-shift">
                              当初予定: 〜{job.baselineEnd} → 現行: 〜
                              {job.scheduledEnd}
                            </p>
                          ) : job.baselineEnd ? (
                            <p className="muted tiny">
                              当初予定終了: {job.baselineEnd}
                            </p>
                          ) : null}
                          <p className="muted tiny">
                            予定工数: {job.hours}h ／ 最終納期:{' '}
                            {formatDeadline(job.deadline)}
                          </p>
                          {job.needsReview ? (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => void openScheduleReview(job)}
                            >
                              🗓 工程調整
                            </button>
                          ) : null}
                          {job.lane === 'paused' ? (
                            <p className="shop-paused-strip">
                              停止理由: {job.memo?.trim() || '未入力'}
                            </p>
                          ) : null}
                          {job.drawingPdfUrl ? (
                            <a
                              className="drawing-inline"
                              href={job.drawingPdfUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              📄 図面PDF
                            </a>
                          ) : null}
                        </div>

                        <div className="shop-card__controls">
                          <label className="field shop-owner-field">
                            <span>担当者</span>
                            <select
                              className="owner-select"
                              value={ownerValue}
                              disabled={saving}
                              onChange={(e) =>
                                setOwnersByOrder((prev) => ({
                                  ...prev,
                                  [job.orderId]: e.target.value,
                                }))
                              }
                            >
                              <option value="">選択してください</option>
                              {staffOpts.preferred.length > 0 ? (
                                <optgroup label="この工程の優先候補">
                                  {staffOpts.preferred.map((name) => (
                                    <option key={`p-${name}`} value={name}>
                                      {formatPersonName(name)}
                                    </option>
                                  ))}
                                </optgroup>
                              ) : null}
                              {staffOpts.others.length > 0 ? (
                                <optgroup label="その他">
                                  {staffOpts.others.map((name) => (
                                    <option key={`o-${name}`} value={name}>
                                      {formatPersonName(name)}
                                    </option>
                                  ))}
                                </optgroup>
                              ) : null}
                            </select>
                          </label>

                          {holding ? (
                            <div className="shop-hold-panel">
                              <p className="field-label">停止理由</p>
                              <div className="hold-reason-grid">
                                {holdReasons.map((reason) => (
                                  <button
                                    key={reason}
                                    type="button"
                                    className={
                                      holdReason === reason
                                        ? 'hold-reason hold-reason--on'
                                        : 'hold-reason'
                                    }
                                    disabled={saving}
                                    onClick={() => setHoldReason(reason)}
                                  >
                                    {reason}
                                  </button>
                                ))}
                              </div>
                              <label className="field">
                                <span>補足（任意）</span>
                                <input
                                  value={holdNote}
                                  onChange={(e) => setHoldNote(e.target.value)}
                                  disabled={saving}
                                  placeholder="割り込み製番など"
                                />
                              </label>
                              <div className="shop-action-row">
                                <button
                                  type="button"
                                  className="btn btn-danger btn-sm"
                                  disabled={saving || !holdReason}
                                  onClick={() => {
                                    const memo = holdNote.trim()
                                      ? `${holdReason}／${holdNote.trim()}`
                                      : holdReason
                                    void runProcessUpdate(
                                      job,
                                      '判断待ち',
                                      ownerValue,
                                      memo,
                                    )
                                  }}
                                >
                                  停止を確定
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  disabled={saving}
                                  onClick={() => {
                                    setHoldJobId(null)
                                    setHoldNote('')
                                  }}
                                >
                                  取消
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="shop-action-row">
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={saving}
                                onClick={() =>
                                  void runProcessUpdate(
                                    job,
                                    '進行中',
                                    ownerValue,
                                    '',
                                  )
                                }
                              >
                                ▶ 作業開始
                              </button>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                disabled={saving}
                                onClick={() => {
                                  setHoldJobId(job.orderId)
                                  setHoldReason(
                                    holdReasons[0] ||
                                      '急ぎ案件割り込み（優先変更）',
                                  )
                                  setHoldNote('')
                                }}
                              >
                                ⏸ 停止・割り込み
                              </button>
                              <button
                                type="button"
                                className="btn btn-done btn-sm"
                                disabled={saving}
                                onClick={() =>
                                  void runProcessUpdate(
                                    job,
                                    '完了',
                                    ownerValue,
                                    '',
                                  )
                                }
                              >
                                ✅ 工程完了
                              </button>
                            </div>
                          )}
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>

            <section className="office-card shop-upstream">
              <h2 className="section-title">
                ⏳ 上流工程で進行中・近日到着予定（
                {selectedStation.upstreamJobs.length}件）
              </h2>
              {selectedStation.upstreamJobs.length === 0 ? (
                <p className="muted tiny">上流待ちの案件はありません。</p>
              ) : (
                <ul className="shop-upstream-list">
                  {selectedStation.upstreamJobs.map((job) => (
                    <li key={`up-${job.orderId}`}>
                      <div className="shop-upstream-row">
                        <Link
                          to={`/internal?order=${encodeURIComponent(job.orderId)}`}
                        >
                          {job.orderId}
                        </Link>
                        <span className="muted">
                          {job.customer}
                          {job.product ? ` / ${job.product}` : ''}
                          {` · ${job.hours}h`}
                        </span>
                      </div>
                      <p className="muted tiny">
                        当工程予定: {job.scheduledStart || '—'}〜
                        {job.scheduledEnd || '—'}
                      </p>
                      <span className="shop-pill shop-pill--upstream">
                        現在地: {job.upstreamCurrentStep || '—'}（
                        {job.upstreamCurrentStatus || '—'}）
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        ) : null}
      </div>

      {reviewTarget ? (
        <ScheduleReviewModal
          open={Boolean(reviewTarget)}
          orderId={reviewTarget.orderId}
          steps={reviewSteps}
          staffList={staffList}
          clearingNeedsReview={Boolean(reviewTarget.needsReview)}
          onClose={() => {
            setReviewTarget(null)
            setReviewSteps([])
          }}
          onSaved={() => {
            setReviewTarget(null)
            setReviewSteps([])
            void load()
          }}
        />
      ) : null}
    </PageShell>
  )
}

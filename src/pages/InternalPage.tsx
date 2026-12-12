import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { fetchInternalOrder, updateProcess } from '../api/client'
import type {
  GasOrder,
  GasProcess,
  ProcessHandoff,
  ScheduleStep,
} from '../api/types'
import { DEFAULT_HOLD_REASONS } from '../api/types'
import { OrderHeader } from '../components/OrderHeader'
import { PinGate } from '../components/PinGate'
import { PlanVsActualGantt } from '../components/PlanVsActualGantt'
import {
  ErrorState,
  LoadingState,
  MissingOrder,
  PageShell,
} from '../components/StateMessage'
import { StatusBadge } from '../components/StatusBadge'
import { useOrderId } from '../hooks/useOrderId'
import { formatPersonName } from '../lib/personName'
import { clearSavedPin, getSavedPin, isPinVerified } from '../lib/pin'

/** 工程ごとの担当候補（優先表示） */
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

function isSkipped(process: GasProcess): boolean {
  return process.required === '不要' || process.status === '不要'
}

function isCompleted(process: GasProcess): boolean {
  return process.status === '完了'
}

function isUncompleted(process: GasProcess): boolean {
  return !isSkipped(process) && !isCompleted(process)
}

function buildHoldMemo(reason: string, note: string): string {
  const extra = note.trim()
  return extra ? `${reason}／${extra}` : reason
}

export function InternalPage() {
  const orderId = useOrderId()
  const [unlocked, setUnlocked] = useState(() => isPinVerified())
  const [order, setOrder] = useState<GasOrder | null>(null)
  const [processes, setProcesses] = useState<GasProcess[]>([])
  const [scheduleSteps, setScheduleSteps] = useState<ScheduleStep[]>([])
  const [serverDate, setServerDate] = useState('')
  const [staffList, setStaffList] = useState<string[]>([])
  const [holdReasons, setHoldReasons] = useState<string[]>([
    ...DEFAULT_HOLD_REASONS,
  ])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [showSkipped, setShowSkipped] = useState(false)
  const [ganttOpen, setGanttOpen] = useState(false)
  const [owner, setOwner] = useState('')
  const [holdMode, setHoldMode] = useState(false)
  const [holdNote, setHoldNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [handoffMessage, setHandoffMessage] = useState('')

  const load = useCallback(async () => {
    if (!orderId) return
    setLoading(true)
    setError('')
    try {
      const data = await fetchInternalOrder(orderId)
      setOrder(data.order)
      setProcesses(data.processes)
      setStaffList(data.staffList)
      setScheduleSteps(
        data.scheduleSteps && data.scheduleSteps.length > 0
          ? data.scheduleSteps
          : data.order.scheduleSteps ?? [],
      )
      setServerDate(data.serverDate || '')
      setHoldReasons(
        data.holdReasons.length > 0
          ? data.holdReasons
          : [...DEFAULT_HOLD_REASONS],
      )
    } catch (err) {
      setOrder(null)
      setProcesses([])
      setScheduleSteps([])
      setStaffList([])
      setError(err instanceof Error ? err.message : '読み込みに失敗しました')
    } finally {
      setLoading(false)
    }
  }, [orderId])

  useEffect(() => {
    if (!unlocked || !orderId) return
    void load()
  }, [unlocked, orderId, load])

  const stalled = useMemo(
    () =>
      processes.filter(
        (p) => !isSkipped(p) && p.status === '判断待ち',
      ),
    [processes],
  )

  const requiredProcesses = useMemo(
    () => processes.filter((p) => !isSkipped(p)),
    [processes],
  )

  const skippedProcesses = useMemo(
    () => processes.filter((p) => isSkipped(p)),
    [processes],
  )

  const activeStep = useMemo(
    () => requiredProcesses.find((p) => isUncompleted(p)) ?? null,
    [requiredProcesses],
  )

  const otherVisible = useMemo(() => {
    const rest = requiredProcesses.filter(
      (p) => !activeStep || p.stepNo !== activeStep.stepNo,
    )
    return showSkipped ? [...rest, ...skippedProcesses] : rest
  }, [requiredProcesses, skippedProcesses, activeStep, showSkipped])

  const ownerOptions = useMemo(() => {
    if (!activeStep) return { preferred: [] as string[], others: [] as string[] }
    return splitStaffOptions(activeStep.stepNo, staffList, activeStep.owner || '')
  }, [activeStep, staffList])

  useEffect(() => {
    if (!activeStep) {
      setOwner('')
      setHoldMode(false)
      setHoldNote('')
      setSaveError('')
      return
    }
    setOwner(activeStep.owner || '')
    setHoldMode(activeStep.status === '判断待ち')
    setHoldNote('')
    setSaveError('')
  }, [activeStep?.stepNo, activeStep?.status, activeStep?.owner])

  if (!unlocked) {
    return (
      <PinGate
        onVerified={() => {
          setUnlocked(true)
        }}
      />
    )
  }

  if (!orderId) {
    return (
      <PageShell>
        <MissingOrder />
      </PageShell>
    )
  }

  const submitStatus = async (
    status: ActionStatus,
    process: GasProcess,
    memo: string,
  ) => {
    if (!order) return
    const pin = getSavedPin()
    if (!pin) {
      clearSavedPin()
      setUnlocked(false)
      setSaveError('PINの再認証が必要です')
      return
    }
    const selectedOwner = owner.trim() || process.owner.trim()
    if (!selectedOwner) {
      setSaveError('担当者を選択してください')
      return
    }
    if (status === '判断待ち' && !memo.trim()) {
      setHoldMode(true)
      setSaveError('停止理由を選んでください')
      return
    }

    setSaving(true)
    setSaveError('')
    setHandoffMessage('')
    try {
      const result = await updateProcess({
        pin,
        orderId: order.orderId,
        stepNo: process.stepNo,
        status,
        owner: selectedOwner,
        memo: memo.trim(),
      })
      setHoldMode(false)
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
        setUnlocked(false)
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <PageShell>
      <div className="floor-page">
        {stalled.length > 0 ? (
          <div className="stall-banner" role="alert">
            <AlertTriangle size={28} strokeWidth={2.5} aria-hidden />
            <div className="stall-banner__body">
              <p className="stall-banner__title">判断待ち・停止中の工程があります</p>
              <ul className="stall-banner__list">
                {stalled.map((p) => (
                  <li key={p.stepNo}>
                    <strong>{p.name}</strong>
                    <span>{p.memo?.trim() || '理由未記入'}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ) : null}

        {order ? (
        <OrderHeader
          orderId={order.orderId}
          customer={order.customer}
          product={order.product}
          deadline={order.deadline}
          revisedDeadline={order.revisedDeadline}
          drawingNo={order.drawingNo}
          internalSeqNo={order.internalSeqNo}
          drawingPdfUrl={order.drawingPdfUrl}
          subtitle="現場タブレット・工程更新"
        />
        ) : (
          <header className="page-header">
            <p className="page-subtitle">現場タブレット・工程更新</p>
            <p className="order-id-line">製番: {orderId}</p>
          </header>
        )}

        {order ? (
          <div className="order-badges internal-order-badges">
            {order.difficulty ? (
              <span className="badge badge--idle">難易度 {order.difficulty}</span>
            ) : null}
            {order.needsReview ? (
              <span className="badge badge--hold">⚠ 要確認</span>
            ) : null}
            {order.isLateAtStart ? (
              <span className="badge badge--danger">🚨 開始遅れ</span>
            ) : null}
          </div>
        ) : null}

        {order ? (
          <section className="office-card gantt-collapse-card">
            <button
              type="button"
              className="capacity-toggle"
              aria-expanded={ganttOpen}
              onClick={() => setGanttOpen((v) => !v)}
            >
              <h2 className="section-title">📊 予実比較</h2>
              <span className="capacity-toggle__hint" aria-hidden>
                {ganttOpen ? '▲ 隠す' : '▼ 表示'}
              </span>
            </button>
            {ganttOpen ? (
              <PlanVsActualGantt
                steps={scheduleSteps}
                deadline={order.revisedDeadline || order.deadline}
                serverDate={serverDate}
              />
            ) : (
              <p className="muted tiny">タップで工程の予実ガントを表示します。</p>
            )}
          </section>
        ) : null}

        <div className="toolbar shop-nav">
          <Link
            className="btn btn-primary btn-sm shop-nav-btn"
            to="/shop?step=6"
          >
            🏭 工程別 差し立てボード（リーダー用）
          </Link>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => void load()}
            disabled={loading}
          >
            <RefreshCw size={16} />
            更新
          </button>
        </div>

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

        {loading && !order ? <LoadingState /> : null}
        {error ? (
          <ErrorState message={error} onRetry={() => void load()} />
        ) : null}

        {order && activeStep ? (
          <section className="active-step" aria-labelledby="active-step-title">
            <p className="active-step__eyebrow">いま進める工程</p>
            <div className="active-step__head">
              <h2 id="active-step-title">{activeStep.name}</h2>
              <StatusBadge status={String(activeStep.status || '未着手')} />
            </div>

            <label className="active-step__owner">
              <span className="active-step__label">担当者</span>
              <select
                className="owner-select"
                value={owner}
                disabled={saving}
                onChange={(e) => setOwner(e.target.value)}
                aria-label="担当者"
              >
                <option value="">選択してください</option>
                {ownerOptions.preferred.length > 0 ? (
                  <optgroup label="担当候補">
                    {ownerOptions.preferred.map((name) => (
                      <option key={`pref-${name}`} value={name}>
                        {formatPersonName(name)}
                      </option>
                    ))}
                  </optgroup>
                ) : null}
                {ownerOptions.others.length > 0 ? (
                  <optgroup label="その他">
                    {ownerOptions.others.map((name) => (
                      <option key={`other-${name}`} value={name}>
                        {formatPersonName(name)}
                      </option>
                    ))}
                  </optgroup>
                ) : null}
              </select>
            </label>

            {saveError ? <p className="form-error">{saveError}</p> : null}

            {!holdMode ? (
              <div className="active-actions">
                <button
                  type="button"
                  className="floor-btn floor-btn--start"
                  disabled={saving}
                  onClick={() => void submitStatus('進行中', activeStep, '')}
                >
                  ▶ 作業開始
                </button>
                <button
                  type="button"
                  className="floor-btn floor-btn--done"
                  disabled={saving}
                  onClick={() => void submitStatus('完了', activeStep, '')}
                >
                  ✅ 工程完了
                </button>
                <button
                  type="button"
                  className="floor-btn floor-btn--hold"
                  disabled={saving}
                  onClick={() => {
                    setHoldMode(true)
                    setSaveError('')
                  }}
                >
                  ⏸ 停止・待ち
                </button>
                <p className="floor-help">
                  急ぎ案件を割り込む場合は、先に「停止・待ち」で
                  「急ぎ案件割り込み（優先変更）」を選び、現在の工程を止めてから別案件を開始してください。
                </p>
              </div>
            ) : (
              <div className="hold-panel">
                <p className="active-step__label">停止理由（1タップで送信）</p>
                <div className="reason-grid">
                  {holdReasons.map((reason) => (
                    <button
                      key={reason}
                      type="button"
                      className={
                        reason.includes('割り込み')
                          ? 'reason-btn reason-btn--interrupt'
                          : 'reason-btn'
                      }
                      disabled={saving}
                      onClick={() =>
                        void submitStatus(
                          '判断待ち',
                          activeStep,
                          buildHoldMemo(reason, holdNote),
                        )
                      }
                    >
                      {reason}
                    </button>
                  ))}
                </div>
                <label className="field hold-note">
                  <span>任意メモ（短文）</span>
                  <input
                    type="text"
                    value={holdNote}
                    onChange={(e) => setHoldNote(e.target.value)}
                    placeholder="例: 板材明日着"
                    disabled={saving}
                  />
                </label>
                <button
                  type="button"
                  className="btn btn-secondary btn-block"
                  disabled={saving}
                  onClick={() => {
                    setHoldMode(false)
                    setHoldNote('')
                    setSaveError('')
                  }}
                >
                  戻る
                </button>
              </div>
            )}
          </section>
        ) : null}

        {order && !activeStep && !loading && !error ? (
          <div className="all-done-card" role="status">
            <p>必要工程はすべて完了しています</p>
          </div>
        ) : null}

        {order && otherVisible.length > 0 ? (
          <section className="other-steps">
            <h3 className="section-title">その他の工程</h3>
            <ul className="process-list">
              {otherVisible.map((process) => (
                <li key={process.stepNo}>
                  <div
                    className={
                      isSkipped(process)
                        ? 'process-row process-row--static process-row--skipped'
                        : 'process-row process-row--static'
                    }
                  >
                    <div className="process-row__main">
                      <span className="process-name">{process.name}</span>
                      <StatusBadge
                        status={String(process.status || '未着手')}
                      />
                    </div>
                    <div className="process-row__meta">
                      {process.owner ? (
                        <span>担当: {formatPersonName(process.owner)}</span>
                      ) : (
                        <span className="muted">担当未設定</span>
                      )}
                      {process.status === '判断待ち' && process.memo ? (
                        <span className="stall-reason-inline">
                          {process.memo}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {order && skippedProcesses.length > 0 ? (
          <div className="skip-toggle-wrap">
            <button
              type="button"
              className="skip-toggle"
              onClick={() => setShowSkipped((v) => !v)}
            >
              {showSkipped
                ? `不要工程を隠す（${skippedProcesses.length}）`
                : `不要工程を表示（${skippedProcesses.length}）`}
            </button>
          </div>
        ) : null}
      </div>
    </PageShell>
  )
}

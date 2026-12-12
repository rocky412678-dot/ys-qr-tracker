import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  addTvc,
  fetchInternalOrder,
  formatDeadline,
  fromDateInputValue,
  toDateInputValue,
  updateOrderMeta,
} from '../api/client'
import type { GasOrder, TvcLog } from '../api/types'
import { TVC_CATEGORIES } from '../api/types'
import { PinGate } from '../components/PinGate'
import {
  ErrorState,
  LoadingState,
  MissingOrder,
  PageShell,
} from '../components/StateMessage'
import { COMPANY_NAME, TVC_HELPER_TEXT } from '../constants/processes'
import { useOrderId } from '../hooks/useOrderId'
import { formatPercent, formatYen, toMoney } from '../lib/money'
import { formatPersonName } from '../lib/personName'
import {
  clearSavedPin,
  getSavedPin,
  isPinVerified,
} from '../lib/pin'

function formatLogTime(value: string): string {
  const dt = new Date(value)
  if (Number.isNaN(dt.getTime())) return value || '—'
  return new Intl.DateTimeFormat('ja-JP', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Tokyo',
  }).format(dt)
}

export function TvcPage() {
  const orderId = useOrderId()
  const [unlocked, setUnlocked] = useState(() => isPinVerified())
  const [order, setOrder] = useState<GasOrder | null>(null)
  const [logs, setLogs] = useState<TvcLog[]>([])
  const [staffList, setStaffList] = useState<string[]>([])
  const [categories, setCategories] = useState<string[]>([...TVC_CATEGORIES])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [category, setCategory] = useState<string>(TVC_CATEGORIES[0])
  const [amount, setAmount] = useState('')
  const [memo, setMemo] = useState('')
  const [submitter, setSubmitter] = useState('佐野')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [saveOk, setSaveOk] = useState('')
  const [metaRevisedDeadline, setMetaRevisedDeadline] = useState('')
  const [metaNotes, setMetaNotes] = useState('')
  const [metaRevenue, setMetaRevenue] = useState('')
  const [metaEstimatedTvc, setMetaEstimatedTvc] = useState('')
  const [metaDrawingNo, setMetaDrawingNo] = useState('')
  const [metaDrawingPdfUrl, setMetaDrawingPdfUrl] = useState('')
  const [metaSaving, setMetaSaving] = useState(false)
  const [metaError, setMetaError] = useState('')
  const [metaOk, setMetaOk] = useState('')

  const syncMetaForm = (next: GasOrder) => {
    setMetaRevisedDeadline(toDateInputValue(next.revisedDeadline))
    setMetaNotes(next.notes ?? '')
    setMetaRevenue(
      next.revenue != null && Number.isFinite(next.revenue)
        ? String(next.revenue)
        : '',
    )
    setMetaEstimatedTvc(
      next.estimatedTvc != null && Number.isFinite(next.estimatedTvc)
        ? String(next.estimatedTvc)
        : '',
    )
    setMetaDrawingNo(next.drawingNo ?? '')
    setMetaDrawingPdfUrl(next.drawingPdfUrl ?? '')
  }

  const load = useCallback(async () => {
    if (!orderId) return
    setLoading(true)
    setError('')
    try {
      const data = await fetchInternalOrder(orderId)
      setOrder(data.order)
      setLogs(data.tvcLogs)
      syncMetaForm(data.order)
      setStaffList(data.staffList)
      if (data.tvcCategories.length > 0) {
        setCategories(data.tvcCategories)
        setCategory((prev) =>
          data.tvcCategories.includes(prev) ? prev : data.tvcCategories[0],
        )
      }
      setSubmitter((prev) => {
        if (data.staffList.includes(prev)) return prev
        if (data.staffList.includes('佐野')) return '佐野'
        return data.staffList[0] ?? prev
      })
    } catch (err) {
      setOrder(null)
      setLogs([])
      setError(err instanceof Error ? err.message : '読み込みに失敗しました')
    } finally {
      setLoading(false)
    }
  }, [orderId])

  useEffect(() => {
    if (!unlocked || !orderId) return
    void load()
  }, [unlocked, orderId, load])

  if (!unlocked) {
    return <PinGate onVerified={() => setUnlocked(true)} />
  }

  if (!orderId) {
    return (
      <PageShell>
        <MissingOrder />
      </PageShell>
    )
  }

  const requirePin = (): string | null => {
    const pin = getSavedPin()
    if (!pin) {
      clearSavedPin()
      setUnlocked(false)
      return null
    }
    return pin
  }

  const onSubmitTvc = async (e: FormEvent) => {
    e.preventDefault()
    if (!order) return
    const pin = requirePin()
    if (!pin) return
    const amountNum = toMoney(amount)
    if (amountNum == null || amountNum <= 0) {
      setSaveError('金額（円）を入力してください')
      return
    }
    if (!category) {
      setSaveError('費用区分を選択してください')
      return
    }
    if (!submitter.trim()) {
      setSaveError('登録者を選択してください')
      return
    }

    setSaving(true)
    setSaveError('')
    setSaveOk('')
    try {
      await addTvc({
        pin,
        orderId: order.orderId,
        category,
        amount: amountNum,
        memo: memo.trim(),
        submitter: submitter.trim(),
      })
      setAmount('')
      setMemo('')
      setSaveOk('変動費を登録しました')
      await load()
    } catch (err) {
      const message =
        err instanceof Error ? err.message : '登録に失敗しました'
      setSaveError(message)
      if (message.includes('PIN') || message.includes('認証')) {
        clearSavedPin()
        setUnlocked(false)
      }
    } finally {
      setSaving(false)
    }
  }

  const onSubmitMeta = async (e: FormEvent) => {
    e.preventDefault()
    if (!order) return
    const pin = requirePin()
    if (!pin) return

    setMetaSaving(true)
    setMetaError('')
    setMetaOk('')
    try {
      await updateOrderMeta({
        pin,
        orderId: order.orderId,
        revisedDeadline: metaRevisedDeadline
          ? fromDateInputValue(metaRevisedDeadline)
          : '',
        notes: metaNotes.trim(),
        revenue: toMoney(metaRevenue),
        estimatedTvc: toMoney(metaEstimatedTvc),
        drawingNo: metaDrawingNo.trim(),
        drawingPdfUrl: metaDrawingPdfUrl.trim(),
      })
      setMetaOk('納期・金額・図面を更新しました')
      await load()
    } catch (err) {
      const message =
        err instanceof Error ? err.message : '更新に失敗しました'
      setMetaError(message)
      if (message.includes('PIN') || message.includes('認証')) {
        clearSavedPin()
        setUnlocked(false)
      }
    } finally {
      setMetaSaving(false)
    }
  }

  const revenue = order?.revenue ?? null
  const estimatedTvc = order?.estimatedTvc ?? null
  const actualTvc = order?.actualTvc ?? null
  const overrun =
    actualTvc != null &&
    estimatedTvc != null &&
    estimatedTvc > 0 &&
    actualTvc > estimatedTvc
      ? actualTvc - estimatedTvc
      : null
  const revised = (order?.revisedDeadline ?? '').trim()

  return (
    <PageShell>
      <div className="office-page">
        <header className="page-header">
          <p className="company">{COMPANY_NAME}</p>
          <p className="page-subtitle">変動費・スループット管理</p>
          {order ? (
            <dl className="order-meta">
              <div>
                <dt>製番</dt>
                <dd>{order.orderId}</dd>
              </div>
              <div>
                <dt>得意先</dt>
                <dd>{order.customer}</dd>
              </div>
              <div>
                <dt>品名</dt>
                <dd>{order.product}</dd>
              </div>
              {revised ? (
                <>
                  <div>
                    <dt>調整後納期</dt>
                    <dd className="deadline-revised">
                      {formatDeadline(revised)}
                    </dd>
                  </div>
                  <div>
                    <dt>当初納期</dt>
                    <dd className="deadline-original">
                      {formatDeadline(order.deadline)}
                    </dd>
                  </div>
                </>
              ) : (
                <div>
                  <dt>希望・当初納期</dt>
                  <dd>{formatDeadline(order.deadline)}</dd>
                </div>
              )}
              {order.notes ? (
                <div>
                  <dt>備考</dt>
                  <dd>{order.notes}</dd>
                </div>
              ) : null}
            </dl>
          ) : (
            <p className="order-id-line">製番: {orderId}</p>
          )}
        </header>

        <div className="toolbar">
          <Link className="btn btn-ghost btn-sm" to="/">
            案件一覧へ戻る
          </Link>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => void load()}
            disabled={loading}
          >
            更新
          </button>
        </div>

        {loading && !order ? <LoadingState /> : null}
        {error ? (
          <ErrorState message={error} onRetry={() => void load()} />
        ) : null}

        {order ? (
          <>
            <section className="kpi-grid" aria-label="KPI">
              <article className="kpi-card">
                <p className="kpi-label">受注金額</p>
                <p className="kpi-value">{formatYen(revenue)}</p>
              </article>
              <article className="kpi-card">
                <p className="kpi-label">見積変動費</p>
                <p className="kpi-value">{formatYen(estimatedTvc)}</p>
              </article>
              <article className="kpi-card">
                <p className="kpi-label">実績変動費合計</p>
                <p className="kpi-value">{formatYen(actualTvc)}</p>
                {overrun != null ? (
                  <span className="badge badge--danger">
                    見積超過 {formatYen(overrun).replace('¥', '+¥')}
                  </span>
                ) : null}
              </article>
              <article className="kpi-card">
                <p className="kpi-label">スループット(T)</p>
                <p className="kpi-value">{formatYen(order.throughput)}</p>
                <p className="kpi-sub">
                  T率 {formatPercent(order.throughputRate)}
                </p>
              </article>
              <article className="kpi-card">
                <p className="kpi-label">1日あたりT</p>
                <p className="kpi-value">
                  {order.throughputPerDay != null
                    ? `${formatYen(order.throughputPerDay)}/日`
                    : '—'}
                </p>
              </article>
            </section>

            <section className="office-card">
              <h2 className="section-title">納期変更・金額・図面の編集</h2>
              <form
                className="meta-form"
                onSubmit={(e) => void onSubmitMeta(e)}
              >
                <div className="form-grid">
                  <label className="field">
                    <span>調整後納期</span>
                    <input
                      type="date"
                      value={metaRevisedDeadline}
                      onChange={(e) => setMetaRevisedDeadline(e.target.value)}
                      disabled={metaSaving}
                    />
                  </label>
                  <label className="field">
                    <span>受注金額（円）</span>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      step={1}
                      value={metaRevenue}
                      onChange={(e) => setMetaRevenue(e.target.value)}
                      disabled={metaSaving}
                    />
                  </label>
                  <label className="field">
                    <span>見積変動費（円）</span>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      step={1}
                      value={metaEstimatedTvc}
                      onChange={(e) => setMetaEstimatedTvc(e.target.value)}
                      disabled={metaSaving}
                    />
                    <span className="field-help">{TVC_HELPER_TEXT}</span>
                  </label>
                  <label className="field">
                    <span>図番（図面番号）</span>
                    <input
                      value={metaDrawingNo}
                      onChange={(e) => setMetaDrawingNo(e.target.value)}
                      disabled={metaSaving}
                    />
                  </label>
                  <label className="field field--full">
                    <span>図面PDFリンク（GoogleドライブURL）</span>
                    <input
                      type="url"
                      value={metaDrawingPdfUrl}
                      onChange={(e) => setMetaDrawingPdfUrl(e.target.value)}
                      placeholder="https://drive.google.com/..."
                      disabled={metaSaving}
                    />
                  </label>
                  <label className="field field--full">
                    <span>備考・特記事項</span>
                    <textarea
                      rows={3}
                      value={metaNotes}
                      onChange={(e) => setMetaNotes(e.target.value)}
                      disabled={metaSaving}
                    />
                  </label>
                </div>
                {metaError ? <p className="form-error">{metaError}</p> : null}
                {metaOk ? <p className="form-ok">{metaOk}</p> : null}
                <button
                  type="submit"
                  className="btn btn-secondary btn-block"
                  disabled={metaSaving}
                >
                  {metaSaving ? '保存中…' : '納期・金額・図面を保存'}
                </button>
              </form>
            </section>

            <section className="office-card">
              <h2 className="section-title">変動費を登録</h2>
              <form onSubmit={(e) => void onSubmitTvc(e)} className="tvc-form">
                <p className="field-label">費用区分</p>
                <div className="category-grid">
                  {categories.map((name) => (
                    <button
                      key={name}
                      type="button"
                      className={
                        category === name
                          ? 'category-btn category-btn--selected'
                          : 'category-btn'
                      }
                      disabled={saving}
                      onClick={() => setCategory(name)}
                    >
                      {name}
                    </button>
                  ))}
                </div>

                <label className="field">
                  <span>金額（円）</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    step={1}
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    disabled={saving}
                    placeholder="例: 50000"
                  />
                </label>

                <label className="field">
                  <span>仕入先・メモ（任意）</span>
                  <input
                    type="text"
                    value={memo}
                    onChange={(e) => setMemo(e.target.value)}
                    disabled={saving}
                    placeholder="仕入先名・内容など"
                  />
                </label>

                <label className="field">
                  <span>登録者</span>
                  <select
                    className="office-select"
                    value={submitter}
                    onChange={(e) => setSubmitter(e.target.value)}
                    disabled={saving}
                  >
                    {submitter && !staffList.includes(submitter) ? (
                      <option value={submitter}>
                        {formatPersonName(submitter)}
                      </option>
                    ) : null}
                    {staffList.map((name) => (
                      <option key={name} value={name}>
                        {formatPersonName(name)}
                      </option>
                    ))}
                  </select>
                </label>

                {saveError ? <p className="form-error">{saveError}</p> : null}
                {saveOk ? <p className="form-ok">{saveOk}</p> : null}

                <button
                  type="submit"
                  className="btn btn-primary btn-block btn-lg"
                  disabled={saving}
                >
                  {saving ? '登録中…' : '変動費を登録'}
                </button>
              </form>
            </section>

            <section className="office-card">
              <h2 className="section-title">変動費ログ</h2>
              {logs.length === 0 ? (
                <p className="muted">まだ変動費の登録はありません。</p>
              ) : (
                <ul className="tvc-log-list">
                  {logs.map((log, idx) => (
                    <li key={`${log.timestamp}-${idx}`} className="tvc-log-item">
                      <div className="tvc-log-item__main">
                        <strong>{log.category}</strong>
                        <span>{formatYen(log.amount)}</span>
                      </div>
                      <div className="tvc-log-item__meta">
                        <span>{formatLogTime(log.timestamp)}</span>
                        <span>
                          {log.submitter
                            ? formatPersonName(log.submitter)
                            : '—'}
                        </span>
                      </div>
                      {log.memo ? (
                        <p className="tvc-log-item__memo">{log.memo}</p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        ) : null}
      </div>
    </PageShell>
  )
}

import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, XCircle } from 'lucide-react'
import { fetchCustomerOrder, submitAcceptance } from '../api/client'
import type { GasOrder } from '../api/types'
import { OrderHeader } from '../components/OrderHeader'
import { SignaturePad } from '../components/SignaturePad'
import {
  ErrorState,
  LoadingState,
  MissingOrder,
  PageShell,
} from '../components/StateMessage'
import {
  CUSTOMER_ISSUE_OPTIONS,
  type CustomerIssue,
} from '../constants/processes'
import { useOrderId } from '../hooks/useOrderId'

type Mode = 'choose' | 'rework' | 'done'
type ResultKind = '合格' | '手直し'

function formatTimestamp(iso: string): string {
  try {
    return new Intl.DateTimeFormat('ja-JP', {
      dateStyle: 'medium',
      timeStyle: 'medium',
      timeZone: 'Asia/Tokyo',
    }).format(new Date(iso))
  } catch {
    return iso
  }
}

export function CustomerPage() {
  const orderId = useOrderId()
  const [order, setOrder] = useState<GasOrder | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [mode, setMode] = useState<Mode>('choose')
  const [reasons, setReasons] = useState<CustomerIssue[]>([])
  const [comment, setComment] = useState('')
  const [isProxy, setIsProxy] = useState(false)
  const [submitter, setSubmitter] = useState('')
  const [signatureDataUrl, setSignatureDataUrl] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [completedAt, setCompletedAt] = useState('')
  const [completedResult, setCompletedResult] = useState<ResultKind | null>(
    null,
  )

  const load = useCallback(async () => {
    if (!orderId) return
    setLoading(true)
    setError('')
    try {
      const data = await fetchCustomerOrder(orderId)
      setOrder(data.order)
      if (data.order.acceptedDate) {
        setCompletedAt(data.order.acceptedDate)
        setCompletedResult(
          data.order.status.includes('手直') ? '手直し' : '合格',
        )
        setMode('done')
      }
    } catch (err) {
      setOrder(null)
      setError(err instanceof Error ? err.message : '読み込みに失敗しました')
    } finally {
      setLoading(false)
    }
  }, [orderId])

  useEffect(() => {
    if (!orderId) return
    void load()
  }, [orderId, load])

  if (!orderId) {
    return (
      <PageShell>
        <MissingOrder />
      </PageShell>
    )
  }

  const toggleReason = (reason: CustomerIssue) => {
    setReasons((prev) =>
      prev.includes(reason)
        ? prev.filter((item) => item !== reason)
        : [...prev, reason],
    )
  }

  const submit = async (result: ResultKind) => {
    if (!order) return
    if (result === '手直し' && reasons.length === 0 && !comment.trim()) {
      setSaveError('不具合内容を選択するか、コメントを入力してください')
      return
    }
    if (!submitter.trim()) {
      setSaveError(
        isProxy
          ? '代理登録者（配送担当者）名を入力してください'
          : 'ご担当者名を入力してください',
      )
      return
    }

    setSaving(true)
    setSaveError('')
    try {
      await submitAcceptance({
        orderId: order.orderId,
        result,
        reasons: result === '手直し' ? [...reasons] : [],
        comment: comment.trim(),
        isProxy,
        submitter: submitter.trim(),
        ...(signatureDataUrl ? { signatureDataUrl } : {}),
      })
      await load()
      setCompletedAt(new Date().toISOString())
      setCompletedResult(result)
      setMode('done')
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : '送信に失敗しました')
    } finally {
      setSaving(false)
    }
  }

  if (mode === 'done' && completedResult) {
    return (
      <PageShell>
        <div className="complete-screen">
          {completedResult === '合格' ? (
            <CheckCircle2 className="complete-icon complete-icon--ok" size={64} />
          ) : (
            <XCircle className="complete-icon complete-icon--ng" size={64} />
          )}
          <h1>
            {completedResult === '合格'
              ? '検収登録が完了しました'
              : '手直し依頼を受け付けました'}
          </h1>
          <p className="muted">登録日時（日本時間）</p>
          <p className="timestamp">{formatTimestamp(completedAt)}</p>
          {order ? (
            <p className="complete-meta">
              製番 {order.orderId}
              {order.drawingNo ? ` ／ 図番 ${order.drawingNo}` : ''}
              {isProxy ? ' ／ 代理登録' : ''}
            </p>
          ) : null}
        </div>
      </PageShell>
    )
  }

  return (
    <PageShell>
      {order ? (
        <OrderHeader
          orderId={order.orderId}
          customer={order.customer}
          product={order.product}
          drawingNo={order.drawingNo}
          internalSeqNo={order.internalSeqNo}
          showDeadline={false}
          subtitle="納品・検収確認"
        />
      ) : (
        <header className="page-header">
          <p className="page-subtitle">納品・検収確認</p>
          <p className="order-id-line">製番: {orderId}</p>
        </header>
      )}

      {loading && !order ? <LoadingState /> : null}
      {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}

      {order && mode === 'choose' ? (
        <section className="customer-panel">
          <p className="polite">
            このたびは弊社製品をお受け取りいただき、誠にありがとうございます。
            品質・数量をご確認のうえ、下記より検収結果をご登録ください。
          </p>

          {(order.drawingNo || order.product) && (
            <dl className="delivery-summary">
              {order.drawingNo ? (
                <div>
                  <dt>図番</dt>
                  <dd>{order.drawingNo}</dd>
                </div>
              ) : null}
              <div>
                <dt>品名</dt>
                <dd>{order.product || '—'}</dd>
              </div>
              <div>
                <dt>製番</dt>
                <dd>{order.orderId}</dd>
              </div>
            </dl>
          )}

          <label className="field">
            <span>{isProxy ? '代理登録者名' : 'ご担当者名'}</span>
            <input
              type="text"
              value={submitter}
              onChange={(e) => setSubmitter(e.target.value)}
              placeholder="氏名を入力"
              autoComplete="name"
              disabled={saving}
            />
          </label>

          <SignaturePad
            disabled={saving}
            onChange={(dataUrl) => setSignatureDataUrl(dataUrl)}
          />

          <div className="action-stack">
            <button
              type="button"
              className="btn btn-done btn-block btn-lg"
              disabled={saving}
              onClick={() => void submit('合格')}
            >
              検収完了（品質OK・受領済）
            </button>
            <button
              type="button"
              className="btn btn-danger btn-block btn-lg"
              disabled={saving}
              onClick={() => {
                setSaveError('')
                setMode('rework')
              }}
            >
              手直し・再対応が必要
            </button>
          </div>

          {saveError ? <p className="form-error">{saveError}</p> : null}

          <label className="proxy-toggle">
            <input
              type="checkbox"
              checked={isProxy}
              onChange={(e) => setIsProxy(e.target.checked)}
            />
            <span>配送担当者による代理登録モード（紙の受領印あり）</span>
          </label>
        </section>
      ) : null}

      {order && mode === 'rework' ? (
        <section className="customer-panel">
          <h2 className="section-title">不具合内容</h2>
          <ul className="checkbox-list">
            {CUSTOMER_ISSUE_OPTIONS.map((issue) => (
              <li key={issue}>
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={reasons.includes(issue)}
                    onChange={() => toggleReason(issue)}
                  />
                  <span>{issue}</span>
                </label>
              </li>
            ))}
          </ul>

          <label className="field">
            <span>コメント・詳細</span>
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              rows={4}
              placeholder="詳細があればご記入ください"
              disabled={saving}
            />
          </label>

          <label className="field">
            <span>{isProxy ? '代理登録者名' : 'ご担当者名'}</span>
            <input
              type="text"
              value={submitter}
              onChange={(e) => setSubmitter(e.target.value)}
              placeholder="氏名を入力"
              autoComplete="name"
              disabled={saving}
            />
          </label>

          <SignaturePad
            disabled={saving}
            onChange={(dataUrl) => setSignatureDataUrl(dataUrl)}
          />

          {saveError ? <p className="form-error">{saveError}</p> : null}

          <div className="action-stack">
            <button
              type="button"
              className="btn btn-danger btn-block btn-lg"
              disabled={saving}
              onClick={() => void submit('手直し')}
            >
              手直し依頼を送信
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-block"
              disabled={saving}
              onClick={() => {
                setMode('choose')
                setSaveError('')
              }}
            >
              戻る
            </button>
          </div>

          <label className="proxy-toggle">
            <input
              type="checkbox"
              checked={isProxy}
              onChange={(e) => setIsProxy(e.target.checked)}
            />
            <span>配送担当者による代理登録モード（紙の受領印あり）</span>
          </label>
        </section>
      ) : null}
    </PageShell>
  )
}

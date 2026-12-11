import { formatDeadline } from '../api/client'
import { COMPANY_NAME } from '../constants/processes'

interface OrderHeaderProps {
  orderId: string
  customer: string
  product: string
  deadline?: string
  revisedDeadline?: string
  drawingNo?: string
  internalSeqNo?: string
  drawingPdfUrl?: string
  showDeadline?: boolean
  subtitle?: string
}

export function OrderHeader({
  orderId,
  customer,
  product,
  deadline,
  revisedDeadline,
  drawingNo,
  internalSeqNo,
  drawingPdfUrl,
  showDeadline = true,
  subtitle,
}: OrderHeaderProps) {
  const revised = (revisedDeadline ?? '').trim()
  const original = (deadline ?? '').trim()
  const drawing = (drawingNo ?? '').trim()
  const seq = (internalSeqNo ?? '').trim()
  const pdf = (drawingPdfUrl ?? '').trim()

  return (
    <header className="page-header">
      <p className="company">{COMPANY_NAME}</p>
      {subtitle ? <p className="page-subtitle">{subtitle}</p> : null}
      <dl className="order-meta">
        <div>
          <dt>製番</dt>
          <dd>{orderId || '—'}</dd>
        </div>
        {seq ? (
          <div>
            <dt>社内通し番号</dt>
            <dd>{seq}</dd>
          </div>
        ) : null}
        <div>
          <dt>得意先</dt>
          <dd>{customer || '—'}</dd>
        </div>
        <div>
          <dt>品名</dt>
          <dd>{product || '—'}</dd>
        </div>
        {drawing ? (
          <div>
            <dt>図番</dt>
            <dd>{drawing}</dd>
          </div>
        ) : null}
        {showDeadline ? (
          revised ? (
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
                  {formatDeadline(original)}
                </dd>
              </div>
            </>
          ) : (
            <div>
              <dt>確約納期</dt>
              <dd>{formatDeadline(original)}</dd>
            </div>
          )
        ) : null}
      </dl>
      {pdf ? (
        <a
          className="btn btn-primary btn-block drawing-link"
          href={pdf}
          target="_blank"
          rel="noopener noreferrer"
        >
          📄 図面PDFを開く
        </a>
      ) : null}
    </header>
  )
}

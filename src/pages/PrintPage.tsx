import { useMemo } from 'react'
import { Printer } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { COMPANY_NAME } from '../constants/processes'
import { useOrderId } from '../hooks/useOrderId'
import { MissingOrder, PageShell } from '../components/StateMessage'

export function PrintPage() {
  const orderId = useOrderId()

  const urls = useMemo(() => {
    if (!orderId) return null
    const origin = window.location.origin
    const q = encodeURIComponent(orderId)
    return {
      internal: `${origin}/internal?order=${q}`,
      customer: `${origin}/customer?order=${q}`,
    }
  }, [orderId])

  if (!orderId || !urls) {
    return (
      <PageShell>
        <MissingOrder />
      </PageShell>
    )
  }

  return (
    <PageShell>
      <div className="print-toolbar no-print">
        <div>
          <p className="company">{COMPANY_NAME}</p>
          <h1 className="print-title">QRカード印刷</h1>
          <p className="muted">製番: {orderId}</p>
        </div>
        <button
          type="button"
          className="btn btn-primary btn-lg"
          onClick={() => window.print()}
        >
          <Printer size={20} />
          印刷する
        </button>
      </div>

      <article className="qr-card a4-sheet">
        <header className="qr-card__header">
          <p className="company">{COMPANY_NAME}</p>
          <h2>作業指示・検収 QRカード</h2>
          <p className="qr-card__seiban">製番: {orderId}</p>
        </header>

        <div className="qr-pair">
          <section className="qr-block">
            <h3>【社内用】作業指示書・工程完了スキャンQR</h3>
            <div className="qr-frame">
              <QRCodeSVG
                value={urls.internal}
                size={220}
                level="M"
                includeMargin
              />
            </div>
            <p className="qr-caption">現場工程更新ページ</p>
          </section>

          <section className="qr-block">
            <h3>【お客様用】納品書・検収確認QR</h3>
            <div className="qr-frame">
              <QRCodeSVG
                value={urls.customer}
                size={220}
                level="M"
                includeMargin
              />
            </div>
            <p className="qr-caption">お客様検収ページ</p>
          </section>
        </div>

        <footer className="qr-card__footer">
          <p>スキャン後、画面の案内に従って登録してください。</p>
        </footer>
      </article>
    </PageShell>
  )
}

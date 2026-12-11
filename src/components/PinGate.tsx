import { useState, type FormEvent } from 'react'
import { Lock } from 'lucide-react'
import { verifyPinRemote } from '../api/client'
import { COMPANY_NAME } from '../constants/processes'
import { setSavedPin } from '../lib/pin'

interface PinGateProps {
  onVerified: (pin: string) => void
}

export function PinGate({ onVerified }: PinGateProps) {
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (pin.length !== 4 || submitting) return
    setSubmitting(true)
    setError('')
    try {
      await verifyPinRemote(pin)
      setSavedPin(pin)
      onVerified(pin)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PIN認証に失敗しました')
      setPin('')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="pin-gate">
      <div className="pin-card">
        <div className="pin-icon" aria-hidden>
          <Lock size={28} strokeWidth={2.25} />
        </div>
        <p className="company">{COMPANY_NAME}</p>
        <h1>現場用ロック</h1>
        <p className="muted">4桁のPINを入力してください</p>
        <form onSubmit={(e) => void onSubmit(e)} className="pin-form">
          <label className="sr-only" htmlFor="pin-input">
            PIN
          </label>
          <input
            id="pin-input"
            className="pin-input"
            type="password"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={4}
            autoComplete="one-time-code"
            value={pin}
            onChange={(e) => {
              const next = e.target.value.replace(/\D/g, '').slice(0, 4)
              setPin(next)
              setError('')
            }}
            placeholder="••••"
            autoFocus
            disabled={submitting}
          />
          {error ? <p className="form-error">{error}</p> : null}
          <button
            type="submit"
            className="btn btn-primary btn-block"
            disabled={pin.length !== 4 || submitting}
          >
            {submitting ? '認証中…' : '認証する'}
          </button>
        </form>
      </div>
    </div>
  )
}

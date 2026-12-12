import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  fromDateInputValue,
  toDateInputValue,
  updateOrderSchedule,
} from '../api/client'
import type { ScheduleStep, ScheduleStepUpdateInput } from '../api/types'
import { formatPersonName } from '../lib/personName'
import { getSavedPin, isPinVerified } from '../lib/pin'
import { BottomSheet } from './BottomSheet'
import { PinGate } from './PinGate'

interface StepDraft {
  stepNo: number
  name: string
  currentStart: string
  currentEnd: string
  hours: string
  owner: string
  notes: string
}

export interface ScheduleReviewModalProps {
  open: boolean
  orderId: string
  steps: ScheduleStep[]
  staffList: string[]
  /** 要確認クリア時に resetBaseline をデフォルトON */
  clearingNeedsReview?: boolean
  initialNotes?: string
  onClose: () => void
  onSaved: () => void
}

function toDraft(steps: ScheduleStep[]): StepDraft[] {
  return steps
    .filter((s) => s.status !== '不要')
    .map((s) => ({
      stepNo: s.stepNo,
      name: s.name,
      currentStart: toDateInputValue(s.currentStart || s.baselineStart),
      currentEnd: toDateInputValue(s.currentEnd || s.baselineEnd),
      hours:
        s.hours != null && Number.isFinite(s.hours) ? String(s.hours) : '',
      owner: s.owner || '',
      notes: s.notes || '',
    }))
}

export function ScheduleReviewModal({
  open,
  orderId,
  steps,
  staffList,
  clearingNeedsReview = false,
  initialNotes = '',
  onClose,
  onSaved,
}: ScheduleReviewModalProps) {
  const [drafts, setDrafts] = useState<StepDraft[]>(() => toDraft(steps))
  const [resetBaseline, setResetBaseline] = useState(clearingNeedsReview)
  const [clearReview, setClearReview] = useState(clearingNeedsReview)
  const [notes, setNotes] = useState(initialNotes)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [needPin, setNeedPin] = useState(false)

  useEffect(() => {
    if (!open) return
    setDrafts(toDraft(steps))
    setResetBaseline(clearingNeedsReview)
    setClearReview(clearingNeedsReview)
    setNotes(initialNotes)
    setError('')
    setNeedPin(false)
  }, [open, steps, clearingNeedsReview, initialNotes])

  const staffOptions = useMemo(() => {
    const set = new Set(staffList)
    for (const d of drafts) {
      if (d.owner) set.add(d.owner)
    }
    return [...set].sort((a, b) => a.localeCompare(b, 'ja'))
  }, [staffList, drafts])

  const doSave = async (pin: string) => {
    setSaving(true)
    setError('')
    try {
      const payloadSteps: ScheduleStepUpdateInput[] = drafts.map((d) => {
        const hoursNum = d.hours.trim() === '' ? '' : Number(d.hours)
        return {
          stepNo: d.stepNo,
          currentStart: d.currentStart
            ? fromDateInputValue(d.currentStart)
            : '',
          currentEnd: d.currentEnd ? fromDateInputValue(d.currentEnd) : '',
          hours:
            hoursNum === ''
              ? ''
              : Number.isFinite(hoursNum)
                ? hoursNum
                : '',
          owner: d.owner,
          notes: d.notes,
        }
      })
      await updateOrderSchedule({
        pin,
        orderId,
        steps: payloadSteps,
        resetBaseline,
        needsReview: clearReview ? false : undefined,
        notes: notes.trim(),
      })
      onSaved()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : '工程調整に失敗しました')
    } finally {
      setSaving(false)
    }
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    const pin = getSavedPin()
    if (!pin || !isPinVerified()) {
      setNeedPin(true)
      return
    }
    void doSave(pin)
  }

  if (needPin) {
    return (
      <PinGate
        onVerified={(pin) => {
          setNeedPin(false)
          void doSave(pin)
        }}
      />
    )
  }

  return (
    <BottomSheet
      open={open}
      title={`工程調整 · ${orderId}`}
      onClose={onClose}
    >
      <form className="schedule-review-form" onSubmit={onSubmit}>
        <p className="muted tiny">
          必要工程の現行予定・工数・担当を修正できます。
        </p>

        <ul className="schedule-review-list">
          {drafts.map((draft, index) => (
            <li key={draft.stepNo} className="schedule-review-item">
              <p className="schedule-review-item__title">
                {draft.stepNo}. {draft.name}
              </p>
              <div className="form-grid">
                <label className="field">
                  <span>開始</span>
                  <input
                    type="date"
                    value={draft.currentStart}
                    disabled={saving}
                    onChange={(e) =>
                      setDrafts((prev) => {
                        const next = [...prev]
                        next[index] = {
                          ...next[index],
                          currentStart: e.target.value,
                        }
                        return next
                      })
                    }
                  />
                </label>
                <label className="field">
                  <span>終了</span>
                  <input
                    type="date"
                    value={draft.currentEnd}
                    disabled={saving}
                    onChange={(e) =>
                      setDrafts((prev) => {
                        const next = [...prev]
                        next[index] = {
                          ...next[index],
                          currentEnd: e.target.value,
                        }
                        return next
                      })
                    }
                  />
                </label>
                <label className="field">
                  <span>工数(h)</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={1}
                    value={draft.hours}
                    disabled={saving}
                    onChange={(e) =>
                      setDrafts((prev) => {
                        const next = [...prev]
                        next[index] = {
                          ...next[index],
                          hours: e.target.value,
                        }
                        return next
                      })
                    }
                  />
                </label>
                <label className="field">
                  <span>担当</span>
                  <select
                    value={draft.owner}
                    disabled={saving}
                    onChange={(e) =>
                      setDrafts((prev) => {
                        const next = [...prev]
                        next[index] = {
                          ...next[index],
                          owner: e.target.value,
                        }
                        return next
                      })
                    }
                  >
                    <option value="">未設定</option>
                    {staffOptions.map((name) => (
                      <option key={name} value={name}>
                        {formatPersonName(name)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field field--full">
                  <span>メモ</span>
                  <input
                    type="text"
                    value={draft.notes}
                    disabled={saving}
                    onChange={(e) =>
                      setDrafts((prev) => {
                        const next = [...prev]
                        next[index] = {
                          ...next[index],
                          notes: e.target.value,
                        }
                        return next
                      })
                    }
                  />
                </label>
              </div>
            </li>
          ))}
        </ul>

        <label className="check-row">
          <input
            type="checkbox"
            checked={resetBaseline}
            disabled={saving}
            onChange={(e) => setResetBaseline(e.target.checked)}
          />
          <span>当初計画（基準）にもこの日程を反映する</span>
        </label>
        <label className="check-row">
          <input
            type="checkbox"
            checked={clearReview}
            disabled={saving}
            onChange={(e) => {
              const on = e.target.checked
              setClearReview(on)
              if (on) setResetBaseline(true)
            }}
          />
          <span>要確認フラグを解除して確定済みにする</span>
        </label>

        <label className="field">
          <span>調整メモ（案件全体）</span>
          <textarea
            rows={2}
            value={notes}
            disabled={saving}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="調整理由など"
          />
        </label>

        {error ? <p className="form-error">{error}</p> : null}

        <div className="schedule-review-actions">
          <button
            type="button"
            className="btn btn-ghost"
            disabled={saving}
            onClick={onClose}
          >
            キャンセル
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={saving || drafts.length === 0}
          >
            {saving ? '保存中…' : '工程を確定'}
          </button>
        </div>
      </form>
    </BottomSheet>
  )
}

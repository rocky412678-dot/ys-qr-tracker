import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react'
import { Link } from 'react-router-dom'
import {
  bulkCreateOrders,
  createOrder,
  fetchOrderList,
  formatDeadline,
  fromDateInputValue,
  todayJa,
} from '../api/client'
import type {
  CapacityJob,
  CapacitySummaryItem,
  CustomerListItem,
  DifficultyTier,
  GasOrder,
  PlanningMode,
  ProductPattern,
  ScheduleStep,
  StandardProcess,
} from '../api/types'
import { DEFAULT_DIFFICULTY_TIERS } from '../api/types'
import { PinGate } from '../components/PinGate'
import { PlanVsActualGantt } from '../components/PlanVsActualGantt'
import { ScheduleReviewModal } from '../components/ScheduleReviewModal'
import {
  ErrorState,
  LoadingState,
  PageShell,
} from '../components/StateMessage'
import {
  buildBackwardSchedulePreview,
  defaultMaterialLeadDays,
  formatMd,
  internalTargetFromDeadline,
} from '../lib/schedule'

const MATERIAL_LEAD_PRESETS = [
  { label: '在庫あり / 即着手（1日）', days: 1 },
  { label: '通常手配（5営業日）', days: 5 },
  { label: '大型・相見積（10営業日）', days: 10 },
] as const
import {
  CAPACITY_HIGHLIGHT_STEPS,
  COMPANY_NAME,
  PROCESS_DEFS,
  TVC_HELPER_TEXT,
} from '../constants/processes'
import {
  calcThroughput,
  formatPercent,
  formatYen,
  toMoney,
} from '../lib/money'
import { formatPersonName } from '../lib/personName'
import { getSavedPin, isPinVerified } from '../lib/pin'

function isCompletedStatus(status: string): boolean {
  return (
    status.includes('完了') ||
    status.includes('検収') ||
    status.includes('納入')
  )
}

function loadBarClass(percent: number): string {
  if (percent >= 100) return 'load-bar__fill load-bar__fill--red'
  if (percent >= 70) return 'load-bar__fill load-bar__fill--amber'
  return 'load-bar__fill load-bar__fill--green'
}

type CapacityFilter = 'main' | 'all' | 'interrupt'
type OrderListFilter =
  | 'all'
  | 'needsReview'
  | 'late'
  | 'inProgress'
  | 'accepted'

function orderHasDelay(order: GasOrder): boolean {
  if (order.isLateAtStart || order.hasDelay) return true
  return Boolean(order.scheduleSteps?.some((s) => s.isOverdue))
}

function matchesOrderFilter(order: GasOrder, filter: OrderListFilter): boolean {
  if (filter === 'all') return true
  if (filter === 'needsReview') return Boolean(order.needsReview)
  if (filter === 'late') return orderHasDelay(order)
  if (filter === 'accepted') {
    return (
      Boolean(order.acceptedDate) ||
      order.status.includes('検収') ||
      order.status.includes('完了')
    )
  }
  if (filter === 'inProgress') {
    if (order.acceptedDate) return false
    if (order.status.includes('検収') || order.status.includes('完了')) {
      return false
    }
    return (
      order.status.includes('進行') ||
      order.status.includes('製造') ||
      order.status.includes('着手') ||
      (!order.needsReview && Boolean(order.status))
    )
  }
  return true
}

function hasInterruptOrPause(item: CapacitySummaryItem): boolean {
  return (
    item.pausedJobs.length > 0 ||
    item.interruptCount > 0 ||
    item.activeJobs.some((j) => j.isInterrupt) ||
    item.releasedJobs.some((j) => j.isInterrupt)
  )
}

function JobMiniList({
  title,
  jobs,
  variant,
}: {
  title: string
  jobs: CapacityJob[]
  variant: 'active' | 'paused' | 'released'
}) {
  if (jobs.length === 0) return null
  return (
    <div className={`job-mini job-mini--${variant}`}>
      <p className="job-mini__title">{title}</p>
      <ul className="job-mini__list">
        {jobs.map((job) => (
          <li key={`${variant}-${job.orderId}-${job.updatedAt}`}>
            {variant === 'active' ? (
              <Link to={`/internal?order=${encodeURIComponent(job.orderId)}`}>
                {job.orderId}
              </Link>
            ) : (
              <strong>{job.orderId}</strong>
            )}
            <span className="muted tiny">
              {job.customer}
              {job.product ? ` / ${job.product}` : ''}
              {job.owner ? ` · ${formatPersonName(job.owner)}` : ''}
              {job.hours ? ` · ${job.hours}h` : ''}
            </span>
            {variant === 'paused' && job.memo ? (
              <span className="badge badge--hold">{job.memo}</span>
            ) : null}
            {job.isInterrupt ? (
              <span className="badge badge--danger">割り込み</span>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  )
}

type ProcessFormState = Record<number, { checked: boolean; hours: string }>

function buildProcessForm(
  defs: ReadonlyArray<{ stepNo: number; defaultChecked?: boolean }>,
): ProcessFormState {
  const state: ProcessFormState = {}
  for (const def of defs) {
    state[def.stepNo] = {
      checked: def.defaultChecked !== false,
      hours: '',
    }
  }
  return state
}

function initialProcessForm(): ProcessFormState {
  return buildProcessForm(PROCESS_DEFS)
}

function parseBulkPaste(raw: string): {
  orderId: string
  customer: string
  product: string
  drawingNo?: string
  deadline?: string
}[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  const rows: {
    orderId: string
    customer: string
    product: string
    drawingNo?: string
    deadline?: string
  }[] = []
  for (const line of lines) {
    const cols = line.includes('\t')
      ? line.split('\t')
      : line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((c) =>
          c.replace(/^"|"$/g, '').trim(),
        )
    const [c0, c1, c2, c3, c4] = cols.map((c) => (c ?? '').trim())
    if (!c0 || !c1 || !c2) continue
    if (
      c0.includes('製番') ||
      (c0 === 'orderId' && c1.toLowerCase().includes('customer'))
    ) {
      continue
    }
    rows.push({
      orderId: c0,
      customer: c1,
      product: c2,
      drawingNo: c3 || undefined,
      deadline: c4 || undefined,
    })
  }
  return rows
}

const CAPACITY_OPEN_KEY = 'ys-qr-tracker-capacity-board-open'
const CUSTOMER_LIST_ID = 'ys-customer-datalist'

function readCapacityOpen(): boolean {
  try {
    const raw = localStorage.getItem(CAPACITY_OPEN_KEY)
    if (raw === null) return true
    return raw === '1'
  } catch {
    return true
  }
}

export function NewOrderPage() {
  const formRef = useRef<HTMLElement | null>(null)
  const [orders, setOrders] = useState<GasOrder[]>([])
  const [capacitySummary, setCapacitySummary] = useState<CapacitySummaryItem[]>(
    [],
  )
  const [standardProcesses, setStandardProcesses] = useState<StandardProcess[]>(
    [],
  )
  const [customerList, setCustomerList] = useState<CustomerListItem[]>([])
  const [productPatterns, setProductPatterns] = useState<ProductPattern[]>([])
  const [difficultyTiers, setDifficultyTiers] = useState<DifficultyTier[]>(
    DEFAULT_DIFFICULTY_TIERS,
  )
  const [suggestedOrderId, setSuggestedOrderId] = useState('')
  const [serverDate, setServerDate] = useState('')
  const [staffList, setStaffList] = useState<string[]>([])
  const [capacityOpen, setCapacityOpen] = useState(readCapacityOpen)
  const [capacityFilter, setCapacityFilter] = useState<CapacityFilter>('main')
  const [orderFilter, setOrderFilter] = useState<OrderListFilter>('all')
  const [expandedGanttId, setExpandedGanttId] = useState<string | null>(null)
  const [scheduleTarget, setScheduleTarget] = useState<GasOrder | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [orderId, setOrderId] = useState('')
  const [customer, setCustomer] = useState('')
  const [product, setProduct] = useState('')
  const [drawingNo, setDrawingNo] = useState('')
  const [drawingPdfUrl, setDrawingPdfUrl] = useState('')
  const [bufferDays, setBufferDays] = useState('5')
  const [materialLeadDays, setMaterialLeadDays] = useState('3')
  const [difficulty, setDifficulty] = useState('普通')
  const [planningMode, setPlanningMode] = useState<PlanningMode>('自動比率')
  const [needsReview, setNeedsReview] = useState(false)
  const [patternName, setPatternName] = useState('')
  const [deadline, setDeadline] = useState('')
  const [revisedDeadline, setRevisedDeadline] = useState('')
  const [notes, setNotes] = useState('')
  const [revenue, setRevenue] = useState('')
  const [estimatedTvc, setEstimatedTvc] = useState('')
  const [processForm, setProcessForm] = useState<ProcessFormState>(
    initialProcessForm,
  )
  const [optionalOpen, setOptionalOpen] = useState(false)
  const [bulkOpen, setBulkOpen] = useState(false)
  const [bulkText, setBulkText] = useState('')
  const [bulkSaving, setBulkSaving] = useState(false)
  const [bulkError, setBulkError] = useState('')
  const [bulkOk, setBulkOk] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [saveOk, setSaveOk] = useState('')
  const [needPin, setNeedPin] = useState(false)
  const [pendingAction, setPendingAction] = useState<'create' | 'bulk' | null>(
    null,
  )
  const [patternHint, setPatternHint] = useState('')

  const processDefs = useMemo(() => {
    if (standardProcesses.length === 0) return PROCESS_DEFS
    return standardProcesses.map((sp) => {
      const fallback = PROCESS_DEFS.find((d) => d.stepNo === sp.stepNo)
      return {
        stepNo: sp.stepNo,
        name: sp.name || fallback?.name || `${sp.stepNo}`,
        shortName: fallback?.shortName || sp.name,
        defaultOwner: sp.defaultOwner || fallback?.defaultOwner,
        defaultChecked: fallback?.defaultChecked ?? sp.stepNo !== 2,
      }
    })
  }, [standardProcesses])

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await fetchOrderList()
      setOrders(data.orders)
      setCapacitySummary(data.capacitySummary)
      setStandardProcesses(data.standardProcesses)
      setCustomerList(data.customerList)
      setProductPatterns(data.productPatterns)
      setDifficultyTiers(
        data.difficultyTiers && data.difficultyTiers.length > 0
          ? data.difficultyTiers
          : DEFAULT_DIFFICULTY_TIERS,
      )
      setSuggestedOrderId(data.suggestedOrderId || '')
      setServerDate(data.serverDate || '')
      setStaffList(data.staffList || [])
      if (data.standardProcesses.length > 0) {
        setProcessForm((prev) => {
          const next = buildProcessForm(
            data.standardProcesses.map((sp) => ({
              stepNo: sp.stepNo,
              defaultChecked:
                PROCESS_DEFS.find((d) => d.stepNo === sp.stepNo)
                  ?.defaultChecked ?? sp.stepNo !== 2,
            })),
          )
          for (const [k, v] of Object.entries(prev)) {
            const stepNo = Number(k)
            if (next[stepNo]) {
              next[stepNo] = v
            }
          }
          return next
        })
      }
    } catch (err) {
      setOrders([])
      setCapacitySummary([])
      setError(err instanceof Error ? err.message : '一覧の取得に失敗しました')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const revenueNum = toMoney(revenue) ?? 0
  const tvcNum = toMoney(estimatedTvc) ?? 0
  const preview = useMemo(() => {
    if (revenueNum <= 0) return null
    return calcThroughput(revenueNum, Math.max(0, tvcNum))
  }, [revenueNum, tvcNum])

  const capacityTotals = useMemo(() => {
    let totalActiveJobs = 0
    let totalReleasedJobs = 0
    let totalPausedJobs = 0
    for (const item of capacitySummary) {
      totalActiveJobs += item.activeJobsCount || item.activeJobs.length
      totalReleasedJobs += item.releasedJobs.length
      totalPausedJobs += item.pausedJobs.length
    }
    return { totalActiveJobs, totalReleasedJobs, totalPausedJobs }
  }, [capacitySummary])

  const filteredCapacity = useMemo(() => {
    if (capacityFilter === 'main') {
      return capacitySummary.filter((item) =>
        CAPACITY_HIGHLIGHT_STEPS.has(item.stepNo),
      )
    }
    if (capacityFilter === 'interrupt') {
      return capacitySummary.filter((item) => hasInterruptOrPause(item))
    }
    return capacitySummary
  }, [capacitySummary, capacityFilter])

  const filteredOrders = useMemo(
    () => orders.filter((o) => matchesOrderFilter(o, orderFilter)),
    [orders, orderFilter],
  )

  const schedulePreview = useMemo(() => {
    if (!deadline) {
      return { steps: [], firstStart: null, lateAtRegistration: false }
    }
    const required = processDefs
      .filter((def) => processForm[def.stepNo]?.checked)
      .map((def) => ({
        stepNo: def.stepNo,
        name: def.name,
        hours: toMoney(processForm[def.stepNo]?.hours),
      }))
    return buildBackwardSchedulePreview({
      deadline: fromDateInputValue(deadline),
      bufferDays: toMoney(bufferDays) ?? 0,
      materialLeadDays: toMoney(materialLeadDays) ?? 0,
      orderDate: todayJa(),
      steps: required,
      planningMode,
    })
  }, [
    deadline,
    bufferDays,
    materialLeadDays,
    processDefs,
    processForm,
    planningMode,
  ])

  const bufferExample = useMemo(() => {
    const dl = deadline ? fromDateInputValue(deadline) : ''
    const buf = toMoney(bufferDays) ?? 0
    const target = dl ? internalTargetFromDeadline(dl, buf) : null
    if (!dl || !target) return null
    const dlMd = formatMd(dl)
    const tgMd = formatMd(
      `${target.getUTCFullYear()}/${target.getUTCMonth() + 1}/${target.getUTCDate()}`,
    )
    return { dlMd, tgMd, buf }
  }, [deadline, bufferDays])

  const applyDifficulty = (tier: DifficultyTier) => {
    setDifficulty(tier.name)
    setBufferDays(String(tier.bufferDays))
    setMaterialLeadDays(String(defaultMaterialLeadDays(tier.name)))
    setNeedsReview(Boolean(tier.needsReview))
  }

  const resetForm = () => {
    setOrderId('')
    setCustomer('')
    setProduct('')
    setDrawingNo('')
    setDrawingPdfUrl('')
    setBufferDays('5')
    setMaterialLeadDays('3')
    setDifficulty('普通')
    setPlanningMode('自動比率')
    setNeedsReview(false)
    setPatternName('')
    setPatternHint('')
    setDeadline('')
    setRevisedDeadline('')
    setNotes('')
    setRevenue('')
    setEstimatedTvc('')
    setProcessForm(buildProcessForm(processDefs))
  }

  const applyPattern = (pattern: ProductPattern) => {
    setPatternName(pattern.name)
    setBufferDays(String(pattern.bufferDays ?? 3))
    setPatternHint(`パターン「${pattern.name}」を適用しました`)
    setProcessForm(() => {
      const next: ProcessFormState = {}
      for (const def of processDefs) {
        const hoursVal = pattern.steps[String(def.stepNo)]
        const hasStep =
          hoursVal != null && Number.isFinite(Number(hoursVal))
        next[def.stepNo] = {
          checked: hasStep,
          hours: hasStep ? String(hoursVal) : '',
        }
      }
      return next
    })
  }

  const onCustomerChange = (value: string) => {
    setCustomer(value)
    const match = customerList.find((c) => c.name === value)
    if (match?.defaultPattern) {
      const pattern = productPatterns.find(
        (p) =>
          p.id === match.defaultPattern || p.name === match.defaultPattern,
      )
      if (pattern) {
        applyPattern(pattern)
        setPatternHint(
          `得意先の標準パターン「${pattern.name}」を適用しました`,
        )
      } else {
        setPatternHint(
          `得意先の標準パターン: ${match.defaultPattern}（一覧に未登録）`,
        )
        setPatternName(match.defaultPattern)
      }
    }
  }

  const cloneOrder = (order: GasOrder) => {
    setOrderId('')
    setCustomer(order.customer || '')
    setProduct(order.product || '')
    setDrawingNo(order.drawingNo || '')
    setDrawingPdfUrl(order.drawingPdfUrl || '')
    setPatternName(order.patternName || '')
    setBufferDays(
      order.bufferDays != null && Number.isFinite(order.bufferDays)
        ? String(order.bufferDays)
        : '5',
    )
    setMaterialLeadDays(
      order.materialLeadDays != null && Number.isFinite(order.materialLeadDays)
        ? String(order.materialLeadDays)
        : String(defaultMaterialLeadDays(order.difficulty || '普通')),
    )
    setDifficulty(order.difficulty || '普通')
    setPlanningMode(
      order.planningMode === '工数指定' ? '工数指定' : '自動比率',
    )
    setNeedsReview(Boolean(order.needsReview))
    setRevenue(
      order.revenue != null && Number.isFinite(order.revenue)
        ? String(order.revenue)
        : '',
    )
    setEstimatedTvc(
      order.estimatedTvc != null && Number.isFinite(order.estimatedTvc)
        ? String(order.estimatedTvc)
        : '',
    )
    if (order.patternName) {
      const pattern = productPatterns.find(
        (p) => p.name === order.patternName || p.id === order.patternName,
      )
      if (pattern) applyPattern(pattern)
    }
    setOptionalOpen(true)
    setSaveOk('')
    setSaveError('')
    setPatternHint(`「${order.orderId}」から複製しました（製番は空欄）`)
    requestAnimationFrame(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }

  const doCreate = async (pin: string) => {
    setSaving(true)
    setSaveError('')
    setSaveOk('')
    try {
      const est = toMoney(estimatedTvc)
      const rev = toMoney(revenue)
      const buffer = toMoney(bufferDays)
      const materialLead = toMoney(materialLeadDays)
      const processes = processDefs.map((def) => {
        const row = processForm[def.stepNo]
        const hoursNum = toMoney(row?.hours)
        return {
          stepNo: def.stepNo,
          name: def.name,
          required: (row?.checked ? '必要' : '不要') as '必要' | '不要',
          hours: hoursNum == null ? ('' as const) : hoursNum,
        }
      })
      await createOrder({
        pin,
        orderId: orderId.trim(),
        customer: customer.trim(),
        product: product.trim(),
        orderDate: todayJa(),
        deadline: deadline ? fromDateInputValue(deadline) : '',
        revisedDeadline: revisedDeadline
          ? fromDateInputValue(revisedDeadline)
          : '',
        notes: notes.trim(),
        revenue: rev,
        estimatedTvc: est,
        processes,
        drawingNo: drawingNo.trim() || undefined,
        drawingPdfUrl: drawingPdfUrl.trim() || undefined,
        patternName: patternName.trim() || undefined,
        bufferDays: buffer,
        materialLeadDays: materialLead,
        difficulty: difficulty.trim() || undefined,
        planningMode,
        needsReview,
      })
      setSaveOk(`製番 ${orderId.trim()} を登録しました`)
      resetForm()
      await load()
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : '登録に失敗しました')
    } finally {
      setSaving(false)
    }
  }

  const doBulk = async (pin: string) => {
    const parsed = parseBulkPaste(bulkText)
    if (parsed.length === 0) {
      setBulkError(
        '貼り付けデータがありません。製番,得意先,品名,図番,希望納期 の行を貼ってください。',
      )
      return
    }
    setBulkSaving(true)
    setBulkError('')
    setBulkOk('')
    try {
      const result = await bulkCreateOrders({
        pin,
        orders: parsed.map((row) => ({
          orderId: row.orderId,
          customer: row.customer,
          product: row.product,
          drawingNo: row.drawingNo,
          deadline: row.deadline
            ? fromDateInputValue(row.deadline) || row.deadline
            : undefined,
        })),
      })
      const createdRaw = result.created
      const skippedRaw = result.skipped
      const createdCount = Array.isArray(createdRaw)
        ? createdRaw.length
        : typeof createdRaw === 'number'
          ? createdRaw
          : 0
      const skippedCount = Array.isArray(skippedRaw)
        ? skippedRaw.length
        : typeof skippedRaw === 'number'
          ? skippedRaw
          : 0
      setBulkOk(
        `一括登録完了: 作成 ${createdCount} 件 / スキップ ${skippedCount} 件`,
      )
      setBulkText('')
      await load()
    } catch (err) {
      setBulkError(
        err instanceof Error ? err.message : '一括登録に失敗しました',
      )
    } finally {
      setBulkSaving(false)
    }
  }

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!orderId.trim() || !customer.trim() || !product.trim()) {
      setSaveError('製番・得意先・品名は必須です')
      return
    }
    const pin = getSavedPin()
    if (!pin || !isPinVerified()) {
      setPendingAction('create')
      setNeedPin(true)
      return
    }
    await doCreate(pin)
  }

  const onBulkSubmit = async (e: FormEvent) => {
    e.preventDefault()
    const pin = getSavedPin()
    if (!pin || !isPinVerified()) {
      setPendingAction('bulk')
      setNeedPin(true)
      return
    }
    await doBulk(pin)
  }

  if (needPin) {
    return (
      <PinGate
        onVerified={(pin) => {
          setNeedPin(false)
          const action = pendingAction
          setPendingAction(null)
          if (action === 'bulk') void doBulk(pin)
          else void doCreate(pin)
        }}
      />
    )
  }

  return (
    <PageShell>
      <div className="office-page">
        <header className="page-header">
          <p className="company">{COMPANY_NAME}</p>
          <h1>案件登録・一覧</h1>
          <p className="muted">
            製番を先に発行してQRを出せます。金額・納期調整は後から入力できます。
          </p>
          <div className="toolbar shop-nav">
            <Link
              className="btn btn-primary btn-block shop-nav-btn"
              to="/shop?step=6"
            >
              🏭 工程別 差し立てボード（リーダー用）
            </Link>
          </div>
        </header>

        <section className="office-card">
          <div className="list-head">
            <button
              type="button"
              className="capacity-toggle"
              aria-expanded={capacityOpen}
              onClick={() => {
                setCapacityOpen((prev) => {
                  const next = !prev
                  try {
                    localStorage.setItem(CAPACITY_OPEN_KEY, next ? '1' : '0')
                  } catch {
                    // ignore
                  }
                  return next
                })
              }}
            >
              <h2 className="section-title">
                工程別・ライブ仕掛＆割り込みボード（営業・管理共有用）
              </h2>
              <span className="capacity-toggle__hint" aria-hidden>
                {capacityOpen ? '▲ 隠す' : '▼ 表示'}
              </span>
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => void load()}
              disabled={loading}
            >
              更新
            </button>
          </div>
          {capacityOpen ? (
            <>
              {loading && capacitySummary.length === 0 ? (
                <LoadingState />
              ) : null}
              {!loading && capacitySummary.length === 0 ? (
                <p className="muted">能力データがまだありません。</p>
              ) : null}

              {capacitySummary.length > 0 ? (
                <div className="capacity-summary-bar" role="status">
                  <span>
                    仕掛中 <strong>{capacityTotals.totalActiveJobs}</strong>
                  </span>
                  <span>
                    着手待ち <strong>{capacityTotals.totalReleasedJobs}</strong>
                  </span>
                  {capacityTotals.totalPausedJobs > 0 ? (
                    <span className="capacity-summary-bar__paused">
                      停止・待ち{' '}
                      <strong>{capacityTotals.totalPausedJobs}</strong>
                    </span>
                  ) : (
                    <span>
                      停止・待ち <strong>0</strong>
                    </span>
                  )}
                </div>
              ) : null}

              <div className="capacity-filters" role="tablist">
                <button
                  type="button"
                  className={
                    capacityFilter === 'main'
                      ? 'capacity-filter capacity-filter--on'
                      : 'capacity-filter'
                  }
                  onClick={() => setCapacityFilter('main')}
                >
                  製造メイン工程 (4〜9)
                </button>
                <button
                  type="button"
                  className={
                    capacityFilter === 'all'
                      ? 'capacity-filter capacity-filter--on'
                      : 'capacity-filter'
                  }
                  onClick={() => setCapacityFilter('all')}
                >
                  全10工程
                </button>
                <button
                  type="button"
                  className={
                    capacityFilter === 'interrupt'
                      ? 'capacity-filter capacity-filter--on'
                      : 'capacity-filter'
                  }
                  onClick={() => setCapacityFilter('interrupt')}
                >
                  🚨 割り込み・停止ありのみ
                </button>
              </div>

              <div className="capacity-board">
                {filteredCapacity.map((item) => {
                  const highlight = CAPACITY_HIGHLIGHT_STEPS.has(item.stepNo)
                  const pct = Math.max(0, Math.min(item.loadPercent, 140))
                  const pausedCount = item.pausedJobs.length
                  const releasedCount = item.releasedJobs.length
                  return (
                    <article
                      key={item.stepNo}
                      className={
                        highlight
                          ? 'capacity-card capacity-card--hot'
                          : 'capacity-card'
                      }
                    >
                      <div className="capacity-card__head">
                        <strong>{item.name}</strong>
                        <div className="capacity-badges">
                          <span className="badge badge--progress">
                            仕掛 {item.activeJobsCount}
                          </span>
                          <span className="badge badge--idle">
                            待ち {releasedCount}
                          </span>
                          {pausedCount > 0 ? (
                            <span className="badge badge--danger">
                              停止 {pausedCount}
                            </span>
                          ) : null}
                        </div>
                      </div>
                      <div
                        className="load-bar"
                        aria-label={`負荷 ${item.loadPercent}%`}
                      >
                        <div
                          className={loadBarClass(item.loadPercent)}
                          style={{ width: `${Math.min(pct, 100)}%` }}
                        />
                      </div>
                      <p className="capacity-card__line">
                        残負荷: {item.queuedHours}h / 週能力{' '}
                        {item.weeklyCapacity}h（{item.loadPercent}%）
                      </p>
                      <p className="capacity-card__line">
                        今週の空き: {item.remainingThisWeek}h
                      </p>
                      <p className="capacity-card__line capacity-card__line--emphasis">
                        新規着手目安: {item.earliestStartDate || '—'}〜（約
                        {item.waitBusinessDays}営業日待ち）
                      </p>
                      <JobMiniList
                        title="仕掛中"
                        jobs={item.activeJobs}
                        variant="active"
                      />
                      <JobMiniList
                        title="停止・待ち"
                        jobs={item.pausedJobs}
                        variant="paused"
                      />
                      <JobMiniList
                        title="着手待ち（前工程完了）"
                        jobs={item.releasedJobs}
                        variant="released"
                      />
                    </article>
                  )
                })}
              </div>
              {capacityFilter === 'interrupt' &&
              filteredCapacity.length === 0 ? (
                <p className="muted">割り込み・停止中の工程はありません。</p>
              ) : null}
            </>
          ) : (
            <p className="muted tiny">クリックでライブ仕掛ボードを表示します。</p>
          )}
        </section>

        <section className="office-card" ref={formRef}>
          <h2 className="section-title">新規案件登録</h2>
          <form className="new-order-form" onSubmit={(e) => void onSubmit(e)}>
            <div className="form-grid">
              <label className="field">
                <span>製番</span>
                <input
                  value={orderId}
                  onChange={(e) => setOrderId(e.target.value)}
                  placeholder="例: 26001234"
                  required
                  disabled={saving}
                />
                {suggestedOrderId ? (
                  <button
                    type="button"
                    className="field-helper-btn"
                    disabled={saving}
                    onClick={() => setOrderId(suggestedOrderId)}
                  >
                    採番候補: {suggestedOrderId} を入力
                  </button>
                ) : (
                  <span className="field-help">
                    テクノア製番（2600xxxx / 2700xxxx）を入力
                  </span>
                )}
              </label>
              <label className="field">
                <span>得意先</span>
                <input
                  list={CUSTOMER_LIST_ID}
                  value={customer}
                  onChange={(e) => onCustomerChange(e.target.value)}
                  placeholder="部分一致で候補表示（新規名も可）"
                  required
                  disabled={saving}
                  autoComplete="off"
                />
                <datalist id={CUSTOMER_LIST_ID}>
                  {customerList.map((c) => (
                    <option key={c.name} value={c.name} />
                  ))}
                </datalist>
              </label>
              <label className="field">
                <span>品名</span>
                <input
                  value={product}
                  onChange={(e) => setProduct(e.target.value)}
                  required
                  disabled={saving}
                />
              </label>
              <label className="field">
                <span>図番（図面番号）</span>
                <input
                  value={drawingNo}
                  onChange={(e) => setDrawingNo(e.target.value)}
                  placeholder="任意"
                  disabled={saving}
                />
              </label>
              <label className="field field--full">
                <span>図面PDFリンク（GoogleドライブURL）</span>
                <input
                  type="url"
                  value={drawingPdfUrl}
                  onChange={(e) => setDrawingPdfUrl(e.target.value)}
                  placeholder="https://drive.google.com/..."
                  disabled={saving}
                />
              </label>
              <label className="field">
                <span>希望・当初納期</span>
                <input
                  type="date"
                  value={deadline}
                  onChange={(e) => setDeadline(e.target.value)}
                  disabled={saving}
                />
              </label>
              <label className="field">
                <span>出荷安全バッファ（営業日）</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  value={bufferDays}
                  onChange={(e) => setBufferDays(e.target.value)}
                  disabled={saving}
                />
                <span className="field-help">
                  ※希望納期から前倒しで確保する社内完成バッファ
                  {bufferExample
                    ? `（例：${bufferExample.dlMd}納期 − ${bufferExample.buf}営業日 ＝ ${bufferExample.tgMd}社内完成目標）`
                    : '（例：12/25納期 − 5営業日 ＝ 12/18社内完成目標）'}
                </span>
              </label>
              {planningMode === '自動比率' ? (
                <div className="field">
                  <span>材料・見積手配日数（営業日）</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={1}
                    value={materialLeadDays}
                    onChange={(e) => setMaterialLeadDays(e.target.value)}
                    disabled={saving}
                    aria-label="材料・見積手配日数（営業日）"
                  />
                  <div className="material-lead-presets">
                    {MATERIAL_LEAD_PRESETS.map((preset) => (
                      <button
                        key={preset.days}
                        type="button"
                        className={
                          Number(materialLeadDays) === preset.days
                            ? 'material-lead-preset material-lead-preset--on'
                            : 'material-lead-preset'
                        }
                        disabled={saving}
                        onClick={() =>
                          setMaterialLeadDays(String(preset.days))
                        }
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  <span className="field-help">
                    Step3「材料・材料取り・部品手配」に直接割り当て。難易度で初期値（簡単/普通=3、難しい=5、特急=1）。
                  </span>
                </div>
              ) : null}
            </div>

            <div className="planning-mode-block">
              <h3 className="section-title">工程計画モード</h3>
              <div className="planning-mode-tabs" role="tablist">
                <button
                  type="button"
                  className={
                    planningMode === '自動比率'
                      ? 'planning-mode-tab planning-mode-tab--on'
                      : 'planning-mode-tab'
                  }
                  disabled={saving}
                  onClick={() => setPlanningMode('自動比率')}
                >
                  かんたん自動配分（事務用・推奨）
                </button>
                <button
                  type="button"
                  className={
                    planningMode === '工数指定'
                      ? 'planning-mode-tab planning-mode-tab--on'
                      : 'planning-mode-tab'
                  }
                  disabled={saving}
                  onClick={() => setPlanningMode('工数指定')}
                >
                  工数(h)手動指定
                </button>
              </div>

              {planningMode === '自動比率' ? (
                <div className="difficulty-block">
                  <p className="muted tiny">難易度（バッファ自動設定）</p>
                  <div className="difficulty-pills">
                    {difficultyTiers.map((tier) => (
                      <button
                        key={tier.id || tier.name}
                        type="button"
                        className={
                          difficulty === tier.name
                            ? 'difficulty-pill difficulty-pill--on'
                            : 'difficulty-pill'
                        }
                        disabled={saving}
                        onClick={() => applyDifficulty(tier)}
                      >
                        {tier.name}
                        <span className="muted tiny">
                          {' '}
                          {tier.bufferDays}日
                          {tier.needsReview ? ' · 要確認' : ''}
                        </span>
                      </button>
                    ))}
                  </div>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={needsReview}
                      disabled={saving}
                      onChange={(e) => setNeedsReview(e.target.checked)}
                    />
                    <span>要確認フラグを付ける（難しい／特急は自動ON）</span>
                  </label>
                </div>
              ) : null}
            </div>

            {schedulePreview.lateAtRegistration ? (
              <div className="late-reg-banner" role="alert">
                🚨 開始日超過警告:
                受注日（本日）から材料手配・製造・バッファを積むと希望納期に間に合いません。納期・バッファ・材料手配日数・必要工程を見直してください
                {schedulePreview.firstStart
                  ? `（第1工程開始見込み: ${schedulePreview.firstStart}）`
                  : ''}
                。
              </div>
            ) : null}

            {schedulePreview.steps.length > 0 ? (
              <div className="schedule-preview">
                <p className="schedule-preview__title">逆算スケジュール（プレビュー）</p>
                <ul className="schedule-preview__list">
                  {schedulePreview.steps.map((s) => (
                    <li key={s.stepNo}>
                      <span>
                        {s.stepNo}. {s.name}
                      </span>
                      <span className="muted">
                        {formatMd(s.start)}〜{formatMd(s.end)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="process-check-block">
              <h3 className="section-title">製品パターン一括セット</h3>
              <div className="pattern-chips">
                {productPatterns.length === 0 ? (
                  <p className="muted tiny">
                    パターン一覧はAPIから取得されます（未取得時は手動チェック）。
                  </p>
                ) : (
                  productPatterns.map((pattern) => (
                    <button
                      key={pattern.id || pattern.name}
                      type="button"
                      className={
                        patternName === pattern.name
                          ? 'pattern-chip pattern-chip--on'
                          : 'pattern-chip'
                      }
                      disabled={saving}
                      onClick={() => applyPattern(pattern)}
                    >
                      {pattern.name}
                    </button>
                  ))
                )}
              </div>
              {patternHint ? (
                <p className="muted tiny pattern-hint">{patternHint}</p>
              ) : null}
              {patternName ? (
                <p className="muted tiny">
                  適用中パターン: <strong>{patternName}</strong>
                </p>
              ) : null}

              <h3 className="section-title">必要工程チェック</h3>
              <p className="muted tiny">
                チェックした工程を「必要」として登録。
                {planningMode === '自動比率'
                  ? '自動比率モードでは工数は任意・空欄可です。'
                  : '予定工数(h)を工程ごとに指定できます。'}
              </p>
              <ul className="process-check-list">
                {processDefs.map((def) => {
                  const row = processForm[def.stepNo]
                  const hoursMuted = planningMode === '自動比率'
                  return (
                    <li key={def.stepNo} className="process-check-row">
                      <label className="process-check-main">
                        <input
                          type="checkbox"
                          checked={Boolean(row?.checked)}
                          disabled={saving}
                          onChange={(e) =>
                            setProcessForm((prev) => ({
                              ...prev,
                              [def.stepNo]: {
                                checked: e.target.checked,
                                hours: prev[def.stepNo]?.hours ?? '',
                              },
                            }))
                          }
                        />
                        <span>{def.name}</span>
                      </label>
                      <input
                        className={
                          hoursMuted
                            ? 'hours-input hours-input--muted'
                            : 'hours-input'
                        }
                        type="number"
                        inputMode="numeric"
                        min={0}
                        step={1}
                        placeholder={hoursMuted ? '任意' : 'h'}
                        disabled={saving || !row?.checked}
                        value={row?.hours ?? ''}
                        onChange={(e) =>
                          setProcessForm((prev) => ({
                            ...prev,
                            [def.stepNo]: {
                              checked: prev[def.stepNo]?.checked ?? true,
                              hours: e.target.value,
                            },
                          }))
                        }
                        aria-label={
                          hoursMuted
                            ? `${def.shortName} 工数（任意・空欄可）`
                            : `${def.shortName} 予定工数`
                        }
                        title={hoursMuted ? '任意・空欄可' : undefined}
                      />
                    </li>
                  )
                })}
              </ul>
            </div>

            <details
              className="optional-block"
              open={optionalOpen}
              onToggle={(e) =>
                setOptionalOpen((e.target as HTMLDetailsElement).open)
              }
            >
              <summary>金額・調整後納期・備考（任意・後から入力可）</summary>
              <div className="form-grid optional-block__body">
                <label className="field">
                  <span>受注金額（円）</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={1}
                    value={revenue}
                    onChange={(e) => setRevenue(e.target.value)}
                    placeholder="例: 1200000"
                    disabled={saving}
                  />
                </label>
                <label className="field">
                  <span>見積変動費（円）</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={1}
                    value={estimatedTvc}
                    onChange={(e) => setEstimatedTvc(e.target.value)}
                    placeholder="任意"
                    disabled={saving}
                  />
                  <span className="field-help">{TVC_HELPER_TEXT}</span>
                </label>
                <label className="field">
                  <span>調整後納期（任意）</span>
                  <input
                    type="date"
                    value={revisedDeadline}
                    onChange={(e) => setRevisedDeadline(e.target.value)}
                    disabled={saving}
                  />
                </label>
                <label className="field field--full">
                  <span>備考・特記事項（任意）</span>
                  <textarea
                    rows={3}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="材料手配・客先都合など"
                    disabled={saving}
                  />
                </label>
              </div>
              {preview ? (
                <p className="t-preview" role="status">
                  見込スループット(T): {formatYen(preview.throughput)}（T率{' '}
                  {formatPercent(preview.rate)}）
                </p>
              ) : null}
            </details>

            {saveError ? <p className="form-error">{saveError}</p> : null}
            {saveOk ? <p className="form-ok">{saveOk}</p> : null}

            <button
              type="submit"
              className="btn btn-primary btn-block btn-lg"
              disabled={saving}
            >
              {saving ? '登録中…' : '案件を登録'}
            </button>
          </form>
        </section>

        <section className="office-card">
          <details
            className="optional-block"
            open={bulkOpen}
            onToggle={(e) =>
              setBulkOpen((e.target as HTMLDetailsElement).open)
            }
          >
            <summary>テクノア等からの一括登録</summary>
            <form
              className="bulk-form"
              onSubmit={(e) => void onBulkSubmit(e)}
            >
              <p className="muted tiny">
                TSV/CSV（製番, 得意先, 品名, 図番, 希望納期）を貼り付けてください。
              </p>
              <textarea
                rows={6}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={'ZT-14001\tサムソン\t煙突300φ\tDW-01\t2026-04-01'}
                disabled={bulkSaving}
              />
              {bulkError ? <p className="form-error">{bulkError}</p> : null}
              {bulkOk ? <p className="form-ok">{bulkOk}</p> : null}
              <button
                type="submit"
                className="btn btn-secondary btn-block"
                disabled={bulkSaving}
              >
                {bulkSaving ? '一括登録中…' : '一括登録を実行'}
              </button>
            </form>
          </details>
        </section>

        <section className="office-card">
          <div className="list-head">
            <h2 className="section-title">登録済み案件一覧</h2>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => void load()}
              disabled={loading}
            >
              更新
            </button>
          </div>

          <div className="order-filters" role="tablist">
            {(
              [
                ['all', 'すべて'],
                ['needsReview', '⚠ 要確認'],
                ['late', '🚨 開始日超過・遅延あり'],
                ['inProgress', '進行中'],
                ['accepted', '検収完了'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={
                  orderFilter === key
                    ? 'order-filter order-filter--on'
                    : 'order-filter'
                }
                onClick={() => setOrderFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>

          {loading ? <LoadingState /> : null}
          {error ? (
            <ErrorState message={error} onRetry={() => void load()} />
          ) : null}

          {!loading && !error ? (
            <div className="order-table-wrap">
              <table className="order-table">
                <thead>
                  <tr>
                    <th>製番</th>
                    <th>通し番号 / 図番</th>
                    <th>得意先 / 品名</th>
                    <th>納期</th>
                    <th>受注金額</th>
                    <th>変動費</th>
                    <th>スループット(T)</th>
                    <th>1日あたりT</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredOrders.map((order) => {
                    const tvc =
                      order.effectiveTvc ??
                      order.actualTvc ??
                      order.estimatedTvc
                    const source = order.tvcSource === '実績' ? '実績' : '見積'
                    const showPerDay =
                      isCompletedStatus(order.status) ||
                      Boolean(order.acceptedDate) ||
                      order.throughputPerDay != null
                    const revised = (order.revisedDeadline ?? '').trim()
                    const q = encodeURIComponent(order.orderId)
                    const drawing = (order.drawingNo ?? '').trim()
                    const seq = (order.internalSeqNo ?? '').trim()
                    const pdf = (order.drawingPdfUrl ?? '').trim()
                    const steps: ScheduleStep[] = order.scheduleSteps ?? []
                    const ganttOpen = expandedGanttId === order.orderId
                    return (
                      <Fragment key={order.orderId}>
                        <tr>
                          <td>
                            <strong>{order.orderId}</strong>
                            <div className="muted tiny">{order.status}</div>
                            <div className="order-badges">
                              {order.difficulty ? (
                                <span className="badge badge--idle">
                                  難易度 {order.difficulty}
                                </span>
                              ) : null}
                              {order.needsReview ? (
                                <span className="badge badge--hold">
                                  ⚠ 要確認
                                </span>
                              ) : null}
                              {order.isLateAtStart || orderHasDelay(order) ? (
                                <span className="badge badge--danger">
                                  🚨 開始遅れ
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td>
                            {seq ? (
                              <div className="muted tiny">{seq}</div>
                            ) : (
                              <div className="muted tiny">—</div>
                            )}
                            {drawing ? <div>{drawing}</div> : null}
                            {pdf ? (
                              <a
                                className="drawing-inline"
                                href={pdf}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                📄 図面
                              </a>
                            ) : null}
                          </td>
                          <td>
                            <div>{order.customer}</div>
                            <div className="muted tiny">{order.product}</div>
                            {order.patternName ? (
                              <div className="muted tiny">
                                パターン: {order.patternName}
                              </div>
                            ) : null}
                            {order.notes ? (
                              <div className="muted tiny">{order.notes}</div>
                            ) : null}
                          </td>
                          <td>
                            {revised ? (
                              <>
                                <div className="deadline-original">
                                  {formatDeadline(order.deadline)}
                                </div>
                                <span className="badge badge--hold">
                                  → 変更後: {formatDeadline(revised)}
                                </span>
                              </>
                            ) : (
                              formatDeadline(order.deadline)
                            )}
                          </td>
                          <td>{formatYen(order.revenue)}</td>
                          <td>
                            <div>{formatYen(tvc)}</div>
                            <span
                              className={
                                source === '実績'
                                  ? 'badge badge--done'
                                  : 'badge badge--idle'
                              }
                            >
                              {source}
                            </span>
                          </td>
                          <td>
                            <div>{formatYen(order.throughput)}</div>
                            <div className="muted tiny">
                              T率 {formatPercent(order.throughputRate)}
                            </div>
                          </td>
                          <td>
                            {showPerDay && order.throughputPerDay != null
                              ? `${formatYen(order.throughputPerDay)}/日`
                              : '—'}
                          </td>
                          <td>
                            <div className="order-actions">
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() =>
                                  setExpandedGanttId(
                                    ganttOpen ? null : order.orderId,
                                  )
                                }
                              >
                                📊 予実比較
                              </button>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => setScheduleTarget(order)}
                              >
                                🗓 工程調整
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => cloneOrder(order)}
                              >
                                複製
                              </button>
                              <Link
                                className="btn btn-secondary btn-sm"
                                to={`/print?order=${q}`}
                              >
                                印刷QR
                              </Link>
                              <Link
                                className="btn btn-secondary btn-sm"
                                to={`/internal?order=${q}`}
                              >
                                現場
                              </Link>
                              <Link
                                className="btn btn-ghost btn-sm"
                                to={`/customer?order=${q}`}
                              >
                                検収
                              </Link>
                              <Link
                                className="btn btn-secondary btn-sm"
                                to={`/tvc?order=${q}`}
                              >
                                変動費・T管理
                              </Link>
                            </div>
                          </td>
                        </tr>
                        {ganttOpen ? (
                          <tr className="gantt-expand-row">
                            <td colSpan={9}>
                              <PlanVsActualGantt
                                steps={steps}
                                deadline={
                                  order.revisedDeadline || order.deadline
                                }
                                serverDate={serverDate}
                              />
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
              {orders.length === 0 ? (
                <p className="muted">登録済み案件はまだありません。</p>
              ) : null}
              {orders.length > 0 && filteredOrders.length === 0 ? (
                <p className="muted">この条件に合う案件はありません。</p>
              ) : null}
            </div>
          ) : null}
        </section>
      </div>

      {scheduleTarget ? (
        <ScheduleReviewModal
          open={Boolean(scheduleTarget)}
          orderId={scheduleTarget.orderId}
          steps={scheduleTarget.scheduleSteps ?? []}
          staffList={staffList}
          clearingNeedsReview={Boolean(scheduleTarget.needsReview)}
          initialNotes={scheduleTarget.notes || ''}
          onClose={() => setScheduleTarget(null)}
          onSaved={() => {
            setScheduleTarget(null)
            void load()
          }}
        />
      ) : null}
    </PageShell>
  )
}

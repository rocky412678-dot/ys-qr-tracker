import { toMoney } from '../lib/money'
import { DEFAULT_DIFFICULTY_TIERS, DEFAULT_HOLD_REASONS } from './types'
import type {
  AddTvcPayload,
  ApiPostPayload,
  BulkCreateOrdersPayload,
  CapacityJob,
  CapacitySummaryItem,
  CreateOrderPayload,
  CustomerAcceptancePayload,
  CustomerListItem,
  DifficultyTier,
  UpdateOrderMetaPayload,
  UpdateOrderSchedulePayload,
  CustomerOrderResponse,
  GasErrorResponse,
  GasOrder,
  GasPostResult,
  GasProcess,
  InternalOrderResponse,
  OrderListResponse,
  ProcessHandoff,
  ProductPattern,
  ProcessUpdatePayload,
  ScheduleStep,
  ShopBoardResponse,
  ShopCapacitySummaryItem,
  ShopDispatchJob,
  StandardProcess,
  TvcLog,
  VerifyPinPayload,
} from './types'

function getApiUrl(): string {
  const url = import.meta.env.VITE_GAS_API_URL
  if (!url || url.includes('YOUR_DEPLOY_ID')) {
    throw new Error(
      'VITE_GAS_API_URL が未設定です。.env に Apps Script の Web App URL を設定してください。',
    )
  }
  return url.replace(/\/$/, '')
}

function asString(value: unknown, fallback = ''): string {
  if (value == null) return fallback
  return String(value).trim()
}

function asNumber(value: unknown, fallback = 0): number {
  if (value === '' || value == null) return fallback
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

export class GasApiError extends Error {
  readonly ok = false as const

  constructor(message: string) {
    super(message)
    this.name = 'GasApiError'
  }
}

function assertOk<T extends { ok?: boolean; error?: unknown }>(
  data: T,
  fallback: string,
): asserts data is T & { ok: true } {
  if (!data || data.ok === false) {
    throw new GasApiError(
      asString((data as GasErrorResponse)?.error, fallback),
    )
  }
}

export function parseScheduleStep(raw: unknown): ScheduleStep {
  const row =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  return {
    stepNo: asNumber(row.stepNo),
    name: asString(row.name),
    baselineStart: asString(row.baselineStart),
    baselineEnd: asString(row.baselineEnd),
    currentStart: asString(row.currentStart),
    currentEnd: asString(row.currentEnd),
    actualStart: asString(row.actualStart),
    actualEnd: asString(row.actualEnd),
    owner: asString(row.owner),
    status: asString(row.status, '未着手'),
    allocDays: toMoney(row.allocDays),
    hours: toMoney(row.hours),
    varianceDays: toMoney(row.varianceDays),
    isOverdue: Boolean(row.isOverdue),
    notes: asString(row.notes) || undefined,
  }
}

function parseDifficultyTier(raw: unknown): DifficultyTier {
  const row =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const name = asString(row.name || row.id)
  return {
    id: asString(row.id, name),
    name: name || asString(row.id),
    bufferDays: asNumber(row.bufferDays, 3),
    needsReview: Boolean(row.needsReview),
  }
}

export function parseOrder(raw: unknown): GasOrder {
  const row =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const scheduleSteps = Array.isArray(row.scheduleSteps)
    ? row.scheduleSteps.map(parseScheduleStep)
    : undefined
  return {
    orderId: asString(row.orderId),
    customer: asString(row.customer),
    product: asString(row.product),
    orderDate: asString(row.orderDate),
    deadline: asString(row.deadline),
    revisedDeadline: asString(row.revisedDeadline),
    notes: asString(row.notes),
    drawingNo: asString(row.drawingNo),
    internalSeqNo: asString(row.internalSeqNo ?? row.internalNo),
    drawingPdfUrl: asString(row.drawingPdfUrl),
    patternName: asString(row.patternName),
    bufferDays: toMoney(row.bufferDays),
    materialLeadDays: toMoney(row.materialLeadDays),
    difficulty: asString(row.difficulty) || undefined,
    planningMode: asString(row.planningMode) || undefined,
    needsReview: Boolean(row.needsReview),
    isLateAtStart: Boolean(row.isLateAtStart),
    hasDelay: Boolean(row.hasDelay ?? row.isOverdue),
    scheduleSteps,
    status: asString(row.status),
    acceptedDate: asString(row.acceptedDate),
    cycleTimeDays: toMoney(row.cycleTimeDays),
    revenue: toMoney(row.revenue),
    estimatedTvc: toMoney(row.estimatedTvc),
    actualTvc: toMoney(row.actualTvc),
    effectiveTvc: toMoney(row.effectiveTvc) ?? 0,
    tvcSource: asString(row.tvcSource, '見積'),
    throughput: toMoney(row.throughput),
    throughputRate: toMoney(row.throughputRate),
    throughputPerDay: toMoney(row.throughputPerDay),
  }
}

function parseProcess(raw: unknown): GasProcess {
  const row =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  return {
    stepNo: asNumber(row.stepNo),
    name: asString(row.name),
    required: asString(row.required),
    hours: asNumber(row.hours),
    status: asString(row.status, '未着手'),
    owner: asString(row.owner),
    startedAt: asString(row.startedAt),
    completedAt: asString(row.completedAt),
    memo: asString(row.memo),
  }
}

function parseTvcLog(raw: unknown): TvcLog {
  const row =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  return {
    timestamp: asString(row.timestamp),
    orderId: asString(row.orderId),
    category: asString(row.category),
    amount: asNumber(row.amount),
    memo: asString(row.memo),
    submitter: asString(row.submitter),
  }
}

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { method: 'GET' })
  if (!res.ok) {
    throw new GasApiError(`取得に失敗しました（HTTP ${res.status}）`)
  }
  return res.json()
}

/** 社内向け: order + processes + staffList + tvc */
export async function fetchInternalOrder(
  orderId: string,
): Promise<InternalOrderResponse> {
  const apiUrl = getApiUrl()
  const url = `${apiUrl}?order=${encodeURIComponent(orderId)}&mode=internal`
  const data = (await getJson(url)) as InternalOrderResponse | GasErrorResponse
  assertOk(data, '注文の取得に失敗しました')

  const processes = Array.isArray(data.processes)
    ? data.processes.map(parseProcess)
    : []
  const staffList = Array.isArray(data.staffList)
    ? data.staffList.map((s) => asString(s)).filter(Boolean)
    : []
  const tvcLogs = Array.isArray(data.tvcLogs)
    ? data.tvcLogs.map(parseTvcLog)
    : []
  const tvcCategories = Array.isArray(data.tvcCategories)
    ? data.tvcCategories.map((c) => asString(c)).filter(Boolean)
    : []
  const holdReasons = Array.isArray(data.holdReasons)
    ? data.holdReasons.map((r) => asString(r)).filter(Boolean)
    : [...DEFAULT_HOLD_REASONS]

  const scheduleSteps = Array.isArray(data.scheduleSteps)
    ? data.scheduleSteps.map(parseScheduleStep)
    : parseOrder(data.order).scheduleSteps
  return {
    ok: true,
    order: parseOrder(data.order),
    processes,
    staffList,
    tvcLogs,
    tvcCategories,
    holdReasons: holdReasons.length > 0 ? holdReasons : [...DEFAULT_HOLD_REASONS],
    scheduleSteps,
    serverDate: asString((data as { serverDate?: unknown }).serverDate),
  }
}

/** お客様向け: order のみ（工程なし） */
export async function fetchCustomerOrder(
  orderId: string,
): Promise<CustomerOrderResponse> {
  const apiUrl = getApiUrl()
  const url = `${apiUrl}?order=${encodeURIComponent(orderId)}&mode=customer`
  const data = (await getJson(url)) as CustomerOrderResponse | GasErrorResponse
  assertOk(data, '注文の取得に失敗しました')
  return {
    ok: true,
    order: parseOrder(data.order),
  }
}

function parseCapacityJob(raw: unknown): CapacityJob {
  const row =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  return {
    orderId: asString(row.orderId),
    customer: asString(row.customer),
    product: asString(row.product),
    deadline: asString(row.deadline),
    isRevised: Boolean(row.isRevised),
    owner: asString(row.owner),
    hours: asNumber(row.hours),
    startedAt: asString(row.startedAt),
    memo: asString(row.memo),
    updatedAt: asString(row.updatedAt),
    isInterrupt: Boolean(row.isInterrupt),
  }
}

function parseShopDispatchJob(raw: unknown): ShopDispatchJob {
  const base = parseCapacityJob(raw)
  const row =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const daysRaw = row.daysToStepDue
  const daysToStepDue =
    daysRaw === '' || daysRaw == null
      ? null
      : Number.isFinite(Number(daysRaw))
        ? Number(daysRaw)
        : null
  return {
    ...base,
    priorityRank: asNumber(row.priorityRank, 0) || undefined,
    lane: asString(row.lane) || undefined,
    stepNo: asNumber(row.stepNo) || undefined,
    status: asString(row.status) || undefined,
    drawingNo: asString(row.drawingNo) || undefined,
    internalSeqNo: asString(row.internalSeqNo ?? row.internalNo) || undefined,
    drawingPdfUrl: asString(row.drawingPdfUrl) || undefined,
    scheduledStart: asString(row.scheduledStart) || undefined,
    scheduledEnd: asString(row.scheduledEnd) || undefined,
    baselineStart: asString(row.baselineStart) || undefined,
    baselineEnd: asString(row.baselineEnd) || undefined,
    difficulty: asString(row.difficulty) || undefined,
    needsReview: Boolean(row.needsReview),
    isLateAtStart: Boolean(row.isLateAtStart),
    reqDays: asNumber(row.reqDays) || undefined,
    isOverdue: Boolean(row.isOverdue),
    daysToStepDue,
    upstreamCurrentStep: asString(row.upstreamCurrentStep) || undefined,
    upstreamCurrentStatus: asString(row.upstreamCurrentStatus) || undefined,
  }
}

function parseCapacityItem(raw: unknown): CapacitySummaryItem {
  const row =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const activeJobs = Array.isArray(row.activeJobs)
    ? row.activeJobs.map(parseCapacityJob)
    : []
  const pausedJobs = Array.isArray(row.pausedJobs)
    ? row.pausedJobs.map(parseCapacityJob)
    : []
  const releasedJobs = Array.isArray(row.releasedJobs)
    ? row.releasedJobs.map(parseCapacityJob)
    : []
  return {
    stepNo: asNumber(row.stepNo),
    name: asString(row.name),
    weeklyCapacity: asNumber(row.weeklyCapacity),
    dailyCapacity: asNumber(row.dailyCapacity),
    queuedHours: asNumber(row.queuedHours),
    activeJobsCount: asNumber(row.activeJobsCount, activeJobs.length),
    upstreamJobsCount: asNumber(row.upstreamJobsCount),
    activeJobs,
    pausedJobs,
    releasedJobs,
    interruptCount: asNumber(row.interruptCount),
    remainingThisWeek: asNumber(row.remainingThisWeek),
    loadPercent: asNumber(row.loadPercent),
    waitBusinessDays: asNumber(row.waitBusinessDays),
    earliestStartDate: asString(row.earliestStartDate),
  }
}

function parseShopCapacityItem(raw: unknown): ShopCapacitySummaryItem {
  const base = parseCapacityItem(raw)
  const row =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const activeJobs = Array.isArray(row.activeJobs)
    ? row.activeJobs.map(parseShopDispatchJob)
    : []
  const pausedJobs = Array.isArray(row.pausedJobs)
    ? row.pausedJobs.map(parseShopDispatchJob)
    : []
  const releasedJobs = Array.isArray(row.releasedJobs)
    ? row.releasedJobs.map(parseShopDispatchJob)
    : []
  const dispatchQueue = Array.isArray(row.dispatchQueue)
    ? row.dispatchQueue.map(parseShopDispatchJob)
    : []
  const upstreamJobs = Array.isArray(row.upstreamJobs)
    ? row.upstreamJobs.map(parseShopDispatchJob)
    : []
  return {
    ...base,
    readyHours: asNumber(row.readyHours),
    overdueCount: asNumber(row.overdueCount),
    hasWorkshopCalendar: Boolean(row.hasWorkshopCalendar),
    activeJobs,
    pausedJobs,
    releasedJobs,
    dispatchQueue,
    upstreamJobs,
    upstreamJobsCount: asNumber(
      row.upstreamJobsCount,
      upstreamJobs.length,
    ),
  }
}

function parseHandoff(raw: unknown): ProcessHandoff | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const row = raw as Record<string, unknown>
  const nextStepName = asString(row.nextStepName)
  if (!nextStepName) return undefined
  return {
    nextStepName,
    owner: asString(row.owner),
    emailed: Boolean(row.emailed),
  }
}

/** 工程別差し立てボード（リーダー用） */
export async function fetchShopBoard(): Promise<ShopBoardResponse> {
  const apiUrl = getApiUrl()
  const url = `${apiUrl}?mode=shop`
  const data = (await getJson(url)) as ShopBoardResponse | GasErrorResponse
  assertOk(data, '差し立てボードの取得に失敗しました')
  const capacitySummary = Array.isArray(data.capacitySummary)
    ? data.capacitySummary.map(parseShopCapacityItem)
    : []
  const holdReasons = Array.isArray(data.holdReasons)
    ? data.holdReasons.map((r) => asString(r)).filter(Boolean)
    : [...DEFAULT_HOLD_REASONS]
  const staffList = Array.isArray(data.staffList)
    ? data.staffList.map((s) => asString(s)).filter(Boolean)
    : []
  const needsReviewCount = asNumber(
    (data as { needsReviewCount?: unknown }).needsReviewCount,
    capacitySummary.reduce(
      (sum, st) =>
        sum +
        st.dispatchQueue.filter((j) => j.needsReview).length +
        st.upstreamJobs.filter((j) => j.needsReview).length,
      0,
    ),
  )
  return {
    ok: true,
    capacitySummary,
    staffList,
    holdReasons:
      holdReasons.length > 0 ? holdReasons : [...DEFAULT_HOLD_REASONS],
    serverDate: asString(data.serverDate),
    needsReviewCount,
  }
}

/** 案件一覧 */
export async function fetchOrderList(): Promise<OrderListResponse> {
  const apiUrl = getApiUrl()
  const url = `${apiUrl}?mode=list`
  const data = (await getJson(url)) as OrderListResponse | GasErrorResponse
  assertOk(data, '案件一覧の取得に失敗しました')
  const orders = Array.isArray(data.orders) ? data.orders.map(parseOrder) : []
  const capacitySummary = Array.isArray(data.capacitySummary)
    ? data.capacitySummary.map(parseCapacityItem)
    : []
  const holdReasons = Array.isArray(data.holdReasons)
    ? data.holdReasons.map((r) => asString(r)).filter(Boolean)
    : [...DEFAULT_HOLD_REASONS]
  const staffList = Array.isArray(data.staffList)
    ? data.staffList.map((s) => asString(s)).filter(Boolean)
    : []
  const tvcCategories = Array.isArray(data.tvcCategories)
    ? data.tvcCategories.map((c) => asString(c)).filter(Boolean)
    : []
  const standardProcesses: StandardProcess[] = Array.isArray(
    data.standardProcesses,
  )
    ? data.standardProcesses.map((raw) => {
        const row =
          raw && typeof raw === 'object'
            ? (raw as unknown as Record<string, unknown>)
            : {}
        return {
          stepNo: asNumber(row.stepNo),
          name: asString(row.name),
          defaultOwner: asString(row.defaultOwner) || undefined,
        }
      })
    : []
  const customerList: CustomerListItem[] = Array.isArray(data.customerList)
    ? data.customerList.map((raw) => {
        const row =
          raw && typeof raw === 'object'
            ? (raw as unknown as Record<string, unknown>)
            : {}
        return {
          name: asString(row.name),
          defaultPattern: asString(row.defaultPattern) || undefined,
          hasDedicatedCalendar: Boolean(row.hasDedicatedCalendar),
        }
      })
    : []
  const productPatterns: ProductPattern[] = Array.isArray(data.productPatterns)
    ? data.productPatterns.map((raw) => {
        const row =
          raw && typeof raw === 'object'
            ? (raw as unknown as Record<string, unknown>)
            : {}
        const stepsRaw =
          row.steps && typeof row.steps === 'object'
            ? (row.steps as Record<string, unknown>)
            : {}
        const steps: Record<string, number> = {}
        for (const [k, v] of Object.entries(stepsRaw)) {
          steps[String(k)] = asNumber(v)
        }
        return {
          id: asString(row.id),
          name: asString(row.name),
          bufferDays: asNumber(row.bufferDays, 3),
          steps,
        }
      })
    : []
  const difficultyTiers: DifficultyTier[] = Array.isArray(data.difficultyTiers)
    ? data.difficultyTiers.map(parseDifficultyTier).filter((t) => t.name)
    : [...DEFAULT_DIFFICULTY_TIERS]
  const suggestedOrderId = asString(
    (data as { suggestedOrderId?: unknown }).suggestedOrderId,
  )
  const serverDate = asString((data as { serverDate?: unknown }).serverDate)
  const needsReviewCount = asNumber(
    (data as { needsReviewCount?: unknown }).needsReviewCount,
    orders.filter((o) => o.needsReview).length,
  )
  return {
    ok: true,
    orders,
    capacitySummary,
    holdReasons:
      holdReasons.length > 0 ? holdReasons : [...DEFAULT_HOLD_REASONS],
    staffList,
    tvcCategories,
    standardProcesses,
    customerList,
    productPatterns,
    difficultyTiers:
      difficultyTiers.length > 0 ? difficultyTiers : [...DEFAULT_DIFFICULTY_TIERS],
    suggestedOrderId: suggestedOrderId || undefined,
    serverDate: serverDate || undefined,
    needsReviewCount,
  }
}

/**
 * Apps Script 向け: text/plain + JSON 文字列で CORS プリフライトを避ける
 */
export async function postToGas(
  payload: ApiPostPayload,
): Promise<GasPostResult> {
  const apiUrl = getApiUrl()
  const res = await fetch(apiUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
    },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    throw new GasApiError(`送信に失敗しました（HTTP ${res.status}）`)
  }
  const text = await res.text()
  if (!text) {
    return { ok: true }
  }
  let data: unknown
  try {
    data = JSON.parse(text) as unknown
  } catch {
    throw new GasApiError('サーバー応答の解析に失敗しました')
  }
  const result =
    data && typeof data === 'object'
      ? (data as GasPostResult)
      : ({ ok: false, error: '不正な応答です' } as GasPostResult)
  assertOk(result, '送信に失敗しました')
  const handoff = parseHandoff(result.handoff)
  return handoff ? { ...result, handoff } : result
}

export async function verifyPinRemote(pin: string): Promise<void> {
  const payload: VerifyPinPayload = { type: 'verify_pin', pin }
  await postToGas(payload)
}

export async function updateProcess(
  payload: Omit<ProcessUpdatePayload, 'type'>,
): Promise<GasPostResult> {
  return postToGas({ type: 'process_update', ...payload })
}

export async function submitAcceptance(
  payload: Omit<CustomerAcceptancePayload, 'type'>,
): Promise<GasPostResult> {
  return postToGas({ type: 'customer_acceptance', ...payload })
}

export async function createOrder(
  payload: Omit<CreateOrderPayload, 'type'>,
): Promise<GasPostResult> {
  return postToGas({ type: 'create_order', ...payload })
}

export async function bulkCreateOrders(
  payload: Omit<BulkCreateOrdersPayload, 'type'>,
): Promise<GasPostResult> {
  return postToGas({ type: 'bulk_create_orders', ...payload })
}

export async function updateOrderMeta(
  payload: Omit<UpdateOrderMetaPayload, 'type'>,
): Promise<GasPostResult> {
  return postToGas({ type: 'update_order_meta', ...payload })
}

export async function updateOrderSchedule(
  payload: Omit<UpdateOrderSchedulePayload, 'type'>,
): Promise<GasPostResult> {
  return postToGas({ type: 'update_order_schedule', ...payload })
}

export async function addTvc(
  payload: Omit<AddTvcPayload, 'type'>,
): Promise<GasPostResult> {
  return postToGas({ type: 'add_tvc', ...payload })
}

/** HTML date input 用に YYYY-MM-DD へ正規化 */
export function toDateInputValue(value: string | undefined | null): string {
  const raw = (value ?? '').trim()
  if (!raw) return ''
  const slash = raw.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/)
  if (slash) {
    return `${slash[1]}-${slash[2].padStart(2, '0')}-${slash[3].padStart(2, '0')}`
  }
  const dt = new Date(raw)
  if (!Number.isNaN(dt.getTime())) {
    const y = dt.getFullYear()
    const m = String(dt.getMonth() + 1).padStart(2, '0')
    const d = String(dt.getDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
  }
  return ''
}

export function fromDateInputValue(value: string): string {
  return value.trim().replace(/-/g, '/')
}

/** 確約納期を YYYY/MM/DD（ja-JP）で表示 */
export function formatDeadline(value: string): string {
  const raw = value.trim()
  if (!raw) return '—'

  const slash = raw.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/)
  if (slash) {
    const y = slash[1]
    const m = slash[2].padStart(2, '0')
    const d = slash[3].padStart(2, '0')
    return `${y}/${m}/${d}`
  }

  const dt = new Date(raw)
  if (!Number.isNaN(dt.getTime())) {
    return new Intl.DateTimeFormat('ja-JP', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: 'Asia/Tokyo',
    })
      .format(dt)
      .replace(/-/g, '/')
  }

  return raw
}

export function todayJa(): string {
  return new Intl.DateTimeFormat('ja-JP', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: 'Asia/Tokyo',
  })
    .format(new Date())
    .replace(/-/g, '/')
}

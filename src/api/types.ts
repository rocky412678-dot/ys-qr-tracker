import type { ProcessStatus } from '../constants/processes'

export type PlanningMode = '自動比率' | '工数指定'

/** 予実ガント用工程ステップ（list / internal / shop） */
export interface ScheduleStep {
  stepNo: number
  name: string
  baselineStart: string
  baselineEnd: string
  currentStart: string
  currentEnd: string
  actualStart: string
  actualEnd: string
  owner: string
  status: string
  allocDays?: number | null
  hours?: number | null
  varianceDays?: number | null
  isOverdue?: boolean
  notes?: string
}

export interface DifficultyTier {
  id: string
  name: string
  bufferDays: number
  /** 難しい／特急などは登録時に要確認を自動ON */
  needsReview: boolean
}

export const DEFAULT_DIFFICULTY_TIERS: DifficultyTier[] = [
  { id: 'easy', name: '簡単', bufferDays: 3, needsReview: false },
  { id: 'normal', name: '普通', bufferDays: 5, needsReview: false },
  { id: 'hard', name: '難しい', bufferDays: 5, needsReview: true },
  { id: 'rush', name: '特急', bufferDays: 0, needsReview: true },
]

export interface GasOrder {
  orderId: string
  customer: string
  product: string
  orderDate?: string
  deadline: string
  revisedDeadline?: string
  notes?: string
  drawingNo?: string
  internalSeqNo?: string
  drawingPdfUrl?: string
  patternName?: string
  bufferDays?: number | null
  /** 材料・見積手配日数（営業日） */
  materialLeadDays?: number | null
  difficulty?: string
  planningMode?: PlanningMode | string
  needsReview?: boolean
  isLateAtStart?: boolean
  hasDelay?: boolean
  scheduleSteps?: ScheduleStep[]
  status: string
  acceptedDate: string
  cycleTimeDays?: number | null
  revenue?: number | null
  estimatedTvc?: number | null
  actualTvc?: number | null
  effectiveTvc?: number | null
  tvcSource?: string
  throughput?: number | null
  throughputRate?: number | null
  throughputPerDay?: number | null
}

export interface GasProcess {
  stepNo: number
  name: string
  required: string
  hours: number
  status: ProcessStatus | string
  owner: string
  startedAt: string
  completedAt: string
  memo: string
}

export interface TvcLog {
  timestamp: string
  orderId: string
  category: string
  amount: number
  memo: string
  submitter: string
}

export interface StandardProcess {
  stepNo: number
  name: string
  defaultOwner?: string
}

export interface CustomerListItem {
  name: string
  defaultPattern?: string
  hasDedicatedCalendar?: boolean
}

export interface ProductPattern {
  id: string
  name: string
  bufferDays: number
  /** stepNo(string|number) -> hours */
  steps: Record<string, number>
}

export interface InternalOrderResponse {
  ok: true
  order: GasOrder
  processes: GasProcess[]
  staffList: string[]
  tvcLogs: TvcLog[]
  tvcCategories: string[]
  holdReasons: string[]
  scheduleSteps?: ScheduleStep[]
  serverDate?: string
}

export interface CustomerOrderResponse {
  ok: true
  order: GasOrder
}

export interface CapacityJob {
  orderId: string
  customer: string
  product: string
  deadline: string
  isRevised: boolean
  owner: string
  hours: number
  startedAt: string
  memo: string
  updatedAt: string
  isInterrupt: boolean
}

export type ShopJobLane = 'active' | 'paused' | 'released' | string

/** mode=shop の差し立て／上流ジョブ */
export interface ShopDispatchJob extends CapacityJob {
  priorityRank?: number
  lane?: ShopJobLane
  stepNo?: number
  status?: string
  drawingNo?: string
  internalSeqNo?: string
  drawingPdfUrl?: string
  scheduledStart?: string
  scheduledEnd?: string
  /** 当初計画の終了日（シフト時比較用） */
  baselineEnd?: string
  baselineStart?: string
  difficulty?: string
  needsReview?: boolean
  isLateAtStart?: boolean
  reqDays?: number
  isOverdue?: boolean
  daysToStepDue?: number | null
  upstreamCurrentStep?: string
  upstreamCurrentStatus?: string
}

export interface CapacitySummaryItem {
  stepNo: number
  name: string
  weeklyCapacity: number
  dailyCapacity: number
  queuedHours: number
  activeJobsCount: number
  upstreamJobsCount: number
  activeJobs: CapacityJob[]
  pausedJobs: CapacityJob[]
  releasedJobs: CapacityJob[]
  interruptCount: number
  remainingThisWeek: number
  loadPercent: number
  waitBusinessDays: number
  earliestStartDate: string
}

/** mode=shop 工程別サマリ（list 互換フィールド + 差し立て拡張） */
export interface ShopCapacitySummaryItem extends CapacitySummaryItem {
  readyHours: number
  overdueCount: number
  hasWorkshopCalendar: boolean
  dispatchQueue: ShopDispatchJob[]
  upstreamJobs: ShopDispatchJob[]
  activeJobs: ShopDispatchJob[]
  pausedJobs: ShopDispatchJob[]
  releasedJobs: ShopDispatchJob[]
}

export interface ShopBoardResponse {
  ok: true
  capacitySummary: ShopCapacitySummaryItem[]
  staffList: string[]
  holdReasons: string[]
  serverDate: string
  needsReviewCount?: number
}

export interface OrderListResponse {
  ok: true
  orders: GasOrder[]
  capacitySummary: CapacitySummaryItem[]
  holdReasons: string[]
  staffList: string[]
  tvcCategories: string[]
  standardProcesses: StandardProcess[]
  customerList: CustomerListItem[]
  productPatterns: ProductPattern[]
  difficultyTiers?: DifficultyTier[]
  suggestedOrderId?: string
  serverDate?: string
  needsReviewCount?: number
}

/** Internal/list 共通の停止理由フォールバック */
export const DEFAULT_HOLD_REASONS = [
  '急ぎ案件割り込み（優先変更）',
  '打ち合わせ・仕様確認待ち',
  '図面・仕様確認待ち',
  '材料・部品待ち',
  '外注戻り待ち',
  '設備・治具調整中',
  'その他（備考参照）',
] as const

export interface ProcessHandoff {
  nextStepName: string
  owner: string
  emailed: boolean
}

export interface CreateOrderProcessInput {
  stepNo: number
  name: string
  required: '必要' | '不要'
  hours: number | ''
}

export interface GasErrorResponse {
  ok: false
  error?: string
}

export type GasGetResponse =
  | InternalOrderResponse
  | CustomerOrderResponse
  | OrderListResponse
  | GasErrorResponse

export interface VerifyPinPayload {
  type: 'verify_pin'
  pin: string
}

export interface ProcessUpdatePayload {
  type: 'process_update'
  pin: string
  orderId: string
  stepNo: number
  status: '進行中' | '完了' | '判断待ち'
  owner: string
  memo: string
}

export interface CustomerAcceptancePayload {
  type: 'customer_acceptance'
  orderId: string
  result: '合格' | '手直し'
  reasons: string[]
  comment: string
  isProxy: boolean
  submitter: string
  signatureDataUrl?: string
}

export interface CreateOrderPayload {
  type: 'create_order'
  pin: string
  orderId: string
  customer: string
  product: string
  orderDate?: string
  deadline?: string
  revisedDeadline?: string
  notes?: string
  revenue?: number | null
  estimatedTvc?: number | null
  processes?: CreateOrderProcessInput[]
  drawingNo?: string
  drawingPdfUrl?: string
  patternName?: string
  bufferDays?: number | null
  materialLeadDays?: number | null
  difficulty?: string
  planningMode?: PlanningMode | string
  needsReview?: boolean
}

export interface ScheduleStepUpdateInput {
  stepNo: number
  currentStart?: string
  currentEnd?: string
  hours?: number | '' | null
  owner?: string
  notes?: string
}

export interface UpdateOrderSchedulePayload {
  type: 'update_order_schedule'
  pin: string
  orderId: string
  steps: ScheduleStepUpdateInput[]
  resetBaseline?: boolean
  needsReview?: boolean
  notes?: string
}

export interface BulkCreateOrderRow {
  orderId: string
  customer: string
  product: string
  drawingNo?: string
  deadline?: string
}

export interface BulkCreateOrdersPayload {
  type: 'bulk_create_orders'
  pin: string
  orders: BulkCreateOrderRow[]
}

export interface UpdateOrderMetaPayload {
  type: 'update_order_meta'
  pin: string
  orderId: string
  revisedDeadline: string
  notes: string
  revenue: number | null
  estimatedTvc: number | null
  drawingNo?: string
  drawingPdfUrl?: string
}

export interface AddTvcPayload {
  type: 'add_tvc'
  pin: string
  orderId: string
  category: string
  amount: number
  memo: string
  submitter: string
}

export type ApiPostPayload =
  | VerifyPinPayload
  | ProcessUpdatePayload
  | CustomerAcceptancePayload
  | CreateOrderPayload
  | BulkCreateOrdersPayload
  | UpdateOrderMetaPayload
  | UpdateOrderSchedulePayload
  | AddTvcPayload

export interface GasPostResult {
  ok: boolean
  error?: string
  handoff?: ProcessHandoff
  created?: number | unknown[]
  skipped?: number | unknown[]
  [key: string]: unknown
}

export const TVC_CATEGORIES = [
  '材料費',
  '購入部品',
  '外注加工費',
  '専用運賃・その他',
] as const

export type TvcCategory = (typeof TVC_CATEGORIES)[number]

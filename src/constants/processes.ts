/** 工程名（フォールバック表示用） */
export const PROCESS_NAMES = [
  '見積',
  '打ち合わせ・仕様確認',
  '材料・材料取り・部品手配',
  'レーザー',
  '曲げ',
  '溶接',
  '切削・NC/MC',
  '酸洗い・仕上げ',
  '検査・試験',
  '納入・出荷',
] as const

export type ProcessName = (typeof PROCESS_NAMES)[number]

export interface StandardProcessDef {
  stepNo: number
  name: string
  shortName: string
  defaultOwner?: string
  /** 新規登録時の初期チェック（打ち合わせはオフ） */
  defaultChecked: boolean
}

/** 案件登録用の工程定義（stepNo 付き）— API standardProcesses のフォールバック */
export const PROCESS_DEFS: ReadonlyArray<StandardProcessDef> =
  PROCESS_NAMES.map((shortName, index) => ({
    stepNo: index + 1,
    name: `${index + 1}. ${shortName}`,
    shortName,
    defaultChecked: index !== 1, // step 2 打ち合わせは初期オフ
  }))

/** 営業の負荷ボードで強調する工程（レーザー〜検査 = 4〜9） */
export const CAPACITY_HIGHLIGHT_STEPS = new Set([4, 5, 6, 7, 8, 9])

export const PROCESS_STATUSES = [
  '未着手',
  '進行中',
  '完了',
  '判断待ち',
] as const

export type ProcessStatus = (typeof PROCESS_STATUSES)[number]

export const COMPANY_NAME = '有限会社山本ステンレス'

/** 認証済みPINを保存（process_update 用） */
export const PIN_STORAGE_KEY = 'ys-qr-tracker-pin'

export const CUSTOMER_ISSUE_OPTIONS = [
  '寸法不良',
  '溶接・外観',
  'キズ・汚れ',
  '数量不足',
  'その他',
] as const

export type CustomerIssue = (typeof CUSTOMER_ISSUE_OPTIONS)[number]

export const TVC_HELPER_TEXT =
  '※材料費＋市販品＋外注費＋専用運賃のみ（社内加工賃・人件費・経費は除く）'

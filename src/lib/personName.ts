/** 人ではないラベル（さん付けしない） */
const NON_PERSON_LABELS = new Set(['外注', '未設定', '選択してください'])

/**
 * 担当者などの人名表示用。API送信用の生値はそのままにし、UIだけ「さん」を付ける。
 */
export function formatPersonName(name: string | null | undefined): string {
  const raw = (name ?? '').trim()
  if (!raw) return ''
  if (NON_PERSON_LABELS.has(raw)) return raw
  if (raw.endsWith('さん')) return raw
  return `${raw}さん`
}

const STATUS_CLASS: Record<string, string> = {
  未着手: 'badge badge--idle',
  進行中: 'badge badge--progress',
  完了: 'badge badge--done',
  判断待ち: 'badge badge--hold',
  不要: 'badge badge--skip',
}

export function StatusBadge({ status }: { status: string }) {
  const className = STATUS_CLASS[status] ?? 'badge badge--idle'
  return <span className={className}>{status || '未着手'}</span>
}

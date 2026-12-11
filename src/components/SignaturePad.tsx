import { useEffect, useRef, useState } from 'react'

interface SignaturePadProps {
  onChange: (dataUrl: string | null) => void
  disabled?: boolean
}

export function SignaturePad({ onChange, disabled }: SignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const drawing = useRef(false)
  const hasInkRef = useRef(false)
  const [hasInk, setHasInk] = useState(false)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const resize = () => {
      const parent = canvas.parentElement
      const width = parent ? parent.clientWidth : 320
      const height = 160
      const ratio = window.devicePixelRatio || 1
      const prev = canvas.toDataURL('image/png')
      canvas.width = Math.floor(width * ratio)
      canvas.height = Math.floor(height * ratio)
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      ctx.lineWidth = 2.5
      ctx.lineCap = 'round'
      ctx.strokeStyle = '#12202c'
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, width, height)
      if (hasInkRef.current) {
        const img = new Image()
        img.onload = () => ctx.drawImage(img, 0, 0, width, height)
        img.src = prev
      }
    }
    resize()
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])

  const pointFromEvent = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }

  const emit = () => {
    const canvas = canvasRef.current
    if (!canvas || !hasInkRef.current) {
      onChange(null)
      return
    }
    onChange(canvas.toDataURL('image/png'))
  }

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled) return
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    const pt = pointFromEvent(e)
    if (!canvas || !ctx || !pt) return
    drawing.current = true
    canvas.setPointerCapture(e.pointerId)
    ctx.beginPath()
    ctx.moveTo(pt.x, pt.y)
  }

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current || disabled) return
    const ctx = canvasRef.current?.getContext('2d')
    const pt = pointFromEvent(e)
    if (!ctx || !pt) return
    ctx.lineTo(pt.x, pt.y)
    ctx.stroke()
    if (!hasInkRef.current) {
      hasInkRef.current = true
      setHasInk(true)
    }
  }

  const endStroke = () => {
    if (!drawing.current) return
    drawing.current = false
    emit()
  }

  const clear = () => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, width, height)
    hasInkRef.current = false
    setHasInk(false)
    onChange(null)
  }

  return (
    <div className="signature-pad">
      <div className="signature-pad__frame">
        <canvas
          ref={canvasRef}
          className="signature-pad__canvas"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endStroke}
          onPointerLeave={endStroke}
          onPointerCancel={endStroke}
        />
      </div>
      <div className="signature-pad__actions">
        <p className="muted tiny">手書きサイン枠（任意）</p>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={clear}
          disabled={disabled || !hasInk}
        >
          書き直す
        </button>
      </div>
    </div>
  )
}

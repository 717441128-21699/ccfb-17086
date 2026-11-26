import type { CutRecord } from '../game/types'

export function drawHasujiChart(canvas: HTMLCanvasElement, record: CutRecord, limit = 15) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const cssW = Math.max(320, canvas.clientWidth || 720)
  const cssH = Math.max(240, canvas.clientHeight || 280)
  canvas.width = Math.round(cssW * dpr)
  canvas.height = Math.round(cssH * dpr)
  const ctx = canvas.getContext('2d')!
  ctx.scale(dpr, dpr)
  ctx.clearRect(0, 0, cssW, cssH)

  const pad = { l: 46, r: 18, t: 22, b: 38 }
  const w = cssW - pad.l - pad.r
  const h = cssH - pad.t - pad.b
  const frames = record.frames.length ? record.frames : []
  const maxT = Math.max(1, ...frames.map((f) => f.tMs))
  const maxBeta = Math.max(45, ...frames.map((f) => f.betaDeg), limit + 8)

  ctx.fillStyle = 'rgba(255,255,255,0.025)'
  ctx.fillRect(pad.l, pad.t, w, h)

  // grid and y labels
  ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace'
  ctx.lineWidth = 1
  for (let i = 0; i <= 5; i++) {
    const y = pad.t + (h * i) / 5
    const value = maxBeta * (1 - i / 5)
    ctx.strokeStyle = 'rgba(255,235,200,0.10)'
    ctx.beginPath()
    ctx.moveTo(pad.l, y)
    ctx.lineTo(pad.l + w, y)
    ctx.stroke()
    ctx.fillStyle = 'rgba(245,231,206,0.58)'
    ctx.textAlign = 'right'
    ctx.fillText(`${value.toFixed(0)}°`, pad.l - 8, y + 4)
  }

  // x labels
  ctx.textAlign = 'center'
  for (let i = 0; i <= 4; i++) {
    const x = pad.l + (w * i) / 4
    const t = (maxT * i) / 4
    ctx.fillStyle = 'rgba(245,231,206,0.55)'
    ctx.fillText(`${(t / 1000).toFixed(2)}s`, x, pad.t + h + 20)
  }
  ctx.fillStyle = 'rgba(245,231,206,0.72)'
  ctx.fillText('切入时间', pad.l + w / 2, cssH - 6)

  // threshold line
  const thresholdY = pad.t + h * (1 - limit / maxBeta)
  ctx.strokeStyle = 'rgba(255,177,77,0.9)'
  ctx.setLineDash([7, 5])
  ctx.beginPath()
  ctx.moveTo(pad.l, thresholdY)
  ctx.lineTo(pad.l + w, thresholdY)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.fillStyle = '#ffb34d'
  ctx.textAlign = 'left'
  ctx.fillText(`设定刃筋偏差 ${limit}°`, pad.l + 8, thresholdY - 7)

  if (frames.length < 2) {
    ctx.fillStyle = 'rgba(255,235,200,0.65)'
    ctx.font = '14px system-ui'
    ctx.textAlign = 'center'
    ctx.fillText('这一刀没有记录到连续切入帧', pad.l + w / 2, pad.t + h / 2)
    return
  }

  const xAt = (t: number) => pad.l + (t / maxT) * w
  const yBeta = (b: number) => pad.t + h * (1 - Math.min(maxBeta, b) / maxBeta)

  // resistance faint normalized
  const maxR = Math.max(...frames.map((f) => f.resistanceN), 1)
  ctx.beginPath()
  frames.forEach((f, i) => {
    const x = xAt(f.tMs)
    const y = pad.t + h * (1 - f.resistanceN / maxR) * 0.82 + h * 0.09
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  })
  ctx.strokeStyle = 'rgba(124,199,255,0.35)'
  ctx.lineWidth = 1.5
  ctx.stroke()

  // beta area
  const grad = ctx.createLinearGradient(0, pad.t, 0, pad.t + h)
  grad.addColorStop(0, 'rgba(255,90,78,0.34)')
  grad.addColorStop(1, 'rgba(255,90,78,0.02)')
  ctx.beginPath()
  frames.forEach((f, i) => {
    const x = xAt(f.tMs)
    const y = yBeta(f.betaDeg)
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  })
  ctx.lineTo(xAt(frames.at(-1)!.tMs), pad.t + h)
  ctx.lineTo(xAt(frames[0].tMs), pad.t + h)
  ctx.closePath()
  ctx.fillStyle = grad
  ctx.fill()

  // beta line
  ctx.beginPath()
  frames.forEach((f, i) => {
    const x = xAt(f.tMs)
    const y = yBeta(f.betaDeg)
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  })
  ctx.strokeStyle = '#ff6b5f'
  ctx.lineWidth = 2.6
  ctx.lineJoin = 'round'
  ctx.stroke()

  // depth progress ticks as dots? end marker
  const last = frames.at(-1)!
  ctx.beginPath()
  ctx.arc(xAt(last.tMs), yBeta(last.betaDeg), 4, 0, Math.PI * 2)
  ctx.fillStyle = '#fff1d6'
  ctx.fill()

  // legend
  ctx.font = '12px system-ui'
  ctx.textAlign = 'left'
  ctx.fillStyle = '#ff8a80'
  ctx.fillText('— 刃筋偏差 β', pad.l + 8, pad.t + 16)
  ctx.fillStyle = 'rgba(124,199,255,0.75)'
  ctx.fillText('— 切割阻力（归一化）', pad.l + 132, pad.t + 16)
}

export function drawAngleDiagram(canvas: HTMLCanvasElement, record: CutRecord) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const size = Math.max(220, canvas.clientWidth || 260)
  const h = 190
  canvas.width = size * dpr
  canvas.height = h * dpr
  const ctx = canvas.getContext('2d')!
  ctx.scale(dpr, dpr)
  ctx.clearRect(0, 0, size, h)
  const cx = size / 2
  const cy = h - 34
  const len = Math.min(size * 0.34, 105)

  // target cross section / vertical fiber
  ctx.strokeStyle = 'rgba(216,181,106,.35)'
  ctx.lineWidth = 18
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(cx, 24)
  ctx.lineTo(cx, cy)
  ctx.stroke()

  ctx.strokeStyle = 'rgba(142,240,194,.55)'
  ctx.lineWidth = 2
  for (let x = -14; x <= 14; x += 7) {
    ctx.beginPath()
    ctx.moveTo(cx + x, 28)
    ctx.lineTo(cx + x + Math.sin(x) * 3, cy - 8)
    ctx.stroke()
  }

  // ideal angle
  const ideal = record.targetId.includes('bamboo') ? 60 : 38
  ctx.strokeStyle = 'rgba(255,209,102,.55)'
  ctx.setLineDash([5, 4])
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(cx - Math.cos(ideal * Math.PI / 180) * len, cy - Math.sin(ideal * Math.PI / 180) * len)
  ctx.lineTo(cx + Math.cos(ideal * Math.PI / 180) * len, cy + Math.sin(ideal * Math.PI / 180) * len * 0.2)
  ctx.stroke()
  ctx.setLineDash([])

  // actual cut line
  const a = record.cutAngleDeg * Math.PI / 180
  ctx.strokeStyle = record.angleErrorDeg <= 8 ? '#8ef0c2' : record.angleErrorDeg <= 14 ? '#ffd166' : '#ff6b5f'
  ctx.lineWidth = 5
  ctx.beginPath()
  ctx.moveTo(cx - Math.cos(a) * len, cy - Math.sin(a) * len)
  ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len * 0.15)
  ctx.stroke()

  ctx.fillStyle = 'rgba(255,241,214,.86)'
  ctx.font = '12px ui-monospace, monospace'
  ctx.textAlign = 'center'
  ctx.fillText(`斩口 ${record.cutAngleDeg.toFixed(1)}° / 偏差 ${record.angleErrorDeg.toFixed(1)}°`, cx, h - 10)
}

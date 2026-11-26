import type { CutGrade, CutRecord, CutFrame, SwordSpec, TargetSpec } from './types'

export const DEG = Math.PI / 180
export const RAD = 180 / Math.PI

export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t

export function acuteAngleDeg(aDeg: number, bDeg: number): number {
  let d = Math.abs(((aDeg - bDeg) % 360) + 360) % 360
  if (d > 180) d = 360 - d
  if (d > 90) d = 180 - d
  return d
}

/** 将无方向的斩口线角限制在 0（横）到 90（竖）之间。 */
export function lineAngleDeg(directionDeg: number): number {
  let a = ((directionDeg % 180) + 180) % 180
  if (a > 90) a = 180 - a
  return a
}

export interface BladePoint {
  x: number
  y: number
  tangentAngleDeg: number
}

/** 刀身局部坐标：根/镡在原点，刀尖朝 +X，弧度向 +Y。 */
export function bladeLocalPoint(sword: SwordSpec, t: number, bendRad = 0): BladePoint {
  const tt = clamp(t, 0, 1)
  const x = sword.length * tt
  const y = sword.curvature * tt * tt + bendRad * tt * tt * sword.length
  const dydx = (2 * sword.curvature * tt + 2 * bendRad * tt * sword.length) / sword.length
  return { x, y, tangentAngleDeg: Math.atan2(dydx, 1) * RAD }
}

export function hasujiProfile(betaDeg: number, limitDeg: number) {
  const beta = Math.max(0, betaDeg)
  const over = Math.max(0, beta - limitDeg)
  const alignment = Math.pow(Math.max(0.02, Math.cos(beta * DEG)), 2.15)
  const resistanceMul =
    1 + 0.12 * Math.pow(beta / Math.max(1, limitDeg), 2) + 3.0 * Math.pow(over / 14, 2.2)
  // 同速时可切入深度与 “可用功 / 阻力” 近似成正比。
  const depthFactor = clamp(alignment / resistanceMul, 0.015, 1.15)
  return { alignment, resistanceMul, depthFactor, over }
}

export function fiberProfile(target: TargetSpec, bladeAngleDeg: number) {
  const theta = acuteAngleDeg(bladeAngleDeg, target.fiberAngleDeg)
  const s = Math.sin(theta * DEG)
  const alignmentToFiber = 1 - theta / 90
  const resistanceMul = 0.45 + 1.15 * target.fiberStrength * Math.pow(s, 2)
  return { thetaDeg: theta, alignmentToFiber, resistanceMul }
}

export function layerProfile(target: TargetSpec, depth: number) {
  if (target.kind === 'bamboo-green' || target.kind === 'bamboo-old') return 1
  const spacing = target.radius / Math.max(1, target.layers)
  const wave = Math.abs(Math.sin((Math.PI * depth) / Math.max(0.006, spacing)))
  return 1 + 0.2 * wave * wave * target.layers / 9
}

export function moistureProfile(target: TargetSpec) {
  const m = target.moisture
  return 0.82 + 0.28 * m + 0.16 * m * m
}

export interface ResistanceResult {
  forceN: number
  hasujiMul: number
  fiberMul: number
  layerMul: number
  moistureMul: number
  nodeMul: number
  edgeMul: number
  fiberAngleDeg: number
}

export function computeResistance(args: {
  sword: SwordSpec
  target: TargetSpec
  betaDeg: number
  bladeAngleDeg: number
  depth: number
  atNode: boolean
  edgeCondition: number
  hasujiLimitDeg: number
}): ResistanceResult {
  const { sword, target, betaDeg, bladeAngleDeg, depth, atNode, edgeCondition, hasujiLimitDeg } = args
  const h = hasujiProfile(betaDeg, hasujiLimitDeg)
  const f = fiberProfile(target, bladeAngleDeg)
  const layerMul = layerProfile(target, depth)
  const moistureMul = moistureProfile(target)
  const nodeMul = atNode ? 1 + 0.85 * target.nodeHardness : 1
  const edgeAngleMul = 0.62 + sword.edgeAngleDeg * 0.019
  const sharpnessMul = 2 - sword.sharpness / 100
  const conditionMul = 1.35 - 0.35 * clamp(edgeCondition, 0, 100) / 100
  const edgeMul = edgeAngleMul * sharpnessMul * conditionMul
  const forceN =
    target.resistance *
    h.resistanceMul *
    f.resistanceMul *
    layerMul *
    moistureMul *
    nodeMul *
    edgeMul

  return {
    forceN,
    hasujiMul: h.resistanceMul,
    fiberMul: f.resistanceMul,
    layerMul,
    moistureMul,
    nodeMul,
    edgeMul,
    fiberAngleDeg: f.thetaDeg,
  }
}

export function effectiveBladeEnergy(sword: SwordSpec, contactT: number, speed: number) {
  const effectiveMass = sword.mass * sword.balance * (0.72 + 0.28 * contactT)
  return 0.5 * effectiveMass * speed * speed
}

export function estimateBendRad(sword: SwordSpec, contactT: number, sideForceN: number) {
  const lever = Math.max(0.08, contactT * sword.length)
  return (sideForceN * lever * lever) / (sword.flexRigidity * 8)
}

export interface EdgeDamageResult {
  chip: number
  roll: number
  hardBrittle: number
  softDuctile: number
}

export function computeEdgeDamage(args: {
  sword: SwordSpec
  target: TargetSpec
  speed: number
  resistanceN: number
  betaDeg: number
}): EdgeDamageResult {
  const { sword, target, speed, resistanceN, betaDeg } = args
  if (target.nodeHardness <= 0) return { chip: 0, roll: 0, hardBrittle: 0, softDuctile: 0 }

  const impact = clamp((speed - 3.2) / 8.5, 0.15, 1.25) * clamp(resistanceN / 620, 0.45, 2.1)
  const misAlignment = 0.75 + hasujiProfile(betaDeg, 15).resistanceMul * 0.18
  const hardBrittle =
    clamp((sword.edgeHardness - 57) / 7, 0, 1) * (1 - sword.toughness * 0.62)
  const softDuctile = clamp((57 - sword.edgeHardness) / 8, 0, 1)
  const chip = hardBrittle * target.nodeHardness * (5 + 15 * impact) * misAlignment
  const roll = softDuctile * target.nodeHardness * (4 + 14 * impact) * misAlignment
  return { chip, roll, hardBrittle, softDuctile }
}

export interface CutScoreInput {
  success: boolean
  frames: CutFrame[]
  cutAngleDeg: number
  idealAngleDeg: number
  angleToleranceDeg: number
  stallCount: number
  durationMs: number
  chipDamage: number
  rollDamage: number
}

export function scoreCut(input: CutScoreInput): {
  score: number
  grade: CutGrade
  cleanScore: number
  hasujiScore: number
  angleScore: number
  avgBetaDeg: number
  maxBetaDeg: number
  overLimitRatio: number
  angleErrorDeg: number
  comment: string
} {
  const { frames } = input
  const weight = (f: CutFrame) => Math.max(0.001, f.depth - (frames[frames.indexOf(f) - 1]?.depth ?? 0))
  let wSum = 0
  let betaSum = 0
  let overWeight = 0
  let maxBeta = 0
  for (const f of frames) {
    const w = weight(f)
    wSum += w
    betaSum += f.betaDeg * w
    if (f.betaDeg > 15) overWeight += w
    maxBeta = Math.max(maxBeta, f.betaDeg)
  }
  if (wSum <= 0.001 && frames.length) {
    wSum = frames.length
    betaSum = frames.reduce((s, f) => s + f.betaDeg, 0)
  }
  const avgBeta = wSum > 0.001 ? betaSum / wSum : frames.length ? betaSum / frames.length : 90
  const overRatio = wSum > 0.001 ? clamp(overWeight / wSum, 0, 1) : 1
  const angleError = Math.abs(input.cutAngleDeg - input.idealAngleDeg)

  const hasujiScore = clamp(100 - avgBeta * 1.65 - overRatio * 34 - Math.max(0, maxBeta - 35) * 0.35, 0, 100)
  const angleScore = clamp(100 - angleError * (angleError > input.angleToleranceDeg ? 2.7 : 1.35), 0, 100)
  const damagePenalty = clamp((input.chipDamage + input.rollDamage) * 0.45, 0, 18)
  const stallPenalty = input.stallCount * 9
  const cleanScore = input.success
    ? clamp(100 - avgBeta * 0.9 - overRatio * 24 - angleError * 0.75 - stallPenalty - damagePenalty, 0, 100)
    : clamp(34 - avgBeta * 0.22 - stallPenalty, 0, 34)

  const completion = input.success ? 100 : clamp((frames.at(-1)?.depth ?? 0) / Math.max(0.01, frames.at(-1)?.requiredDepth ?? 1) * 58, 0, 58)
  const score = input.success
    ? Math.round(clamp(hasujiScore * 0.4 + angleScore * 0.28 + cleanScore * 0.32, 0, 100))
    : Math.round(completion)

  let grade: CutGrade = '未斩开'
  if (input.success) {
    if (score >= 92 && angleError <= 6 && avgBeta <= 8) grade = '神斩'
    else if (score >= 82) grade = '优'
    else if (score >= 68) grade = '良'
    else grade = '可'
  }

  const comments: string[] = []
  if (!input.success) comments.push('刀的动能被纤维和偏斜阻力吃光，停在靶中。')
  if (avgBeta <= 7) comments.push('刃筋如尺，刃口几乎全程顺着轨迹走。')
  else if (avgBeta >= 18 || overRatio > 0.35) comments.push('刃筋偏得太多，刀更像拍进靶子，切口发毛并夹刀。')
  if (angleError > input.angleToleranceDeg * 1.4) comments.push('斩口角度偏离靶材纹理，断面会斜歪起毛。')
  if (input.stallCount > 0) comments.push('中途有明显滞刀，说明送刀速度或手腕角度断了。')
  if (input.chipDamage > 4) comments.push('硬刃撞上竹节崩口，后续斩切阻力会上升。')
  if (input.rollDamage > 4) comments.push('软刃在竹节上卷刃，刃线已经不稳。')
  if (!comments.length) comments.push('斩口干净，收刀也稳。')

  return {
    score,
    grade,
    cleanScore: Math.round(cleanScore),
    hasujiScore: Math.round(hasujiScore),
    angleScore: Math.round(angleScore),
    avgBetaDeg: avgBeta,
    maxBetaDeg: maxBeta,
    overLimitRatio: overRatio,
    angleErrorDeg: angleError,
    comment: comments.join(' '),
  }
}

export function makeRecordId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `cut-${Date.now()}-${Math.floor(Math.random() * 1e6)}`
}

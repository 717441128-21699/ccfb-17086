export type ID = string

export interface SwordSpec {
  id: ID
  name: string
  title: string
  school: string
  /** 刃长，米 */
  length: number
  /** 刀身根部到刀尖的质量等效长度比例 */
  balance: number
  mass: number
  /** 刀尖相对根切线的弧线偏移，米 */
  curvature: number
  /** 刃口夹角（度） */
  edgeAngleDeg: number
  /** 刃口洛氏硬度 HRC */
  edgeHardness: number
  spineHardness: number
  coreHardness: number
  /** 越大越硬挺，N·m² 的游戏化等效抗弯刚度 */
  flexRigidity: number
  /** 0-1，越高越韧、越不容易崩口 */
  toughness: number
  sharpness: number
  gripForce: number
  description: string
  traits: string[]
  color: number
}

export type TargetKind = 'grass-dry' | 'grass-soaked' | 'bamboo-green' | 'bamboo-old'

export interface TargetSpec {
  id: ID
  name: string
  kind: TargetKind
  description: string
  radius: number
  height: number
  mass: number
  /** 标称切割阻力，N */
  resistance: number
  moisture: number
  layers: number
  /** 纤维方向，度；90 为竖直 */
  fiberAngleDeg: number
  fiberStrength: number
  nodes: number
  nodeHardness: number
  /** 考核/评分期望的斩口线角，相对水平面，0=横斩，90=竖劈 */
  idealAngleDeg: number
  angleToleranceDeg: number
  color: number
  cutColor: number
}

export interface SwordCondition {
  edge: number
  permanentBend: number
  chips: number
  rolls: number
  cuts: number
}

export interface CutFrame {
  tMs: number
  depth: number
  requiredDepth: number
  betaDeg: number
  speed: number
  resistanceN: number
  energyJ: number
  sideForceN: number
  fiberMul: number
  layerMul: number
  nodeMul: number
  bladeAngleDeg: number
  velocityAngleDeg: number
  contactT: number
  x: number
  y: number
  stuck: boolean
}

export type CutGrade = '神斩' | '优' | '良' | '可' | '未斩开'

export interface CutRecord {
  id: ID
  date: number
  swordId: ID
  targetId: ID
  examId?: ID | null
  success: boolean
  score: number
  grade: CutGrade
  cleanScore: number
  hasujiScore: number
  angleScore: number
  avgBetaDeg: number
  maxBetaDeg: number
  overLimitRatio: number
  cutAngleDeg: number
  angleErrorDeg: number
  avgSpeed: number
  depthReached: number
  requiredDepth: number
  durationMs: number
  stallCount: number
  chipDamage: number
  rollDamage: number
  bendAdded: number
  nodeHit: boolean
  comment: string
  frames: CutFrame[]
}

export interface ExamRequirement {
  targetId: ID
  count: number
  minScore: number
  maxAngleError?: number
}

export interface ExamSpec {
  id: ID
  rank: string
  title: string
  description: string
  requirements: ExamRequirement[]
  passAverage: number
  accent: string
}

export interface ExamProgress {
  passed: boolean
  bestScore: number
  date: number
}

export interface HudState {
  ready: boolean
  active: boolean
  stuck: boolean
  success: boolean
  betaDeg: number
  speed: number
  depth: number
  requiredDepth: number
  energy: number
  resistance: number
  sideForce: number
  bladeAngleDeg: number
  targetName: string
  swordName: string
  message: string
  edge: number
  bend: number
  fps: number
}

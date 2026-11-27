// 全局共享类型定义 —— 试斩物理、刀具、靶子、战绩

export type TargetKind = 'tatami' | 'bamboo';

/** 刀具定义：长度、弧度、刃口角度、刃口硬度等 */
export interface SwordDef {
  id: string;
  name: string;
  kanji: string;
  description: string;
  /** 刃长 m（刀刃部分） */
  bladeLength: number;
  /** 反り（弧度）m，刀身弯曲量 */
  curvature: number;
  /** 刃口夹角 度，越小越锋利 */
  edgeAngleDeg: number;
  /** 刃口硬度 0..1，高→脆易崩口，低→软易卷刃 */
  edgeHardness: number;
  /** 刀背厚度 m，决定抗侧弯能力 */
  spineThickness: number;
  /** 整刀质量 kg */
  mass: number;
  /** 重心位置 0..1，沿刀柄到刀尖 */
  balance: number;
  color: number;
}

/** 靶子定义 */
export interface TargetDef {
  id: string;
  name: string;
  kind: TargetKind;
  description: string;
  /** 圆柱半径 m */
  radius: number;
  /** 圆柱高度 m，轴向为世界 Y */
  height: number;
  /** 基准比切割能 J/m（= N），每切深 1m 的参考能耗 */
  baseResistance: number;
  /** 草卷：是否泡水（更韧） */
  soaked?: boolean;
  /** 草卷：卷层层数 */
  layers?: number;
  /** 竹：竹节所在高度（占柱高比例 0..1） */
  nodeZones?: number[];
  /** 竹节硬度阈值，刃口硬度 >= 此值则崩口，否则卷刃 */
  nodeHardness: number;
  /** 纤维方向相对圆柱轴（Y）的倾斜 度 */
  fiberTiltDeg: number;
  color: number;
}

/** 一组立在桩上的靶子 */
export interface TargetSetup {
  id: string;
  name: string;
  description: string;
  targetIds: string[];
}

export type BladeDamageType = 'none' | 'chip' | 'roll' | 'bend';

/** 接触过程中的逐帧采样（斩口回看曲线用） */
export interface CutSample {
  /** 距本次挥刀开始的秒数 */
  t: number;
  /** 该靶子内累计切深 m */
  depth: number;
  /** 刃筋偏差 度 */
  hasujiDeg: number;
  /** 接触点刃口速度 m/s */
  velocity: number;
  /** 瞬时切入阻力 N */
  force: number;
  /** 本次挥刀剩余动能 J */
  energyLeft: number;
  /** 本帧是否压在竹节上 */
  atNode: boolean;
}

export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

/** 单个靶子的斩切结果 */
export interface TargetCutResult {
  targetId: string;
  targetName: string;
  kind: TargetKind;
  /** 是否完全斩开 */
  complete: boolean;
  /** 最终切深 m */
  depth: number;
  /** 斩开所需切深（弦长）m */
  requiredDepth: number;
  /** 能量耗尽卡在靶内 */
  stuck: boolean;
  /** 刀身侧弯超限 */
  bent: boolean;
  /** 刃口损伤 */
  damage: BladeDamageType;
  /** 接触帧刃筋偏差 RMS 度 */
  hasujiRms: number;
  hasujiMax: number;
  meanForce: number;
  /** 切口平面法向（世界坐标） */
  planeNormal: Vec3Tuple;
  /** 切口上一点（世界坐标） */
  planePoint: Vec3Tuple;
  /** 斩口倾角：切口法向与圆柱轴 Y 的夹角 度 */
  cutAngleDeg: number;
  /** 纤维顺向度 0..1（竹），1 = 完全顺纤维 */
  fiberAlignment: number;
  samples: CutSample[];
}

/** 回放用的逐帧刀姿 */
export interface SwordFrame {
  t: number;
  pos: Vec3Tuple;
  quat: [number, number, number, number];
  roll: number;
  edgeVelocity: number;
  hasujiDeg: number;
}

/** 一次挥刀的完整战绩 */
export interface CutReport {
  id: string;
  startedAt: number;
  swordId: string;
  setupId: string;
  score: number;
  grade: string;
  results: TargetCutResult[];
  frames: SwordFrame[];
  /** 各靶子在第几帧断开，-1 表示未断开 */
  splitFrame: number[];
}

/** 段位考核任务 */
export interface ExamTask {
  id: string;
  rankName: string;
  description: string;
  setupId: string;
  /** 合格总分 */
  passScore: number;
  /** 额外硬性要求 */
  requireClean?: boolean;
}

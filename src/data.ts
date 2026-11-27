// 刀型 / 靶子 / 试斩组合 / 段位考核 数据
import type { SwordDef, TargetDef, TargetSetup, ExamTask } from './types';

export const SWORDS: SwordDef[] = [
  {
    id: 'katana',
    name: '打刀 ・ 影秀',
    kanji: '打刀',
    description: '标准弧度与刃角，刃口硬度均衡，草卷竹子两相宜的练习刀。',
    bladeLength: 0.72,
    curvature: 0.018,
    edgeAngleDeg: 28,
    edgeHardness: 0.62,
    spineThickness: 0.007,
    mass: 1.05,
    balance: 0.55,
    color: 0xdfe6ee,
  },
  {
    id: 'tachi',
    name: '太刀 ・ 山鳴',
    kanji: '太刀',
    description: '刃长弧度都大，挥斩动能足；刃口偏软，硬碰竹节容易卷刃。',
    bladeLength: 0.82,
    curvature: 0.03,
    edgeAngleDeg: 30,
    edgeHardness: 0.42,
    spineThickness: 0.008,
    mass: 1.25,
    balance: 0.5,
    color: 0xe8e2d0,
  },
  {
    id: 'ninjato',
    name: '忍者直刀 ・ 黒針',
    kanji: '直刀',
    description: '几乎无反り的直刃，刃口极硬极利，斩切轻快但碰竹节必崩。',
    bladeLength: 0.6,
    curvature: 0.002,
    edgeAngleDeg: 22,
    edgeHardness: 0.92,
    spineThickness: 0.006,
    mass: 0.85,
    balance: 0.6,
    color: 0x2b2f36,
  },
  {
    id: 'nodachi',
    name: '野太刀 ・ 御柱',
    kanji: '野太刀',
    description: '超长厚重，刀背厚实抗侧弯，惯性巨大但转向慢，适合重斩。',
    bladeLength: 0.95,
    curvature: 0.025,
    edgeAngleDeg: 34,
    edgeHardness: 0.55,
    spineThickness: 0.01,
    mass: 1.7,
    balance: 0.45,
    color: 0xd8dde4,
  },
];

export const TARGETS: TargetDef[] = [
  {
    id: 'tatami-dry',
    name: '干草卷',
    kind: 'tatami',
    description: '蔺草席一层层卷成的标准试斩靶，干燥松脆，最适合入门。',
    radius: 0.09,
    height: 0.6,
    baseResistance: 160,
    layers: 12,
    nodeHardness: 0,
    fiberTiltDeg: 0,
    color: 0xc9b07a,
  },
  {
    id: 'tatami-soaked',
    name: '泡水草卷',
    kind: 'tatami',
    description: '浸水一夜的草卷，纤维吸饱水变得强韧，阻力接近真肉，刃筋一偏就卡。',
    radius: 0.095,
    height: 0.6,
    baseResistance: 300,
    soaked: true,
    layers: 14,
    nodeHardness: 0,
    fiberTiltDeg: 0,
    color: 0x8a7744,
  },
  {
    id: 'bamboo-green',
    name: '青竹',
    kind: 'bamboo',
    description: '带节的新鲜青竹，纵向纤维极强，顺纤维斜斩远比横斩省力。',
    radius: 0.06,
    height: 0.7,
    baseResistance: 460,
    nodeZones: [0.25, 0.55, 0.82],
    nodeHardness: 0.75,
    fiberTiltDeg: 0,
    color: 0x7fa860,
  },
  {
    id: 'bamboo-old',
    name: '枯竹',
    kind: 'bamboo',
    description: '干透的老竹，整体更硬，竹节如骨，刃口不硬就等着卷刃。',
    radius: 0.055,
    height: 0.7,
    baseResistance: 620,
    nodeZones: [0.2, 0.5, 0.78],
    nodeHardness: 0.9,
    fiberTiltDeg: 0,
    color: 0xb59a5e,
  },
];

export const SETUPS: TargetSetup[] = [
  {
    id: 'setup-single-tatami',
    name: '一つ巻き',
    description: '单发干草卷，找刃筋感觉的基础构型。',
    targetIds: ['tatami-dry'],
  },
  {
    id: 'setup-soaked',
    name: '水巻き',
    description: '泡水草卷，检验刃筋与送刀速度。',
    targetIds: ['tatami-soaked'],
  },
  {
    id: 'setup-bamboo',
    name: '竹一本',
    description: '单根青竹，练习顺纤维斜斩与避开竹节。',
    targetIds: ['bamboo-green'],
  },
  {
    id: 'setup-yoko',
    name: '横一文字',
    description: '三靶并排，一刀横斩，考验轨迹平直与刃筋稳定。',
    targetIds: ['tatami-dry', 'tatami-soaked', 'bamboo-green'],
  },
  {
    id: 'setup-dan',
    name: '段違い',
    description: '高低错落的三靶，高低差之间刃筋最容易跑偏。',
    targetIds: ['bamboo-old', 'tatami-soaked', 'bamboo-green'],
  },
];

export const EXAMS: ExamTask[] = [
  {
    id: 'exam-10',
    rankName: '十級 ・ 入门',
    description: '一つ巻き 草卷一刀两断，总分 60 以上合格。',
    setupId: 'setup-single-tatami',
    passScore: 60,
  },
  {
    id: 'exam-6',
    rankName: '六級 ・ 水卷',
    description: '泡水草卷干净斩开（无卡刀、无伤刀），总分 70 以上。',
    setupId: 'setup-soaked',
    passScore: 70,
    requireClean: true,
  },
  {
    id: 'exam-3',
    rankName: '三級 ・ 竹割',
    description: '青竹顺纤维斩开，总分 75 以上且刀身无伤。',
    setupId: 'setup-bamboo',
    passScore: 75,
    requireClean: true,
  },
  {
    id: 'exam-1',
    rankName: '一級 ・ 横一文字',
    description: '三靶横斩全部斩开，总分 80 以上。',
    setupId: 'setup-yoko',
    passScore: 80,
  },
  {
    id: 'exam-masters',
    rankName: '皆伝 ・ 段違い',
    description: '高低三靶全斩、无伤、刃筋 RMS 低于 8 度，总分 88 以上。',
    setupId: 'setup-dan',
    passScore: 88,
    requireClean: true,
  },
];

export function swordById(id: string): SwordDef {
  const s = SWORDS.find((x) => x.id === id);
  if (!s) throw new Error(`unknown sword ${id}`);
  return s;
}

export function targetById(id: string): TargetDef {
  const t = TARGETS.find((x) => x.id === id);
  if (!t) throw new Error(`unknown target ${id}`);
  return t;
}

export function setupById(id: string): TargetSetup {
  const s = SETUPS.find((x) => x.id === id);
  if (!s) throw new Error(`unknown setup ${id}`);
  return s;
}

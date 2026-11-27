// 试斩切割引擎：刃筋偏差 → 切入阻力 → 能量预算 → 切深 / 卡刀 / 断靶 / 伤刀
import * as THREE from 'three';
import type {
  CutReport, CutSample, SwordDef, TargetCutResult, TargetDef,
  BladeDamageType, SwordFrame,
} from '../types';
import {
  buildBladeStations, closestSegmentSegment, lerpStation, stationToWorld,
  type BladeStation, type WorldStation,
} from './bladeGeometry';

const DEG = Math.PI / 180;

/** 引擎可调常量（SI 单位） */
export const CUT_CONSTANTS = {
  /** 刃筋理想区，偏差小于此值无惩罚（度） */
  hasujiThresholdDeg: 12,
  /** 偏差 30 度时阻力放大到的倍数（指数曲线） */
  hasujiMaxFactor: 6,
  /** 竹：横切纤维的阻力倍率 */
  bambooAcrossFactor: 2.2,
  /** 竹：完全顺纤维的阻力倍率 */
  bambooAlongFactor: 0.45,
  /** 竹节区半径方向倍率（节区更宽更硬） */
  nodeHalfHeight: 0.028,
  /** 伤刃后阻力放大 */
  damagedEdgeFactor: 1.8,
  /** 弯曲抗力系数（刀背越厚越抗弯） */
  bendStiffness: 1.4e7,
  /** 侧弯超此应力判定弯刀 */
  bendLimit: 6e8,
  /** 刃口锋利度基准夹角（度） */
  refEdgeAngleDeg: 28,
};

export interface EngineTarget {
  def: TargetDef;
  /** 世界坐标圆柱轴心位置 */
  center: THREE.Vector3;
}

export interface BladeFrame {
  base: THREE.Vector3;
  quat: THREE.Quaternion;
  /** 接触点刃口速度（世界系，m/s） */
  edgeVelocity: THREE.Vector3;
}

interface RuntimeTarget {
  engine: EngineTarget;
  stations: WorldStation[];
  /** 累计切深 m */
  depth: number;
  prevDepth: number;
  contact: boolean;
  complete: boolean;
  stuck: boolean;
  bent: boolean;
  damage: BladeDamageType;
  samples: CutSample[];
  hasujiSum: number;
  hasujiSqSum: number;
  hasujiMax: number;
  forceSum: number;
  contactFrames: number;
  fiberAlign: number;
  cutAngleDeg: number;
  planeNormal: THREE.Vector3;
  planePoint: THREE.Vector3;
  splitFrame: number;
  atNode: boolean;
  /** 接触中的刃段插值点（供渲染刀痕/卡刀） */
  lastContactPoint: THREE.Vector3 | null;
  result: TargetCutResult | null;
}

export interface EngineEvents {
  onSplit?: (targetIndex: number, planeNormal: THREE.Vector3, planePoint: THREE.Vector3) => void;
}

/** 整次挥刀的切割会话 */
export class CutSession {
  readonly sword: SwordDef;
  private readonly bladeStations: BladeStation[];
  private readonly targets: RuntimeTarget[];
  private readonly events: EngineEvents;
  /** 本次挥刀总动能预算 J，首次接触时建立 */
  private energy = -1;
  private elapsed = 0;
  private frameIndex = 0;
  private readonly frames: SwordFrame[] = [];

  constructor(sword: SwordDef, engineTargets: EngineTarget[], events: EngineEvents = {}) {
    this.sword = sword;
    this.events = events;
    this.bladeStations = buildBladeStations(sword, 28);
    this.targets = engineTargets.map((et) => ({
      engine: et,
      stations: [],
      depth: 0,
      prevDepth: 0,
      contact: false,
      complete: false,
      stuck: false,
      bent: false,
      damage: 'none',
      samples: [],
      hasujiSum: 0,
      hasujiSqSum: 0,
      hasujiMax: 0,
      forceSum: 0,
      contactFrames: 0,
      fiberAlign: 1,
      cutAngleDeg: 0,
      planeNormal: new THREE.Vector3(0, 0, 1),
      planePoint: et.center.clone(),
      splitFrame: -1,
      atNode: false,
      lastContactPoint: null,
      result: null,
    }));
  }

  get targetCount() { return this.targets.length; }
  get isFinished() { return this.targets.every((t) => t.complete || t.stuck || t.bent); }
  get totalEnergy() { return this.energy; }

  /** 每帧推进。frame 为本帧刀姿，dt 秒 */
  update(frame: BladeFrame, dt: number): void {
    this.elapsed += dt;
    this.frameIndex++;
    const worldStations = this.bladeStations.map((s) => stationToWorld(s, frame.base, frame.quat));

    const hasujiForFrame = this.sampleHasuji(worldStations, frame.edgeVelocity);
    this.frames.push({
      t: this.elapsed,
      pos: { x: frame.base.x, y: frame.base.y, z: frame.base.z },
      quat: [frame.quat.x, frame.quat.y, frame.quat.z, frame.quat.w],
      roll: 0,
      edgeVelocity: frame.edgeVelocity.length(),
      hasujiDeg: hasujiForFrame,
    });

    for (const rt of this.targets) {
      if (rt.complete) continue;
      rt.stations = worldStations;
      const hit = this.findContact(rt, worldStations);
      if (!hit) {
        if (rt.contact && rt.depth > 1e-4 && !rt.complete) {
          // 刀离开靶子但还没斩透 → 卡在半截
          if (rt.depth < this.requiredDepth(rt) * 0.97) rt.stuck = true;
        }
        rt.contact = false;
        rt.atNode = false;
        continue;
      }
      rt.contact = true;
      rt.lastContactPoint = hit.point.clone();
      this.processContact(rt, hit, frame, dt);
    }
  }

  /** 取帧级刃筋偏差（接触点刃段的代表值，未接触时用刀身中段） */
  private sampleHasuji(stations: WorldStation[], vel: THREE.Vector3): number {
    if (vel.lengthSq() < 0.01) return 0;
    const mid = stations[Math.floor(stations.length * 0.6)];
    const d = Math.abs(mid.edgeNormal.dot(vel.clone().normalize()));
    return Math.acos(THREE.MathUtils.clamp(d, 0, 1)) / DEG;
  }

  /** 斩透所需切深：沿刃口方向走过整个直径（弦长随切深变化对总做功影响很小，按直径标定） */
  private requiredDepth(rt: RuntimeTarget): number {
    return 2 * rt.engine.def.radius;
  }

  private findContact(
    rt: RuntimeTarget, stations: WorldStation[],
  ): { point: THREE.Vector3; station: WorldStation; heightFrac: number } | null {
    const c = rt.engine.center;
    const R = rt.engine.def.radius;
    const H = rt.engine.def.height;
    const b1 = new THREE.Vector3(c.x, c.y - H / 2, c.z);
    const b2 = new THREE.Vector3(c.x, c.y + H / 2, c.z);

    let best: { point: THREE.Vector3; station: WorldStation; heightFrac: number; dist: number } | null = null;
    for (let i = 0; i < stations.length - 1; i++) {
      const a = stations[i];
      const b = stations[i + 1];
      if (a.width <= 0 && b.width <= 0) continue;
      const seg = closestSegmentSegment(a.p, b.p, b1, b2);
      if (seg.dist > R + 0.012) continue;
      const pa = a.p.clone().lerp(b.p, seg.ua);
      const hf = seg.ub;
      if (hf < 0 || hf > 1) continue;
      if (!best || seg.dist < best.dist) {
        best = {
          point: pa,
          station: lerpStation(a, b, seg.ua),
          heightFrac: hf,
          dist: seg.dist,
        };
      }
    }
    return best;
  }

  private processContact(
    rt: RuntimeTarget, hit: { point: THREE.Vector3; station: WorldStation; heightFrac: number },
    frame: BladeFrame, dt: number,
  ): void {
    const def = rt.engine.def;
    const v = frame.edgeVelocity.length();

    // 首次接触：以接触点速度建立本次挥刀的动能预算
    if (this.energy < 0) {
      this.energy = 0.5 * this.sword.mass * v * v;
    }
    if (this.energy <= 0) {
      rt.stuck = true;
      return;
    }

    // —— 1. 刃筋偏差：刃口法向与速度方向的夹角 ——
    const vDir = frame.edgeVelocity.clone().normalize();
    const align = Math.abs(hit.station.edgeNormal.dot(vDir));
    const hasujiDeg = Math.acos(THREE.MathUtils.clamp(align, 0, 1)) / DEG;

    // 切口平面：由速度方向与刃线张成，法向 ≈ vDir × tangent
    const planeNormal = vDir.clone().cross(hit.station.tangent).normalize();
    if (planeNormal.lengthSq() < 1e-6) planeNormal.copy(rt.planeNormal);
    rt.planeNormal.copy(planeNormal);
    rt.planePoint.copy(hit.point);
    rt.cutAngleDeg = Math.acos(THREE.MathUtils.clamp(Math.abs(planeNormal.y), 0, 1)) / DEG;

    // —— 2. 纤维顺向度（竹）：刃口推进方向（刃法向）的横向分量越大，
    //    越是横着切断纤维；顺纤维劈入时刃法向接近纤维方向（世界 Y） ——
    let fiberFactor = 1;
    if (def.kind === 'bamboo') {
      const edgeN = hit.station.edgeNormal;
      const crossFiber = Math.hypot(edgeN.x, edgeN.z);
      // 0 = 完全顺纤维，1 = 完全横切
      const a = THREE.MathUtils.clamp(crossFiber, 0, 1);
      rt.fiberAlign = 1 - a;
      fiberFactor = CUT_CONSTANTS.bambooAlongFactor
        + (CUT_CONSTANTS.bambooAcrossFactor - CUT_CONSTANTS.bambooAlongFactor) * a;
    }

    // —— 3. 竹节判定 ——
    rt.atNode = false;
    let nodeFactor = 1;
    if (def.nodeZones) {
      for (const nz of def.nodeZones) {
        if (Math.abs(hit.heightFrac - nz) * def.height < CUT_CONSTANTS.nodeHalfHeight) {
          rt.atNode = true;
          nodeFactor = 1.6;
          // 刃口硬度 >= 竹节阈值 → 崩口（硬而脆），否则 → 卷刃（软）
          if (rt.damage === 'none') {
            if (this.sword.edgeHardness >= def.nodeHardness) {
              rt.damage = 'chip';
            } else {
              rt.damage = 'roll';
            }
          }
          break;
        }
      }
    }

    // —— 4. 刃筋偏差阻力（>12° 指数上升，30° 约 6 倍） ——
    const th = CUT_CONSTANTS.hasujiThresholdDeg;
    const excess = Math.max(0, hasujiDeg - th);
    const hasujiFactor = Math.exp(
      Math.log(CUT_CONSTANTS.hasujiMaxFactor) * (excess / (30 - th)) ** 2,
    );

    // —— 5. 刃口锋利度（夹角越小越利） ——
    const sharpFactor = (this.sword.edgeAngleDeg / CUT_CONSTANTS.refEdgeAngleDeg) ** 0.8;
    const damageFactor = rt.damage === 'none' ? 1 : CUT_CONSTANTS.damagedEdgeFactor;

    // —— 6. 草卷分层：越往里卷层越密 ——
    let layerFactor = 1;
    if (def.kind === 'tatami' && def.layers) {
      const progress = THREE.MathUtils.clamp(rt.depth / (2 * def.radius), 0, 1);
      layerFactor = 0.8 + 0.5 * progress;
      if (def.soaked) layerFactor *= 1.15;
    }

    // —— 7. 瞬时切入阻力 N ——
    const force = def.baseResistance * fiberFactor * nodeFactor * hasujiFactor
      * sharpFactor * damageFactor * layerFactor;

    // —— 8. 能量做功 → 实际切深 ——
    const travel = v * dt;
    const work = force * travel;
    this.energy -= work;
    if (this.energy <= 0) {
      this.energy = 0;
      rt.stuck = true;
    }
    // 刃筋偏了，同样速度/位移下切深按阻力比例变浅
    const depthGain = Math.max(0, travel / hasujiFactor);
    rt.prevDepth = rt.depth;
    rt.depth = Math.min(2 * def.radius, rt.depth + depthGain);

    // —— 9. 侧弯力：刃筋偏差产生垂直刀面的侧向分量 ——
    const sideComponent = Math.sin(hasujiDeg * DEG);
    const sideForce = force * sideComponent;
    const bendStress = sideForce * this.sword.bladeLength
      / (this.sword.spineThickness ** 2) / CUT_CONSTANTS.bendStiffness;
    if (bendStress > CUT_CONSTANTS.bendLimit && !rt.bent) {
      rt.bent = true;
      rt.stuck = true;
    }

    // —— 10. 统计采样 ——
    rt.hasujiSum += hasujiDeg;
    rt.hasujiSqSum += hasujiDeg * hasujiDeg;
    rt.hasujiMax = Math.max(rt.hasujiMax, hasujiDeg);
    rt.forceSum += force;
    rt.contactFrames++;
    rt.samples.push({
      t: this.elapsed,
      depth: rt.depth,
      hasujiDeg,
      velocity: v,
      force,
      energyLeft: Math.max(0, this.energy),
      atNode: rt.atNode,
    });

    // —— 11. 斩透判定 ——
    const needed = this.requiredDepth(rt);
    if (!rt.complete && rt.depth >= needed) {
      rt.complete = true;
      rt.stuck = false;
      rt.splitFrame = this.frameIndex - 1;
      this.events.onSplit?.(this.targets.indexOf(rt), rt.planeNormal.clone(), rt.planePoint.clone());
    }
  }

  /** 挥刀结束，生成战绩 */
  endSwing(setupId: string): CutReport {
    const results: TargetCutResult[] = this.targets.map((rt) => {
      if (!rt.complete && rt.depth > 1e-4 && !rt.stuck && !rt.bent) rt.stuck = true;
      const rms = rt.contactFrames > 0
        ? Math.sqrt(rt.hasujiSqSum / rt.contactFrames) : 0;
      const result: TargetCutResult = {
        targetId: rt.engine.def.id,
        targetName: rt.engine.def.name,
        kind: rt.engine.def.kind,
        complete: rt.complete,
        depth: rt.depth,
        requiredDepth: this.requiredDepth(rt),
        stuck: rt.stuck,
        bent: rt.bent,
        damage: rt.damage,
        hasujiRms: rms,
        hasujiMax: rt.hasujiMax,
        meanForce: rt.contactFrames > 0 ? rt.forceSum / rt.contactFrames : 0,
        planeNormal: { x: rt.planeNormal.x, y: rt.planeNormal.y, z: rt.planeNormal.z },
        planePoint: { x: rt.planePoint.x, y: rt.planePoint.y, z: rt.planePoint.z },
        cutAngleDeg: rt.cutAngleDeg,
        fiberAlignment: rt.fiberAlign,
        samples: rt.samples,
      };
      rt.result = result;
      return result;
    });

    const score = scoreSwing(results);
    return {
      id: `swing-${this.frameIndex}-${Math.round(this.elapsed * 1000)}`,
      startedAt: Date.now(),
      swordId: this.sword.id,
      setupId,
      score,
      grade: gradeForScore(score),
      results,
      frames: this.frames,
      splitFrame: this.targets.map((t) => t.splitFrame),
    };
  }
}

/** 单靶 0..100 打分 */
export function scoreTarget(r: TargetCutResult): number {
  if (r.depth < 0.005) return 0;
  let s = r.complete ? 70 : Math.max(8, 70 * r.depth / Math.max(r.requiredDepth, 1e-4));
  // 刃筋：RMS 12° 内满分，每超 1° 扣 1.4，上限 30
  s -= Math.max(0, r.hasujiRms - 12) * 1.4;
  // 斩口角度：水平（90°）最干净，每偏 1° 扣 0.5
  s -= Math.abs(90 - r.cutAngleDeg) * 0.5;
  if (r.stuck) s -= 18;
  if (r.bent) s -= 25;
  if (r.damage === 'chip') s -= 15;
  if (r.damage === 'roll') s -= 10;
  // 竹：顺纤维加成
  if (r.kind === 'bamboo') s += r.fiberAlignment * 8;
  return Math.round(THREE.MathUtils.clamp(s, 0, 100));
}

export function scoreSwing(results: TargetCutResult[]): number {
  if (results.length === 0) return 0;
  const total = results.reduce((acc, r) => acc + scoreTarget(r), 0);
  return Math.round(total / results.length);
}

export function gradeForScore(score: number): string {
  if (score >= 95) return '皆伝 S';
  if (score >= 88) return '上段 A';
  if (score >= 78) return '中段 B';
  if (score >= 65) return '下段 C';
  if (score >= 45) return '目下 D';
  return '失敗 E';
}

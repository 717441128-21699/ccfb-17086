// 挥刀控制器：输入轨迹 → 刀姿（位置/四元数）→ 驱动 CutSession
import * as THREE from 'three';
import type { SwordDef, CutReport } from '../types';
import { InputManager, type InputState } from './input';
import { CutSession, type EngineTarget } from '../physics/cutEngine';
import { buildBladeStations } from '../physics/bladeGeometry';

export interface SwingCallbacks {
  onSwingStart?: () => void;
  onSplit?: (targetIndex: number, normal: THREE.Vector3, point: THREE.Vector3) => void;
  onSwingEnd?: (report: CutReport) => void;
}

const LOCAL_X = new THREE.Vector3(1, 0, 0);

/** 挥刀增益：刀尖相对握柄轨迹的回转放大（真实试斩约 3~5 倍） */
const SWING_GAIN = 3.2;

export class SwingController {
  readonly input: InputManager;
  private sword: SwordDef;
  private targets: EngineTarget[];
  private setupId: string;
  private cb: SwingCallbacks;

  base = new THREE.Vector3(0, 1.35, 0);
  quat = new THREE.Quaternion();
  edgeVelocity = new THREE.Vector3();
  private bladeStations!: ReturnType<typeof buildBladeStations>;

  /** 刃向自动对齐的滞后角（弧度），玩家 rollBias 叠加在其上 */
  private thetaLag = 0;
  /** 上一帧刀身朝向角（刃线在屏幕平面内的方位） */
  private pathAngle = Math.PI / 2;
  private session: CutSession | null = null;
  private swingT = 0;
  private lastProbe = new THREE.Vector3();
  private lastProbeTime = 0;
  private cooldown = 0;

  constructor(
    sword: SwordDef,
    targets: EngineTarget[],
    setupId: string,
    input: InputManager,
    cb: SwingCallbacks = {},
  ) {
    this.sword = sword;
    this.targets = targets;
    this.setupId = setupId;
    this.input = input;
    this.cb = cb;
    this.rebuildStations();
  }

  private rebuildStations(): void {
    this.bladeStations = buildBladeStations(this.sword, 28);
  }

  setSwordAndTargets(sword: SwordDef, targets: EngineTarget[], setupId: string): void {
    this.sword = sword;
    this.targets = targets;
    this.setupId = setupId;
    this.rebuildStations();
    this.session = null;
    this.swingT = 0;
    this.thetaLag = 0;
    this.lastProbeTime = 0;
    this.edgeVelocity.set(0, 0, 0);
  }

  get activeSession(): CutSession | null { return this.session; }

  update(dt: number): void {
    const st: InputState = this.input.sample(dt);
    this.cooldown = Math.max(0, this.cooldown - dt);

    // 自动对齐：刃线方位追随握柄速度方向，带惯性滞后（这就是刃筋偏差的来源）
    const speed = st.gripVel.length();
    let desiredAngle = this.pathAngle;
    if (speed > 0.4) {
      desiredAngle = Math.atan2(st.gripVel.y, st.gripVel.x);
    }
    // 角度插值走最短弧
    let dA = desiredAngle - this.pathAngle;
    while (dA > Math.PI) dA -= Math.PI * 2;
    while (dA < -Math.PI) dA += Math.PI * 2;
    const alignTau = 0.085; // 手腕跟刀的反应时间，越大越容易偏
    this.pathAngle += dA * (1 - Math.exp(-dt / alignTau));

    // 滞后量：方向变化越快，刀刃越跟不上
    const lagTarget = THREE.MathUtils.clamp(-dA * 0.55, -0.9, 0.9);
    this.thetaLag = THREE.MathUtils.damp(this.thetaLag, lagTarget, 10, dt);
    // 玩家手动刃向补正（滚轮/A D/手柄右摇杆）
    const theta = this.thetaLag + st.rollBias;

    // 握柄位置平滑跟随
    this.base.lerp(st.grip, 1 - Math.exp(-dt * 40));

    // —— 构造刀身四元数 ——
    // 先让本地 X（刃线）指向 pathAngle，再绕 X 转 theta（刃筋偏差）
    const dirX = new THREE.Vector3(Math.cos(this.pathAngle), Math.sin(this.pathAngle), 0);
    const qAlign = new THREE.Quaternion().setFromUnitVectors(LOCAL_X, dirX);
    const qRoll = new THREE.Quaternion().setFromAxisAngle(LOCAL_X, theta);
    this.quat.copy(qAlign).multiply(qRoll);

    // 送刀推力：扳机/空格沿速度方向加一点速度（模拟手腕送刀）
    if (st.thrust > 0 && speed > 0.3) {
      this.edgeVelocity.addScaledVector(st.gripVel.clone().normalize(), st.thrust * dt * 9);
    }

    // —— 接触点刃口速度：刀身 60% 处站点的世界速度（含刀身回转增益），
    //    再乘挥刀增益系数——真实挥斩中腕部回转让刀尖速度远高于握柄移动 ——
    const probeIdx = Math.floor(this.bladeStations.length * 0.6);
    const probe = this.bladeStations[probeIdx].p.clone().applyQuaternion(this.quat).add(this.base);
    if (this.lastProbeTime > 0) {
      const pdt = Math.max(dt, 1e-4);
      const v = probe.clone().sub(this.lastProbe).divideScalar(pdt).multiplyScalar(SWING_GAIN);
      this.edgeVelocity.lerp(v, 1 - Math.exp(-dt * 35));
    }
    this.lastProbe.copy(probe);
    this.lastProbeTime += dt;

    // —— 挥刀会话生命周期 ——
    const moving = speed > 1.2 && st.pressed;
    if (!this.session && moving && this.cooldown === 0) {
      this.session = new CutSession(this.sword, this.targets, {
        onSplit: (i, n, p) => this.cb.onSplit?.(i, n, p),
      });
      this.swingT = 0;
      this.cb.onSwingStart?.();
    }
    if (this.session) {
      this.swingT += dt;
      this.session.update({
        base: this.base.clone(),
        quat: this.quat.clone(),
        edgeVelocity: this.edgeVelocity.clone(),
      }, dt);

      const slow = speed < 0.5;
      const sessionDone = this.session.isFinished;
      if ((slow && this.swingT > 0.25) || sessionDone || this.swingT > 1.4) {
        const report = this.session.endSwing(this.setupId);
        const touched = report.results.some((r) => r.depth > 1e-4);
        this.session = null;
        this.cooldown = 0.35;
        if (touched) this.cb.onSwingEnd?.(report);
      }
    }
  }

  /** 当前刃筋偏差（HUD 实时显示） */
  currentHasujiDeg(): number {
    if (this.edgeVelocity.lengthSq() < 0.01) return 0;
    const st = this.bladeStations[Math.floor(this.bladeStations.length * 0.6)];
    const en = st.edgeNormal.clone().applyQuaternion(this.quat);
    const d = Math.abs(en.dot(this.edgeVelocity.clone().normalize()));
    return Math.acos(THREE.MathUtils.clamp(d, 0, 1)) * 180 / Math.PI;
  }

  /** 世界坐标刃段（渲染用） */
  worldStations() {
    return this.bladeStations.map((s) => ({
      p: s.p.clone().applyQuaternion(this.quat).add(this.base),
      tangent: s.tangent.clone().applyQuaternion(this.quat).normalize(),
      edgeNormal: s.edgeNormal.clone().applyQuaternion(this.quat).normalize(),
      width: s.width,
    }));
  }
}

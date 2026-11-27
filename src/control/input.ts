// 统一输入：鼠标拖拽 / 键盘补正 / 手柄，输出握柄轨迹与刃向补正
import * as THREE from 'three';

export interface InputState {
  /** 握柄世界坐标 */
  grip: THREE.Vector3;
  /** 握柄速度 m/s */
  gripVel: THREE.Vector3;
  /** 玩家手动刃向补正 弧度（相对自动对齐） */
  rollBias: number;
  /** 扳机/空格的送刀推力 0..1 */
  thrust: number;
  /** 是否处于挥刀按下状态 */
  pressed: boolean;
  /** 本帧是否有有效移动 */
  moved: boolean;
}

export class InputManager {
  private dom: HTMLElement;
  private camera: THREE.PerspectiveCamera;
  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();
  private plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  private pointerActive = false;

  private grip = new THREE.Vector3(0, 1.35, 0);
  private prevGrip = new THREE.Vector3(0, 1.35, 0);
  private gripVel = new THREE.Vector3();
  private rollBias = 0;
  private keyRoll = 0;
  private thrust = 0;
  pressed = false;
  moved = false;

  // 手柄
  private gamepadIndex: number | null = null;
  private gpGripTarget = new THREE.Vector3(0, 1.35, 0);

  constructor(dom: HTMLElement, camera: THREE.PerspectiveCamera) {
    this.dom = dom;
    this.camera = camera;
    this.bind();
  }

  private bind(): void {
    this.dom.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    this.dom.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', this.onKey);
    window.addEventListener('gamepadconnected', (e) => {
      this.gamepadIndex = e.gamepad.index;
    });
    window.addEventListener('gamepaddisconnected', (e) => {
      if (this.gamepadIndex === e.gamepad.index) this.gamepadIndex = null;
    });
    this.dom.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  dispose(): void {
    this.dom.removeEventListener('pointerdown', this.onDown);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    this.dom.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('keyup', this.onKey);
  }

  private onDown = (e: PointerEvent): void => {
    this.pressed = true;
    this.pointerActive = true;
    this.updatePointer(e);
  };

  private onUp = (): void => {
    this.pressed = false;
    this.pointerActive = false;
  };

  private onMove = (e: PointerEvent): void => {
    if (!this.pointerActive) return;
    this.updatePointer(e);
  };

  private updatePointer(e: PointerEvent): void {
    const rect = this.dom.getBoundingClientRect();
    this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.rollBias = THREE.MathUtils.clamp(this.rollBias + Math.sign(e.deltaY) * 0.12, -1.4, 1.4);
  };

  private onKey = (e: KeyboardEvent): void => {
    const down = e.type === 'keydown';
    switch (e.code) {
      case 'KeyA': case 'ArrowLeft': this.keyRoll = down ? 1 : 0; break;
      case 'KeyD': case 'ArrowRight': this.keyRoll = down ? -1 : 0; break;
      case 'Space': this.thrust = down ? 1 : 0; e.preventDefault(); break;
      default: break;
    }
  };

  /** 每帧采集，dt 秒 */
  sample(dt: number): InputState {
    this.prevGrip.copy(this.grip);
    this.moved = false;

    // —— 鼠标轨迹 → 握柄位置（投射到 z=0 平面） ——
    if (this.pointerActive) {
      this.raycaster.setFromCamera(this.pointerNdc, this.camera);
      const hit = new THREE.Vector3();
      if (this.raycaster.ray.intersectPlane(this.plane, hit)) {
        hit.x = THREE.MathUtils.clamp(hit.x, -1.3, 1.3);
        hit.y = THREE.MathUtils.clamp(hit.y, 0.55, 2.05);
        hit.z = 0;
        if (hit.distanceTo(this.grip) > 1e-5) this.moved = true;
        this.grip.copy(hit);
      }
    }

    // —— 手柄：左摇杆移动握柄，右摇杆 X 控制刃向，RT 送刀 ——
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    if (this.gamepadIndex !== null) {
      const gp = pads[this.gamepadIndex];
      if (gp) {
        const lx = gp.axes[0] ?? 0;
        const ly = gp.axes[1] ?? 0;
        const rx = gp.axes[2] ?? 0;
        const dead = 0.12;
        const sx = Math.abs(lx) > dead ? lx : 0;
        const sy = Math.abs(ly) > dead ? ly : 0;
        this.gpGripTarget.x = THREE.MathUtils.clamp(this.gpGripTarget.x + sx * dt * 1.6, -1.3, 1.3);
        this.gpGripTarget.y = THREE.MathUtils.clamp(this.gpGripTarget.y - sy * dt * 1.6, 0.55, 2.05);
        this.grip.lerp(this.gpGripTarget, 1 - Math.exp(-dt * 18));
        if (Math.abs(sx) + Math.abs(sy) > 0) this.moved = true;
        this.rollBias = THREE.MathUtils.clamp(this.rollBias - rx * dt * 6, -1.4, 1.4);
        this.thrust = Math.max(this.thrust, gp.buttons[7]?.value ?? 0);
        if (gp.buttons[7]?.pressed || gp.buttons[0]?.pressed) this.pressed = true;
        else if (!this.pointerActive) this.pressed = false;
      }
    }

    // 键盘刃向补正（按住持续偏转，松开由滚轮/摇杆值保持）
    if (this.keyRoll !== 0) {
      this.rollBias = THREE.MathUtils.clamp(this.rollBias + this.keyRoll * dt * 3, -1.4, 1.4);
    }

    // 速度（有限差分 + 平滑）
    const instVel = this.grip.clone().sub(this.prevGrip).divideScalar(Math.max(dt, 1e-4));
    this.gripVel.lerp(instVel, 1 - Math.exp(-dt * 30));
    if (!this.pressed) this.gripVel.multiplyScalar(0.6);

    return {
      grip: this.grip.clone(),
      gripVel: this.gripVel.clone(),
      rollBias: this.rollBias,
      thrust: this.thrust,
      pressed: this.pressed,
      moved: this.moved,
    };
  }

  reset(): void {
    this.grip.set(0, 1.35, 0);
    this.prevGrip.copy(this.grip);
    this.gripVel.set(0, 0, 0);
    this.rollBias = 0;
    this.thrust = 0;
  }
}

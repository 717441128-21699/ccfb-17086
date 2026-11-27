// 试斩场主场景：Three 渲染 + cannon-es 物理 + 挥刀流程
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import type { CutReport, SwordDef, TargetDef } from '../types';
import { targetById, setupById } from '../data';
import {
  buildBambooMesh, buildDojo, buildStandMesh, buildSwordMesh, buildTatamiMesh,
} from './builders';
import { buildCutPieces } from '../physics/cutGeometry';
import { InputManager } from '../control/input';
import { SwingController } from '../control/swingController';
import type { EngineTarget } from '../physics/cutEngine';

interface PlacedTarget {
  def: TargetDef;
  center: THREE.Vector3;
  group: THREE.Group;
  body: CANNON.Body;
  split: boolean;
}

export interface GameSceneHooks {
  onReport: (report: CutReport) => void;
  onStats: (stats: { speed: number; hasuji: number; energy: number | null }) => void;
}

const GROUND_Y = 0;

export class GameScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
  private input: InputManager;
  private controller: SwingController;
  private hooks: GameSceneHooks;

  private swordDef: SwordDef;
  private setupId: string;
  private swordGroup!: THREE.Group;
  private placed: PlacedTarget[] = [];
  private debris: { mesh: THREE.Mesh; body: CANNON.Body; bornAt: number }[] = [];
  private groundBody: CANNON.Body;
  private clock = new THREE.Clock();
  private raf = 0;
  private running = false;
  private time = 0;

  constructor(container: HTMLElement, swordDef: SwordDef, setupId: string, hooks: GameSceneHooks) {
    this.swordDef = swordDef;
    this.setupId = setupId;
    this.hooks = hooks;

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(
      50, container.clientWidth / container.clientHeight, 0.05, 50);
    this.camera.position.set(0, 1.45, 3.1);
    this.camera.lookAt(0, 1.2, 0);

    buildDojo(this.scene);

    // 物理地面
    this.groundBody = new CANNON.Body({
      mass: 0,
      shape: new CANNON.Plane(),
      material: new CANNON.Material({ friction: 0.8, restitution: 0.1 }),
    });
    this.groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    this.world.addBody(this.groundBody);
    this.world.broadphase = new CANNON.SAPBroadphase(this.world);
    this.world.allowSleep = true;

    this.input = new InputManager(this.renderer.domElement, this.camera);
    this.controller = new SwingController(
      this.swordDef, [], this.setupId, this.input,
      {
        onSplit: (i, n, p) => this.splitTarget(i, n, p),
        onSwingEnd: (report) => {
          this.hooks.onReport(report);
        },
      },
    );

    this.loadSetup(setupId);
    this.loadSword(swordDef);
    window.addEventListener('resize', this.onResize);
  }

  private loadSetup(setupId: string): void {
    // 清旧靶
    for (const p of this.placed) {
      this.scene.remove(p.group);
      this.world.removeBody(p.body);
    }
    this.placed = [];
    const setup = setupById(setupId);
    const n = setup.targetIds.length;
    const spacing = 0.62;
    const engineTargets: EngineTarget[] = [];

    setup.targetIds.forEach((tid, i) => {
      const def = targetById(tid);
      const x = (i - (n - 1) / 2) * spacing;
      const z = n > 2 ? (i % 2 === 0 ? 0.05 : -0.05) : 0;
      const center = new THREE.Vector3(x, GROUND_Y + 0.45 + def.height / 2, z);

      const group = def.kind === 'bamboo' ? buildBambooMesh(def) : buildTatamiMesh(def);
      group.position.copy(center);
      this.scene.add(group);

      const stand = buildStandMesh(0.45);
      stand.position.set(x, 0, z);
      this.scene.add(stand);

      // 未断开时靶子是静态物理体（不参与动力学，仅占位）
      const body = new CANNON.Body({
        mass: 0,
        shape: new CANNON.Cylinder(def.radius, def.radius, def.height, 12),
        position: new CANNON.Vec3(center.x, center.y, center.z),
      });
      this.world.addBody(body);

      this.placed.push({ def, center, group, body, split: false });
      engineTargets.push({ def, center });
    });

    this.controller.setSwordAndTargets(this.swordDef, engineTargets, setupId);
  }

  private loadSword(def: SwordDef): void {
    if (this.swordGroup) this.scene.remove(this.swordGroup);
    this.swordGroup = buildSwordMesh(def);
    this.scene.add(this.swordGroup);
  }

  switchSword(def: SwordDef): void {
    this.swordDef = def;
    this.loadSword(def);
    const targets = this.placed.map((p) => ({ def: p.def, center: p.center }));
    this.controller.setSwordAndTargets(def, targets, this.setupId);
  }

  switchSetup(setupId: string): void {
    this.setupId = setupId;
    this.clearDebris();
    this.loadSetup(setupId);
    this.input.reset();
  }

  reset(): void {
    this.clearDebris();
    this.loadSetup(this.setupId);
    this.input.reset();
  }

  private clearDebris(): void {
    for (const d of this.debris) {
      this.scene.remove(d.mesh);
      this.world.removeBody(d.body);
      d.mesh.geometry.dispose();
    }
    this.debris = [];
  }

  /** 斩开：隐藏整靶，生成两截凸包碎片交给 cannon-es */
  private splitTarget(index: number, normal: THREE.Vector3, point: THREE.Vector3): void {
    const p = this.placed[index];
    if (!p || p.split) return;
    p.split = true;
    this.scene.remove(p.group);
    this.world.removeBody(p.body);

    const localPoint = point.clone().sub(p.center);
    const mat = new THREE.MeshStandardMaterial({
      color: p.def.color,
      roughness: p.def.kind === 'bamboo' ? 0.75 : 0.95,
      side: THREE.DoubleSide,
    });
    const { positive, negative } = buildCutPieces(p.def, localPoint, normal, mat);

    for (const piece of [positive, negative]) {
      piece.mesh.position.add(p.center);
      piece.body.position.x += p.center.x;
      piece.body.position.y += p.center.y;
      piece.body.position.z += p.center.z;
      this.scene.add(piece.mesh);
      this.world.addBody(piece.body);
      this.debris.push({ mesh: piece.mesh, body: piece.body, bornAt: this.time });
    }
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.clock.start();
    const loop = () => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      this.frame();
    };
    loop();
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  private frame(): void {
    const dt = Math.min(this.clock.getDelta(), 1 / 30);
    this.time += dt;

    this.controller.update(dt);
    this.swordGroup.position.copy(this.controller.base);
    this.swordGroup.quaternion.copy(this.controller.quat);

    this.world.step(1 / 60, dt, 3);
    for (const d of this.debris) {
      d.mesh.position.set(d.body.position.x, d.body.position.y, d.body.position.z);
      d.mesh.quaternion.set(
        d.body.quaternion.x, d.body.quaternion.y, d.body.quaternion.z, d.body.quaternion.w);
    }
    // 清理飞出场地或超时碎片
    this.debris = this.debris.filter((d) => {
      if (d.mesh.position.y < -3 || this.time - d.bornAt > 20) {
        this.scene.remove(d.mesh);
        this.world.removeBody(d.body);
        d.mesh.geometry.dispose();
        return false;
      }
      return true;
    });

    this.renderer.render(this.scene, this.camera);
    this.hooks.onStats({
      speed: this.controller.edgeVelocity.length(),
      hasuji: this.controller.currentHasujiDeg(),
      energy: this.controller.activeSession?.totalEnergy ?? null,
    });
  }

  private onResize = (): void => {
    const c = this.renderer.domElement.parentElement;
    if (!c) return;
    this.camera.aspect = c.clientWidth / c.clientHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(c.clientWidth, c.clientHeight);
  };

  dispose(): void {
    this.stop();
    window.removeEventListener('resize', this.onResize);
    this.input.dispose();
    this.clearDebris();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

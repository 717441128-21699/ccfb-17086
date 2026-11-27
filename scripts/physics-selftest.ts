// 物理自检：不依赖浏览器，模拟几组挥刀，验证需求中的关键因果
import * as THREE from 'three';
import { CutSession } from '../src/physics/cutEngine';
import { swordById, targetById } from '../src/data';

interface SwingOpts {
  swordId: string;
  targetId: string;
  /** 刃筋固定偏差（度）：刃法向绕刃线转出刀面的角度 */
  hasujiDeg: number;
  /** down = 竖直下压，across = 水平横斩（逆纤维），slant = 斜顺纤维劈入 */
  direction: 'down' | 'across' | 'slant';
  speed: number;
}

function makeQuat(tangent: THREE.Vector3, idealEdge: THREE.Vector3, hasujiDeg: number): THREE.Quaternion {
  const alpha = hasujiDeg * Math.PI / 180;
  const xAxis = tangent.clone().normalize();
  // 本地约定：edgeNormal ≈ -Y。刀面法向 = tangent × edgeNormal
  const faceNormal = new THREE.Vector3().crossVectors(xAxis, idealEdge).normalize();
  const edgeN = idealEdge.clone().multiplyScalar(Math.cos(alpha))
    .addScaledVector(faceNormal, Math.sin(alpha)).normalize();
  const yAxis = edgeN.clone().negate();
  const zAxis = new THREE.Vector3().crossVectors(xAxis, yAxis).normalize();
  const m = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis);
  return new THREE.Quaternion().setFromRotationMatrix(m);
}

function runSwing(opts: SwingOpts) {
  const sword = swordById(opts.swordId);
  const def = targetById(opts.targetId);
  const center = new THREE.Vector3(0, 1.0, 0);
  const session = new CutSession(sword, [{ def, center }]);
  const dt = 1 / 120;

  let tangent: THREE.Vector3;
  let idealEdge: THREE.Vector3;
  let vel: THREE.Vector3;
  if (opts.direction === 'down') {
    // 刃线水平、刃口朝下、竖直下压
    tangent = new THREE.Vector3(1, 0, 0);
    idealEdge = new THREE.Vector3(0, -1, 0);
    vel = new THREE.Vector3(0, -opts.speed, 0);
  } else if (opts.direction === 'across') {
    // 刃线竖直、刃口朝水平方向、水平横推 → 逆着切断纤维
    tangent = new THREE.Vector3(0, 1, 0);
    idealEdge = new THREE.Vector3(-1, 0, 0);
    vel = new THREE.Vector3(-opts.speed, 0, 0);
  } else {
    // 刃口斜向下（20° 偏离竖直），沿刃口方向斜劈 → 大部分顺纤维推开
    tangent = new THREE.Vector3(0.94, 0.35, 0);
    idealEdge = new THREE.Vector3(0.35, -0.94, 0).normalize();
    vel = idealEdge.clone().multiplyScalar(opts.speed);
  }

  const quat = makeQuat(tangent, idealEdge, opts.hasujiDeg);

  // 起点：让刀刃中段（本地 x≈0.45）在运动中扫过柱心
  const probe = new THREE.Vector3(0.45, 0, 0).applyQuaternion(quat);
  let base: THREE.Vector3;
  if (opts.direction === 'down') {
    // 接触点落在竹节区 0.55 附近（柱心上方 0.035）
    base = new THREE.Vector3(center.x - 0.45, center.y + 0.32, 0);
  } else {
    // 从速度反方向 0.5m 处起刀；斜斩再沿柱轴下移 0.15m，避开竹节区
    const vDir = vel.clone().normalize();
    base = center.clone().sub(probe).addScaledVector(vDir, -0.5);
    if (opts.direction === 'slant') base.y -= 0.15;
  }

  for (let i = 0; i < 300; i++) {
    base.addScaledVector(vel, dt);
    session.update({ base: base.clone(), quat, edgeVelocity: vel.clone() }, dt);
    if (session.isFinished) break;
  }
  const r = session.endSwing('test').results[0];
  return {
    depth: r.depth, complete: r.complete, stuck: r.stuck,
    damage: r.damage, rms: r.hasujiRms, align: r.fiberAlignment,
  };
}

function line(label: string, r: ReturnType<typeof runSwing>): void {
  console.log(
    `${label.padEnd(36)} 切深=${(r.depth * 1000).toFixed(0).padStart(3)}mm ` +
    `斩断=${r.complete ? '是' : '否'} 卡刀=${r.stuck ? '是' : '否'} ` +
    `伤刃=${r.damage.padEnd(4)} 刃筋RMS=${r.rms.toFixed(1)}° 顺纤维=${(r.align * 100).toFixed(0)}%`,
  );
}

console.log('— 1. 刃筋偏差对干草卷切深的影响（打刀）—');
line('9 m/s 刃筋 3°（理想）', runSwing({ swordId: 'katana', targetId: 'tatami-dry', hasujiDeg: 3, direction: 'down', speed: 9 }));
line('9 m/s 刃筋 18°（略偏）', runSwing({ swordId: 'katana', targetId: 'tatami-dry', hasujiDeg: 18, direction: 'down', speed: 9 }));
line('9 m/s 刃筋 32°（拍刀）', runSwing({ swordId: 'katana', targetId: 'tatami-dry', hasujiDeg: 32, direction: 'down', speed: 9 }));
line('6 m/s 刃筋 3°（中速理想）', runSwing({ swordId: 'katana', targetId: 'tatami-dry', hasujiDeg: 3, direction: 'down', speed: 6 }));
line('6 m/s 刃筋 18°（中速略偏）', runSwing({ swordId: 'katana', targetId: 'tatami-dry', hasujiDeg: 18, direction: 'down', speed: 6 }));
line('6 m/s 刃筋 32°（中速拍刀）', runSwing({ swordId: 'katana', targetId: 'tatami-dry', hasujiDeg: 32, direction: 'down', speed: 6 }));

console.log('\n— 2. 泡水草卷：刃筋差应明显变浅/卡刀 —');
line('泡水草卷 刃筋 4°', runSwing({ swordId: 'katana', targetId: 'tatami-soaked', hasujiDeg: 4, direction: 'down', speed: 11 }));
line('泡水草卷 刃筋 26°', runSwing({ swordId: 'katana', targetId: 'tatami-soaked', hasujiDeg: 26, direction: 'down', speed: 11 }));

console.log('\n— 3. 竹子：顺纤维斜斩应比横斩深（同刀同速 12 m/s）—');
line('青竹 斜顺纤维 刃筋 5°', runSwing({ swordId: 'katana', targetId: 'bamboo-green', hasujiDeg: 5, direction: 'slant', speed: 12 }));
line('青竹 水平横斩 刃筋 5°', runSwing({ swordId: 'katana', targetId: 'bamboo-green', hasujiDeg: 5, direction: 'across', speed: 12 }));

console.log('\n— 4. 竹节伤刃：硬刃崩口 / 软刃卷刃 —');
line('忍者直刀（硬 0.92）斩青竹', runSwing({ swordId: 'ninjato', targetId: 'bamboo-green', hasujiDeg: 4, direction: 'down', speed: 13 }));
line('太刀（软 0.42）斩青竹', runSwing({ swordId: 'tachi', targetId: 'bamboo-green', hasujiDeg: 4, direction: 'down', speed: 13 }));

console.log('\n— 5. 能量耗尽：慢速碰泡水草卷应卡住 —');
line('慢速 4 m/s 泡水草卷', runSwing({ swordId: 'katana', targetId: 'tatami-soaked', hasujiDeg: 4, direction: 'down', speed: 4 }));

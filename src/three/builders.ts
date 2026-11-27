// Three.js 程序化建模：刀、草卷、竹子、道场环境
import * as THREE from 'three';
import type { SwordDef, TargetDef } from '../types';
import { buildBladeStations } from '../physics/bladeGeometry';

/** 刀身网格：沿弧线站点挤出的扁平刃体 + 柄 + 镡 */
export function buildSwordMesh(def: SwordDef): THREE.Group {
  const group = new THREE.Group();
  const stations = buildBladeStations(def, 28);

  const positions: number[] = [];
  const indices: number[] = [];
  const edgeColor: THREE.Vector3[] = [];

  for (const st of stations) {
    const w = st.width;
    if (w <= 0) {
      // 柄区：方形截面点（稍后合并为圆柱柄）
      positions.push(st.p.x, st.p.y, st.p.z);
      positions.push(st.p.x, st.p.y, st.p.z);
      edgeColor.push(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 0));
      continue;
    }
    const spine = st.p.clone().addScaledVector(st.edgeNormal, -w);
    const edge = st.p.clone().addScaledVector(st.edgeNormal, w * 0.9);
    const halfT = def.spineThickness * 0.5;
    // 每站 4 点：刃左右、背左右
    positions.push(
      edge.x, edge.y, edge.z + halfT,
      edge.x, edge.y, edge.z - halfT,
      spine.x, spine.y, spine.z + halfT,
      spine.x, spine.y, spine.z - halfT,
    );
    edgeColor.push(
      new THREE.Vector3(1, 1, 1), new THREE.Vector3(1, 1, 1),
      new THREE.Vector3(0.25, 0.28, 0.32), new THREE.Vector3(0.25, 0.28, 0.32),
    );
  }

  // 用有效站点建面（跳过全 0 的柄区）
  const first = stations.findIndex((s) => s.width > 0);
  for (let i = first; i < stations.length - 1; i++) {
    const a = i * 4;
    const b = (i + 1) * 4;
    // 四个侧面
    indices.push(a, b, b + 1, a, b + 1, a + 1);       // 刃面 z+
    indices.push(a + 1, b + 1, b + 3, a + 1, b + 3, a + 3); // 刃→背 z-
    indices.push(a + 3, b + 3, b + 2, a + 3, b + 2, a + 2); // 背面
    indices.push(a + 2, b + 2, b, a + 2, b, a);       // 背→刃 z+
  }
  const last = (stations.length - 1) * 4;
  indices.push(last, last + 1, last + 3, last, last + 3, last + 2);
  const first4 = first * 4;
  indices.push(first4, first4 + 3, first4 + 1, first4, first4 + 2, first4 + 3);

  const bladeGeo = new THREE.BufferGeometry();
  bladeGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  bladeGeo.setIndex(indices);
  bladeGeo.computeVertexNormals();
  const bladeMat = new THREE.MeshStandardMaterial({
    color: def.color,
    metalness: 0.85,
    roughness: 0.28,
    side: THREE.DoubleSide,
  });
  const blade = new THREE.Mesh(bladeGeo, bladeMat);
  blade.castShadow = true;
  group.add(blade);

  // 刃线高光（一条细亮线沿刃口）
  const linePts: THREE.Vector3[] = [];
  for (const st of stations) {
    if (st.width <= 0) continue;
    linePts.push(st.p.clone().addScaledVector(st.edgeNormal, st.width * 0.92));
  }
  const lineGeo = new THREE.BufferGeometry().setFromPoints(linePts);
  const line = new THREE.Line(
    lineGeo,
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 }),
  );
  group.add(line);

  // 柄：从本地 x=-0.26 到第一有效站
  const handleLen = 0.26;
  const handleGeo = new THREE.CylinderGeometry(0.018, 0.021, handleLen, 12);
  handleGeo.rotateZ(Math.PI / 2);
  handleGeo.translate(-handleLen / 2 - 0.02, 0, 0);
  const handle = new THREE.Mesh(
    handleGeo,
    new THREE.MeshStandardMaterial({ color: 0x3a2a1c, roughness: 0.9 }),
  );
  handle.castShadow = true;
  group.add(handle);

  // 镡
  const tsubaGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.006, 18);
  tsubaGeo.rotateZ(Math.PI / 2);
  const baseStation = stations[Math.max(0, first - 1)];
  tsubaGeo.translate(baseStation.p.x - 0.005, 0, 0);
  const tsuba = new THREE.Mesh(
    tsubaGeo,
    new THREE.MeshStandardMaterial({ color: 0x1c1c20, metalness: 0.7, roughness: 0.4 }),
  );
  group.add(tsuba);

  return group;
}

/** 草卷：草席卷层纹理的圆柱 + 螺旋卷边 */
export function buildTatamiMesh(def: TargetDef): THREE.Group {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: def.color,
    roughness: 0.95,
  });
  const cyl = new THREE.Mesh(
    new THREE.CylinderGeometry(def.radius, def.radius, def.height, 24, 1),
    mat,
  );
  cyl.castShadow = true;
  cyl.receiveShadow = true;
  group.add(cyl);

  // 卷层：沿高度的细环线（层越多越密）
  const layers = def.layers ?? 12;
  const ringMat = new THREE.MeshBasicMaterial({ color: def.soaked ? 0x5c4f2c : 0x9a8554 });
  for (let i = 1; i < layers; i++) {
    const y = -def.height / 2 + (i / layers) * def.height;
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(def.radius * 1.002, 0.0016, 6, 28),
      ringMat,
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = y;
    group.add(ring);
  }
  // 端面螺旋纹
  const spiralPts: THREE.Vector3[] = [];
  const turns = layers * 0.5;
  for (let i = 0; i <= 120; i++) {
    const t = i / 120;
    const a = t * Math.PI * 2 * turns;
    const r = def.radius * t;
    spiralPts.push(new THREE.Vector3(Math.cos(a) * r, def.height / 2 + 0.001, Math.sin(a) * r));
  }
  const spiral = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(spiralPts),
    new THREE.LineBasicMaterial({ color: 0x7a683c }),
  );
  group.add(spiral);
  return group;
}

/** 竹子：竖纹纤维 + 竹节环 */
export function buildBambooMesh(def: TargetDef): THREE.Group {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: def.color,
    roughness: 0.75,
  });
  const cyl = new THREE.Mesh(
    new THREE.CylinderGeometry(def.radius, def.radius, def.height, 20, 1),
    mat,
  );
  cyl.castShadow = true;
  cyl.receiveShadow = true;
  group.add(cyl);

  // 纵向纤维纹
  const lineMat = new THREE.LineBasicMaterial({ color: 0x4e6b3a, transparent: true, opacity: 0.7 });
  for (let j = 0; j < 12; j++) {
    const a = (j / 12) * Math.PI * 2;
    const x = Math.cos(a) * def.radius * 1.003;
    const z = Math.sin(a) * def.radius * 1.003;
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(x, -def.height / 2, z),
      new THREE.Vector3(x, def.height / 2, z),
    ]);
    group.add(new THREE.Line(geo, lineMat));
  }

  // 竹节
  const nodeMat = new THREE.MeshStandardMaterial({ color: 0x55703f, roughness: 0.8 });
  for (const nz of def.nodeZones ?? []) {
    const y = -def.height / 2 + nz * def.height;
    const node = new THREE.Mesh(
      new THREE.TorusGeometry(def.radius * 1.02, def.radius * 0.12, 8, 24),
      nodeMat,
    );
    node.rotation.x = Math.PI / 2;
    node.position.y = y;
    group.add(node);
  }
  return group;
}

/** 木桩 */
export function buildStandMesh(height: number): THREE.Group {
  const group = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x6b4f32, roughness: 0.9 });
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, height, 10), wood);
  post.position.y = height / 2;
  post.castShadow = true;
  group.add(post);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.05, 12), wood);
  base.position.y = 0.025;
  base.receiveShadow = true;
  group.add(base);
  return group;
}

/** 道场环境：木地板、墙面、灯光 */
export function buildDojo(scene: THREE.Scene): void {
  scene.background = new THREE.Color(0x1a1713);
  scene.fog = new THREE.Fog(0x1a1713, 6, 14);

  const floorMat = new THREE.MeshStandardMaterial({ color: 0x4a3a28, roughness: 0.85 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  // 地板拼缝
  const seamMat = new THREE.LineBasicMaterial({ color: 0x33271a, transparent: true, opacity: 0.8 });
  for (let i = -6; i <= 6; i++) {
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(i, 0.002, -6), new THREE.Vector3(i, 0.002, 6),
    ]);
    scene.add(new THREE.Line(geo, seamMat));
  }

  const wallMat = new THREE.MeshStandardMaterial({ color: 0x2c251d, roughness: 1 });
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(12, 5), wallMat);
  wall.position.set(0, 2.5, -2.2);
  wall.receiveShadow = true;
  scene.add(wall);

  // 挂轴
  const scroll = new THREE.Mesh(
    new THREE.PlaneGeometry(0.7, 1.6),
    new THREE.MeshStandardMaterial({ color: 0xe8e0cc, roughness: 1 }),
  );
  scroll.position.set(0, 2.3, -2.18);
  scene.add(scroll);

  const hemi = new THREE.HemisphereLight(0xfff2dd, 0x2a2118, 0.75);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffe8c8, 1.6);
  key.position.set(2.5, 5, 3);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -3;
  key.shadow.camera.right = 3;
  key.shadow.camera.top = 4;
  key.shadow.camera.bottom = -1;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x9fc0ff, 0.5);
  rim.position.set(-3, 2.5, -2);
  scene.add(rim);
}

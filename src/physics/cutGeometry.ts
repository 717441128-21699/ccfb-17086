// 斜切口碎片：圆柱被任意平面切成两个凸多面体，Three 网格与 cannon-es 凸包共用同一顶点/面表
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import type { TargetDef } from '../types';

export interface CutPiece {
  mesh: THREE.Mesh;
  body: CANNON.Body;
}

interface Hull {
  vertices: THREE.Vector3[];
  /** 每个面为顶点索引多边形（CCW 朝外），已合并共面三角形 */
  faces: number[][];
}

const RADIAL_SEGMENTS = 14;

/**
 * 以过 point、法向 normal 的平面，把圆柱（本地坐标，轴沿 Y，中心在原点）
 * 切成两截。want=1 取平面正侧，want=-1 取负侧。
 */
export function buildCutPieces(
  def: TargetDef,
  point: THREE.Vector3,
  normal: THREE.Vector3,
  material: THREE.Material,
): { positive: CutPiece; negative: CutPiece } {
  const R = def.radius;
  const H = def.height;
  const n = normal.clone().normalize();

  const ringVerts: THREE.Vector3[] = [];
  for (let j = 0; j < RADIAL_SEGMENTS; j++) {
    const a = (j / RADIAL_SEGMENTS) * Math.PI * 2;
    const x = Math.cos(a) * R;
    const z = Math.sin(a) * R;
    ringVerts.push(new THREE.Vector3(x, -H / 2, z));
    ringVerts.push(new THREE.Vector3(x, H / 2, z));
  }

  // 每条圆柱母线与切平面求交，得到斜口环上的点
  const capVerts: THREE.Vector3[] = [];
  for (let j = 0; j < RADIAL_SEGMENTS; j++) {
    const a = (j / RADIAL_SEGMENTS) * Math.PI * 2;
    const x = Math.cos(a) * R;
    const z = Math.sin(a) * R;
    let y = 0;
    if (Math.abs(n.y) > 1e-5) {
      y = (n.dot(point) - n.x * x - n.z * z) / n.y;
    }
    y = THREE.MathUtils.clamp(y, -H / 2, H / 2);
    // 微小偏移让斜口点明确归到对应半空间
    capVerts.push(new THREE.Vector3(x, y, z));
  }

  const side = (p: THREE.Vector3) => {
    const s = Math.sign(n.dot(p.clone().sub(point)));
    return s === 0 ? 1 : s;
  };

  const makePiece = (want: number): CutPiece => {
    const verts: THREE.Vector3[] = [];
    const pushUnique = (p: THREE.Vector3) => {
      if (!verts.some((v) => v.distanceToSquared(p) < 1e-11)) verts.push(p.clone());
    };
    for (let j = 0; j < RADIAL_SEGMENTS; j++) {
      const j2 = (j + 1) % RADIAL_SEGMENTS;
      for (const idx of [j * 2, j2 * 2, j2 * 2 + 1, j * 2 + 1]) {
        if (side(ringVerts[idx]) === want) pushUnique(ringVerts[idx]);
      }
      for (const cv of [capVerts[j], capVerts[j2]]) {
        pushUnique(cv.clone().addScaledVector(n, want * 1e-4));
      }
    }
    const bottomCenter = new THREE.Vector3(0, -H / 2, 0);
    const topCenter = new THREE.Vector3(0, H / 2, 0);
    if (side(bottomCenter) === want) pushUnique(bottomCenter);
    if (side(topCenter) === want) pushUnique(topCenter);

    const hull = buildHull(verts);
    return {
      mesh: buildMesh(hull, material),
      body: buildBody(hull, def, want, n),
    };
  };

  return { positive: makePiece(1), negative: makePiece(-1) };
}

/** 暴力凸包 + 共面合并：枚举三元组找外侧面，再按平面合并为多边形 */
function buildHull(verts: THREE.Vector3[]): Hull {
  interface Tri { i: number; j: number; k: number; normal: THREE.Vector3; d: number }
  const tris: Tri[] = [];
  const eps = 1e-7;
  for (let i = 0; i < verts.length; i++) {
    for (let j = i + 1; j < verts.length; j++) {
      for (let k = j + 1; k < verts.length; k++) {
        const a = verts[i];
        const b = verts[j];
        const c = verts[k];
        const normal = b.clone().sub(a).cross(c.clone().sub(a));
        if (normal.lengthSq() < eps) continue;
        normal.normalize();
        let sideSign = 0;
        let outer = true;
        for (let m = 0; m < verts.length; m++) {
          if (m === i || m === j || m === k) continue;
          const dd = normal.dot(verts[m].clone().sub(a));
          if (Math.abs(dd) < eps) continue;
          const s = Math.sign(dd);
          if (sideSign === 0) sideSign = s;
          else if (s !== sideSign) { outer = false; break; }
        }
        if (!outer) continue;
        // 统一为外法向
        const n = sideSign > 0 ? normal.clone().negate() : normal;
        tris.push({
          i, j: sideSign > 0 ? k : j, k: sideSign > 0 ? j : k,
          normal: n, d: n.dot(a),
        });
      }
    }
  }

  // 按平面（量化法向 + 距离）分组共面三角形
  const groups = new Map<string, Tri[]>();
  const keyOf = (t: Tri) =>
    `${t.normal.x.toFixed(5)},${t.normal.y.toFixed(5)},${t.normal.z.toFixed(5)},${t.d.toFixed(5)}`;
  for (const t of tris) {
    const key = keyOf(t);
    const arr = groups.get(key);
    if (arr) arr.push(t);
    else groups.set(key, [t]);
  }

  const faces: number[][] = [];
  for (const arr of groups.values()) {
    const n = arr[0].normal;
    const idxSet = new Set<number>();
    arr.forEach((t) => { idxSet.add(t.i); idxSet.add(t.j); idxSet.add(t.k); });
    // 面内顶点绕外法向按角度排序成 CCW 多边形
    const center = new THREE.Vector3();
    idxSet.forEach((idx) => center.add(verts[idx]));
    center.divideScalar(idxSet.size);
    const ref = verts[[...idxSet][0]].clone().sub(center).normalize();
    const u = ref;
    const v = new THREE.Vector3().crossVectors(n, u).normalize();
    const ordered = [...idxSet].sort((a, b) => {
      const pa = verts[a].clone().sub(center);
      const pb = verts[b].clone().sub(center);
      return Math.atan2(pa.dot(v), pa.dot(u)) - Math.atan2(pb.dot(v), pb.dot(u));
    });
    // 校验绕序：多边形面积向量应与外法向同向
    const poly = ordered;
    const areaN = new THREE.Vector3();
    for (let m = 0; m < poly.length; m++) {
      const p1 = verts[poly[m]];
      const p2 = verts[poly[(m + 1) % poly.length]];
      areaN.add(p1.clone().cross(p2));
    }
    if (areaN.dot(n) < 0) poly.reverse();
    faces.push(poly);
  }
  return { vertices: verts, faces };
}

function buildMesh(hull: Hull, material: THREE.Material): THREE.Mesh {
  const positions: number[] = [];
  for (const face of hull.faces) {
    // 多边形面用三角扇展开（凸多边形保证合法）
    for (let m = 1; m < face.length - 1; m++) {
      for (const idx of [face[0], face[m], face[m + 1]]) {
        const p = hull.vertices[idx];
        positions.push(p.x, p.y, p.z);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  return new THREE.Mesh(g, material);
}

function buildBody(hull: Hull, def: TargetDef, want: number, planeNormal: THREE.Vector3): CANNON.Body {
  const center = new THREE.Vector3();
  hull.vertices.forEach((v) => center.add(v));
  center.divideScalar(hull.vertices.length);

  const local = hull.vertices.map(
    (v) => new CANNON.Vec3(v.x - center.x, v.y - center.y, v.z - center.z),
  );
  const shape = new CANNON.ConvexPolyhedron({
    vertices: local,
    faces: hull.faces.map((f) => [...f]),
  });

  const vol = Math.PI * def.radius * def.radius * def.height * 0.5;
  const density = def.kind === 'bamboo' ? 700 : 350;
  const body = new CANNON.Body({
    mass: Math.max(0.05, vol * density),
    shape,
    position: new CANNON.Vec3(center.x, center.y, center.z),
    linearDamping: 0.18,
    angularDamping: 0.22,
    material: new CANNON.Material({ friction: 0.65, restitution: 0.18 }),
  });

  // 切口两截沿斜面法向互相推开，模拟刀身楔开 + 重力倾倒
  const push = 1.15;
  body.applyImpulse(
    new CANNON.Vec3(
      planeNormal.x * push * want,
      0.35 * want + 0.25,
      planeNormal.z * push * want,
    ),
    new CANNON.Vec3(0, 0, 0),
  );
  body.angularVelocity.set(0.6 * want, 0, 1.2 * want);
  return body;
}

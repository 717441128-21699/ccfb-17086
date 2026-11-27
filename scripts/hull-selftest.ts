// 斜口凸包自检：四种靶子在斜切平面下都要生成合法的 Three 网格与 cannon 凸包
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { buildCutPieces } from '../src/physics/cutGeometry';
import { targetById } from '../src/data';

for (const tid of ['tatami-dry', 'tatami-soaked', 'bamboo-green', 'bamboo-old']) {
  const def = targetById(tid);
  const mat = new THREE.MeshStandardMaterial();
  const normal = new THREE.Vector3(0.35, 0.9, 0.25).normalize();
  const point = new THREE.Vector3(0.01, 0.02, 0);
  const { positive, negative } = buildCutPieces(def, point, normal, mat);

  const pShape = positive.body.shapes[0] as CANNON.ConvexPolyhedron;
  const nShape = negative.body.shapes[0] as CANNON.ConvexPolyhedron;
  const pMeshVerts = (positive.mesh.geometry.getAttribute('position') as THREE.BufferAttribute).count;
  const nMeshVerts = (negative.mesh.geometry.getAttribute('position') as THREE.BufferAttribute).count;

  // 面索引必须全部落在顶点范围内
  const valid = (s: CANNON.ConvexPolyhedron) =>
    s.faces.every((f) => f.length >= 3 && f.every((idx) => idx >= 0 && idx < s.vertices.length));

  console.log(
    `${tid.padEnd(15)} 正截: ${String(pShape.vertices.length).padStart(2)}点/${String(pShape.faces.length).padStart(2)}面/网格${pMeshVerts}顶点 ` +
    `负截: ${String(nShape.vertices.length).padStart(2)}点/${String(nShape.faces.length).padStart(2)}面/网格${nMeshVerts}顶点 ` +
    `质量 ${positive.body.mass.toFixed(2)}/${negative.body.mass.toFixed(2)}kg ` +
    `面索引合法=${valid(pShape) && valid(nShape)}`,
  );
}

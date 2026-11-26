import * as THREE from 'three'

interface ClipVertex {
  p: THREE.Vector3
  n: THREE.Vector3
  uv: THREE.Vector2
}

function interpVertex(a: ClipVertex, b: ClipVertex, t: number): ClipVertex {
  return {
    p: a.p.clone().lerp(b.p, t),
    n: a.n.clone().lerp(b.n, t).normalize(),
    uv: a.uv.clone().lerp(b.uv, t),
  }
}

function clipPolygon(poly: ClipVertex[], plane: THREE.Plane, keepPositive: boolean): ClipVertex[] {
  const out: ClipVertex[] = []
  const eps = 1e-7
  const inside = (v: ClipVertex) => {
    const d = plane.distanceToPoint(v.p)
    return keepPositive ? d >= -eps : d <= eps
  }

  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i]
    const prev = poly[(i + poly.length - 1) % poly.length]
    const curIn = inside(cur)
    const prevIn = inside(prev)
    const dCur = plane.distanceToPoint(cur.p)
    const dPrev = plane.distanceToPoint(prev.p)

    if (curIn) {
      if (!prevIn) {
        const t = dPrev / (dPrev - dCur)
        out.push(interpVertex(prev, cur, THREE.MathUtils.clamp(t, 0, 1)))
      }
      out.push(cur)
    } else if (prevIn) {
      const t = dPrev / (dPrev - dCur)
      out.push(interpVertex(prev, cur, THREE.MathUtils.clamp(t, 0, 1)))
    }
  }
  return out
}

function pushGeometryData(vertices: ClipVertex[], positions: number[], normals: number[], uvs: number[]) {
  for (const v of vertices) {
    positions.push(v.p.x, v.p.y, v.p.z)
    normals.push(v.n.x, v.n.y, v.n.z)
    uvs.push(v.uv.x, v.uv.y)
  }
}

function buildGeometry(positions: number[], normals: number[], uvs: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  g.computeBoundingSphere()
  return g
}

function keyPoint(p: THREE.Vector3): string {
  return `${Math.round(p.x * 20000)},${Math.round(p.y * 20000)},${Math.round(p.z * 20000)}`
}

function buildCapGeometry(points: THREE.Vector3[], plane: THREE.Plane): THREE.BufferGeometry | null {
  const unique: THREE.Vector3[] = []
  const seen = new Set<string>()
  for (const p of points) {
    const k = keyPoint(p)
    if (!seen.has(k)) {
      seen.add(k)
      unique.push(p)
    }
  }
  if (unique.length < 3) return null

  const center = new THREE.Vector3()
  unique.forEach((p) => center.add(p))
  center.multiplyScalar(1 / unique.length)

  const n = plane.normal.clone().normalize()
  const helper = Math.abs(n.y) < 0.85 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)
  const u = new THREE.Vector3().crossVectors(n, helper).normalize()
  const v = new THREE.Vector3().crossVectors(n, u).normalize()

  unique.sort((a, b) => {
    const da = a.clone().sub(center)
    const db = b.clone().sub(center)
    return (
      Math.atan2(da.dot(v), da.dot(u)) -
      Math.atan2(db.dot(v), db.dot(u))
    )
  })

  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const capNormal = n

  for (let i = 1; i < unique.length - 1; i++) {
    const tri = [center, unique[i], unique[i + 1]]
    for (const p of tri) {
      positions.push(p.x, p.y, p.z)
      normals.push(capNormal.x, capNormal.y, capNormal.z)
      const rel = p.clone().sub(center)
      uvs.push(rel.dot(u) * 5.5 + 0.5, rel.dot(v) * 5.5 + 0.5)
    }
  }

  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  g.computeBoundingSphere()
  return g
}

export interface SplitHalf {
  group: THREE.Group
  capGeometry: THREE.BufferGeometry | null
}

/**
 * 用任意平面切开源几何体，返回两个带外壁和切口盖面的组。
 * 平面和源几何体必须处于同一局部坐标系。
 */
export function createSplitHalves(
  source: THREE.BufferGeometry,
  plane: THREE.Plane,
  outerMaterial: THREE.Material,
  capMaterial: THREE.Material,
): { positive: SplitHalf; negative: SplitHalf } {
  const nonIndexed = source.index ? source.toNonIndexed() : source.clone()
  const posAttr = nonIndexed.getAttribute('position') as THREE.BufferAttribute
  const normalAttr = nonIndexed.getAttribute('normal') as THREE.BufferAttribute | undefined
  const uvAttr = nonIndexed.getAttribute('uv') as THREE.BufferAttribute | undefined

  const posA: number[] = []
  const normA: number[] = []
  const uvA: number[] = []
  const posB: number[] = []
  const normB: number[] = []
  const uvB: number[] = []
  const intersections: THREE.Vector3[] = []

  const readVertex = (index: number): ClipVertex => {
    const p = new THREE.Vector3().fromBufferAttribute(posAttr, index)
    const n = normalAttr ? new THREE.Vector3().fromBufferAttribute(normalAttr, index).normalize() : new THREE.Vector3(0, 1, 0)
    const uv = uvAttr ? new THREE.Vector2().fromBufferAttribute(uvAttr, index) : new THREE.Vector2()
    return { p, n, uv }
  }

  for (let i = 0; i < posAttr.count; i += 3) {
    const tri = [readVertex(i), readVertex(i + 1), readVertex(i + 2)]
    for (let e = 0; e < 3; e++) {
      const a = tri[e]
      const b = tri[(e + 1) % 3]
      const da = plane.distanceToPoint(a.p)
      const db = plane.distanceToPoint(b.p)
      if ((da > 0 && db < 0) || (da < 0 && db > 0)) {
        const t = da / (da - db)
        intersections.push(a.p.clone().lerp(b.p, THREE.MathUtils.clamp(t, 0, 1)))
      }
    }

    const polyA = clipPolygon(tri, plane, true)
    const polyB = clipPolygon(tri, plane, false)
    for (let j = 1; j < polyA.length - 1; j++) {
      pushGeometryData([polyA[0], polyA[j], polyA[j + 1]], posA, normA, uvA)
    }
    for (let j = 1; j < polyB.length - 1; j++) {
      pushGeometryData([polyB[0], polyB[j], polyB[j + 1]], posB, normB, uvB)
    }
  }

  const capGeometry = buildCapGeometry(intersections, plane)

  const makeHalf = (
    positions: number[],
    normals: number[],
    uvs: number[],
    flipCap: boolean,
  ): SplitHalf => {
    const group = new THREE.Group()
    if (positions.length) {
      const outer = new THREE.Mesh(buildGeometry(positions, normals, uvs), outerMaterial)
      outer.castShadow = true
      outer.receiveShadow = true
      group.add(outer)
    }
    let cap: THREE.BufferGeometry | null = null
    if (capGeometry) {
      cap = capGeometry.clone()
      if (flipCap) {
        const n = cap.getAttribute('normal') as THREE.BufferAttribute
        for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i))
        n.needsUpdate = true
      }
      const capMesh = new THREE.Mesh(cap, capMaterial)
      capMesh.castShadow = true
      capMesh.receiveShadow = true
      group.add(capMesh)
    }
    return { group, capGeometry: cap }
  }

  nonIndexed.dispose()
  return {
    positive: makeHalf(posA, normA, uvA, false),
    negative: makeHalf(posB, normB, uvB, true),
  }
}

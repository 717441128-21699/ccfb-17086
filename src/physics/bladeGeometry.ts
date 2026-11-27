// 刀刃弧线几何：按刃长与反り（弧度）参数化刀身各站点
import * as THREE from 'three';
import type { SwordDef } from '../types';

export interface BladeStation {
  /** 弧长位置 0..L */
  s: number;
  /** 本地坐标刀身中心点 */
  p: THREE.Vector3;
  /** 切线（指向刀尖） */
  tangent: THREE.Vector3;
  /** 刃口朝向（垂直切线，指向凹侧） */
  edgeNormal: THREE.Vector3;
  /** 该位置刀宽 m */
  width: number;
}

/**
 * 圆弧近似刀身：弦长 = 刃长，矢高 = 反り。
 * 本地约定：刀从 x=0 延伸到 x=L，刀背凸向 +Y，刃口朝向 -Y。
 */
export function buildBladeStations(def: SwordDef, count = 32): BladeStation[] {
  const L = def.bladeLength;
  const c = Math.max(def.curvature, 1e-5);
  const R = (L * L / 4 + c * c) / (2 * c);
  const phi0 = Math.asin(Math.min(1, L / 2 / R));
  const cy = -(R - c); // 圆心在刃侧
  const stations: BladeStation[] = [];

  for (let i = 0; i < count; i++) {
    const u = i / (count - 1);
    const phi = -phi0 + 2 * phi0 * u;
    const p = new THREE.Vector3(
      L / 2 + R * Math.sin(phi),
      cy + R * Math.cos(phi),
      0,
    );
    const tangent = new THREE.Vector3(Math.cos(phi), -Math.sin(phi), 0).normalize();
    const edgeNormal = new THREE.Vector3(-Math.sin(phi), -Math.cos(phi), 0).normalize();
    // 刀宽：靠近柄处最宽，向刀尖收窄，先保留 12% 的柄区
    let width: number;
    if (u < 0.12) width = 0.0;
    else {
      const uw = (u - 0.12) / 0.88;
      width = 0.034 * (1 - Math.pow(uw, 2.2)) + 0.002;
    }
    stations.push({ s: u * L, p, tangent, edgeNormal, width });
  }
  return stations;
}

export interface WorldStation {
  p: THREE.Vector3;
  tangent: THREE.Vector3;
  edgeNormal: THREE.Vector3;
  width: number;
}

/** 本地站点变换到世界坐标 */
export function stationToWorld(
  st: BladeStation,
  base: THREE.Vector3,
  quat: THREE.Quaternion,
): WorldStation {
  return {
    p: st.p.clone().applyQuaternion(quat).add(base),
    tangent: st.tangent.clone().applyQuaternion(quat).normalize(),
    edgeNormal: st.edgeNormal.clone().applyQuaternion(quat).normalize(),
    width: st.width,
  };
}

/** 两段折线最近点对，返回各自参数 0..1 与最短距离 */
export function closestSegmentSegment(
  a1: THREE.Vector3, a2: THREE.Vector3,
  b1: THREE.Vector3, b2: THREE.Vector3,
): { ua: number; ub: number; dist: number } {
  const d1 = a2.clone().sub(a1);
  const d2 = b2.clone().sub(b1);
  const r = a1.clone().sub(b1);
  const a = d1.dot(d1);
  const e = d2.dot(d2);
  const f = d2.dot(r);
  const eps = 1e-8;
  let s: number;
  let t: number;
  if (a <= eps && e <= eps) {
    return { ua: 0, ub: 0, dist: a1.distanceTo(b1) };
  }
  if (a <= eps) {
    s = 0;
    t = Math.min(1, Math.max(0, f / e));
  } else {
    const c = d1.dot(r);
    if (e <= eps) {
      t = 0;
      s = Math.min(1, Math.max(0, -c / a));
    } else {
      const b = d1.dot(d2);
      const denom = a * e - b * b;
      s = denom > eps ? Math.min(1, Math.max(0, (b * f - c * e) / denom)) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)); }
      else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)); }
    }
  }
  const pa = a1.clone().addScaledVector(d1, s);
  const pb = b1.clone().addScaledVector(d2, t);
  return { ua: s, ub: t, dist: pa.distanceTo(pb) };
}

export function lerpStation(a: WorldStation, b: WorldStation, u: number): WorldStation {
  return {
    p: a.p.clone().lerp(b.p, u),
    tangent: a.tangent.clone().lerp(b.tangent, u).normalize(),
    edgeNormal: a.edgeNormal.clone().lerp(b.edgeNormal, u).normalize(),
    width: THREE.MathUtils.lerp(a.width, b.width, u),
  };
}

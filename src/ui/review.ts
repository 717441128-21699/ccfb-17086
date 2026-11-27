// 斩口回看页：刃筋偏差曲线、切深/阻力/能量曲线、逐靶成绩
import type { CutReport, TargetCutResult } from '../types';
import { scoreTarget } from '../physics/cutEngine';
import { targetById } from '../data';

const THRESHOLD = 12;

function linePath(
  values: { x: number; y: number }[],
  w: number, h: number,
  minY: number, maxY: number, pad = 28,
): string {
  if (values.length === 0) return '';
  const minX = values[0].x;
  const maxX = Math.max(values[values.length - 1].x, minX + 1e-3);
  return values.map((v, i) => {
    const px = pad + ((v.x - minX) / (maxX - minX)) * (w - pad * 2);
    const ny = (v.y - minY) / (maxY - minY);
    const py = h - pad - ny * (h - pad * 2);
    return `${i === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`;
  }).join(' ');
}

function chart(
  title: string,
  series: { label: string; color: string; points: { x: number; y: number }[] }[],
  minY: number, maxY: number, unit: string,
  threshold?: number,
): string {
  const w = 560;
  const h = 190;
  const pad = 30;
  const grid: string[] = [];
  for (let i = 0; i <= 4; i++) {
    const y = pad + (i / 4) * (h - pad * 2);
    const val = maxY - (i / 4) * (maxY - minY);
    grid.push(
      `<line x1="${pad}" y1="${y}" x2="${w - pad}" y2="${y}" stroke="#3a332a" stroke-width="1"/>`,
      `<text x="${pad - 6}" y="${y + 3}" fill="#8a7d6a" font-size="9" text-anchor="end">${val.toFixed(0)}</text>`,
    );
  }
  const thr = threshold !== undefined
    ? (() => {
        const ty = h - pad - ((threshold - minY) / (maxY - minY)) * (h - pad * 2);
        return `<line x1="${pad}" y1="${ty}" x2="${w - pad}" y2="${ty}" stroke="#d98b4a" stroke-width="1.5" stroke-dasharray="6 4"/>
        <text x="${w - pad}" y="${ty - 4}" fill="#d98b4a" font-size="10" text-anchor="end">理想区上限 ${threshold}${unit}</text>`;
      })()
    : '';
  const paths = series.map((s) =>
    `<path d="${linePath(s.points, w, h, minY, maxY, pad)}" fill="none" stroke="${s.color}" stroke-width="2"/>`).join('');
  const legend = series.map((s) =>
    `<span class="legend"><i style="background:${s.color}"></i>${s.label}</span>`).join('');
  return `
    <div class="chart-card">
      <div class="chart-head"><h4>${title}</h4><div class="legend-row">${legend}</div></div>
      <svg viewBox="0 0 ${w} ${h}" class="chart-svg">
        ${grid.join('')}${thr}${paths}
      </svg>
    </div>`;
}

function targetCard(r: TargetCutResult, idx: number): string {
  const def = targetById(r.targetId);
  const score = scoreTarget(r);
  const status = r.complete
    ? '<span class="tag ok">一刀两断</span>'
    : r.bent
      ? '<span class="tag bad">刀身弯曲</span>'
      : r.stuck
        ? '<span class="tag warn">卡在靶中</span>'
        : '<span class="tag">浅打</span>';
  const damage = r.damage === 'chip'
    ? '<span class="tag bad">崩口</span>'
    : r.damage === 'roll'
      ? '<span class="tag warn">卷刃</span>'
      : '<span class="tag ok">刃无伤</span>';
  const depthPct = Math.min(100, (r.depth / Math.max(r.requiredDepth, 1e-4)) * 100);
  const nodeMarks = (def.nodeZones ?? []).map((nz) => {
    const y = (1 - nz) * 100;
    return `<div class="node-mark" style="top:${y}%"></div>`;
  }).join('');

  return `
    <div class="target-card">
      <div class="target-head">
        <h4>${idx + 1}. ${r.targetName}</h4>
        <div>${status}${damage}<span class="tag score">${score} 点</span></div>
      </div>
      <div class="target-body">
        <div class="target-mini ${r.kind}">
          <div class="mini-cyl" style="--c: #${def.color.toString(16).padStart(6, '0')}">
            ${nodeMarks}
            <div class="mini-cut" style="height:${depthPct.toFixed(0)}%"></div>
          </div>
        </div>
        <div class="metrics">
          <div><span>刃筋 RMS</span><b>${r.hasujiRms.toFixed(1)}°</b><small>峰值 ${r.hasujiMax.toFixed(1)}°</small></div>
          <div><span>切深</span><b>${(r.depth * 1000).toFixed(0)} / ${(r.requiredDepth * 1000).toFixed(0)} mm</b></div>
          <div><span>斩口倾角</span><b>${r.cutAngleDeg.toFixed(1)}°</b><small>90° 为水平正斩</small></div>
          <div><span>平均阻力</span><b>${r.meanForce.toFixed(0)} N</b></div>
          ${r.kind === 'bamboo' ? `<div><span>纤维顺向度</span><b>${(r.fiberAlignment * 100).toFixed(0)}%</b></div>` : ''}
        </div>
      </div>
      ${chart(
        '刃筋偏差曲线（切入全过程）',
        [{ label: '刃筋偏差', color: '#e8c26a', points: r.samples.map((s) => ({ x: s.t, y: s.hasujiDeg })) }],
        0, Math.max(40, r.hasujiMax + 5), '°', THRESHOLD,
      )}
      ${chart(
        '切深 / 动能 / 阻力',
        [
          { label: '切深 mm', color: '#7fc48a', points: r.samples.map((s) => ({ x: s.t, y: s.depth * 1000 })) },
          { label: '剩余动能 J', color: '#82b1e8', points: r.samples.map((s) => ({ x: s.t, y: s.energyLeft })) },
          { label: '阻力 ÷100 N', color: '#e0806a', points: r.samples.map((s) => ({ x: s.t, y: s.force / 100 })) },
        ],
        0,
        Math.max(
          ...r.samples.map((s) => Math.max(s.depth * 1000, s.energyLeft, s.force / 100)),
          10,
        ) * 1.1,
        '',
      )}
      ${r.samples.some((s) => s.atNode) ? '<p class="note">⚠ 接触过程中压上竹节，刃口损伤已计入成绩。</p>' : ''}
    </div>`;
}

export function renderReview(report: CutReport): string {
  return `
    <div class="page review-page">
      <header class="page-header">
        <button class="btn ghost" data-action="back">← 返回试斩场</button>
        <h2>斩口回看</h2>
        <div class="report-score">
          <span class="big-score">${report.score}</span>
          <span class="grade">${report.grade}</span>
        </div>
      </header>
      <p class="intro">
        橙色虚线为刃筋理想区上限（${THRESHOLD}°）。偏差越过该线后，切入阻力按指数放大，
        同样挥刀速度下切深明显变浅；曲线与竹节标记可对照伤刀原因。
      </p>
      <div class="target-list">
        ${report.results.map((r, i) => targetCard(r, i)).join('')}
      </div>
    </div>`;
}

export function bindReview(root: HTMLElement, onBack: () => void): void {
  root.querySelector('[data-action="back"]')?.addEventListener('click', onBack);
}

// 刀具选择页
import { SWORDS } from '../data';
import type { SwordDef } from '../types';

function statBar(label: string, value: number, hint: string): string {
  return `
    <div class="stat">
      <span>${label}</span>
      <div class="bar"><i style="width:${(value * 100).toFixed(0)}%"></i></div>
      <small>${hint}</small>
    </div>`;
}

export function renderSwords(selectedId: string): string {
  return `
    <div class="page swords-page">
      <header class="page-header">
        <button class="btn ghost" data-action="back">← 返回</button>
        <h2>刀具选择</h2>
        <span></span>
      </header>
      <p class="intro">刃角越小越锋利；刃口硬度高则斩切利落但碰竹节崩口，硬度低则卷刃；刀背厚度决定抗侧弯能力。</p>
      <div class="sword-grid">
        ${SWORDS.map((s) => swordCard(s, s.id === selectedId)).join('')}
      </div>
    </div>`;

  function swordCard(s: SwordDef, selected: boolean): string {
    const hardnessLabel = s.edgeHardness >= 0.8 ? '硬刃（脆）' : s.edgeHardness <= 0.5 ? '软刃（韧）' : '均衡';
    return `
      <article class="sword-card ${selected ? 'selected' : ''}" data-sword="${s.id}">
        <div class="sword-kanji">${s.kanji}</div>
        <h3>${s.name}</h3>
        <p class="desc">${s.description}</p>
        <div class="stats">
          ${statBar('刃长', s.bladeLength / 1.0, `${(s.bladeLength * 1000).toFixed(0)} mm`)}
          ${statBar('反り', s.curvature / 0.032, `${(s.curvature * 1000).toFixed(1)} mm`)}
          ${statBar('锋利度', 1 - (s.edgeAngleDeg - 20) / 16, `刃角 ${s.edgeAngleDeg}°`)}
          ${statBar('刃口硬度', s.edgeHardness, hardnessLabel)}
          ${statBar('抗侧弯', Math.min(1, s.spineThickness / 0.011), `刀背 ${(s.spineThickness * 1000).toFixed(1)} mm`)}
          ${statBar('重量', s.mass / 1.8, `${s.mass.toFixed(2)} kg`)}
        </div>
        <button class="btn ${selected ? 'primary' : ''}" data-pick="${s.id}">
          ${selected ? '已装备' : '装备此刀'}
        </button>
      </article>`;
  }
}

export function bindSwords(root: HTMLElement, onPick: (id: string) => void): void {
  root.querySelectorAll<HTMLElement>('[data-pick]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.dataset.pick;
      if (id) onPick(id);
    });
  });
}

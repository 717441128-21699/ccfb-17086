// 试斩场页：3D 容器 + HUD + 靶子组合选择
import { SETUPS, swordById } from '../data';
import type { CutReport } from '../types';

export function renderDojo(
  setupId: string,
  swordId: string,
  lastReport: CutReport | null,
): string {
  const sword = swordById(swordId);
  return `
    <div class="page dojo-page">
      <nav class="topnav">
        <div class="brand">試し斬り <small>刃筋道場</small></div>
        <div class="nav-links">
          <button class="btn ghost" data-nav="swords">刀具选择</button>
          <button class="btn ghost" data-nav="exams">段位考核</button>
          ${lastReport ? '<button class="btn ghost" data-nav="review">斩口回看</button>' : ''}
        </div>
      </nav>
      <div class="dojo-layout">
        <aside class="side-panel">
          <h3>试斩组合</h3>
          <div class="setup-list">
            ${SETUPS.map((s) => `
              <button class="setup-item ${s.id === setupId ? 'active' : ''}" data-setup="${s.id}">
                <b>${s.name}</b>
                <small>${s.description}</small>
              </button>`).join('')}
          </div>
          <div class="sword-info">
            <h3>当前刀</h3>
            <p>${sword.kanji} · ${sword.name}</p>
            <small>刃角 ${sword.edgeAngleDeg}° / 硬度 ${(sword.edgeHardness * 100).toFixed(0)}%</small>
          </div>
        </aside>
        <main class="stage-wrap">
          <div id="stage" class="stage"></div>
          <div class="hud">
            <div class="hud-item"><span>刃口速度</span><b id="hud-speed">0.0</b><small>m/s</small></div>
            <div class="hud-item"><span>刃筋偏差</span><b id="hud-hasuji">0.0</b><small>度</small></div>
            <div class="hud-item"><span>剩余动能</span><b id="hud-energy">—</b><small>J</small></div>
          </div>
          <div class="hint-bar">
            按住鼠标拖拽挥刀 · 滚轮 / A·D 调整刃向 · 空格送刀 · 手柄左摇杆轨迹、右摇杆刃向、RT 送刀
          </div>
        </main>
      </div>
      <div id="result-toast" class="result-toast" hidden></div>
    </div>`;
}

export function bindDojo(
  root: HTMLElement,
  onNav: (page: string) => void,
  onSetup: (id: string) => void,
): void {
  root.querySelectorAll<HTMLElement>('[data-nav]').forEach((el) => {
    el.addEventListener('click', () => {
      const p = el.dataset.nav;
      if (p) onNav(p);
    });
  });
  root.querySelectorAll<HTMLElement>('[data-setup]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.dataset.setup;
      if (id) onSetup(id);
    });
  });
}

export function updateHud(stats: { speed: number; hasuji: number; energy: number | null }): void {
  const speed = document.getElementById('hud-speed');
  const hasuji = document.getElementById('hud-hasuji');
  const energy = document.getElementById('hud-energy');
  if (speed) speed.textContent = stats.speed.toFixed(1);
  if (hasuji) {
    hasuji.textContent = stats.hasuji.toFixed(1);
    hasuji.className = stats.hasuji > 12 ? 'warn' : stats.hasuji > 6 ? 'mid' : '';
  }
  if (energy) energy.textContent = stats.energy === null ? '—' : stats.energy.toFixed(1);
}

export function showToast(html: string): void {
  const el = document.getElementById('result-toast');
  if (!el) return;
  el.innerHTML = html;
  el.hidden = false;
  el.classList.add('show');
  window.setTimeout(() => {
    el.classList.remove('show');
  }, 4500);
}

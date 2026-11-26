import './style.css'
import { DojoGame } from './game/DojoGame'
import { EXAMS, SWORDS, TARGETS, getExam, getSword, getTarget } from './game/data'
import { storage } from './game/storage'
import type { CutRecord, ExamProgress, HudState, SwordCondition } from './game/types'
import { drawAngleDiagram, drawHasujiChart } from './ui/charts'

type Route = 'trial' | 'swords' | 'review' | 'exam'

interface ExamSlot {
  targetId: string
  count?: number
  minScore: number
  maxAngleError?: number
  status: 'pending' | 'pass' | 'fail'
  lastRecordId?: string
}

interface ExamRun {
  examId: string
  index: number
  slots: ExamSlot[]
  complete: boolean
}

interface PersistedSelection {
  swordId: string
  targetId: string
  hasujiLimit: number
  guide: boolean
}

const savedSelection = storage.loadSelected()
const state: {
  route: Route
  selection: PersistedSelection
  records: CutRecord[]
  conditions: Record<string, SwordCondition>
  exams: Record<string, ExamProgress>
  selectedRecordId: string | null
  activeExamId: string | null
  examRun: ExamRun | null
  lastRecord: CutRecord | null
} = {
  route: 'trial',
  selection: savedSelection,
  records: storage.loadRecords(),
  conditions: storage.loadConditions(),
  exams: storage.loadExams(),
  selectedRecordId: storage.loadRecords()[0]?.id ?? null,
  activeExamId: null,
  examRun: null,
  lastRecord: null,
}

let game: DojoGame | null = null
const $view = document.querySelector<HTMLDivElement>('#app')!

function persistSelection() {
  storage.saveSelected(state.selection)
}
function persistConditions() {
  storage.saveConditions(state.conditions)
}
function persistRecords() {
  storage.saveRecords(state.records)
}

function conditionOf(swordId: string): SwordCondition {
  return state.conditions[swordId]
}

function formatDate(ts: number): string {
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function statBar(label: string, value: number, display: string, tone = ''): string {
  return `
    <div class="stat-row">
      <span>${label}</span>
      <div class="bar ${tone}"><i style="width:${Math.max(0, Math.min(100, value))}%"></i></div>
      <b>${display}</b>
    </div>`
}

function navHtml(): string {
  const items: Array<[Route, string, string]> = [
    ['trial', '试斩场', '剣'],
    ['swords', '刀具选择', '刀'],
    ['review', '斩口回看', '録'],
    ['exam', '段位考核', '段'],
  ]
  return `
    <header class="topbar">
      <a class="brand" data-route="trial" href="javascript:void(0)">
        <span class="brand-mark">刃筋</span>
        <span class="brand-sub">HASUJI CUTTING LAB</span>
      </a>
      <nav class="nav-tabs">
        ${items
          .map(
            ([route, label, icon]) => `
          <button class="nav-tab ${state.route === route ? 'active' : ''}" data-route="${route}">
            <span class="nav-icon">${icon}</span>${label}
            ${route === 'review' && state.records.length ? `<em class="nav-badge">${state.records.length}</em>` : ''}
          </button>`,
          )
          .join('')}
      </nav>
    </header>`
}

function render() {
  destroyGame()
  if (state.route === 'trial') $view.innerHTML = `${navHtml()}<main class="view trial-view">${trialHtml()}</main>`
  else if (state.route === 'swords') $view.innerHTML = `${navHtml()}<main class="view">${swordsHtml()}</main>`
  else if (state.route === 'review') $view.innerHTML = `${navHtml()}<main class="view review-view">${reviewHtml()}</main>`
  else $view.innerHTML = `${navHtml()}<main class="view exam-view">${examHtml()}</main>`

  bindCommon()
  if (state.route === 'trial') mountTrial()
  if (state.route === 'review') requestAnimationFrame(drawSelectedChart)
}

function bindCommon(scope: ParentNode = $view) {
  scope.querySelectorAll<HTMLElement>('[data-route]').forEach((el) => {
    el.addEventListener('click', () => {
      const route = el.dataset.route as Route
      if (route === state.route) return
      state.route = route
      if (route !== 'trial') {
        state.activeExamId = null
        state.examRun = null
      }
      render()
    })
  })

  scope.querySelectorAll<HTMLButtonElement>('[data-action]').forEach((btn) => {
    btn.addEventListener('click', () => handleAction(btn.dataset.action!, btn.dataset))
  })

  const range = scope.querySelector<HTMLInputElement>('#hasuji-range')
  if (range) {
    range.addEventListener('input', () => {
      state.selection.hasujiLimit = Number(range.value)
      persistSelection()
      const out = document.querySelector('#hasuji-limit-value')
      if (out) out.textContent = `${range.value}°`
      game?.setHasujiLimit(Number(range.value))
    })
  }

  const guide = scope.querySelector<HTMLInputElement>('#guide-toggle')
  if (guide) {
    guide.addEventListener('change', () => {
      state.selection.guide = guide.checked
      persistSelection()
      game?.setGuide(guide.checked)
    })
  }
}

// ---------- Trial ----------

function trialHtml(): string {
  const sword = getSword(state.selection.swordId)
  const target = state.examRun ? getTarget(state.examRun.slots[state.examRun.index]?.targetId ?? state.selection.targetId) : getTarget(state.selection.targetId)
  const cond = conditionOf(sword.id)
  const exam = state.activeExamId ? getExam(state.activeExamId) : null

  return `
  <div class="trial-layout">
    <aside class="panel control-panel">
      ${
        exam && state.examRun
          ? examSidebarHtml()
          : `
      <section>
        <h2>靶子</h2>
        <div class="target-list">
          ${TARGETS.map(
            (t) => `
            <button class="target-card ${t.id === target.id ? 'selected' : ''}" data-action="select-target" data-id="${t.id}">
              <span class="target-dot" style="background:#${t.color.toString(16).padStart(6, '0')}"></span>
              <span><b>${t.name}</b><small>${t.kind.startsWith('grass') ? '草席卷' : '竹材'} · 理想 ${t.idealAngleDeg}°</small></span>
            </button>`,
          ).join('')}
        </div>
        <p class="help-text">${target.description}</p>
      </section>`
      }
      <section>
        <h2>当前刀</h2>
        <button class="sword-mini" data-route="swords">
          <strong>${sword.name}</strong><span>${sword.title} · ${sword.length.toFixed(2)}m</span>
        </button>
        ${statBar('刃口', cond.edge, `${cond.edge.toFixed(0)}`, cond.edge < 45 ? 'danger' : cond.edge < 75 ? 'warn' : 'good')}
        ${statBar('弯曲', Math.min(100, cond.permanentBend * 260), `${(cond.permanentBend * 57.3).toFixed(1)}°`, cond.permanentBend > 0.16 ? 'danger' : 'warn')}
      </section>
      <section class="settings">
        <label class="range-label">刃筋警告阈值 <b id="hasuji-limit-value">${state.selection.hasujiLimit}°</b></label>
        <input id="hasuji-range" type="range" min="8" max="25" step="1" value="${state.selection.hasujiLimit}">
        <label class="check-line"><input id="guide-toggle" type="checkbox" ${state.selection.guide ? 'checked' : ''}> 显示理想刃筋辅助线</label>
        <details class="model-note">
          <summary>切割阻力公式</summary>
          <p>β = 刀刃该点切线方向与该点瞬时速度方向的锐角。</p>
          <p>F = F<sub>材</sub> · K<sub>刃筋</sub>(β) · K<sub>纤维</sub>(θ) · K<sub>层</sub> · K<sub>水</sub> · K<sub>竹节</sub> · K<sub>刃口</sub></p>
          <p>Δs = min(vΔt·D<sub>刃筋</sub>, E<sub>刃点</sub> / max(24, F−F<sub>腕</sub>))；能量耗尽即夹刀。</p>
        </details>
        <button class="btn secondary block" data-action="reset-target">重新摆靶 / 收刀</button>
        ${state.examRun ? `<button class="btn ghost block" data-action="exit-exam">退出考核</button>` : ''}
      </section>
    </aside>

    <section class="stage-panel">
      <div id="scene-host" class="scene-host" aria-label="Three.js 试斩场"></div>
      <div class="stage-top">
        <div>
          <div class="eyebrow">${exam ? `段位考核 · ${exam.rank}` : '自由试斩'}</div>
          <h1>${target.name}</h1>
        </div>
        <div class="stage-badges">
          <span id="hud-state" class="hud-pill">准备</span>
          <span id="hud-fps" class="hud-pill subtle">60 fps</span>
        </div>
      </div>
      <div class="telemetry">
        <div class="beta-gauge">
          <span>刃筋偏差 β</span>
          <strong id="hud-beta">0.0°</strong>
          <div class="bar big"><i id="hud-beta-bar"></i><b class="limit-mark" style="left:${(state.selection.hasujiLimit / 60) * 100}%"></b></div>
          <small>刀刃该点方向 vs 该点速度方向</small>
        </div>
        <div class="metric-grid">
          <div><span>刃点速度</span><b id="hud-speed">0.0 m/s</b></div>
          <div><span>切入深度</span><b id="hud-depth">0%</b></div>
          <div><span>刃点动能</span><b id="hud-energy">0.0 J</b></div>
          <div><span>切割阻力</span><b id="hud-resistance">0 N</b></div>
          <div><span>侧向力</span><b id="hud-side">0 N</b></div>
          <div><span>刀身弯度</span><b id="hud-bend">0.0°</b></div>
        </div>
      </div>
      <div id="hud-message" class="hud-message">移动鼠标或左摇杆挥刀；按住左键 / RT 可加强送刀。</div>
      <div class="control-hint">
        <span><kbd>鼠标</kbd> 轨迹挥刀</span>
        <span><kbd>左键</kbd> 加强送刀</span>
        <span><kbd>Q</kbd><kbd>E</kbd> 手腕微调</span>
        <span><kbd>手柄</kbd> 左摇杆轨迹 / 右摇杆腕角 / RT</span>
      </div>
      <div id="result-slot" class="result-slot"></div>
    </section>
  </div>`
}

function examSidebarHtml(): string {
  const run = state.examRun!
  const exam = getExam(run.examId)!
  return `
    <section class="exam-running">
      <h2>${exam.rank} · ${exam.title}</h2>
      <p>${exam.description}</p>
      <div class="slot-list">
        ${run.slots
          .map((s, i) => {
            const t = getTarget(s.targetId)
            const icon = s.status === 'pass' ? '✓' : s.status === 'fail' ? '!' : i === run.index ? '●' : '○'
            return `<div class="slot ${s.status} ${i === run.index ? 'current' : ''}">
              <b>${icon}</b><span>${t.name}<small>≥${s.minScore}分${s.maxAngleError ? ` · 角差≤${s.maxAngleError}°` : ''}</small></span>
            </div>`
          })
          .join('')}
      </div>
    </section>`
}

function mountTrial() {
  const host = document.querySelector<HTMLDivElement>('#scene-host')
  if (!host) return
  const sword = getSword(state.selection.swordId)
  const target = state.examRun ? getTarget(state.examRun.slots[state.examRun.index]?.targetId ?? state.selection.targetId) : getTarget(state.selection.targetId)

  game = new DojoGame({
    container: host,
    sword,
    target,
    condition: conditionOf(sword.id),
    hasujiLimit: state.selection.hasujiLimit,
    guide: state.selection.guide,
    examId: state.activeExamId,
    onHud: updateHud,
    onMessage: (message) => {
      const el = document.querySelector('#hud-message')
      if (el) el.textContent = message
    },
    onConditionChange: (cond) => {
      state.conditions[sword.id] = { ...cond }
      persistConditions()
    },
    onFinalized: handleFinalized,
  })
}

function destroyGame() {
  game?.dispose()
  game = null
}

function updateHud(h: HudState) {
  const set = (id: string, text: string) => {
    const el = document.querySelector(`#${id}`)
    if (el) el.textContent = text
  }
  set('hud-beta', `${h.betaDeg.toFixed(1)}°`)
  set('hud-speed', `${h.speed.toFixed(1)} m/s`)
  const pct = Math.round((h.depth / Math.max(0.001, h.requiredDepth)) * 100)
  set('hud-depth', `${clampText(pct)}% (${h.depth.toFixed(2)}m)`)
  set('hud-energy', `${h.energy.toFixed(1)} J`)
  set('hud-resistance', `${Math.round(h.resistance)} N`)
  set('hud-side', `${Math.round(h.sideForce)} N`)
  set('hud-bend', `${(h.bend * 57.3).toFixed(1)}°`)
  set('hud-fps', `${h.fps} fps`)
  const betaBar = document.querySelector<HTMLElement>('#hud-beta-bar')
  if (betaBar) {
    betaBar.style.width = `${Math.min(100, (h.betaDeg / 60) * 100)}%`
    betaBar.className = h.betaDeg > state.selection.hasujiLimit + 8 ? 'danger' : h.betaDeg > state.selection.hasujiLimit ? 'warn' : 'good'
  }
  const stateEl = document.querySelector('#hud-state')
  if (stateEl) {
    stateEl.textContent = h.stuck ? '夹刀 / 卡住' : h.active ? '切入中' : h.ready ? '准备' : '已断开'
    stateEl.className = `hud-pill ${h.stuck ? 'bad' : h.active ? 'active' : ''}`
  }
}

function clampText(v: number) {
  return Math.max(0, Math.min(100, v))
}

function handleFinalized(record: CutRecord) {
  state.lastRecord = record
  state.records.unshift(record)
  state.records = state.records.slice(0, 100)
  state.selectedRecordId = record.id
  persistRecords()

  let examFeedback: { pass: boolean; slot?: ExamSlot; examPassed?: boolean } | null = null
  if (state.examRun && state.activeExamId === record.examId) {
    const run = state.examRun
    const slot = run.slots[run.index]
    if (slot) {
      const targetMatch = record.targetId === slot.targetId
      const pass = targetMatch && record.success && record.score >= slot.minScore && (slot.maxAngleError == null || record.angleErrorDeg <= slot.maxAngleError)
      slot.status = pass ? 'pass' : 'fail'
      slot.lastRecordId = record.id
      examFeedback = { pass, slot }
      if (pass && run.slots.every((s) => s.status === 'pass')) {
        run.complete = true
        const exam = getExam(run.examId)!
        const best = Math.max(...run.slots.map((s) => state.records.find((r) => r.id === s.lastRecordId)?.score ?? 0))
        state.exams[run.examId] = { passed: true, bestScore: best, date: Date.now() }
        storage.saveExams(state.exams)
        examFeedback.examPassed = true
      }
    }
  }

  renderResultCard(record, examFeedback)
  updateExamSidebarOnly()
}

function updateExamSidebarOnly() {
  if (!state.examRun) return
  const aside = document.querySelector<HTMLElement>('.control-panel')
  if (aside && state.activeExamId) {
    aside.innerHTML = examSidebarHtml() + settingsOnlyHtml()
    bindCommon(aside)
  }
}

function settingsOnlyHtml() {
  return `
  <section class="settings">
    <label class="range-label">刃筋警告阈值 <b id="hasuji-limit-value">${state.selection.hasujiLimit}°</b></label>
    <input id="hasuji-range" type="range" min="8" max="25" step="1" value="${state.selection.hasujiLimit}">
    <label class="check-line"><input id="guide-toggle" type="checkbox" ${state.selection.guide ? 'checked' : ''}> 显示理想刃筋辅助线</label>
    <button class="btn secondary block" data-action="reset-target">重新摆靶 / 收刀</button>
    <button class="btn ghost block" data-action="exit-exam">退出考核</button>
  </section>`
}

function renderResultCard(record: CutRecord, examFeedback: { pass: boolean; examPassed?: boolean } | null) {
  const slot = document.querySelector<HTMLDivElement>('#result-slot')
  if (!slot) return
  const success = record.success
  const tone = success ? (record.score >= 82 ? 'great' : 'good') : 'bad'
  let primary = `<button class="btn primary" data-action="next-cut">重新摆靶</button>`
  if (state.examRun && examFeedback) {
    if (examFeedback.examPassed) primary = `<button class="btn primary" data-action="finish-exam">查看段位</button>`
    else if (examFeedback.pass) primary = `<button class="btn primary" data-action="next-cut">下一靶 →</button>`
    else primary = `<button class="btn primary danger" data-action="retry-cut">按考核要求重试</button>`
  }
  slot.innerHTML = `
    <div class="result-card ${tone}">
      <div class="result-grade">${record.grade}<strong>${record.score}</strong><small>SCORE</small></div>
      <div class="result-body">
        <h3>${success ? '斩开了' : '没有斩开'} · ${getSword(record.swordId).name} vs ${getTarget(record.targetId).name}</h3>
        <p>${record.comment}</p>
        <div class="result-metrics">
          <span>平均刃筋 <b>${record.avgBetaDeg.toFixed(1)}°</b></span>
          <span>峰值 <b>${record.maxBetaDeg.toFixed(1)}°</b></span>
          <span>超阈值帧功 <b>${(record.overLimitRatio * 100).toFixed(0)}%</b></span>
          <span>斩口角差 <b>${record.angleErrorDeg.toFixed(1)}°</b></span>
          <span>深度 <b>${(record.depthReached / record.requiredDepth * 100).toFixed(0)}%</b></span>
          <span>崩/卷 <b>${record.chipDamage.toFixed(1)} / ${record.rollDamage.toFixed(1)}</b></span>
        </div>
        ${examFeedback && !examFeedback.examPassed ? `<div class="exam-feedback ${examFeedback.pass ? 'pass' : 'fail'}">${examFeedback.pass ? '这一刀达到考核标准。' : '这一刀未达到当前段位标准，请调整刃筋或斜顺纤维后重试。'}</div>` : ''}
        ${examFeedback?.examPassed ? `<div class="exam-feedback pass">全部目标通过，段位已记录。</div>` : ''}
        <div class="result-actions">
          ${primary}
          <button class="btn secondary" data-action="review-record" data-id="${record.id}">回看刃筋曲线</button>
          <button class="btn ghost" data-action="reset-target">收刀重摆</button>
        </div>
      </div>
    </div>`
  slot.querySelectorAll<HTMLButtonElement>('[data-action]').forEach((btn) => btn.addEventListener('click', () => handleAction(btn.dataset.action!, btn.dataset)))
}

// ---------- Swords page ----------

function swordsHtml(): string {
  return `
  <section class="page-head">
    <h1>刀具选择</h1>
    <p>四把虚构试斩刀。硬度、刃角、弧度和刀身刚度都会进入切割计算；刃口受伤后可研磨校正。</p>
  </section>
  <div class="sword-grid">
    ${SWORDS.map((s) => {
      const c = conditionOf(s.id)
      const selected = s.id === state.selection.swordId
      return `
      <article class="sword-card ${selected ? 'selected' : ''}">
        <div class="sword-art" style="--blade: #${s.color.toString(16).padStart(6, '0')}">
          <svg viewBox="0 0 360 120" aria-hidden="true">
            <path d="M28 70 C110 66, 220 48, 334 28 C245 67, 145 82, 34 82 Z" fill="url(#steel-${s.id})" stroke="rgba(255,255,255,.45)"/>
            <defs><linearGradient id="steel-${s.id}" x1="0" x2="1"><stop offset="0" stop-color="#7d8790"/><stop offset=".5" stop-color="#f2f7fb"/><stop offset="1" stop-color="#8fa0ad"/></linearGradient></defs>
            <rect x="18" y="67" width="34" height="13" rx="5" fill="#241713"/>
            <rect x="48" y="61" width="8" height="25" rx="2" fill="#6b4a22"/>
            ${Array.from({ length: 5 }, (_, i) => `<line x1="${22 + i * 6}" y1="67" x2="${25 + i * 6}" y2="80" stroke="${'#' + s.color.toString(16).padStart(6, '0')}" stroke-width="2"/>`).join('')}
          </svg>
          ${selected ? '<span class="selected-tag">当前使用</span>' : ''}
        </div>
        <div class="sword-card-body">
          <div class="title-row"><h2>${s.name}</h2><span>${s.title}</span></div>
          <p class="school">${s.school}</p>
          <p>${s.description}</p>
          <div class="traits">${s.traits.map((t) => `<i>${t}</i>`).join('')}</div>
          <div class="sword-stats">
            ${statBar('刃长', (s.length / 0.9) * 100, `${s.length.toFixed(2)}m`)}
            ${statBar('质量', (s.mass / 1.6) * 100, `${s.mass.toFixed(2)}kg`)}
            ${statBar('薄刃', 100 - s.edgeAngleDeg * 2.2, `${s.edgeAngleDeg}°`)}
            ${statBar('硬度', (s.edgeHardness / 65) * 100, `HRC${s.edgeHardness}`)}
            ${statBar('抗弯', (s.flexRigidity / 170) * 100, `${s.flexRigidity}`)}
          </div>
          <div class="condition-grid">
            <span>刃硬 <b>HRC${s.edgeHardness}</b></span>
            <span>栋硬 <b>HRC${s.spineHardness}</b></span>
            <span>心硬 <b>HRC${s.coreHardness}</b></span>
            <span>抗弯 <b>${s.flexRigidity}</b></span>
          </div>
          <div class="condition-grid">
            <span>刃口 <b>${c.edge.toFixed(0)}%</b></span>
            <span>崩口 <b>${c.chips.toFixed(1)}</b></span>
            <span>卷刃 <b>${c.rolls.toFixed(1)}</b></span>
            <span>永久弯 <b>${(c.permanentBend * 57.3).toFixed(1)}°</b></span>
          </div>
          <div class="card-actions">
            <button class="btn ${selected ? 'secondary' : 'primary'}" data-action="select-sword" data-id="${s.id}">${selected ? '已选择' : '选择此刀'}</button>
            <button class="btn ghost" data-action="repair-sword" data-id="${s.id}">研磨校正</button>
          </div>
        </div>
      </article>`
    }).join('')}
  </div>`
}

// ---------- Review ----------

function reviewHtml(): string {
  const record = state.records.find((r) => r.id === state.selectedRecordId) ?? state.records[0] ?? null
  if (!record) {
    return `
    <section class="page-head"><h1>斩口回看</h1><p>还没有斩切记录。去试斩场挥第一刀。</p>
      <button class="btn primary" data-route="trial">前往试斩场</button>
    </section>
    <div class="empty-chart"><div>β</div><p>每一帧的刃筋偏差、速度、阻力和斩口角度都会保存在这里。</p></div>`
  }
  state.selectedRecordId = record.id
  const sword = getSword(record.swordId)
  const target = getTarget(record.targetId)
  return `
  <section class="page-head review-head">
    <div><h1>斩口回看</h1><p>${formatDate(record.date)} · ${sword.name} × ${target.name}${record.examId ? ` · ${getExam(record.examId)?.rank ?? '考核'}` : ''}</p></div>
    <button class="btn ghost danger-text" data-action="clear-records">清空记录</button>
  </section>
  <div class="review-layout">
    <aside class="panel record-list">
      ${state.records
        .map(
          (r) => `
        <button class="record-item ${r.id === record.id ? 'active' : ''}" data-action="select-record" data-id="${r.id}">
          <span class="record-grade ${r.success ? 'pass' : 'fail'}">${r.grade}</span>
          <span class="record-main"><b>${getSword(r.swordId).name} · ${getTarget(r.targetId).name}</b><small>${formatDate(r.date)} · β均 ${r.avgBetaDeg.toFixed(1)}° · 角差 ${r.angleErrorDeg.toFixed(1)}°</small></span>
          <strong>${r.score}</strong>
        </button>`,
        )
        .join('')}
    </aside>
    <section class="panel review-detail">
      <div class="review-summary">
        <div class="score-seal ${record.success ? '' : 'fail'}">${record.grade}<strong>${record.score}</strong></div>
        <div class="score-bars">
          ${statBar('刃筋', record.hasujiScore, `${record.hasujiScore}`)}
          ${statBar('角度', record.angleScore, `${record.angleScore}`)}
          ${statBar('干净度', record.cleanScore, `${record.cleanScore}`)}
        </div>
      </div>
      <p class="review-comment">${record.comment}</p>
      <div class="charts-row">
        <div class="chart-card grow">
          <h3>切入过程刃筋偏差曲线</h3>
          <canvas id="beta-chart"></canvas>
        </div>
        <div class="chart-card angle-card">
          <h3>斩口角度</h3>
          <canvas id="angle-canvas"></canvas>
        </div>
      </div>
      <div class="review-meta">
        <div><span>平均 β</span><b>${record.avgBetaDeg.toFixed(2)}°</b></div>
        <div><span>最大 β</span><b>${record.maxBetaDeg.toFixed(2)}°</b></div>
        <div><span>超阈值比例</span><b>${(record.overLimitRatio * 100).toFixed(1)}%</b></div>
        <div><span>平均速度</span><b>${record.avgSpeed.toFixed(2)} m/s</b></div>
        <div><span>切入深度</span><b>${(record.depthReached / record.requiredDepth * 100).toFixed(0)}%</b></div>
        <div><span>滞刀次数</span><b>${record.stallCount}</b></div>
        <div><span>崩口伤害</span><b>${record.chipDamage.toFixed(1)}</b></div>
        <div><span>卷刃伤害</span><b>${record.rollDamage.toFixed(1)}</b></div>
      </div>
    </section>
  </div>`
}

function drawSelectedChart() {
  const record = state.records.find((r) => r.id === state.selectedRecordId)
  if (!record) return
  const beta = document.querySelector<HTMLCanvasElement>('#beta-chart')
  const angle = document.querySelector<HTMLCanvasElement>('#angle-canvas')
  if (beta) drawHasujiChart(beta, record, state.selection.hasujiLimit)
  if (angle) drawAngleDiagram(angle, record)
}

// ---------- Exam page ----------

function examHtml(): string {
  return `
  <section class="page-head"><h1>段位考核</h1><p>按靶子、分数和斩口角度完成连续试斩。通过记录保存在本机。</p></section>
  <div class="exam-grid">
    ${EXAMS.map((exam) => {
      const progress = state.exams[exam.id]
      return `
      <article class="exam-card" style="--accent:${exam.accent}">
        <div class="exam-rank">${exam.rank}</div>
        <h2>${exam.title}</h2>
        <p>${exam.description}</p>
        <div class="exam-reqs">
          ${exam.requirements
            .map(
              (r) => `<div><b>${r.count}× ${getTarget(r.targetId).name}</b><span>≥${r.minScore} 分${r.maxAngleError ? ` · 角度误差 ≤${r.maxAngleError}°` : ''}</span></div>`,
            )
            .join('')}
          <div><b>平均参考线</b><span>${exam.passAverage} 分</span></div>
        </div>
        <div class="exam-progress">${progress?.passed ? `已通过 · 最佳 ${progress.bestScore} · ${formatDate(progress.date)}` : progress?.bestScore ? `最佳 ${progress.bestScore}，尚未通过` : '尚未考核'}</div>
        <button class="btn primary block" data-action="start-exam" data-id="${exam.id}">${progress?.passed ? '再次挑战' : '开始考核'}</button>
      </article>`
    }).join('')}
  </div>`
}

// ---------- Actions ----------

function handleAction(action: string, dataset: DOMStringMap) {
  const id = dataset.id
  switch (action) {
    case 'select-sword':
      if (id) {
        state.selection.swordId = id
        persistSelection()
        render()
      }
      break
    case 'repair-sword':
      if (id) {
        state.conditions[id] = { edge: 100, permanentBend: 0, chips: 0, rolls: 0, cuts: state.conditions[id]?.cuts ?? 0 }
        persistConditions()
        render()
      }
      break
    case 'select-target':
      if (id && !state.examRun) {
        state.selection.targetId = id
        persistSelection()
        game?.setTarget(getTarget(id))
        document.querySelectorAll('.target-card').forEach((c) => c.classList.toggle('selected', c.getAttribute('data-id') === id))
        const topH1 = document.querySelector('.stage-top h1')
        if (topH1) topH1.textContent = getTarget(id).name
      }
      break
    case 'reset-target':
      document.querySelector('#result-slot')!.innerHTML = ''
      state.lastRecord = null
      game?.resetTarget()
      break
    case 'next-cut':
      advanceExamOrReset(false)
      break
    case 'retry-cut':
      advanceExamOrReset(true)
      break
    case 'start-exam':
      if (id) startExam(id)
      break
    case 'exit-exam':
      state.activeExamId = null
      state.examRun = null
      render()
      break
    case 'finish-exam':
      state.route = 'exam'
      state.activeExamId = null
      state.examRun = null
      render()
      break
    case 'review-record':
      if (id) {
        state.selectedRecordId = id
        state.route = 'review'
        render()
      }
      break
    case 'select-record':
      if (id) {
        state.selectedRecordId = id
        render()
      }
      break
    case 'clear-records':
      state.records = []
      state.selectedRecordId = null
      storage.saveRecords([])
      render()
      break
  }
}

function startExam(examId: string) {
  const exam = getExam(examId)
  if (!exam) return
  const slots: ExamSlot[] = exam.requirements.flatMap((r) =>
    Array.from({ length: r.count }, () => ({
      targetId: r.targetId,
      minScore: r.minScore,
      maxAngleError: r.maxAngleError,
      status: 'pending' as const,
    })),
  )
  state.activeExamId = examId
  state.examRun = { examId, index: 0, slots, complete: false }
  state.route = 'trial'
  render()
}

function advanceExamOrReset(retry: boolean) {
  const slotEl = document.querySelector('#result-slot')
  if (slotEl) slotEl.innerHTML = ''
  if (!state.examRun) {
    game?.resetTarget()
    return
  }
  const run = state.examRun
  if (run.complete) {
    state.route = 'exam'
    state.activeExamId = null
    state.examRun = null
    render()
    return
  }
  const current = run.slots[run.index]
  if (!retry && current?.status === 'pass' && run.index < run.slots.length - 1) {
    run.index += 1
  }
  const targetId = run.slots[run.index]?.targetId ?? state.selection.targetId
  game?.setTarget(getTarget(targetId))
  updateExamSidebarOnly()
}

// initial render
render()

// 应用入口：页面路由、游戏生命周期、考核联动
import './styles.css';
import type { CutReport } from './types';
import { SWORDS, EXAMS, swordById } from './data';
import { GameScene } from './three/gameScene';
import { bindDojo, renderDojo, showToast, updateHud } from './ui/dojo';
import { bindSwords, renderSwords } from './ui/swords';
import { bindReview, renderReview } from './ui/review';
import {
  bindExams, evaluateExam, loadRecords, renderExams, saveRecord, type ExamRecord,
} from './ui/exams';
import { scoreTarget } from './physics/cutEngine';

type Page = 'dojo' | 'swords' | 'review' | 'exams';

class App {
  private root = document.getElementById('app')!;
  private swordId = SWORDS[0].id;
  private setupId = 'setup-single-tatami';
  private activeExamId: string | null = null;
  private lastReport: CutReport | null = null;
  private game: GameScene | null = null;
  private records: ExamRecord[] = loadRecords();

  start(): void {
    this.goto('dojo');
  }

  private goto(page: Page): void {
    this.teardownGame();
    this.root.innerHTML = '';
    switch (page) {
      case 'dojo': this.enterDojo(); break;
      case 'swords': this.enterSwords(); break;
      case 'review': this.enterReview(); break;
      case 'exams': this.enterExams(); break;
    }
  }

  private enterDojo(): void {
    this.root.innerHTML = renderDojo(this.setupId, this.swordId, this.lastReport);
    bindDojo(
      this.root,
      (p) => this.goto(p as Page),
      (id) => {
        this.setupId = id;
        this.game?.switchSetup(id);
        this.refreshSetupButtons();
      },
    );
    const stage = document.getElementById('stage')!;
    this.game = new GameScene(stage, swordById(this.swordId), this.setupId, {
      onStats: updateHud,
      onReport: (report) => this.handleReport(report),
    });
    this.game.start();
  }

  private refreshSetupButtons(): void {
    this.root.querySelectorAll<HTMLElement>('[data-setup]').forEach((el) => {
      el.classList.toggle('active', el.dataset.setup === this.setupId);
    });
  }

  private enterSwords(): void {
    this.root.innerHTML = renderSwords(this.swordId);
    bindSwords(this.root, (id) => {
      this.swordId = id;
      this.enterSwords();
    });
  }

  private enterReview(): void {
    if (!this.lastReport) { this.goto('dojo'); return; }
    this.root.innerHTML = renderReview(this.lastReport);
    bindReview(this.root, () => this.goto('dojo'));
  }

  private enterExams(): void {
    this.root.innerHTML = renderExams(this.activeExamId, this.swordId, this.records);
    bindExams(
      this.root,
      (examId) => {
        const exam = EXAMS.find((e) => e.id === examId)!;
        this.activeExamId = examId;
        this.setupId = exam.setupId;
        this.goto('dojo');
      },
      () => this.goto('dojo'),
    );
  }

  private handleReport(report: CutReport): void {
    this.lastReport = report;
    const sword = swordById(report.swordId);

    if (this.activeExamId) {
      const exam = EXAMS.find((e) => e.id === this.activeExamId)!;
      const verdict = evaluateExam(this.activeExamId, report);
      saveRecord({
        examId: this.activeExamId,
        passed: verdict.passed,
        score: report.score,
        grade: report.grade,
        date: Date.now(),
      });
      this.records = loadRecords();
      showToast(`
        <h3>${verdict.passed ? '✅ 考核合格' : '❌ 考核未通过'} — ${exam.rankName}</h3>
        ${verdict.reasons.map((r) => `<div class="row"><span>${r}</span></div>`).join('')}
        <div class="row"><span>本次得分</span><b>${report.score}（${report.grade}）</b></div>
        <button class="btn primary" style="margin-top:10px;width:100%" data-toast-review>查看斩口回看</button>
      `);
      const btn = document.querySelector('[data-toast-review]');
      btn?.addEventListener('click', () => this.goto('review'));
      if (verdict.passed) this.activeExamId = null;
      return;
    }

    const rows = report.results.map((r) => `
      <div class="row">
        <span>${r.targetName}${r.complete ? ' ✓' : r.stuck ? ' 卡' : ''}${r.damage !== 'none' ? ` · ${r.damage === 'chip' ? '崩口' : '卷刃'}` : ''}</span>
        <b>${scoreTarget(r)} 点 / 刃筋 ${r.hasujiRms.toFixed(1)}°</b>
      </div>`).join('');
    showToast(`
      <h3>${report.grade} — ${report.score} 点 <small style="color:var(--muted)">${sword.kanji}</small></h3>
      ${rows}
      <button class="btn primary" style="margin-top:10px;width:100%" data-toast-review>查看斩口回看</button>
    `);
    document.querySelector('[data-toast-review]')?.addEventListener('click', () => this.goto('review'));
  }

  private teardownGame(): void {
    this.game?.dispose();
    this.game = null;
  }
}

new App().start();

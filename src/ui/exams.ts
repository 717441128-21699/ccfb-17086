// 段位考核页
import { EXAMS, setupById, swordById } from '../data';
import type { CutReport } from '../types';

export interface ExamRecord {
  examId: string;
  passed: boolean;
  score: number;
  grade: string;
  date: number;
}

const STORE_KEY = 'tameshigiri-exam-records';

export function loadRecords(): ExamRecord[] {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY) ?? '[]') as ExamRecord[];
  } catch {
    return [];
  }
}

export function saveRecord(rec: ExamRecord): void {
  const all = loadRecords();
  all.unshift(rec);
  localStorage.setItem(STORE_KEY, JSON.stringify(all.slice(0, 30)));
}

export function isExamPassed(examId: string, records: ExamRecord[]): boolean {
  return records.some((r) => r.examId === examId && r.passed);
}

export function evaluateExam(examId: string, report: CutReport): { passed: boolean; reasons: string[] } {
  const exam = EXAMS.find((e) => e.id === examId)!;
  const reasons: string[] = [];
  let passed = true;
  if (report.score < exam.passScore) {
    passed = false;
    reasons.push(`总分 ${report.score}，合格线 ${exam.passScore}`);
  }
  if (exam.requireClean) {
    const bad = report.results.find((r) => r.stuck || r.bent || r.damage !== 'none' || !r.complete);
    if (bad) {
      passed = false;
      reasons.push(`「${bad.targetName}」未达成干净斩开（卡刀/弯刃/伤刃/未断）`);
    }
  }
  if (examId === 'exam-masters') {
    const worstRms = Math.max(...report.results.map((r) => r.hasujiRms));
    if (worstRms >= 8) {
      passed = false;
      reasons.push(`刃筋 RMS 最差 ${worstRms.toFixed(1)}°，要求低于 8°`);
    }
  }
  if (passed) reasons.push('全部考核要求达成');
  return { passed, reasons };
}

export function renderExams(
  activeExamId: string | null,
  swordId: string,
  records: ExamRecord[],
): string {
  const sword = swordById(swordId);
  return `
    <div class="page exams-page">
      <header class="page-header">
        <button class="btn ghost" data-action="back">← 返回试斩场</button>
        <h2>段位考核</h2>
        <span></span>
      </header>
      <p class="intro">
        选定考核后回到试斩场，以 <b>${sword.kanji}・${sword.name}</b> 完成指定构型。
        一刀定胜负，斩完自动判定；合格记录保存在本机。
      </p>
      <div class="exam-list">
        ${EXAMS.map((e, i) => {
          const setup = setupById(e.setupId);
          const passed = isExamPassed(e.id, records);
          const active = e.id === activeExamId;
          return `
            <article class="exam-card ${active ? 'active' : ''} ${passed ? 'passed' : ''}">
              <div class="exam-rank">${e.rankName}</div>
              <div class="exam-body">
                <p>${e.description}</p>
                <div class="exam-meta">
                  <span>构型：${setup.name}</span>
                  <span>合格线：${e.passScore} 分</span>
                  ${e.requireClean ? '<span>要求：无伤干净斩</span>' : ''}
                </div>
              </div>
              <div class="exam-side">
                ${passed ? '<span class="tag ok">合格済</span>' : '<span class="tag">未取得</span>'}
                <button class="btn ${active ? 'primary' : ''}" data-exam="${e.id}">
                  ${active ? '考核中…' : `受验 ${i + 1}`}
                </button>
              </div>
            </article>`;
        }).join('')}
      </div>
    </div>`;
}

export function bindExams(root: HTMLElement, onPick: (examId: string) => void, onBack: () => void): void {
  root.querySelector('[data-action="back"]')?.addEventListener('click', onBack);
  root.querySelectorAll<HTMLElement>('[data-exam]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.dataset.exam;
      if (id) onPick(id);
    });
  });
}

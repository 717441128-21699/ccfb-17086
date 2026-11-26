import { defaultConditions } from './data'
import type { CutRecord, ExamProgress, SwordCondition } from './types'

const RECORDS_KEY = 'hasuji.records.v1'
const CONDITIONS_KEY = 'hasuji.conditions.v1'
const SELECTED_KEY = 'hasuji.selected.v1'
const EXAMS_KEY = 'hasuji.exams.v1'
const SETTINGS_KEY = 'hasuji.settings.v1'

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    return { ...fallback, ...JSON.parse(raw) } as T
  } catch {
    return fallback
  }
}

function readList<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T[]) : []
  } catch {
    return []
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* 存储不可用时仍可游玩 */
  }
}

export const storage = {
  loadRecords(): CutRecord[] {
    return readList<CutRecord>(RECORDS_KEY).sort((a, b) => b.date - a.date).slice(0, 100)
  },
  saveRecords(records: CutRecord[]) {
    write(RECORDS_KEY, records.slice(0, 40))
  },
  loadConditions(): Record<string, SwordCondition> {
    const defaults = defaultConditions()
    const saved = read<Record<string, Partial<SwordCondition>>>(CONDITIONS_KEY, {})
    for (const id of Object.keys(defaults)) {
      Object.assign(defaults[id], saved[id] ?? {})
    }
    return defaults
  },
  saveConditions(value: Record<string, SwordCondition>) {
    write(CONDITIONS_KEY, value)
  },
  loadSelected(): { swordId: string; targetId: string; hasujiLimit: number; guide: boolean } {
    return read(SELECTED_KEY, {
      swordId: 'seiran',
      targetId: 'dry-maki',
      hasujiLimit: 15,
      guide: true,
    })
  },
  saveSelected(value: { swordId: string; targetId: string; hasujiLimit: number; guide: boolean }) {
    write(SELECTED_KEY, value)
  },
  loadExams(): Record<string, ExamProgress> {
    return read(EXAMS_KEY, {})
  },
  saveExams(value: Record<string, ExamProgress>) {
    write(EXAMS_KEY, value)
  },
}

// 목표 범위(성경 어디부터 어디까지) 계산 — 서버(기존 FastAPI)의 resolve_scope·scope_metrics 를
// 그대로 옮겼다. 저장은 scope_preset + scope_spec(JSON) 로 하고, 화면에는 펼친 결과를 준다.
import type { GoalScope, GoalScopeInput, GoalScopePoint } from './types';
import type { BookMeta } from './catalog';
import { tpl, bi } from "../lib/i18n";

export type ScopeSpec = {
  book_ids?: string[] | null;
  start?: { book_id: string; chapter: number } | null;
  end?: { book_id: string; chapter: number } | null;
} | null;

export type ResolvedScope = GoalScope & {
  /** 권별로 포함되는 장 범위(양끝 포함) — 진행률 계산에 쓴다. */
  ranges: Record<string, [number, number]>;
};

const PRESET_LABEL: Record<string, { ko: string; en: string }> = {
  all: { ko: '성경 전체', en: 'Whole Bible' },
  old: { ko: '구약', en: 'Old Testament' },
  new: { ko: '신약', en: 'New Testament' },
};

/** 고른 범위 이름 — 영어 화면이면 영어로. */
function presetLabel(preset: string): string {
  const label = PRESET_LABEL[preset] ?? PRESET_LABEL.all;
  return bi(label.ko, label.en);
}

/** 성경 이름 — 영어 화면이면 영어 이름. */
function bookLabel(book: BookMeta): string {
  return bi(book.name_ko, book.name_en);
}

function point(books: BookMeta[], spec?: { book_id: string; chapter: number } | null): GoalScopePoint | null {
  if (!spec) return null;
  const book = books.find((item) => item.id === spec.book_id);
  if (!book) return null;
  return { book_id: book.id, book_name: bookLabel(book), chapter: Number(spec.chapter) || 1 };
}

function rangeSummary(books: BookMeta[], start: GoalScopePoint | null, end: GoalScopePoint | null, ids: string[]): string {
  if (start && end) return tpl`${start.book_name} ${start.chapter}장 ~ ${end.book_name} ${end.chapter}장`;
  // 여러 권을 골랐을 때도 "외 N권"으로 줄이지 않고 고른 권 이름을 모두 적는다(정경 순서).
  return books
    .filter((book) => ids.includes(book.id))
    .map((book) => bookLabel(book))
    .join(' · ');
}

export function resolveScope(books: BookMeta[], presetInput: string, spec: ScopeSpec): ResolvedScope {
  const preset = ['all', 'old', 'new', 'custom'].includes(presetInput) ? presetInput : 'all';
  const ranges: Record<string, [number, number]> = {};

  if (preset !== 'custom') {
    const chosen = books.filter((book) => preset === 'all' || book.testament === preset);
    for (const book of chosen) ranges[book.id] = [1, book.chapter_count];
    const chaptersTotal = chosen.reduce((sum, book) => sum + book.chapter_count, 0);
    return {
      preset,
      book_ids: chosen.map((book) => book.id),
      start: null,
      end: null,
      book_count: chosen.length,
      chapters_total: chaptersTotal,
      label: tpl`${presetLabel(preset)} · ${chosen.length}권 ${chaptersTotal.toLocaleString('ko-KR')}장`,
      ranges,
    };
  }

  const byId = new Map(books.map((book) => [book.id, book]));
  const data = spec ?? {};
  const selected = (data.book_ids ?? []).filter((id) => byId.has(id));
  for (const id of selected) ranges[id] = [1, byId.get(id)!.chapter_count];

  const startPoint = point(books, data.start);
  const endPoint = point(books, data.end);
  if (startPoint && endPoint && data.start && data.end) {
    const offsets = new Map<string, number>();
    let position = 0;
    for (const book of books) {
      offsets.set(book.id, position);
      position += book.chapter_count;
    }
    const startIndex = (offsets.get(data.start.book_id) ?? 0) + data.start.chapter - 1;
    const endIndex = (offsets.get(data.end.book_id) ?? 0) + data.end.chapter - 1;
    if (endIndex < startIndex) {
      // 저장된 범위가 뒤집혀 있으면 전체로 되돌려 0/0이 되지 않게 한다.
      const allIds = books.map((book) => book.id);
      for (const book of books) ranges[book.id] = [1, book.chapter_count];
      const chaptersTotal = books.reduce((sum, book) => sum + book.chapter_count, 0);
      return {
        preset: 'all',
        book_ids: allIds,
        start: null,
        end: null,
        book_count: books.length,
        chapters_total: chaptersTotal,
        label: tpl`성경 전체 · ${books.length}권 ${chaptersTotal.toLocaleString('ko-KR')}장`,
        ranges,
      };
    }
    for (const book of books) {
      const base = offsets.get(book.id) ?? 0;
      const low = Math.max(1, startIndex - base + 1);
      const high = Math.min(book.chapter_count, endIndex - base + 1);
      if (low > high) continue;
      const previous = ranges[book.id];
      ranges[book.id] = previous ? [Math.min(low, previous[0]), Math.max(high, previous[1])] : [low, high];
    }
  }

  const ids = books.filter((book) => ranges[book.id]).map((book) => book.id);
  if (ids.length === 0) {
    for (const book of books) ranges[book.id] = [1, book.chapter_count];
    const chaptersTotal = books.reduce((sum, book) => sum + book.chapter_count, 0);
    return {
      preset: 'all',
      book_ids: books.map((book) => book.id),
      start: null,
      end: null,
      book_count: books.length,
      chapters_total: chaptersTotal,
      label: tpl`성경 전체 · ${books.length}권 ${chaptersTotal.toLocaleString('ko-KR')}장`,
      ranges,
    };
  }

  const chaptersTotal = ids.reduce((sum, id) => sum + (ranges[id][1] - ranges[id][0] + 1), 0);
  const summary = rangeSummary(books, startPoint, endPoint, ids);
  return {
    preset: 'custom',
    book_ids: ids,
    start: startPoint,
    end: endPoint,
    book_count: ids.length,
    chapters_total: chaptersTotal,
    label: tpl`${summary} · ${ids.length}권 ${chaptersTotal.toLocaleString('ko-KR')}장`,
    ranges,
  };
}

/** 저장할 (preset, spec) 로 정리한다. 잘못된 범위는 ApiError 대신 Error 로 알린다. */
export function normalizeScopeInput(books: BookMeta[], input?: GoalScopeInput): { preset: string; spec: ScopeSpec } {
  const preset = input?.preset ?? 'all';
  if (!['all', 'old', 'new', 'custom'].includes(preset)) {
    throw new Error('알 수 없는 목표 범위입니다.');
  }
  if (preset !== 'custom') return { preset, spec: null };

  const byId = new Map(books.map((book) => [book.id, book]));
  const cleaned: string[] = [];
  for (const id of input?.book_ids ?? []) {
    if (!byId.has(id)) throw new Error('목표 범위에 없는 성경이 들어 있습니다.');
    if (!cleaned.includes(id)) cleaned.push(id);
  }
  const start = input?.start ?? null;
  const end = input?.end ?? null;
  if ((start === null) !== (end === null)) {
    throw new Error('범위를 정할 때는 시작과 끝을 함께 골라 주세요.');
  }
  const spec: ScopeSpec = { book_ids: cleaned, start: null, end: null };
  if (start && end) {
    for (const [p, label] of [
      [start, bi('시작', 'start')],
      [end, bi('끝', 'end')],
    ] as const) {
      const book = byId.get(p.book_id);
      if (!book) throw new Error(tpl`${label} 범위의 성경을 찾을 수 없습니다.`);
      if (p.chapter < 1 || p.chapter > book.chapter_count) {
        throw new Error(tpl`${book.name_ko}은(는) ${book.chapter_count}장까지 있습니다.`);
      }
    }
    spec.start = { book_id: start.book_id, chapter: start.chapter };
    spec.end = { book_id: end.book_id, chapter: end.chapter };
  }
  if (cleaned.length === 0 && !spec.start) throw new Error('목표 범위를 하나 이상 골라 주세요.');
  return { preset: 'custom', spec };
}

/** 범위 안에서 읽은 장 수 — (읽은 장, 범위 전체 장). */
export function scopeMetrics(
  scope: ResolvedScope,
  done: Map<string, Set<number>>,
): { completed: number; total: number } {
  let completed = 0;
  for (const [bookId, [low, high]] of Object.entries(scope.ranges)) {
    for (const chapter of done.get(bookId) ?? []) {
      if (chapter >= low && chapter <= high) completed += 1;
    }
  }
  return { completed, total: scope.chapters_total };
}

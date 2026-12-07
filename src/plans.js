// 통독 계획 — 1년 일독(순차) · 맥체인 일독표 · 신약 90일 · 내 플랜(커스텀)
import { todayISO, daysBetween, addDays, parseISO } from './ui.js';

export const PLAN_LABEL = {
  year: '1년 성경 일독',
  mcheyne: '맥체인 일독표',
  nt90: '신약 90일',
  custom: '내 플랜',
};
export const PLAN_DESC = {
  year: '창세기부터 요한계시록까지 하루 3~4장, 365일 순서대로',
  mcheyne: '로버트 맥체인(1842)의 4갈래 읽기 — 하루 4곳, 시편·신약은 두 번',
  nt90: '마태복음부터 요한계시록까지 하루 2~3장, 90일',
  custom: '읽을 범위와 하루 분량을 직접 정하기',
};

export function defaultPlan() {
  return { kind: 'year', start: todayISO(), custom: { scope: 'all', perDay: 3, books: [] } };
}

export function normalizePlan(p) {
  const d = defaultPlan();
  if (!p || typeof p !== 'object') return d;
  const kind = ['year', 'mcheyne', 'nt90', 'custom'].includes(p.kind) ? p.kind : 'year';
  return {
    kind,
    start: /^\d{4}-\d{2}-\d{2}$/.test(p.start || '') ? p.start : d.start,
    custom: {
      scope: ['all', 'ot', 'nt'].includes(p.custom?.scope) ? p.custom.scope : 'all',
      perDay: Math.min(10, Math.max(1, Number(p.custom?.perDay) || 3)),
      books: Array.isArray(p.custom?.books) ? p.custom.books.map(Number).filter(Boolean) : [],
    },
  };
}

const key = (b, c) => `${b}:${c}`;

/** 인덱스에서 책 순서대로 장 목록 */
export function chapterList(index, scope = 'all', books = []) {
  const out = [];
  for (const bk of index.books) {
    if (books.length && !books.includes(bk.id)) continue;
    if (scope === 'ot' && bk.testament !== 'OT') continue;
    if (scope === 'nt' && bk.testament !== 'NT') continue;
    for (let c = 1; c <= bk.chapters; c++) out.push({ b: bk.id, c });
  }
  return out;
}

function splitEven(list, days) {
  // 하루 분량을 고르게 (앞쪽 날에 한 장 더)
  const out = [];
  const total = list.length;
  for (let d = 0; d < days; d++) {
    const from = Math.floor((d * total) / days);
    const to = Math.floor(((d + 1) * total) / days);
    if (to > from) out.push(list.slice(from, to));
  }
  return out;
}

/** 같은 책의 이어진 장을 묶어 보여 주기: [{b, from, to}] */
export function groupByBook(items) {
  const groups = [];
  for (const it of items) {
    const last = groups[groups.length - 1];
    if (last && last.b === it.b && it.c === last.to + 1 && !it.v1) last.to = it.c;
    else groups.push({ b: it.b, from: it.c, to: it.c, v1: it.v1, v2: it.v2, items: [it] });
  }
  return groups;
}

export function groupLabel(index, g) {
  const bk = index.books[g.b - 1];
  if (!bk) return '';
  if (g.v1) return `${bk.name} ${g.from}:${g.v1}${g.v2 && g.v2 !== g.v1 ? '-' + g.v2 : ''}`;
  return g.from === g.to ? `${bk.name} ${g.from}장` : `${bk.name} ${g.from}–${g.to}장`;
}

/**
 * 계획 → 날짜별 일정
 * days: [{ n, items:[{b,c,v1?,v2?}], tracks:[{label, items}] }]
 */
export function buildSchedule(plan, index, mcheyne) {
  const p = normalizePlan(plan);
  if (p.kind === 'mcheyne' && mcheyne?.days?.length === 365) {
    const days = mcheyne.days.map((d) => {
      const tracks = d.r.map((r) => ({ label: r.t, items: r.seg.map((s) => ({ b: s.b, c: s.c, v1: s.v1, v2: s.v2 })) }));
      return { n: d.d, items: tracks.flatMap((t) => t.items), tracks };
    });
    return finish(days, p);
  }
  if (p.kind === 'nt90') {
    const list = chapterList(index, 'nt');
    const days = splitEven(list, 90).map((items, i) => ({ n: i + 1, items, tracks: [{ label: '신약', items }] }));
    return finish(days, p);
  }
  if (p.kind === 'custom') {
    const list = chapterList(index, p.custom.scope, p.custom.books);
    const days = [];
    for (let i = 0; i < list.length; i += p.custom.perDay) days.push({ n: days.length + 1, items: list.slice(i, i + p.custom.perDay) });
    return finish(days.map((d) => ({ ...d, tracks: [{ label: '내 플랜', items: d.items }] })), p);
  }
  const list = chapterList(index, 'all');
  const days = splitEven(list, 365).map((items, i) => ({ n: i + 1, items, tracks: [{ label: '순차', items }] }));
  return finish(days, p);
}

function finish(days, plan) {
  const keys = new Set();
  for (const d of days) for (const it of d.items) keys.add(key(it.b, it.c));
  for (const d of days) {
    d.unique = new Set(d.items.map((it) => key(it.b, it.c)));
  }
  return { plan, days, keys };
}

export function scheduleTotal(sched) { return sched.keys.size; }

/** 오늘 날짜에 해당하는 날 (없으면 null) */
export function dayForDate(sched, dateISO = todayISO()) {
  const diff = daysBetween(sched.plan.start, dateISO);
  if (diff < 0 || diff >= sched.days.length) return null;
  return { ...sched.days[diff], index: diff, date: dateISO };
}

export function dateOfDay(sched, index) {
  return addDays(sched.plan.start, index);
}

export function doneIn(sched, done) {
  let n = 0;
  for (const k of sched.keys) if (done[k]) n++;
  return n;
}

/** 연속 읽기(스트릭) — 오늘 또는 어제까지 하루도 빠짐없이 읽은 날 수 */
export function streakOf(done, today = todayISO()) {
  const days = new Set();
  for (const v of Object.values(done)) {
    if (!v) continue;
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) continue;
    days.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  }
  let cursor = parseISO(today);
  if (!days.has(today)) cursor = addDays(today, -1);
  let n = 0;
  for (let i = 0; i < 4000; i++) {
    const s = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`;
    if (!days.has(s)) break;
    n++;
    cursor.setDate(cursor.getDate() - 1);
  }
  return n;
}

export function planSummary(plan, sched, done) {
  const total = sched.keys.size;
  const doneN = doneIn(sched, done);
  const day = dayForDate(sched);
  const todayTotal = day ? day.unique.size : 0;
  let todayDone = 0;
  if (day) for (const k of day.unique) if (done[k]) todayDone++;
  return { total, doneN, pct: total ? Math.round((doneN / total) * 100) : 0, day, todayTotal, todayDone, streak: streakOf(done) };
}

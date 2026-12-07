// 오늘 — 오늘의 분량, 이어 읽기, 진도
import { h, fmtDateLong, fmtDate, todayISO, daysBetween } from '../ui.js';
import { state, isDone, toggleDone } from '../state.js';
import { PLAN_LABEL, groupByBook, groupLabel, planSummary, dateOfDay } from '../plans.js';

export function renderHome(root, ctx) {
  const { index } = ctx;
  const sched = ctx.schedule();
  const sum = planSummary(state.plan, sched, state.done);
  const today = todayISO();
  const dayOffset = daysBetween(state.plan.start, today);

  const frag = h('div', { class: 'stack' });

  // ---- 오늘의 말씀 ----
  const todayCard = h('section', { class: 'card today-card' });
  const head = h('div', { class: 'card-head' },
    h('div', null,
      h('span', { class: 'date', text: fmtDateLong(today) }),
      h('h1', { class: 'h1', text: sum.day ? `${sum.day.n}일째 읽기` : (dayOffset < 0 ? '아직 시작 전' : '완독을 마쳤어요') }),
    ),
    h('span', { class: 'pill', text: PLAN_LABEL[state.plan.kind] }),
  );
  todayCard.append(head);

  if (sum.day) {
    const all = sum.todayTotal > 0 && sum.todayDone === sum.todayTotal;
    todayCard.append(h('div', { class: 'today-range' }, renderDayRows(ctx, sum.day, all)));
    todayCard.append(h('div', { class: 'progress-row' },
      h('progress', { class: 'bar', value: sum.todayDone, max: sum.todayTotal, 'aria-label': '오늘 분량 진도' }),
      h('span', { class: 'num', text: `${sum.todayDone}/${sum.todayTotal}장` }),
    ));
    todayCard.append(h('div', { class: 'btn-row mt' },
      all
        ? h('a', { class: 'btn green', href: `./#/read/${sum.day.items[0].b}/${sum.day.items[0].c}` }, '오늘 분량 다시 읽기')
        : h('button', {
          class: 'btn primary', type: 'button',
          on: { click: () => { markDayDone(sum.day); ctx.rerender(); } },
        }, '✓ 오늘 분량 모두 완독'),
      h('a', { class: 'btn', href: `./#/read/${sum.day.items[0].b}/${sum.day.items[0].c}` }, '읽기 시작'),
    ));
  } else if (dayOffset < 0) {
    todayCard.append(h('p', { class: 'small-txt' }, `${fmtDate(state.plan.start)}부터 시작하는 계획이에요. 오늘부터 시작할까요?`));
    todayCard.append(h('div', { class: 'btn-row mt' },
      h('button', {
        class: 'btn primary', type: 'button',
        on: { click: () => { ctx.setPlanStart(today); ctx.rerender(); } },
      }, '오늘부터 시작하기'),
      h('a', { class: 'btn', href: './#/plan' }, '계획 바꾸기'),
    ));
  } else {
    todayCard.append(h('p', { class: 'small-txt' }, '이 계획의 마지막 날까지 지나갔어요. 새 계획을 세워 이어서 읽어 보세요.'));
    todayCard.append(h('div', { class: 'btn-row mt' }, h('a', { class: 'btn primary', href: './#/plan' }, '새 계획 세우기')));
  }

  // ---- 수치 ----
  const stats = h('section', { class: 'stats', 'aria-label': '읽기 현황' },
    Stat(sum.pct + '%', '전체 진도', 'blue'),
    Stat(String(sum.streak), '연속 읽기(일)', 'green'),
    Stat(`${sum.doneN}`, `완독한 장 / ${sum.total}`, 'purple'),
    Stat(String(sum.day ? sum.todayTotal - sum.todayDone : 0), '오늘 남은 장', 'red'),
  );

  frag.append(todayCard, stats);

  // ---- 이어 읽기 ----
  const last = state.last;
  let nextRead = null;
  if (last) nextRead = { b: last.b, c: last.c, why: '마지막으로 읽던 곳' };
  else if (sum.day) nextRead = { b: sum.day.items[0].b, c: sum.day.items[0].c, why: '오늘 분량의 첫 장' };
  if (nextRead) {
    frag.append(h('section', { class: 'card' },
      h('div', { class: 'card-head' },
        h('h2', { class: 'h3' }, '📖 이어 읽기'),
        h('span', { class: 'tiny muted', text: nextRead.why }),
      ),
      h('div', { class: 'row between wrap' },
        h('div', null,
          h('div', { class: 'h2', text: `${index.books[nextRead.b - 1].name} ${nextRead.c}장` }),
          h('div', { class: 'tiny muted', text: index.books[nextRead.b - 1].english }),
        ),
        h('a', { class: 'btn primary', href: `./#/read/${nextRead.b}/${nextRead.c}` }, '이어서 읽기 →'),
      ),
    ));
  }

  // ---- 바로가기 ----
  frag.append(h('section', { class: 'quick-grid' },
    Quick('📚', '성경 66권', '권·장 골라 읽기', './#/plan?tab=books'),
    Quick('✅', '통독표', '오늘 분량·격자 현황', './#/plan'),
    Quick('🔎', '말씀 검색', '단어로 찾기', './#/search'),
    Quick('👥', '공동체 방', '함께 읽기', './#/rooms'),
  ));

  // ---- 최근 묵상 ----
  const recent = state.notes.slice(0, 3);
  if (recent.length) {
    frag.append(h('section', { class: 'card' },
      h('div', { class: 'card-head' },
        h('h2', { class: 'h3' }, '✍️ 최근 묵상'),
        h('a', { class: 'tiny', href: './#/notes' }, '전체 보기 →'),
      ),
      ...recent.map((n) => h('div', { class: 'member' },
        h('span', { class: 'nm' }, `${index.books[n.b - 1]?.name || ''} ${n.c}${n.v ? ':' + n.v : ''}장`),
        h('span', { class: 'grow small-txt muted', text: n.body.slice(0, 60) }),
      )),
    ));
  }

  frag.append(h('p', { class: 'tiny muted center', style: null },
    '개역한글(1961, 퍼블릭 도메인) · Berean Standard Bible(퍼블릭 도메인)',
  ));

  root.append(frag);
}

function Stat(big, label, color) {
  return h('div', { class: 'stat ' + color }, h('b', { text: big }), h('span', { text: label }));
}
function Quick(ico, title, sub, href) {
  return h('a', { class: 'quick', href }, h('span', { class: 'q-ico', text: ico }), h('b', { text: title }), h('span', { text: sub }));
}

function renderDayRows(ctx, day, allDone) {
  const { index } = ctx;
  const rows = [];
  if (day.tracks && day.tracks.length > 1) {
    for (const t of day.tracks) {
      const groups = groupByBook(t.items);
      const keys = t.items.map((it) => `${it.b}:${it.c}`);
      const done = keys.every((k) => state.done[k]);
      const first = t.items[0];
      rows.push(h('div', { class: 'range-line' + (done ? ' done' : '') },
        h('a', { class: 'ref', href: `./#/read/${first.b}/${first.c}` }, groups.map((g) => groupLabel(index, g)).join(', ')),
        h('span', { class: 'track', text: t.label }),
        h('button', {
          class: 'btn small ghost tick', type: 'button', 'aria-label': done ? '완독 취소' : '완독 표시',
          on: { click: () => { for (const it of t.items) { if (done !== Boolean(state.done[`${it.b}:${it.c}`])) toggleDone(it.b, it.c); } ctx.rerender(); } },
        }, done ? '✓' : '○'),
      ));
    }
    return rows;
  }
  for (const g of groupByBook(day.items)) {
    const keys = [];
    for (let c = g.from; c <= g.to; c++) keys.push(`${g.b}:${c}`);
    const done = keys.every((k) => state.done[k]);
    rows.push(h('div', { class: 'range-line' + (done ? ' done' : '') },
      h('a', { class: 'ref', href: `./#/read/${g.b}/${g.from}` }, groupLabel(index, g)),
      h('button', {
        class: 'btn small ghost tick', type: 'button', 'aria-label': done ? '완독 취소' : '완독 표시',
        on: { click: () => { for (let c = g.from; c <= g.to; c++) { const k = `${g.b}:${c}`; if (done !== Boolean(state.done[k])) toggleDone(g.b, c); } ctx.rerender(); } },
      }, done ? '✓' : '○'),
    ));
  }
  return rows;
}

function markDayDone(day) {
  for (const it of day.items) {
    const k = `${it.b}:${it.c}`;
    if (!state.done[k]) toggleDone(it.b, it.c);
  }
}

export { renderDayRows, dateOfDay };

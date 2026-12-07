// 통독표 — 계획 고르기, 오늘·최근 진행, 66권 격자 현황판
import { h, clear, toast, openModal, fmtDate, todayISO, addDays, daysBetween } from '../ui.js';
import { state, isDone, toggleDone, setPlan, setPlanStart, markDoneMany } from '../state.js';
import { PLAN_LABEL, PLAN_DESC, groupByBook, groupLabel, planSummary, buildSchedule, dateOfDay, scheduleTotal } from '../plans.js';

export async function renderPlan(root, ctx, query) {
  const tab = query.get('tab') === 'books' ? 'books' : 'plan';
  const sched = ctx.schedule();
  const sum = planSummary(state.plan, sched, state.done);

  const head = h('div', { class: 'page-head' },
    h('div', null, h('span', { class: 'eyebrow', text: '통독표' }), h('h1', { class: 'h1', text: '읽기 계획과 진도' })),
    h('button', { class: 'btn primary', type: 'button', on: { click: () => openPlanPicker(ctx) } }, '계획 바꾸기'),
  );
  root.append(head);

  // ---- 현재 계획 ----
  const card = h('section', { class: 'card blue' },
    h('div', { class: 'card-head' },
      h('div', null,
        h('div', { class: 'tiny', text: '지금 읽는 중' }),
        h('h2', { class: 'h2', text: PLAN_LABEL[state.plan.kind] }),
        h('p', { class: 'tiny plan-desc', text: PLAN_DESC[state.plan.kind] }),
      ),
      h('div', { class: 'center' },
        h('div', { class: 'h1', text: sum.pct + '%' }),
        h('div', { class: 'tiny', text: `${sum.doneN}/${sum.total}장` }),
      ),
    ),
    h('progress', { class: 'bar', value: sum.doneN, max: sum.total, 'aria-label': '전체 진도' }),
    h('div', { class: 'row between wrap mt' },
      h('div', { class: 'small-txt' },
        h('b', { text: `시작 ${fmtDate(state.plan.start)}` }),
        ` · ${sched.days.length}일 계획`,
        sum.day ? ` · 오늘 ${sum.day.n}일째` : (daysBetween(state.plan.start, todayISO()) < 0 ? ' · 시작 전' : ' · 기간 지남'),
      ),
      h('div', { class: 'row' },
        h('label', { class: 'tiny nowrap', for: 'plan-start' }, '시작일'),
        h('input', {
          id: 'plan-start', type: 'date', value: state.plan.start, 'aria-label': '계획 시작일',
          on: { change: (e) => { if (e.target.value) { setPlanStart(e.target.value); ctx.rerender(); } } },
        }),
      ),
    ),
  );
  root.append(card);

  // ---- 오늘 ----
  if (sum.day) {
    const allDone = sum.todayDone === sum.todayTotal;
    root.append(h('section', { class: 'card mt' },
      h('div', { class: 'card-head' },
        h('h2', { class: 'h3', text: `오늘 (${sum.day.n}일째, ${fmtDate(todayISO())})` }),
        h('button', {
          class: 'btn small ' + (allDone ? 'green' : 'primary'), type: 'button',
          on: { click: () => { if (!allDone) markDoneMany(sum.day.items); else for (const it of sum.day.items) if (isDone(it.b, it.c)) toggleDone(it.b, it.c); ctx.rerender(); } },
        }, allDone ? '✓ 완독함' : '모두 완독'),
      ),
      ...dayRows(ctx, sum.day),
    ));
  }

  // ---- 탭 ----
  root.append(h('div', { class: 'testament-tabs mt' },
    h('button', { class: tab === 'plan' ? 'on' : '', type: 'button', on: { click: () => ctx.go('#/plan') } }, '최근 진행'),
    h('button', { class: tab === 'books' ? 'on' : '', type: 'button', on: { click: () => ctx.go('#/plan?tab=books') } }, '66권 현황'),
  ));

  if (tab === 'books') renderBookGrid(root, ctx);
  else renderRecentDays(root, ctx, sched, sum);
}

function dayRows(ctx, day) {
  const rows = [];
  if (day.tracks && day.tracks.length > 1) {
    for (const t of day.tracks) {
      const done = t.items.every((it) => isDone(it.b, it.c));
      const first = t.items[0];
      rows.push(h('div', { class: 'range-line' + (done ? ' done' : '') },
        h('a', { class: 'ref', href: `./#/read/${first.b}/${first.c}` }, groupByBook(t.items).map((g) => groupLabel(ctx.index, g)).join(', ')),
        h('span', { class: 'track', text: t.label }),
        h('button', {
          class: 'btn small ghost tick', type: 'button',
          on: { click: () => { for (const it of t.items) if (done !== isDone(it.b, it.c)) toggleDone(it.b, it.c); ctx.rerender(); } },
        }, done ? '✓' : '○'),
      ));
    }
    return rows;
  }
  for (const g of groupByBook(day.items)) {
    const keys = [];
    for (let c = g.from; c <= g.to; c++) keys.push([g.b, c]);
    const done = keys.every(([b, c]) => isDone(b, c));
    rows.push(h('div', { class: 'range-line' + (done ? ' done' : '') },
      h('a', { class: 'ref', href: `./#/read/${g.b}/${g.from}` }, groupLabel(ctx.index, g)),
      h('button', {
        class: 'btn small ghost tick', type: 'button',
        on: { click: () => { for (const [b, c] of keys) if (done !== isDone(b, c)) toggleDone(b, c); ctx.rerender(); } },
      }, done ? '✓' : '○'),
    ));
  }
  return rows;
}

function renderRecentDays(root, ctx, sched, sum) {
  const today = todayISO();
  const todayIdx = sum.day ? sum.day.index : Math.max(0, Math.min(sched.days.length - 1, daysBetween(state.plan.start, today)));
  const from = Math.max(0, todayIdx - 3);
  const to = Math.min(sched.days.length - 1, todayIdx + 4);
  const list = h('div', { class: 'day-list' });
  for (let i = from; i <= to; i++) {
    const d = sched.days[i];
    const date = dateOfDay(sched, i);
    const doneN = d.items.filter((it) => isDone(it.b, it.c)).length;
    const total = new Set(d.items.map((it) => `${it.b}:${it.c}`)).size;
    const first = d.items[0];
    list.append(h('a', {
      class: 'day-row' + (i === todayIdx ? ' today' : '') + (total && doneN >= total ? ' done' : ''),
      href: `./#/read/${first.b}/${first.c}`,
    },
    h('span', { class: 'd', text: `${d.n}일 · ${fmtDate(date, false)}` }),
    h('span', { class: 'r' },
      d.tracks && d.tracks.length > 1
        ? d.tracks.map((t) => groupByBook(t.items).map((g) => groupLabel(ctx.index, g)).join(', ')).join(' / ')
        : groupByBook(d.items).map((g) => groupLabel(ctx.index, g)).join(', '),
      h('small', { text: `${doneN}/${total}장 완독` }),
    ),
    h('span', { class: 'pill ' + (doneN >= total ? 'green' : ''), text: i === todayIdx ? '오늘' : doneN ? `${doneN}/${total}` : '—' }),
    ));
  }
  root.append(h('section', { class: 'card mt' },
    h('div', { class: 'card-head' }, h('h2', { class: 'h3', text: '요즘 진행' }), h('span', { class: 'tiny muted', text: `연속 ${sum.streak}일` })),
    list,
    h('p', { class: 'hint mt', text: '날짜를 눌러 그날 분량을 바로 열 수 있어요. 완독 표시는 읽기 화면이나 계획 카드에서 할 수 있어요.' }),
  ));
}

function renderBookGrid(root, ctx) {
  const { index } = ctx;
  const wrap = h('section', { class: 'card mt' });
  const grid = h('div', { class: 'books-grid' });
  const tabWrap = h('div', { class: 'testament-tabs' });
  let which = 'OT';
  const paint = () => {
    clear(grid);
    for (const bk of index.books) {
      if (bk.testament !== which) continue;
      let doneN = 0;
      const cells = h('div', { class: 'chap-grid' });
      for (let c = 1; c <= bk.chapters; c++) {
        const d = isDone(bk.id, c);
        if (d) doneN++;
        cells.append(h('button', {
          class: 'chap' + (d ? ' done' : ''),
          type: 'button', 'aria-label': `${bk.name} ${c}장`, title: `${c}장`,
          on: { click: () => ctx.go(`#/read/${bk.id}/${c}`) },
        }, String(c)));
      }
      grid.append(h('div', { class: 'book-card' + (doneN === bk.chapters ? ' done-all' : '') },
        h('div', { class: 'bc-head' },
          h('span', { class: 'bc-name' }, h('a', { href: `./#/read/${bk.id}/1` }, bk.name)),
          h('span', { class: 'bc-count', text: `${doneN}/${bk.chapters}` }),
        ),
        cells,
      ));
    }
  };
  for (const [k, label] of [['OT', '구약 39권'], ['NT', '신약 27권']]) {
    tabWrap.append(h('button', {
      class: which === k ? 'on' : '', type: 'button',
      on: { click: (e) => { which = k; for (const b of tabWrap.children) b.className = ''; e.currentTarget.className = 'on'; paint(); } },
    }, label));
  }
  wrap.append(h('div', { class: 'card-head' }, h('h2', { class: 'h3', text: '📚 66권 현황판' }), h('span', { class: 'tiny muted', text: '초록 = 완독' })), tabWrap, grid);
  root.append(wrap);
  paint();
}

// ---------- 계획 고르기 ----------
function openPlanPicker(ctx) {
  const draft = JSON.parse(JSON.stringify(state.plan));
  const list = h('div', { class: 'plan-grid' });
  const startInput = h('input', { type: 'date', value: draft.start });
  const customBox = h('div', { class: 'mt' });

  const paint = () => {
    clear(list);
    for (const kind of ['year', 'mcheyne', 'nt90', 'custom']) {
      list.append(h('button', {
        class: 'plan-opt' + (draft.kind === kind ? ' on' : ''), type: 'button',
        on: { click: () => { draft.kind = kind; paint(); } },
      }, h('b', { text: PLAN_LABEL[kind] }), h('span', { text: PLAN_DESC[kind] })));
    }
    clear(customBox);
    if (draft.kind === 'custom') {
      const scope = h('select', null,
        h('option', { value: 'all', selected: draft.custom.scope === 'all' }, '성경 전체'),
        h('option', { value: 'ot', selected: draft.custom.scope === 'ot' }, '구약만'),
        h('option', { value: 'nt', selected: draft.custom.scope === 'nt' }, '신약만'),
      );
      const perDay = h('select', null, ...[1, 2, 3, 4, 5, 6, 8, 10].map((n) => h('option', { value: String(n), selected: Number(draft.custom.perDay) === n }, `하루 ${n}장`)));
      scope.addEventListener('change', () => { draft.custom.scope = scope.value; });
      perDay.addEventListener('change', () => { draft.custom.perDay = Number(perDay.value); });
      customBox.append(h('label', { class: 'field' }, '읽을 범위'), scope, h('label', { class: 'field' }, '하루 분량'), perDay);
    }
  };
  paint();

  openModal({
    title: '읽기 계획 정하기',
    wide: true,
    body: h('div', null,
      list,
      customBox,
      h('label', { class: 'field' }, '시작일'),
      startInput,
      h('p', { class: 'hint', text: '계획을 바꿔도 이미 완독한 장은 그대로 남아요. 시작일을 오늘로 두면 오늘부터 새로 셉니다.' }),
    ),
    actions: [
      { label: '취소' },
      {
        label: '이 계획으로 읽기', primary: true, onClick: () => {
          draft.start = startInput.value || todayISO();
          setPlan(draft);
          toast('계획을 바꿨어요', 'good');
          ctx.rerender();
        },
      },
    ],
  });
}

// 공동체 읽기 방 — 함께 읽는 모임, 초대 코드, 서로의 진도와 짧은 나눔
import { h, clear, toast, openModal, fmtDate, todayISO, refLabel } from '../ui.js';
import { state, isDone, toggleDone, addNote } from '../state.js';
import { supabase } from '../supabase.js';
import { PLAN_LABEL, PLAN_DESC, groupByBook, groupLabel, planSummary, dayForDate } from '../plans.js';

export async function renderRooms(root, ctx, query) {
  root.append(h('div', { class: 'page-head' },
    h('div', null, h('span', { class: 'eyebrow', text: '공동체' }), h('h1', { class: 'h1', text: '함께 읽는 방' })),
  ));

  if (!state.user) {
    root.append(h('section', { class: 'card yellow' },
      h('h2', { class: 'h2', text: '로그인하고 함께 읽어요' }),
      h('p', { class: 'small-txt mt' }, '공동체 읽기 방은 계정으로 참여합니다. 모임·반별로 방을 만들고 초대 코드를 나누면, 같은 계획으로 읽으며 서로의 진도와 짧은 묵상을 볼 수 있어요.'),
      h('div', { class: 'btn-row mt' }, h('button', { class: 'btn primary', type: 'button', on: { click: () => ctx.openAccount() } }, '로그인하기')),
      h('p', { class: 'hint mt', text: '혼자 읽기·묵상 노트·AI 도우미는 로그인 없이도 쓸 수 있어요.' }),
    ));
    return;
  }

  const box = h('div', { class: 'mt' });
  root.append(h('section', { class: 'card' },
    h('div', { class: 'card-head' },
      h('h2', { class: 'h3', text: '내 방' }),
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn small primary', type: 'button', on: { click: () => openCreate(ctx) } }, '＋ 방 만들기'),
        h('button', { class: 'btn small', type: 'button', on: { click: () => openJoin(ctx, query.get('join') || '') } }, '초대 코드로 참여'),
      ),
    ),
    box,
  ));

  box.append(h('p', { class: 'small-txt muted', text: '불러오는 중…' }));
  const { data, error } = await supabase.from('room_members').select('room_id, rooms(id,name,code,plan,owner,created_at)').eq('user_id', state.user.id);
  clear(box);
  if (error) {
    box.append(h('p', { class: 'error', text: '방 목록을 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.' }));
    return;
  }
  const rooms = (data || []).map((r) => r.rooms).filter(Boolean);
  if (!rooms.length) {
    box.append(h('div', { class: 'card flat' },
      h('p', { class: 'small-txt' }, '아직 참여한 방이 없어요. 방을 만들면 초대 코드가 생기고, 그 코드를 모임원에게 나눠 주면 됩니다.'),
      h('div', { class: 'btn-row mt' },
        h('button', { class: 'btn primary', type: 'button', on: { click: () => openCreate(ctx) } }, '첫 방 만들기'),
      ),
    ));
    return;
  }
  for (const r of rooms) {
    const plan = normalizeRoomPlan(r.plan);
    box.append(h('a', { class: 'card flat room-card', href: `./#/rooms/${r.id}` },
      h('div', { class: 'room-top' },
        h('div', null,
          h('div', { class: 'room-name', text: r.name }),
          h('div', { class: 'tiny muted', text: `${PLAN_LABEL[plan.kind] || '읽기'} · 시작 ${fmtDate(plan.start, false)}` }),
        ),
        h('span', { class: 'code', text: r.code }),
      ),
      h('div', { class: 'tiny', text: r.owner === state.user.id ? '내가 만든 방' : '참여 중' }),
    ));
  }
  if (query.get('join')) openJoin(ctx, query.get('join'));
}

export function normalizeRoomPlan(p) {
  return {
    kind: ['year', 'mcheyne', 'nt90', 'custom'].includes(p?.kind) ? p.kind : 'year',
    start: /^\d{4}-\d{2}-\d{2}$/.test(p?.start || '') ? p.start : todayISO(),
    custom: p?.custom || { scope: 'all', perDay: 3, books: [] },
  };
}

function openCreate(ctx) {
  const name = h('input', { type: 'text', placeholder: '예: 10학년 아침 읽기', maxlength: 60 });
  const planSel = h('select', null, ...Object.keys(PLAN_LABEL).map((k) => h('option', { value: k }, PLAN_LABEL[k])));
  const start = h('input', { type: 'date', value: todayISO() });
  openModal({
    title: '읽기 방 만들기',
    body: h('div', null,
      h('label', { class: 'field' }, '방 이름'), name,
      h('label', { class: 'field' }, '함께 읽을 계획'), planSel,
      h('p', { class: 'hint', text: PLAN_DESC[state.plan.kind] || '' }),
      h('label', { class: 'field' }, '시작일'), start,
      h('p', { class: 'hint', text: '방을 만들면 초대 코드가 생겨요. 코드를 나눠 주면 모임원이 참여할 수 있어요.' }),
    ),
    actions: [
      { label: '취소' },
      {
        label: '만들기', primary: true, onClick: async () => {
          if (!name.value.trim()) { toast('방 이름을 적어 주세요', 'bad'); return true; }
          const { data, error } = await supabase.schema('bible').rpc('create_room', {
            p_name: name.value.trim(),
            p_plan: { kind: planSel.value, start: start.value || todayISO(), custom: state.plan.custom },
          });
          if (error) { toast('방을 만들지 못했어요: ' + error.message, 'bad'); return true; }
          toast('방을 만들었어요. 초대 코드 ' + data.code, 'good');
          ctx.go(`#/rooms/${data.id}`);
        },
      },
    ],
  });
  setTimeout(() => name.focus(), 60);
}

function openJoin(ctx, code = '') {
  const input = h('input', { type: 'text', placeholder: '초대 코드 6자리', value: String(code || '').toUpperCase(), maxlength: 8, autocapitalize: 'characters' });
  openModal({
    title: '초대 코드로 참여',
    body: h('div', null, h('label', { class: 'field' }, '초대 코드'), input, h('p', { class: 'hint', text: '방을 만든 사람에게 받은 6자리 코드를 넣어 주세요.' })),
    actions: [
      { label: '취소' },
      {
        label: '참여하기', primary: true, onClick: async () => {
          const c = input.value.trim().toUpperCase();
          if (!c) { toast('초대 코드를 넣어 주세요', 'bad'); return true; }
          const { data, error } = await supabase.schema('bible').rpc('join_room', { p_code: c });
          if (error) { toast(error.message.replace(/^.*?: /, ''), 'bad'); return true; }
          toast('방에 참여했어요', 'good');
          ctx.go(`#/rooms/${data.id}`);
        },
      },
    ],
  });
  setTimeout(() => input.focus(), 60);
}

// ---------- 방 안 ----------
export async function renderRoom(root, ctx, id) {
  root.append(h('div', { class: 'row between wrap' },
    h('a', { class: 'btn small', href: './#/rooms' }, '← 방 목록'),
    h('button', { class: 'btn small ghost', type: 'button', on: { click: async () => {
      if (!confirm('이 방에서 나갈까요? 남긴 나눔은 그대로 남습니다.')) return;
      const { error } = await supabase.from('room_members').delete().eq('room_id', id).eq('user_id', state.user.id);
      if (error) toast('나가지 못했어요', 'bad'); else { toast('방에서 나왔어요'); ctx.go('#/rooms'); }
    } } }, '방 나가기'),
  ));

  if (!state.user) { root.append(h('p', { class: 'card mt', text: '로그인이 필요합니다.' })); return; }

  const { data: room, error } = await supabase.from('rooms').select('*').eq('id', id).maybeSingle();
  if (error || !room) { root.append(h('p', { class: 'card mt', text: '방을 찾지 못했어요. 초대 코드를 다시 확인해 주세요.' })); return; }

  const plan = normalizeRoomPlan(room.plan);
  const sched = ctx.scheduleFor(plan);
  const sum = planSummary(plan, sched, state.done);
  const keys = [...sched.keys].map((k) => {
    const [b, c] = k.split(':').map(Number);
    return b * 1000 + c;
  });

  // 방 정보
  root.append(h('section', { class: 'card blue mt' },
    h('div', { class: 'room-top' },
      h('div', null,
        h('span', { class: 'eyebrow', text: '읽기 방' }),
        h('h1', { class: 'h1', text: room.name }),
        h('p', { class: 'small-txt', text: `${PLAN_LABEL[plan.kind]} · 시작 ${fmtDate(plan.start)} · ${sched.days.length}일` }),
      ),
      h('div', { class: 'center' },
        h('div', { class: 'tiny', text: '초대 코드' }),
        h('div', { class: 'code', text: room.code }),
        h('button', {
          class: 'btn small mt', type: 'button',
          on: { click: async () => {
            const link = `${location.origin}${import.meta.env.BASE_URL}#/rooms?join=${room.code}`;
            try { await navigator.clipboard.writeText(link); toast('초대 링크를 복사했어요', 'good'); } catch { toast(room.code); }
          } },
        }, '초대 링크 복사'),
      ),
    ),
    h('div', { class: 'progress-row mt' },
      h('progress', { class: 'bar', value: sum.doneN, max: sum.total }),
      h('span', { class: 'num', text: sum.pct + '%' }),
    ),
    h('p', { class: 'tiny mt', text: `내 진도 ${sum.doneN}/${sum.total}장 · 연속 ${sum.streak}일` }),
  ));

  // 오늘 분량
  if (sum.day) {
    root.append(h('section', { class: 'card mt' },
      h('div', { class: 'card-head' },
        h('h2', { class: 'h3', text: `오늘의 분량 (${sum.day.n}일째)` }),
        h('span', { class: 'pill', text: `${sum.todayDone}/${sum.todayTotal}장` }),
      ),
      ...roomDayRows(ctx, sum.day),
    ));
  }

  // 구성원 진도
  const memberCard = h('section', { class: 'card mt' },
    h('div', { class: 'card-head' }, h('h2', { class: 'h3', text: '👥 함께 읽는 사람' })),
    h('p', { class: 'small-txt muted', text: '불러오는 중…' }),
  );
  root.append(memberCard);
  const { data: prog, error: pErr } = await supabase.schema('bible').rpc('room_progress', { p_room_id: id, p_chapters: keys });
  if (!pErr && prog) {
    const body = h('div', null);
    const total = sched.keys.size;
    for (const m of prog.sort((a, b2) => (Number(b2.done_in_plan) || 0) - (Number(a.done_in_plan) || 0))) {
      const pct = total ? Math.round((Number(m.done_in_plan) / total) * 100) : 0;
      body.append(h('div', { class: 'member' + (m.user_id === state.user.id ? ' me' : '') },
        h('span', { class: 'nm', text: m.display_name || '이름 없음' }),
        h('progress', { class: 'bar thin pg', value: Number(m.done_in_plan) || 0, max: total }),
        h('span', { class: 'pc', text: pct + '%' }),
      ));
    }
    memberCard.removeChild(memberCard.lastChild);
    memberCard.append(body);
  } else {
    memberCard.removeChild(memberCard.lastChild);
    memberCard.append(h('p', { class: 'small-txt muted', text: '구성원 진도를 불러오지 못했어요.' }));
  }

  // 나눔
  const notesCard = h('section', { class: 'card mt' },
    h('div', { class: 'card-head' }, h('h2', { class: 'h3', text: '✍️ 짧은 나눔' })),
    h('div', { class: 'note-form' }),
    h('div', { class: 'mt feed' }, h('p', { class: 'small-txt muted', text: '불러오는 중…' })),
  );
  root.append(notesCard);
  renderNoteForm(ctx, notesCard.querySelector('.note-form'), room, sched, sum);
  await renderFeed(ctx, notesCard.querySelector('.feed'), id);
}

function roomDayRows(ctx, day) {
  const rows = [];
  const tracks = day.tracks && day.tracks.length > 1 ? day.tracks : [{ label: '', items: day.items }];
  for (const t of tracks) {
    const done = t.items.every((it) => isDone(it.b, it.c));
    const first = t.items[0];
    rows.push(h('div', { class: 'range-line' + (done ? ' done' : '') },
      h('a', { class: 'ref', href: `./#/read/${first.b}/${first.c}` }, groupByBook(t.items).map((g) => groupLabel(ctx.index, g)).join(', ')),
      t.label ? h('span', { class: 'track', text: t.label }) : null,
      h('button', {
        class: 'btn small ghost tick', type: 'button',
        on: { click: () => { for (const it of t.items) if (done !== isDone(it.b, it.c)) toggleDone(it.b, it.c); ctx.rerender(); } },
      }, done ? '✓' : '○'),
    ));
  }
  return rows;
}

function renderNoteForm(ctx, host, room, sched, sum) {
  clear(host);
  const todayItems = sum.day ? sum.day.items : [];
  const options = (todayItems.length ? todayItems : [{ b: 43, c: 1 }]).map((it) => ({
    it, label: refLabel(ctx.index, it.b, it.c),
  }));
  const refSel = h('select', { 'aria-label': '나눔할 본문' },
    ...options.map((o, i) => h('option', { value: String(i) }, o.label)),
  );
  const verse = h('input', { type: 'text', inputmode: 'numeric', placeholder: '절(선택)', 'aria-label': '절' });
  const area = h('textarea', { rows: 3, placeholder: '오늘 읽은 말씀에서 나누고 싶은 한 줄을 적어 보세요.', maxlength: 500 });
  const send = h('button', { class: 'btn primary', type: 'button' }, '나누기');
  send.addEventListener('click', async () => {
    const body = area.value.trim();
    if (!body) { toast('나눌 내용을 적어 주세요', 'bad'); return; }
    const pick = options[Number(refSel.value) || 0].it;
    const v = verse.value.trim() ? Number(verse.value.trim()) : null;
    send.disabled = true;
    const noteId = 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const { error } = await supabase.from('room_notes').insert({
      id: noteId, room_id: room.id, user_id: state.user.id,
      display_name: state.user.email?.split('@')[0] || '나',
      book: pick.b, chapter: pick.c, verse: v, body,
    });
    send.disabled = false;
    if (error) { toast('나눔을 남기지 못했어요', 'bad'); console.warn(error); return; }
    area.value = ''; verse.value = '';
    addNote({ b: pick.b, c: pick.c, v, body, room: room.id });
    toast('나눔을 남겼어요', 'good');
    await renderFeed(ctx, host.parentElement.querySelector('.feed'), room.id);
  });
  host.append(
    h('div', { class: 'row wrap' }, refSel, h('div', { class: 'nowrap verse-in' }, verse)),
    area,
    h('div', { class: 'row between mt' }, h('span', { class: 'tiny muted', text: '로그인한 이름으로 보여요' }), send),
  );
}

async function renderFeed(ctx, host, roomId) {
  const { data, error } = await supabase.from('room_notes').select('*').eq('room_id', roomId).order('created_at', { ascending: false }).limit(40);
  clear(host);
  if (error) { host.append(h('p', { class: 'small-txt muted', text: '나눔을 불러오지 못했어요.' })); return; }
  if (!data || !data.length) { host.append(h('p', { class: 'small-txt muted', text: '아직 나눔이 없어요. 첫 나눔을 남겨 보세요.' })); return; }
  for (const n of data) {
    host.append(h('div', { class: 'note' },
      h('div', { class: 'note-head' },
        h('span', { class: 'note-ref' }, h('a', { href: `./#/read/${n.book}/${n.chapter}${n.verse ? '/' + n.verse : ''}` }, refLabel(ctx.index, n.book, n.chapter, n.verse))),
        h('span', { class: 'tiny muted', text: `${n.display_name || '이름 없음'} · ${String(n.created_at).slice(5, 10).replace('-', '/')}` }),
      ),
      h('p', { class: 'note-body', text: n.body }),
    ));
  }
}

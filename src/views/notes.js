// 묵상 노트 · 표시한 구절 모아보기
import { h, clear, toast, openModal, fmtDate, refLabel, parseISO } from '../ui.js';
import { state, editNote, removeNote } from '../state.js';

export function renderNotes(root, ctx, query) {
  const tab = query.get('tab') === 'marks' ? 'marks' : 'notes';
  root.append(h('div', { class: 'page-head' },
    h('div', null, h('span', { class: 'eyebrow', text: '내 기록' }), h('h1', { class: 'h1', text: '묵상 노트' })),
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn small ' + (tab === 'notes' ? 'primary' : ''), type: 'button', on: { click: () => ctx.go('#/notes') } }, `✍️ 묵상 ${state.notes.length}`),
      h('button', { class: 'btn small ' + (tab === 'marks' ? 'primary' : ''), type: 'button', on: { click: () => ctx.go('#/notes?tab=marks') } }, `🖍 표시한 구절 ${Object.keys(state.hl).length + Object.keys(state.bm).length}`),
    ),
  ));
  if (tab === 'marks') renderMarks(root, ctx);
  else renderNoteList(root, ctx);
}

function renderNoteList(root, ctx) {
  if (!state.notes.length) {
    root.append(h('section', { class: 'card' },
      h('p', { class: 'small-txt' }, '아직 남긴 묵상이 없어요. 읽기 화면에서 구절을 누르면 묵상 메모를 남길 수 있어요.'),
      h('a', { class: 'btn primary mt', href: './#/' }, '오늘 읽기로 가기'),
    ));
    return;
  }
  const search = h('input', { type: 'search', placeholder: '내용으로 찾기', 'aria-label': '노트 검색' });
  const list = h('div', { class: 'mt' });
  const paint = () => {
    clear(list);
    const q = search.value.trim().toLowerCase();
    const items = state.notes.filter((n) => !n.room && (!q || n.body.toLowerCase().includes(q)));
    if (!items.length) { list.append(h('p', { class: 'card small-txt muted', text: '찾는 노트가 없어요.' })); return; }
    for (const n of items) {
      list.append(h('article', { class: 'note' },
        h('div', { class: 'note-head' },
          h('a', { class: 'note-ref', href: `./#/read/${n.b}/${n.c}${n.v ? '/' + n.v : ''}` }, refLabel(ctx.index, n.b, n.c, n.v)),
          h('span', { class: 'tiny muted', text: fmtDate(String(n.updatedAt).slice(0, 10)) }),
        ),
        h('p', { class: 'note-body', text: n.body }),
        h('div', { class: 'note-actions' },
          h('button', { class: 'btn small ghost', type: 'button', on: { click: () => openEdit(ctx, n, paint) } }, '수정'),
          h('button', { class: 'btn small ghost', type: 'button', on: { click: () => { if (confirm('이 묵상 노트를 지울까요?')) { removeNote(n.id); paint(); toast('지웠어요'); } } } }, '지우기'),
        ),
      ));
    }
  };
  search.addEventListener('input', paint);
  root.append(h('section', { class: 'card' }, h('div', { class: 'row wrap' }, search), h('p', { class: 'hint mt', text: '로그인하면 이 노트가 계정에도 저장돼 다른 기기에서 이어 볼 수 있어요.' })));
  root.append(list);
  paint();
}

function openEdit(ctx, n, after) {
  const area = h('textarea', { rows: 8 }, n.body);
  openModal({
    title: refLabel(ctx.index, n.b, n.c, n.v),
    body: area,
    actions: [
      { label: '취소' },
      { label: '저장', primary: true, onClick: () => { if (!area.value.trim()) { toast('내용을 적어 주세요', 'bad'); return true; } editNote(n.id, area.value.trim()); toast('고쳤어요', 'good'); after(); } },
    ],
  });
  setTimeout(() => area.focus(), 60);
}

function renderMarks(root, ctx) {
  const hlRows = Object.entries(state.hl).map(([k, color]) => {
    const [b, c, v] = k.split(':').map(Number);
    return { b, c, v, kind: 'hl', color };
  });
  const bmRows = Object.entries(state.bm).map(([k, at]) => {
    const [b, c, v] = k.split(':').map(Number);
    return { b, c, v, kind: 'bm', at };
  });
  const rows = [...hlRows, ...bmRows];
  if (!rows.length) {
    root.append(h('section', { class: 'card' },
      h('p', { class: 'small-txt' }, '아직 표시한 구절이 없어요. 읽다가 구절을 누르면 형광펜·북마크를 할 수 있어요.'),
      h('a', { class: 'btn primary mt', href: './#/plan?tab=books' }, '성경 펼쳐 보기'),
    ));
    return;
  }
  rows.sort((a, b) => (a.b - b.b) || (a.c - b.c) || (a.v - b.v));
  const list = h('div', { class: 'results' });
  for (const r of rows) {
    list.append(h('a', { class: 'result', href: `./#/read/${r.b}/${r.c}/${r.v}` },
      h('div', { class: 'row between' },
        h('span', { class: 'ref', text: refLabel(ctx.index, r.b, r.c, r.v) }),
        h('span', { class: 'pill ' + (r.kind === 'bm' ? 'yellow' : ''), text: r.kind === 'bm' ? '★ 북마크' : '형광펜' }),
      ),
    ));
  }
  root.append(h('section', { class: 'card' }, h('p', { class: 'small-txt muted', text: `${rows.length}곳에 표시했어요.` }), h('div', { class: 'mt' }, list)));
}

export { parseISO };

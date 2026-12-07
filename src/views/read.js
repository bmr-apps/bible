// 성경 읽기 화면 — 본문 · 형광펜 · 북마크 · 묵상 메모 · AI 말씀 도우미
import { h, clear, toast, openModal, closeModal, openSheet, closeSheet, refLabel, ICON } from '../ui.js';
import { state, setLast, highlightOf, setHighlight, isBookmarked, toggleBookmark, isDone, toggleDone, notesFor, addNote, removeNote, setSettings } from '../state.js';
import { supabase, FN_URL } from '../supabase.js';

const HL_COLORS = [['y', '노랑'], ['g', '초록'], ['b', '하늘'], ['p', '분홍'], ['o', '주황']];
let keyHandler = null;

export async function renderRead(root, ctx, b, c, v) {
  const bookNo = Number(b), chap = Number(c);
  const bkMeta = ctx.index.books[bookNo - 1];
  if (!bkMeta) { root.append(h('p', { class: 'card', text: '없는 책입니다.' })); return; }
  const chapter = Math.min(Math.max(1, chap), bkMeta.chapters);

  let book;
  try { book = await ctx.loadBook(bookNo); }
  catch (e) {
    root.append(h('div', { class: 'card' }, h('p', { text: '본문을 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.' }), h('a', { class: 'btn mt', href: './#/' }, '처음으로')));
    return;
  }
  const ch = book.chapters[chapter - 1];
  if (!ch) { root.append(h('p', { class: 'card', text: '없는 장입니다.' })); return; }

  setLast(bookNo, chapter, v ? Number(v) : null);

  const reader = h('div', { class: 'reader fs-' + (state.settings.font || 2) });

  // ---------- 상단 조작 ----------
  const transLabel = state.settings.trans === 'kr' ? '한글' : state.settings.trans === 'en' ? 'English' : '한+영';
  const selectBook = h('select', { 'aria-label': '책 선택' },
    ...ctx.index.books.map((x) => h('option', { value: String(x.id), selected: x.id === bookNo }, `${x.name} (${x.abbr})`)),
  );
  const selectChap = h('select', { 'aria-label': '장 선택' }, ...Array.from({ length: bkMeta.chapters }, (_, i) =>
    h('option', { value: String(i + 1), selected: i + 1 === chapter }, `${i + 1}장`)));
  selectBook.addEventListener('change', () => ctx.go(`#/read/${selectBook.value}/1`));
  selectChap.addEventListener('change', () => ctx.go(`#/read/${bookNo}/${selectChap.value}`));

  reader.append(h('div', { class: 'reader-bar' },
    h('div', { class: 'reader-bar-row' },
      h('button', { class: 'btn icon', type: 'button', 'aria-label': '이전 장', title: '이전 장', on: { click: () => goPrev(ctx, bookNo, chapter) } }, '←'),
      h('div', { class: 'reader-title grow' },
        h('a', { class: 'bk', href: `./#/read/${bookNo}/1` }, `${bkMeta.name} ${chapter}장`),
        h('span', { class: 'en', text: bkMeta.english }),
      ),
      h('div', { class: 'fs-btns', role: 'group', 'aria-label': '글자 크기' },
        h('button', { type: 'button', 'aria-label': '글자 작게', on: { click: () => { setSettings({ font: Math.max(1, (state.settings.font || 2) - 1) }); applyFont(); } } }, 'A−'),
        h('button', { type: 'button', 'aria-label': '글자 크게', on: { click: () => { setSettings({ font: Math.min(5, (state.settings.font || 2) + 1) }); applyFont(); } } }, 'A+'),
      ),
      h('button', { class: 'btn icon', type: 'button', 'aria-label': 'AI 말씀 도우미', title: 'AI 말씀 도우미', on: { click: () => openAi(ctx, bookNo, chapter, null, ch) } }, '✨'),
    ),
    h('div', { class: 'reader-bar-row' },
      h('div', { class: 'reader-selects grow' }, selectBook, selectChap),
      h('button', {
        class: 'btn small', type: 'button', 'aria-label': '번역 표시 바꾸기',
        on: { click: () => { const order = ['both', 'kr', 'en']; const next = order[(order.indexOf(state.settings.trans) + 1) % 3]; setSettings({ trans: next }); ctx.go(`#/read/${bookNo}/${chapter}`); } },
      }, transLabel),
    ),
  ));

  const applyFont = () => {
    reader.className = 'reader fs-' + (state.settings.font || 2);
  };

  // ---------- 본문 ----------
  const list = h('div', { class: 'verses', role: 'list' });
  const trans = state.settings.trans || 'both';
  let selected = null;
  for (let i = 0; i < ch.k.length; i++) {
    const num = i + 1;
    const hl = highlightOf(bookNo, chapter, num);
    const bm = isBookmarked(bookNo, chapter, num);
    const myNotes = notesFor(bookNo, chapter, num);
    const row = h('div', {
      class: 'verse' + (hl ? ' hl-' + hl : ''), 'data-v': String(num), role: 'listitem', tabindex: '0',
      'aria-label': `${num}절`,
    },
    h('span', { class: 'num', text: String(num) }),
    h('span', { class: 'text' },
      trans !== 'en' ? ch.k[i] : '',
      trans === 'both' ? h('span', { class: 'en', text: ch.e[i] || '' }) : (trans === 'en' ? ch.e[i] || '' : ''),
      h('span', { class: 'marks' },
        bm ? h('i', { title: '북마크' }, '★') : null,
        myNotes.length ? h('i', { title: '묵상 메모' }, '✍️') : null,
      ),
    ),
    );
    const pick = () => { selectVerse(reader, row, num); openVerseSheet(ctx, bookNo, chapter, num, ch, row); };
    row.addEventListener('click', pick);
    row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
    list.append(row);
  }
  reader.append(list);

  // ---------- 끝 ----------
  const doneNow = isDone(bookNo, chapter);
  const doneBtn = h('button', {
    class: 'btn ' + (doneNow ? 'green' : 'primary'), type: 'button',
    on: { click: (e) => { const on = toggleDone(bookNo, chapter); e.currentTarget.className = 'btn ' + (on ? 'green' : 'primary'); e.currentTarget.textContent = on ? '✓ 이 장 완독' : '이 장 완독 표시'; } },
  }, doneNow ? '✓ 이 장 완독' : '이 장 완독 표시');
  reader.append(h('div', { class: 'chapter-end' },
    h('p', { class: 'small-txt muted', text: `${bkMeta.name} ${chapter}장 끝` }),
    h('div', { class: 'btn-row mt', style: null },
      doneBtn,
      h('button', { class: 'btn', type: 'button', on: { click: () => openAi(ctx, bookNo, chapter, null, ch) } }, '✨ AI 도우미'),
    ),
    h('div', { class: 'reader-foot mt' },
      h('button', { class: 'btn', type: 'button', on: { click: () => goPrev(ctx, bookNo, chapter) } }, '← 이전 장'),
      h('button', { class: 'btn', type: 'button', on: { click: () => goNext(ctx, bookNo, chapter) } }, '다음 장 →'),
    ),
  ));

  root.append(reader);
  closeSheet();

  // 특정 절로 들어왔으면 그 절을 표시하고 보여 준다
  if (v) {
    const row = list.querySelector(`.verse[data-v="${Number(v)}"]`);
    if (row) { selectVerse(reader, row, Number(v)); setTimeout(() => row.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60); }
  } else {
    window.scrollTo({ top: 0 });
  }

  if (keyHandler) window.removeEventListener('keydown', keyHandler);
  keyHandler = (e) => {
    if (e.target && /input|textarea|select/i.test(e.target.tagName)) return;
    if (e.key === 'ArrowLeft') goPrev(ctx, bookNo, chapter);
    else if (e.key === 'ArrowRight') goNext(ctx, bookNo, chapter);
    else if (e.key === 'Escape') { closeSheet(); }
  };
  window.addEventListener('keydown', keyHandler);
}

function selectVerse(reader, row, num) {
  for (const x of reader.querySelectorAll('.verse.sel')) x.classList.remove('sel');
  if (row) row.classList.add('sel');
  void num;
}

function chapterPos(ctx, b, c) {
  const book = ctx.index.books[b - 1];
  if (c < 1) {
    if (b <= 1) return null;
    return { b: b - 1, c: ctx.index.books[b - 2].chapters };
  }
  if (c > book.chapters) {
    if (b >= 66) return null;
    return { b: b + 1, c: 1 };
  }
  return { b, c };
}
function goPrev(ctx, b, c) { const p = chapterPos(ctx, b, c - 1); if (p) { closeSheet(); ctx.go(`#/read/${p.b}/${p.c}`); } else toast('첫 장입니다'); }
function goNext(ctx, b, c) { const p = chapterPos(ctx, b, c + 1); if (p) { closeSheet(); ctx.go(`#/read/${p.b}/${p.c}`); } else toast('마지막 장입니다'); }

// ---------- 구절 동작 시트 ----------
function openVerseSheet(ctx, b, c, v, ch, row) {
  const { index } = ctx;
  const ref = refLabel(index, b, c, v);
  const text = ch.k[v - 1] || ch.e[v - 1] || '';
  const cur = highlightOf(b, c, v);
  const sheet = h('div', null,
    h('div', { class: 'sheet-head' },
      h('span', { class: 'sheet-ref', text: ref }),
      h('button', { class: 'btn small ghost', type: 'button', 'aria-label': '닫기', on: { click: closeSheet } }, '✕'),
    ),
    h('p', { class: 'sheet-text', text }),
    h('div', { class: 'swatches', role: 'group', 'aria-label': '형광펜 색' },
      ...HL_COLORS.map(([k, name]) => h('button', {
        class: 'swatch ' + k, type: 'button', title: name, 'aria-label': '형광펜 ' + name,
        on: { click: () => applyHl(ctx, b, c, v, cur === k ? null : k) },
      })),
      h('button', { class: 'swatch none', type: 'button', title: '형광펜 지우기', 'aria-label': '형광펜 지우기', on: { click: () => applyHl(ctx, b, c, v, null) } }, '⌫'),
    ),
    h('div', { class: 'sheet-actions' },
      (() => {
        const bmBtn = h('button', {
          class: 'btn', type: 'button',
          on: {
            click: () => {
              const on = toggleBookmark(b, c, v);
              bmBtn.textContent = on ? '★ 북마크 해제' : '☆ 북마크';
              toast(on ? '북마크에 담았어요' : '북마크를 뺐어요');
              refreshMarks(document.querySelector(`.verses .verse[data-v="${v}"]`), b, c, v);
            },
          },
        }, isBookmarked(b, c, v) ? '★ 북마크 해제' : '☆ 북마크');
        return bmBtn;
      })(),
      h('button', { class: 'btn', type: 'button', on: { click: () => openNoteEditor(ctx, b, c, v, ch) } }, '✍️ 묵상 메모'),
      h('button', { class: 'btn yellow', type: 'button', on: { click: () => openAi(ctx, b, c, v, ch) } }, '✨ AI 말씀 도우미'),
      h('button', { class: 'btn', type: 'button', on: { click: async () => {
        const line = `${ref} ${text}`;
        try { await navigator.clipboard.writeText(line); toast('복사했어요'); } catch { toast('복사하지 못했어요', 'bad'); }
      } } }, '⧉ 복사'),
    ),
  );
  openSheet(sheet);
  void row;
}

function applyHl(ctx, b, c, v, color) {
  setHighlight(b, c, v, color);
  const row = document.querySelector(`.verses .verse[data-v="${v}"]`);
  if (row) {
    row.className = row.className.replace(/\bhl-[a-z]\b/g, '').trim();
    if (color) row.classList.add('hl-' + color);
  }
  toast(color ? '형광펜을 칠했어요' : '형광펜을 지웠어요');
  refreshMarks(row, b, c, v);
}

function refreshMarks(row, b, c, v) {
  if (!row) return;
  const markBox = row.querySelector('.marks');
  if (!markBox) return;
  const bm = isBookmarked(b, c, v);
  const n = notesFor(b, c, v).length;
  markBox.replaceChildren(
    ...(bm ? [h('i', { title: '북마크' }, '★')] : []),
    ...(n ? [h('i', { title: '묵상 메모' }, '✍️')] : []),
  );
}

// ---------- 묵상 메모 ----------
function openNoteEditor(ctx, b, c, v, ch) {
  const ref = refLabel(ctx.index, b, c, v);
  const mine = notesFor(b, c, v);
  const area = h('textarea', { placeholder: '오늘 이 말씀 앞에서 느낀 것, 기도 제목, 결단을 적어 보세요.', rows: 6 });
  const list = h('div', { class: 'stack' });
  const renderList = () => {
    clear(list);
    for (const n of mine) {
      list.append(h('div', { class: 'note' },
        h('div', { class: 'note-head' },
          h('span', { class: 'note-ref', text: ref }),
          h('button', {
            class: 'btn small ghost', type: 'button', 'aria-label': '메모 지우기',
            on: { click: async () => { if (confirm('이 묵상 메모를 지울까요?')) { removeNote(n.id); mine.splice(mine.indexOf(n), 1); renderList(); } } },
          }, '🗑'),
        ),
        h('p', { class: 'note-body', text: n.body }),
      ));
    }
    if (!mine.length) list.append(h('p', { class: 'tiny muted', text: '이 구절에 남긴 메모가 아직 없어요.' }));
  };
  renderList();
  const body = h('div', null,
    h('p', { class: 'small-txt muted', text: `${ref} · ${(ch.k[v - 1] || '').slice(0, 90)}${(ch.k[v - 1] || '').length > 90 ? '…' : ''}` }),
    h('label', { class: 'field', for: 'note-area' }, '내 묵상'),
    area,
    h('p', { class: 'hint', text: '로그인하면 계정에도 저장되어 다른 기기에서 이어 볼 수 있어요.' }),
    h('div', { class: 'mt' }, list),
  );
  openModal({
    title: '묵상 메모',
    body,
    actions: [
      { label: '닫기' },
      {
        label: '저장', primary: true, onClick: () => {
          const text = area.value.trim();
          if (!text) { toast('내용을 적어 주세요', 'bad'); return true; }
          addNote({ b, c, v, body: text });
          toast('묵상 메모를 저장했어요', 'good');
          ctx.rerender();
        },
      },
    ],
  });
  area.id = 'note-area';
  setTimeout(() => area.focus(), 60);
}

// ---------- AI 말씀 도우미 ----------
export async function openAi(ctx, b, c, v, ch) {
  const ref = refLabel(ctx.index, b, c, v);
  const body = h('div', null);
  const foot = h('div', { class: 'btn-row mt' });
  openModal({ title: '✨ AI 말씀 도우미', body: h('div', null, h('div', { class: 'card-head' }, h('span', { class: 'pill blue', text: ref }), h('span', { class: 'tiny muted', text: '배경 · 요약 · 묵상 질문' })), body, foot), wide: true });

  const { data: { session } } = await supabase.auth.getSession();
  if (!session) {
    body.append(h('div', { class: 'ai-block' },
      h('p', { class: 'small-txt' }, 'AI 말씀 도우미는 로그인하면 쓸 수 있어요. 별무리학교 BMR APPS 계정(구글 로그인)으로 이어 주세요.'),
      h('button', { class: 'btn primary mt', type: 'button', on: { click: () => { closeModal(); ctx.openAccount(); } } }, '로그인하기'),
    ));
    return;
  }

  body.append(h('div', { class: 'ai-loading' }, h('span', { class: 'dots' }, h('i'), h('i'), h('i')), h('span', { text: '말씀을 읽고 있어요…' })));

  const kText = v ? (ch.k[v - 1] || '') : ch.k.join(' ');
  const eText = v ? (ch.e[v - 1] || '') : ch.e.join(' ');
  const passage = v ? `${ref}\n한글: ${kText}\n영어: ${eText}` : `${ref}\n한글: ${kText}\n영어: ${eText}`;
  try {
    const r = await fetch(`${FN_URL}/ai`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ b, c, v1: v || null, v2: v || null, text: passage.slice(0, 6000), scope: v ? 'verse' : 'chapter' }),
    });
    const data = await r.json().catch(() => ({}));
    clear(body);
    if (!r.ok) {
      body.append(h('div', { class: 'ai-block' },
        h('p', { class: 'error', text: data.error || `AI 도우미를 부르지 못했어요 (${r.status})` }),
        h('p', { class: 'hint', text: '잠시 뒤 다시 시도해 주세요. 같은 문제가 계속되면 선생님께 알려 주세요.' }),
      ));
      return;
    }
    const out = h('div', { class: 'ai-out' });
    formatAi(data.text || '', out);
    body.append(h('div', { class: 'ai-block' }, out));
    if (data.model) body.append(h('p', { class: 'tiny muted mt', text: `모델: ${data.model}` }));
    foot.append(
      h('button', { class: 'btn', type: 'button', on: { click: () => { closeModal(); openNoteEditor(ctx, b, c, v || 1, ch); } } }, '✍️ 묵상 메모로 남기기'),
      h('button', { class: 'btn ghost', type: 'button', on: { click: () => openAi(ctx, b, c, v, ch) } }, '다시 물어보기'),
    );
  } catch (e) {
    clear(body);
    body.append(h('div', { class: 'ai-block' }, h('p', { class: 'error', text: '연결이 잠시 끊겼어요. 다시 시도해 주세요.' }), h('p', { class: 'hint', text: String(e?.message || e) })));
  }
}

function formatAi(text, el) {
  // "1. 배경" 처럼 번호가 붙은 소제목을 굵게
  const lines = text.split(/\r?\n/);
  for (const line of lines) {
    const m = /^(\s*)([^\n]{1,30}?)([:：])\s*(.*)$/.exec(line);
    if (m && /배경|요약|질문|적용|기도|핵심|해설|묵상/.test(m[2])) {
      el.append(h('p', null, h('b', { text: m[2] + m[3] }), ' ' + m[4]));
    } else el.append(document.createTextNode(line + '\n'));
  }
}

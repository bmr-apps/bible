// 말씀 검색 — 지금 읽는 책 또는 성경 전체(필요할 때 차례로 받아 옴)
import { h, clear, toast, refLabel } from '../ui.js';
import { state } from '../state.js';
import { loadBook } from '../data.js';

let lastQuery = '';
let lastScope = 'all';
let runToken = 0;

export function renderSearch(root, ctx, query) {
  const q0 = query.get('q') || lastQuery;
  const input = h('input', {
    type: 'search', placeholder: '단어나 구절을 넣어 보세요 (예: 사랑, 빛, 두려워하지)', value: q0,
    'aria-label': '검색어', enterkeyhint: 'search',
  });
  const scopeSel = h('select', { 'aria-label': '검색 범위' },
    h('option', { value: 'all' }, '성경 전체'),
    ...ctx.index.books.map((b) => h('option', { value: String(b.id), selected: String(b.id) === String(state.last?.b || '') }, `${b.name} 안에서`)),
  );
  scopeSel.value = lastScope;
  const out = h('div', { class: 'mt' });
  const status = h('p', { class: 'small-txt muted mt', text: '' });

  const form = h('form', { class: 'searchbox', role: 'search' },
    input,
    h('button', { class: 'btn primary', type: 'submit' }, '찾기'),
  );
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = input.value.trim();
    if (!q) { input.focus(); return; }
    lastQuery = q; lastScope = scopeSel.value;
    run(ctx, q, scopeSel.value, out, status);
  });
  scopeSel.addEventListener('change', () => { lastScope = scopeSel.value; if (input.value.trim()) run(ctx, input.value.trim(), scopeSel.value, out, status); });

  root.append(h('div', { class: 'page-head' },
    h('div', null, h('span', { class: 'eyebrow', text: '검색' }), h('h1', { class: 'h1', text: '말씀 찾기' })),
  ));
  root.append(h('section', { class: 'card' }, form, h('div', { class: 'row wrap mt' }, h('label', { class: 'tiny muted' }, '범위'), scopeSel), status));
  root.append(out);

  if (q0) run(ctx, q0, scopeSel.value, out, status);
  else out.append(h('p', { class: 'card mt small-txt muted', text: '찾고 싶은 단어를 넣으면 구절을 모아 보여 드려요. 성경 전체 검색은 처음 한 번 성경을 받아 오느라 조금 걸릴 수 있어요.' }));
  setTimeout(() => input.focus(), 40);
}

async function run(ctx, q, scope, out, status) {
  const token = ++runToken;
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  clear(out);
  const results = [];
  const MAX = 300;
  const ids = scope === 'all' ? ctx.index.books.map((b) => b.id) : [Number(scope)];
  status.textContent = scope === 'all' ? '성경 전체에서 찾는 중…' : '찾는 중…';

  const prog = h('p', { class: 'tiny muted' });
  out.append(prog);
  for (let i = 0; i < ids.length; i++) {
    if (token !== runToken) return;
    const id = ids[i];
    let book;
    try { book = await loadBook(id); } catch { continue; }
    if (token !== runToken) return;
    for (const ch of book.chapters) {
      for (let v = 0; v < ch.k.length; v++) {
        const k = ch.k[v].toLowerCase();
        const e = (ch.e[v] || '').toLowerCase();
        if (terms.every((t) => k.includes(t) || e.includes(t))) {
          results.push({ b: id, c: ch.c, v: v + 1, k: ch.k[v], e: ch.e[v] || '' });
          if (results.length >= MAX) break;
        }
      }
      if (results.length >= MAX) break;
    }
    if (scope === 'all') prog.textContent = `성경 전체 받는 중… ${i + 1}/${ids.length}권 · ${results.length}곳`;
    if (results.length >= MAX) break;
  }
  if (token !== runToken) return;
  prog.remove();
  status.textContent = '';
  out.append(h('p', { class: 'small-txt muted' }, results.length ? `‘${q}’ — ${results.length}곳${results.length >= MAX ? ' (앞 300곳)' : ''}` : `‘${q}’ 를 찾지 못했어요.`));
  const list = h('div', { class: 'results mt' });
  for (const r of results) {
    list.append(h('a', { class: 'result', href: `./#/read/${r.b}/${r.c}/${r.v}` },
      h('div', { class: 'ref', text: refLabel(ctx.index, r.b, r.c, r.v) }),
      h('div', { class: 'txt', html: mark(r.k, terms) }),
      h('span', { class: 'en', html: mark(r.e, terms) }),
    ));
  }
  out.append(list);
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}
function mark(text, terms) {
  let html = esc(text);
  for (const t of terms) {
    const re = new RegExp(escRe(t), 'gi');
    html = html.replace(re, (m) => `\u0001${m}\u0002`);
  }
  return html.replace(/\u0001/g, '<mark>').replace(/\u0002/g, '</mark>');
}
function escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

export { lastQuery };

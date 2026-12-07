// 화면 조각 도우미 — 요소 만들기, 토스트, 모달, 시트
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = String(v);
      else if (k === 'html') el.innerHTML = v; // 우리가 만든 고정 SVG에만 쓴다
      else if (k === 'on') for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k === 'style') continue; // CSP: 인라인 style 금지
      else if (k in el && typeof v !== 'string') el[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const kid of kids.flat(9)) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
export const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };

// ---------- 토스트 ----------
let toastTimer = 0;
export function toast(msg, kind = '') {
  const el = $('#toast');
  if (!el) return;
  el.textContent = msg;
  el.className = 'toast' + (kind ? ' ' + kind : '');
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
}

// ---------- 모달 ----------
export function openModal({ title, body, actions = [], wide = false, onClose } = {}) {
  const root = $('#modal');
  const box = h('div', { class: 'modal-box' + (wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title || '창' });
  const close = () => { root.hidden = true; clear(root); root.onclick = null; document.removeEventListener('keydown', onKey); if (onClose) onClose(); };
  const head = h('div', { class: 'modal-head' },
    h('h2', { class: 'h2', text: title || '' }),
    h('button', { class: 'btn small ghost', type: 'button', 'aria-label': '닫기', on: { click: close } }, '✕'),
  );
  box.append(head);
  if (body) box.append(body);
  if (actions.length) {
    box.append(h('div', { class: 'btn-row mt' }, actions.map((a) => h('button', {
      class: 'btn' + (a.primary ? ' primary' : ''), type: 'button',
      on: { click: () => { const keep = a.onClick?.(); if (!keep) close(); } },
    }, a.label))));
  }
  clear(root).append(box);
  root.hidden = false;
  root.onclick = (e) => { if (e.target === root) close(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  const first = box.querySelector('input, textarea, button');
  if (first) setTimeout(() => first.focus(), 30);
  return { close, box };
}

export function closeModal() {
  const root = $('#modal');
  if (!root || root.hidden) return;
  root.hidden = true;
  clear(root);
}

export function confirmBox(title, text, okLabel = '확인', danger = false) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (done) return; done = true; resolve(v); };
    const { close } = openModal({
      title,
      body: h('p', { class: 'small-txt', text }),
      actions: [
        { label: '취소', onClick: () => finish(false) },
        { label: okLabel, primary: !danger, onClick: () => finish(true) },
      ],
      onClose: () => finish(false),
    });
    // onClose 뒤에도 resolve 되도록
    void close;
  });
}

// ---------- 구절 동작 시트 ----------
export function openSheet(node) {
  const root = $('#sheet');
  clear(root).append(node);
  root.hidden = false;
}
export function closeSheet() {
  const root = $('#sheet');
  if (!root) return;
  root.hidden = true;
  clear(root);
}

// ---------- 날짜 ----------
export const pad2 = (n) => String(n).padStart(2, '0');
export function todayISO(d = new Date()) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
export function parseISO(s) {
  if (s instanceof Date) return new Date(s.getFullYear(), s.getMonth(), s.getDate());
  const [y, m, d] = String(s).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}
export function addDays(s, n) {
  const d = parseISO(s);
  d.setDate(d.getDate() + n);
  return d;
}
export function daysBetween(a, b) {
  const A = parseISO(a), B = parseISO(b);
  return Math.round((B - A) / 86400000);
}
const WD = ['일', '월', '화', '수', '목', '금', '토'];
export function fmtDate(s, withWeek = true) {
  const d = parseISO(s);
  return `${d.getMonth() + 1}월 ${d.getDate()}일${withWeek ? ' (' + WD[d.getDay()] + ')' : ''}`;
}
export function fmtDateLong(s) {
  const d = parseISO(s);
  return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 ${WD[d.getDay()]}요일`;
}

// ---------- 성경 참조 ----------
export function refLabel(index, b, c, v1, v2) {
  const bk = index?.books?.[b - 1];
  const name = bk ? bk.name : `${b}번 책`;
  if (!c) return name;
  if (v1) return `${name} ${c}:${v1}${v2 && v2 !== v1 ? '-' + v2 : ''}`;
  return `${name} ${c}장`;
}

export function groupSegments(segs) {
  // 같은 책의 이어진 장을 묶어 "창세기 1–3" 으로
  const out = [];
  for (const s of segs) {
    const last = out[out.length - 1];
    const contiguous = last && last.b === s.b && !last.v1 && !s.v1 && s.c === last.c1 + last.count;
    if (contiguous) { last.count++; last.c1 = last.c1; }
    else out.push({ b: s.b, c1: s.c, count: 1, v1: s.v1, v2: s.v2 });
  }
  return out.map((g) => ({ ...g, label: null }));
}

export function esc(s) { return String(s).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m])); }

// 고정 아이콘(SVG) — 외부 이미지·CDN 없이
export const ICON = {
  logo: '<svg viewBox="0 0 40 40" aria-hidden="true"><rect x="2" y="4" width="36" height="32" fill="#ffdc1a" stroke="#111" stroke-width="2"/><path d="M20 4v32" stroke="#111" stroke-width="2"/><path d="M8 12h7M8 17h7M8 22h7M25 12h7M25 17h7M25 22h7" stroke="#111" stroke-width="2"/><path d="M20 27v6M17 30h6" stroke="#111" stroke-width="2.4"/></svg>',
  book: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h7v16H4zM13 4h7v16h-7z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M11 4v16M13 4v16" stroke="currentColor" stroke-width="2"/></svg>',
  star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.7 5.8 6.3.7-4.7 4.3 1.3 6.2L12 17l-5.6 3 1.3-6.2L3 9.5l6.3-.7z" fill="#ffdc1a" stroke="currentColor" stroke-width="2"/></svg>',
};

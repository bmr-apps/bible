// 별무리 성경 읽기 — 화면 이어 붙이기
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import './style.css';
import { h, clear, toast, openModal, closeModal, closeSheet } from './ui.js';
import { loadIndex, loadBook, loadMcheyne } from './data.js';
import { state, setPlan } from './state.js';
import { buildSchedule } from './plans.js';
import { supabase } from './supabase.js';
import { loginWithGoogle, loginWithPassword, logout, onUserChange } from './auth.js';
import { attachUser, initSync, syncNow, syncLabel } from './sync.js';
import { renderHome } from './views/home.js';
import { renderRead } from './views/read.js';
import { renderPlan } from './views/plan.js';
import { renderSearch } from './views/search.js';
import { renderRooms, renderRoom } from './views/rooms.js';
import { renderNotes } from './views/notes.js';
import { renderSettings } from './views/settings.js';
import './pwa.js';

const main = document.querySelector('#main');
let index = null;
let mcheyneData = null;
let schedCache = null;
let schedKey = '';
let rendering = false;

function scheduleFor(plan) {
  const key = JSON.stringify(plan);
  if (schedCache && schedKey === key) return schedCache;
  schedCache = buildSchedule(plan, index, mcheyneData);
  schedKey = key;
  return schedCache;
}

const ctx = {
  index: null,
  loadBook,
  go,
  rerender: () => render(true),
  rerenderSoon: () => render(true),
  setPlanStart: (d) => setPlan({ ...state.plan, start: d }),
  openAccount,
  logout: doLogout,
  syncNow: () => syncNow(),
  schedule: () => scheduleFor(state.plan),
  scheduleFor: (plan) => scheduleFor(plan),
};

function go(hash) {
  if (location.hash === hash) render(false);
  else location.hash = hash;
}

function parseHash() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = raw.split('?');
  return { path: path || '/', query: new URLSearchParams(qs || '') };
}

async function ensureData(plan) {
  if (plan.kind === 'mcheyne' && !mcheyneData) mcheyneData = await loadMcheyne();
}

async function render(keepScroll = false) {
  if (!index || rendering) return;
  rendering = true;
  const y = window.scrollY;
  const { path, query } = parseHash();
  try {
    await ensureData(state.plan);
    clear(main);
    const m = /^\/read\/(\d+)\/(\d+)(?:\/(\d+))?$/.exec(path);
    if (m) await renderRead(main, ctx, m[1], m[2], m[3]);
    else if (path === '/plan') await renderPlan(main, ctx, query);
    else if (path === '/search') renderSearch(main, ctx, query);
    else if (path === '/rooms') await renderRooms(main, ctx, query);
    else if (/^\/rooms\/[\w-]+$/.test(path)) await renderRoom(main, ctx, path.split('/')[2]);
    else if (path === '/notes') renderNotes(main, ctx, query);
    else if (path === '/settings') renderSettings(main, ctx);
    else renderHome(main, ctx);
    setNav(path);
    const roomMatch = path.startsWith('/rooms/');
    if (keepScroll && !roomMatch) window.scrollTo(0, y);
    else window.scrollTo(0, 0);
  } catch (e) {
    console.error(e);
    clear(main).append(h('div', { class: 'card' },
      h('h2', { class: 'h2', text: '화면을 열지 못했어요' }),
      h('p', { class: 'small-txt mt', text: '인터넷 연결을 확인하고 다시 시도해 주세요.' }),
      h('button', { class: 'btn mt', type: 'button', on: { click: () => render(false) } }, '다시 열기'),
    ));
  } finally {
    rendering = false;
  }
}

function setNav(path) {
  const root = path === '/' ? 'home'
    : path.startsWith('/plan') ? 'plan'
      : path.startsWith('/search') ? 'search'
        : path.startsWith('/rooms') ? 'rooms'
          : path.startsWith('/notes') ? 'notes' : '';
  for (const a of document.querySelectorAll('[data-nav]')) a.classList.toggle('on', a.dataset.nav === root);
}

// ---------- 계정 ----------
function updateAccountBtn() {
  const btn = document.querySelector('#account-btn');
  if (!btn) return;
  btn.textContent = state.user ? String(state.user.email || '내 계정').split('@')[0] + ' ▾' : '로그인';
}

function openAccount() {
  if (state.user) {
    openModal({
      title: '내 계정',
      body: h('div', null,
        h('p', { class: 'small-txt' }, h('b', { text: state.user.email })),
        h('p', { class: 'hint mt', text: `${syncLabel()} · 완독 ${Object.keys(state.done).length}장 · 묵상 ${state.notes.length}개` }),
        h('p', { class: 'hint', text: '로그아웃해도 이 기기의 읽기 기록은 그대로 남아요.' }),
      ),
      actions: [
        { label: '닫기' },
        { label: '지금 동기화', onClick: async () => { const r = await syncNow(); toast(r?.ok ? '계정과 맞췄어요' : '동기화하지 못했어요', r?.ok ? 'good' : 'bad'); } },
        { label: '로그아웃', onClick: () => doLogout() },
      ],
    });
    return;
  }
  const email = h('input', { type: 'text', placeholder: '이메일', autocomplete: 'username' });
  const pw = h('input', { type: 'password', placeholder: '비밀번호', autocomplete: 'current-password' });
  const err = h('p', { class: 'error' });
  const body = h('div', null,
    h('p', { class: 'small-txt' }, '별무리학교 BMR APPS 계정으로 이어 주세요. 허브(apps.bmrschool.net) 계정과 같습니다.'),
    h('button', { class: 'btn primary wide mt', type: 'button', on: { click: async () => { const { error } = await loginWithGoogle(); if (error) toast('구글 로그인을 열지 못했어요', 'bad'); } } }, '구글로 로그인'),
    h('div', { class: 'mt' },
      h('label', { class: 'field' }, '또는 이메일로 로그인'), email, h('div', { class: 'mt' }, pw), err,
      h('button', {
        class: 'btn wide mt', type: 'button',
        on: { click: async () => {
          err.textContent = '';
          const { error } = await loginWithPassword(email.value.trim(), pw.value);
          if (error) err.textContent = '로그인하지 못했어요. 이메일·비밀번호를 확인해 주세요.';
        } },
      }, '이메일로 로그인'),
    ),
    h('p', { class: 'hint mt', text: '로그인하지 않아도 읽기·묵상·통독표는 이 기기에서 쓸 수 있어요.' }),
  );
  openModal({ title: '로그인', body, actions: [{ label: '닫기' }] });
  setTimeout(() => email.focus(), 60);
}

async function doLogout() {
  await logout();
  toast('로그아웃했어요');
  closeModal();
  updateAccountBtn();
  render(true);
}

// ---------- 시작 ----------
async function boot() {
  initSync();
  document.querySelector('#account-btn')?.addEventListener('click', openAccount);
  window.addEventListener('hashchange', () => { closeSheet(); render(false); });
  try {
    index = await loadIndex();
  } catch (e) {
    clear(main).append(h('div', { class: 'card' }, h('h2', { class: 'h2', text: '성경 본문을 읽지 못했어요' }), h('p', { class: 'small-txt mt', text: '잠시 뒤 새로 고침해 주세요.' })));
    return;
  }
  ctx.index = index;
  updateAccountBtn();
  render(false);

  onUserChange(async (user) => {
    const wasIn = Boolean(state.user);
    attachUser(user);
    updateAccountBtn();
    if (user) {
      const name = user.user_metadata?.full_name || user.user_metadata?.name || String(user.email || '').split('@')[0];
      supabase.from('profiles').upsert({ user_id: user.id, display_name: String(name).slice(0, 40) }, { onConflict: 'user_id', ignoreDuplicates: true })
        .then(({ error }) => { if (error) console.warn('프로필 저장', error.message); });
      if (!wasIn) {
        closeModal();
        const r = await syncNow();
        if (r?.ok) toast(r.pushed ? `로그인했어요. 기기 기록 ${r.pushed}건을 계정과 합쳤어요` : '로그인했어요. 계정 기록과 같아요', 'good');
        else toast('로그인했어요', 'good');
      }
    }
    render(true);
  });
}

boot();

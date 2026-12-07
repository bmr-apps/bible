// 기기 저장소에 먼저 기록하고(local-first), 로그인하면 서버와 합칩니다.
import { local } from './store.js';
import { todayISO } from './ui.js';
import { defaultPlan, normalizePlan } from './plans.js';

const DEFAULT_SETTINGS = { font: 2, trans: 'both' };
const nowISO = () => new Date().toISOString();

export const state = {
  plan: normalizePlan(local.get('plan', null) || defaultPlan()),
  done: local.get('done', {}) || {},
  hl: local.get('hl', {}) || {},
  bm: local.get('bm', {}) || {},
  notes: Array.isArray(local.get('notes', [])) ? local.get('notes', []) : [],
  settings: { ...DEFAULT_SETTINGS, ...(local.get('settings', {}) || {}) },
  last: local.get('last', null) || null,
  user: null,
  syncedAt: local.get('syncedAt', null),
};

export const bus = new EventTarget();
function notify(type, detail = {}) {
  bus.dispatchEvent(new CustomEvent('mutate', { detail: { type, ...detail } }));
}
function persist(keys) {
  for (const k of keys) local.set(k, state[k]);
}

export const K = (b, c, v) => `${b}:${c}${v ? ':' + v : ''}`;

// ---------- 계획 ----------
export function setPlan(plan) {
  state.plan = normalizePlan(plan);
  persist(['plan']);
  notify('plan', { plan: state.plan });
}
export function setPlanStart(start) {
  setPlan({ ...state.plan, start });
}

// ---------- 읽음 표시 ----------
export function isDone(b, c) { return Boolean(state.done[K(b, c)]); }
export function toggleDone(b, c, when = nowISO()) {
  const k = K(b, c);
  if (state.done[k]) delete state.done[k];
  else state.done[k] = when;
  persist(['done']);
  notify('done', { key: k, done: Boolean(state.done[k]) });
  return Boolean(state.done[k]);
}
export function markDoneMany(items, when = nowISO()) {
  const changed = [];
  for (const it of items) {
    const k = K(it.b, it.c);
    if (!state.done[k]) { state.done[k] = when; changed.push(k); }
  }
  if (changed.length) { persist(['done']); notify('done', { keys: changed, done: true }); }
  return changed.length;
}
export function clearDone(b, c) {
  const k = K(b, c);
  if (!state.done[k]) return;
  delete state.done[k];
  persist(['done']);
  notify('done', { key: k, done: false });
}

// ---------- 형광펜 · 북마크 ----------
export function highlightOf(b, c, v) { return state.hl[K(b, c, v)] || null; }
export function setHighlight(b, c, v, color) {
  const k = K(b, c, v);
  if (!color) delete state.hl[k];
  else state.hl[k] = color;
  persist(['hl']);
  notify('highlight', { key: k, color: color || null });
}
export function isBookmarked(b, c, v) { return Boolean(state.bm[K(b, c, v)]); }
export function toggleBookmark(b, c, v) {
  const k = K(b, c, v);
  if (state.bm[k]) delete state.bm[k];
  else state.bm[k] = nowISO();
  persist(['bm']);
  notify('bookmark', { key: k, on: Boolean(state.bm[k]) });
  return Boolean(state.bm[k]);
}

// ---------- 묵상 노트 ----------
export function noteId() {
  return 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}
export function addNote({ b, c, v = null, body, room = null }) {
  const t = nowISO();
  const note = { id: noteId(), b, c, v, body, createdAt: t, updatedAt: t, room };
  state.notes.unshift(note);
  persist(['notes']);
  notify('note:add', { note });
  return note;
}
export function editNote(id, body) {
  const n = state.notes.find((x) => x.id === id);
  if (!n) return null;
  n.body = body;
  n.updatedAt = nowISO();
  persist(['notes']);
  notify('note:edit', { note: n });
  return n;
}
export function removeNote(id) {
  const i = state.notes.findIndex((x) => x.id === id);
  if (i < 0) return;
  const [n] = state.notes.splice(i, 1);
  persist(['notes']);
  notify('note:remove', { note: n });
}
export function notesFor(b, c, v) {
  return state.notes.filter((n) => n.b === b && n.c === c && (!v || n.v === v));
}

// ---------- 설정 ----------
export function setSettings(patch) {
  state.settings = { ...state.settings, ...patch };
  persist(['settings']);
  notify('settings', { settings: state.settings });
}
export function setLast(b, c, v) {
  state.last = { b, c, v: v || null, at: nowISO() };
  persist(['last']);
  notify('last', { last: state.last });
}

// ---------- 로그인 합치기 ----------
/** 서버에서 온 기록을 기기에 합친다. (기기에 이미 있는 값은 그대로) */
export function mergeRemote({ plan, done = {}, hl = {}, bm = {}, notes = [] }) {
  let changed = false;
  for (const [k, v] of Object.entries(done)) if (!state.done[k]) { state.done[k] = v; changed = true; }
  for (const [k, v] of Object.entries(hl)) if (!state.hl[k]) { state.hl[k] = v; changed = true; }
  for (const [k, v] of Object.entries(bm)) if (!state.bm[k]) { state.bm[k] = v; changed = true; }
  const ids = new Set(state.notes.map((n) => n.id));
  for (const n of notes) {
    if (!ids.has(n.id)) { state.notes.push(n); changed = true; }
    else {
      const mine = state.notes.find((x) => x.id === n.id);
      if (mine && new Date(n.updatedAt) > new Date(mine.updatedAt)) { mine.body = n.body; mine.updatedAt = n.updatedAt; changed = true; }
    }
  }
  state.notes.sort((a, b2) => String(b2.updatedAt).localeCompare(String(a.updatedAt)));
  if (changed) persist(['done', 'hl', 'bm', 'notes']);
  // 계획: 서버에 저장된 계획이 있으면 그것을 따른다
  if (plan) { state.plan = normalizePlan(plan); persist(['plan']); changed = true; }
  if (changed) notify('remote', {});
  return changed;
}

export function markSynced() {
  state.syncedAt = nowISO();
  persist(['syncedAt']);
}

export function localReset() {
  local.clear();
  state.plan = defaultPlan();
  state.done = {};
  state.hl = {};
  state.bm = {};
  state.notes = [];
  state.settings = { ...DEFAULT_SETTINGS };
  state.last = null;
  state.syncedAt = null;
  persist(['plan', 'done', 'hl', 'bm', 'notes', 'settings', 'last', 'syncedAt']);
  notify('reset', {});
}

export { todayISO };

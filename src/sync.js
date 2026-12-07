// 로그인한 계정과 기기 기록을 합치고, 바뀐 것을 서버에 저장합니다.
import { supabase } from './supabase.js';
import { state, bus, mergeRemote, markSynced } from './state.js';

let current = null;      // 로그인한 사용자
let pending = new Map(); // 종류 → 값 (잠깐 모았다가 한 번에 저장)
let timer = 0;
let busy = false;

const rowsFromDone = (keys) => keys.map((k) => {
  const [b, c] = k.split(':').map(Number);
  return { book: b, chapter: c, done_at: state.done[k] };
});
const rowsFromHl = (keys) => keys.map((k) => {
  const [b, c, v] = k.split(':').map(Number);
  return { book: b, chapter: c, verse: v, color: state.hl[k] };
});
const rowsFromBm = (keys) => keys.map((k) => {
  const [b, c, v] = k.split(':').map(Number);
  return { book: b, chapter: c, verse: v, created_at: state.bm[k] };
});

export function attachUser(user) {
  const changed = (current?.id ?? null) !== (user?.id ?? null);
  current = user || null;
  state.user = current;
  if (!current) { pending.clear(); return; }
  if (changed) { syncNow().catch(() => {}); }
}

export function initSync() {
  bus.addEventListener('mutate', (e) => {
    if (!current) return;
    const { type } = e.detail;
    if (type === 'done') queue('done');
    else if (type === 'highlight') queue('hl');
    else if (type === 'bookmark') queue('bm');
    else if (type === 'note:add' || type === 'note:edit') queue('notes');
    else if (type === 'note:remove') queue('notes');
    else if (type === 'plan') queue('plan');
    else if (type === 'reset') queue('all');
  });
  window.addEventListener('online', () => { if (current) flush(); });
}

function queue(kind) {
  pending.set(kind, true);
  clearTimeout(timer);
  timer = setTimeout(flush, 700);
}

async function flush() {
  if (!current || busy || !pending.size) return;
  busy = true;
  const kinds = new Set(pending.keys());
  pending.clear();
  try {
    if (kinds.has('all')) await pushAll();
    if (kinds.has('plan')) await pushPlan();
    if (kinds.has('done')) await pushRows('chapter_done', rowsFromDone(Object.keys(state.done)), 'user_id,book,chapter');
    if (kinds.has('hl')) await pushRows('highlights', rowsFromHl(Object.keys(state.hl)), 'user_id,book,chapter,verse');
    if (kinds.has('bm')) await pushRows('bookmarks', rowsFromBm(Object.keys(state.bm)), 'user_id,book,chapter,verse');
    if (kinds.has('notes')) await pushNotes();
    markSynced();
  } catch (e) {
    console.warn('동기화 실패', e?.message || e);
  } finally {
    busy = false;
    if (pending.size) queue('retry');
  }
}

async function pushRows(table, rows, onConflict) {
  if (!rows.length || !current) return;
  const withUser = rows.map((r) => ({ ...r, user_id: current.id }));
  const chunk = 500;
  for (let i = 0; i < withUser.length; i += chunk) {
    const { error } = await supabase.from(table).upsert(withUser.slice(i, i + chunk), { onConflict });
    if (error) throw error;
  }
}

async function pushPlan() {
  if (!current) return;
  const { error } = await supabase.from('plan_state').upsert({
    user_id: current.id,
    kind: state.plan.kind,
    start_date: state.plan.start,
    custom: state.plan.custom,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'user_id' });
  if (error) throw error;
}

async function pushNotes() {
  if (!current || !state.notes.length) return;
  const rows = state.notes.map((n) => ({
    id: n.id, user_id: current.id, book: n.b, chapter: n.c, verse: n.v,
    body: n.body, created_at: n.createdAt, updated_at: n.updatedAt,
  }));
  const { error } = await supabase.from('notes').upsert(rows, { onConflict: 'id' });
  if (error) throw error;
}

async function pushAll() {
  await pushPlan();
  await pushRows('chapter_done', rowsFromDone(Object.keys(state.done)), 'user_id,book,chapter');
  await pushRows('highlights', rowsFromHl(Object.keys(state.hl)), 'user_id,book,chapter,verse');
  await pushRows('bookmarks', rowsFromBm(Object.keys(state.bm)), 'user_id,book,chapter,verse');
  await pushNotes();
}

/** 서버 기록을 받아 기기 기록과 합친 뒤, 서버에 없던 기기 기록을 올린다 */
export async function syncNow() {
  if (!current) return { ok: false, reason: 'login' };
  try {
    const [planR, doneR, hlR, bmR, noteR] = await Promise.all([
      supabase.from('plan_state').select('*').eq('user_id', current.id).maybeSingle(),
      supabase.from('chapter_done').select('book,chapter,done_at').eq('user_id', current.id),
      supabase.from('highlights').select('book,chapter,verse,color').eq('user_id', current.id),
      supabase.from('bookmarks').select('book,chapter,verse,created_at').eq('user_id', current.id),
      supabase.from('notes').select('*').eq('user_id', current.id),
    ]);
    for (const r of [planR, doneR, hlR, bmR, noteR]) if (r.error) throw r.error;

    const remote = { done: {}, hl: {}, bm: {}, notes: [] };
    for (const r of doneR.data || []) remote.done[`${r.book}:${r.chapter}`] = r.done_at;
    for (const r of hlR.data || []) remote.hl[`${r.book}:${r.chapter}:${r.verse}`] = r.color;
    for (const r of bmR.data || []) remote.bm[`${r.book}:${r.chapter}:${r.verse}`] = r.created_at;
    for (const r of noteR.data || []) {
      remote.notes.push({ id: r.id, b: r.book, c: r.chapter, v: r.verse, body: r.body, createdAt: r.created_at, updatedAt: r.updated_at });
    }
    const plan = planR.data ? { kind: planR.data.kind, start: planR.data.start_date, custom: planR.data.custom } : null;
    mergeRemote({ plan, ...remote });

    // 서버에 없던 기기 기록만 올린다
    const addDone = Object.keys(state.done).filter((k) => !remote.done[k]);
    const addHl = Object.keys(state.hl).filter((k) => !remote.hl[k]);
    const addBm = Object.keys(state.bm).filter((k) => !remote.bm[k]);
    const remoteNoteIds = new Set(remote.notes.map((n) => n.id));
    const addNotes = state.notes.filter((n) => !remoteNoteIds.has(n.id));
    if (addDone.length) await pushRows('chapter_done', rowsFromDone(addDone), 'user_id,book,chapter');
    if (addHl.length) await pushRows('highlights', rowsFromHl(addHl), 'user_id,book,chapter,verse');
    if (addBm.length) await pushRows('bookmarks', rowsFromBm(addBm), 'user_id,book,chapter,verse');
    if (addNotes.length) {
      const rows = addNotes.map((n) => ({
        id: n.id, user_id: current.id, book: n.b, chapter: n.c, verse: n.v,
        body: n.body, created_at: n.createdAt, updated_at: n.updatedAt,
      }));
      const { error } = await supabase.from('notes').upsert(rows, { onConflict: 'id' });
      if (error) throw error;
    }
    if (!plan) await pushPlan();
    markSynced();
    return { ok: true, remote, pushed: addDone.length + addHl.length + addBm.length + addNotes.length };
  } catch (e) {
    console.warn('동기화 실패', e?.message || e);
    return { ok: false, error: e };
  }
}

export function syncLabel() {
  if (!current) return '기기에만 저장 중';
  if (pending.size || busy) return '저장 중…';
  return state.syncedAt ? '계정과 저장됨' : '계정 연결됨';
}

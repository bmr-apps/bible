// 성경 본문 데이터 — public/bible/ 아래 JSON을 필요할 때 하나씩 읽어 옵니다.
// (66권 전체를 처음에 받지 않아 모바일에서도 첫 화면이 가볍습니다)
const BASE = import.meta.env.BASE_URL || '/bible/';
const DATA = BASE.replace(/\/$/, '/') + 'bible/';

let indexPromise = null;
const bookCache = new Map();
let mcheynePromise = null;

async function getJSON(url) {
  const r = await fetch(url, { cache: 'default' });
  if (!r.ok) throw new Error(`자료를 읽지 못했습니다 (${r.status})`);
  return r.json();
}

export function loadIndex() {
  if (!indexPromise) {
    indexPromise = getJSON(DATA + 'index.json').catch((e) => {
      indexPromise = null;
      throw e;
    });
  }
  return indexPromise;
}

export function loadBook(id) {
  const n = Number(id);
  if (bookCache.has(n)) return bookCache.get(n);
  const p = getJSON(`${DATA}books/${String(n).padStart(2, '0')}.json`).catch((e) => {
    bookCache.delete(n);
    throw e;
  });
  bookCache.set(n, p);
  return p;
}

export function loadMcheyne() {
  if (!mcheynePromise) {
    mcheynePromise = getJSON(DATA + 'mcheyne.json').catch((e) => {
      mcheynePromise = null;
      throw e;
    });
  }
  return mcheynePromise;
}

/** 이미 받아 둔 책은 바로 (없으면 null) */
export function peekBook(id) {
  const v = bookCache.get(Number(id));
  return v && typeof v.then === 'function' ? null : v;
}

/** 전체 성경을 미리 받아 두기(오프라인·전체 검색용). 진행 상황을 알려 준다. */
export async function prefetchAll(index, onProgress) {
  const list = index.books.map((b) => b.id);
  let done = 0;
  for (const id of list) {
    try { await loadBook(id); } catch { /* 한 권 실패해도 계속 */ }
    done++;
    if (onProgress) onProgress(done, list.length);
  }
  return done;
}

export function chapterText(book, chapter) {
  const ch = book?.chapters?.[chapter - 1];
  return ch || null;
}

export { DATA, BASE };

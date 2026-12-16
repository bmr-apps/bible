#!/usr/bin/env node
// 오늘의 말씀 뽑기 — curating 목록을 앱 안의 개역개정 본문(public/bible/NN.json)에서 뽑아
// src/api/verse-deck.ts 로 만든다. 말씀 본문을 손으로 옮겨 적지 않아 표현이 어긋나지 않는다.
//
//   node scripts/build-verse-deck.mjs
//
// 말씀을 더하거나 빼려면 아래 REFS 만 고치고 다시 돌린 뒤 커밋한다.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// [권 id, 장, 시작 절, 끝 절(없으면 한 절)]
const REFS = [
  // ── 창세기·출애굽기·광야 ──
  ['gen', 1, 1], ['gen', 1, 27], ['gen', 28, 15], ['gen', 50, 20],
  ['exo', 14, 14], ['exo', 33, 14], ['num', 6, 24, 26], ['deu', 6, 5],
  ['deu', 31, 6], ['deu', 31, 8], ['jos', 1, 9], ['1sa', 16, 7],
  ['1sa', 17, 47], ['2sa', 22, 31], ['1ch', 16, 11], ['neh', 8, 10],
  ['job', 19, 25],
  // ── 시편 ──
  ['psa', 1, 2], ['psa', 4, 8], ['psa', 5, 3], ['psa', 16, 8], ['psa', 18, 2],
  ['psa', 19, 14], ['psa', 23, 1], ['psa', 23, 4], ['psa', 23, 6], ['psa', 27, 1],
  ['psa', 27, 4], ['psa', 30, 5], ['psa', 31, 24], ['psa', 32, 8], ['psa', 34, 8],
  ['psa', 34, 18], ['psa', 37, 4], ['psa', 37, 5], ['psa', 40, 1], ['psa', 42, 11],
  ['psa', 46, 1], ['psa', 46, 10], ['psa', 51, 10], ['psa', 55, 22], ['psa', 56, 3],
  ['psa', 62, 1], ['psa', 63, 1], ['psa', 73, 26], ['psa', 84, 11], ['psa', 86, 15],
  ['psa', 90, 12], ['psa', 91, 1, 2], ['psa', 94, 19], ['psa', 100, 4], ['psa', 103, 2],
  ['psa', 103, 8], ['psa', 118, 24], ['psa', 119, 105], ['psa', 121, 1, 2], ['psa', 126, 3],
  ['psa', 127, 1], ['psa', 130, 5], ['psa', 133, 1], ['psa', 136, 1], ['psa', 139, 14],
  ['psa', 143, 8], ['psa', 145, 18], ['psa', 147, 3],
  // ── 잠언·전도서 ──
  ['pro', 1, 7], ['pro', 3, 5, 6], ['pro', 4, 23], ['pro', 12, 25], ['pro', 15, 1],
  ['pro', 16, 3], ['pro', 16, 9], ['pro', 17, 22], ['pro', 18, 10], ['pro', 19, 21],
  ['pro', 22, 6], ['pro', 27, 17], ['pro', 31, 25], ['ecc', 3, 1], ['ecc', 4, 9],
  ['ecc', 12, 13],
  // ── 선지서 ──
  ['isa', 26, 3], ['isa', 30, 15], ['isa', 40, 29], ['isa', 40, 31], ['isa', 41, 10],
  ['isa', 41, 13], ['isa', 43, 1], ['isa', 43, 2], ['isa', 43, 19], ['isa', 53, 5],
  ['isa', 55, 8, 9], ['isa', 58, 11], ['jer', 1, 5], ['jer', 29, 11], ['jer', 31, 3],
  ['jer', 33, 3], ['lam', 3, 22, 23], ['ezk', 36, 26], ['dan', 3, 17], ['hos', 6, 3],
  ['jol', 2, 25], ['mic', 6, 8], ['nam', 1, 7], ['hab', 3, 18], ['zep', 3, 17],
  ['hag', 2, 9], ['zec', 4, 6], ['mal', 3, 10],
  // ── 복음서 ──
  ['mat', 5, 14], ['mat', 5, 16], ['mat', 6, 33], ['mat', 6, 34], ['mat', 7, 7],
  ['mat', 11, 28], ['mat', 28, 20], ['mrk', 9, 23], ['mrk', 10, 27], ['mrk', 12, 31],
  ['luk', 1, 37], ['luk', 6, 31], ['luk', 12, 32], ['jhn', 1, 12], ['jhn', 3, 16],
  ['jhn', 8, 12], ['jhn', 8, 32], ['jhn', 10, 10], ['jhn', 11, 25], ['jhn', 13, 34],
  ['jhn', 14, 1], ['jhn', 14, 6], ['jhn', 14, 27], ['jhn', 15, 5], ['jhn', 15, 9],
  ['jhn', 16, 33],
  // ── 사도행전·서신서 ──
  ['act', 1, 8], ['act', 20, 35], ['rom', 5, 8], ['rom', 8, 1], ['rom', 8, 28],
  ['rom', 8, 38], ['rom', 12, 2], ['rom', 12, 12], ['rom', 15, 13], ['1co', 10, 13],
  ['1co', 13, 4], ['1co', 13, 13], ['1co', 15, 57], ['2co', 4, 16], ['2co', 5, 17],
  ['2co', 12, 9], ['gal', 2, 20], ['gal', 5, 22], ['gal', 6, 9], ['eph', 2, 8],
  ['eph', 3, 20], ['eph', 4, 32], ['eph', 6, 10], ['php', 1, 6], ['php', 4, 6],
  ['php', 4, 7], ['php', 4, 13], ['php', 4, 19], ['col', 3, 15], ['col', 3, 23],
  ['1th', 5, 16], ['2th', 3, 3], ['1ti', 4, 12], ['2ti', 1, 7], ['2ti', 3, 16],
  ['heb', 4, 16], ['heb', 11, 1], ['heb', 12, 1], ['heb', 13, 5], ['heb', 13, 8],
  ['jas', 1, 2], ['jas', 1, 5], ['jas', 4, 8], ['1pe', 2, 9], ['1pe', 5, 7],
  ['1jn', 1, 9], ['1jn', 4, 7], ['1jn', 4, 18], ['1jn', 4, 19], ['rev', 3, 20],
  ['rev', 21, 4], ['rev', 21, 5], ['rev', 22, 13],
];

const here = process.cwd();
const books = [];
for (let n = 1; n <= 66; n += 1) {
  books.push(JSON.parse(readFileSync(join(here, 'public', 'bible', `${String(n).padStart(2, '0')}.json`), 'utf8')));
}
const byId = new Map(books.map((book) => [book.code, book]));

const deck = [];
const problems = [];
for (const [bookId, chapter, start, endArg] of REFS) {
  const book = byId.get(bookId);
  if (!book) { problems.push(`권 없음: ${bookId}`); continue; }
  const verses = book.chapters[chapter - 1];
  if (!verses) { problems.push(`장 없음: ${bookId} ${chapter}`); continue; }
  const end = endArg ?? start;
  const picked = verses.filter((v) => v.verse >= start && v.verse <= end);
  if (picked.length === 0) { problems.push(`절 없음: ${bookId} ${chapter}:${start}-${end}`); continue; }
  if (picked.length !== end - start + 1) {
    // 합절(18-19 처럼 두 절이 한 줄)은 한 항목으로 들어오므로 개수 대신 마지막 절을 확인한다.
    const last = picked[picked.length - 1];
    if (last.verse < end && !String(last.label ?? '').endsWith(String(end))) {
      problems.push(`절 범위 확인: ${bookId} ${chapter}:${start}-${end} (${picked.length}개)`);
    }
  }
  const ref = end > start
    ? `${book.name} ${chapter}:${start}-${end}`
    : `${book.name} ${chapter}:${start}`;
  deck.push({
    key: `${bookId}-${chapter}-${start}${end > start ? `-${end}` : ''}`,
    book_id: bookId,
    book_name: book.name,
    chapter,
    start,
    end,
    ref,
    text: picked.map((v) => v.text.trim()).join(' '),
  });
}

// 같은 말씀이 두 번 들어가지 않게 한다.
const seen = new Set();
const unique = deck.filter((v) => (seen.has(v.key) ? false : (seen.add(v.key), true)));

const header = `// 오늘의 말씀 뽑기 — 말씀 목록(자동 생성 파일).
// scripts/build-verse-deck.mjs 가 public/bible/NN.json(개역개정)에서 뽑아 만든다. 손으로 고치지 말고,
// 목록을 바꾸려면 그 스크립트의 REFS 를 고친 뒤 다시 만들어 커밋한다.
// 성경전서 개역개정 · 저작권 (재)대한성서공회

export type DeckVerse = {
  /** 말씀을 가리키는 열쇠 — 'psa-23-1' 처럼 적는다. */
  key: string;
  book_id: string;
  book_name: string;
  chapter: number;
  start: number;
  end: number;
  /** 화면에 보여 줄 표기 — '시편 23:1' */
  ref: string;
  text: string;
};

export const VERSE_DECK: DeckVerse[] = `;

writeFileSync(
  join(here, 'src', 'api', 'verse-deck.ts'),
  `${header}${JSON.stringify(unique, null, 2)};\n`,
  'utf8',
);

console.log(`말씀 ${unique.length}개를 src/api/verse-deck.ts 에 담았습니다.`);
if (problems.length > 0) {
  console.log('확인이 필요한 항목:');
  for (const line of problems) console.log(`- ${line}`);
}

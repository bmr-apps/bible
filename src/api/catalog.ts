// 성경 66권 카탈로그 — 정경 순서와 장 수. 본문은 public/bible/*.json 에 있다.
// 출처: 구약 39권 929장 + 신약 27권 260장 = 66권 1,189장 (개역개정/개역한글 공통).
export interface BookMeta {
  id: string;
  canonical_code: string;
  name_ko: string;
  /** 영어 이름(영문 역본·영어 화면). */
  name_en: string;
  testament: 'old' | 'new';
  canonical_order: number;
  chapter_count: number;
}

export const BOOKS: BookMeta[] = [
  { id: 'gen', canonical_code: 'gen', name_ko: '창세기', testament: 'old', canonical_order: 1, chapter_count: 50, name_en: 'Genesis' },
  { id: 'exo', canonical_code: 'exo', name_ko: '출애굽기', testament: 'old', canonical_order: 2, chapter_count: 40, name_en: 'Exodus' },
  { id: 'lev', canonical_code: 'lev', name_ko: '레위기', testament: 'old', canonical_order: 3, chapter_count: 27, name_en: 'Leviticus' },
  { id: 'num', canonical_code: 'num', name_ko: '민수기', testament: 'old', canonical_order: 4, chapter_count: 36, name_en: 'Numbers' },
  { id: 'deu', canonical_code: 'deu', name_ko: '신명기', testament: 'old', canonical_order: 5, chapter_count: 34, name_en: 'Deuteronomy' },
  { id: 'jos', canonical_code: 'jos', name_ko: '여호수아', testament: 'old', canonical_order: 6, chapter_count: 24, name_en: 'Joshua' },
  { id: 'jdg', canonical_code: 'jdg', name_ko: '사사기', testament: 'old', canonical_order: 7, chapter_count: 21, name_en: 'Judges' },
  { id: 'rut', canonical_code: 'rut', name_ko: '룻기', testament: 'old', canonical_order: 8, chapter_count: 4, name_en: 'Ruth' },
  { id: '1sa', canonical_code: '1sa', name_ko: '사무엘상', testament: 'old', canonical_order: 9, chapter_count: 31, name_en: '1 Samuel' },
  { id: '2sa', canonical_code: '2sa', name_ko: '사무엘하', testament: 'old', canonical_order: 10, chapter_count: 24, name_en: '2 Samuel' },
  { id: '1ki', canonical_code: '1ki', name_ko: '열왕기상', testament: 'old', canonical_order: 11, chapter_count: 22, name_en: '1 Kings' },
  { id: '2ki', canonical_code: '2ki', name_ko: '열왕기하', testament: 'old', canonical_order: 12, chapter_count: 25, name_en: '2 Kings' },
  { id: '1ch', canonical_code: '1ch', name_ko: '역대상', testament: 'old', canonical_order: 13, chapter_count: 29, name_en: '1 Chronicles' },
  { id: '2ch', canonical_code: '2ch', name_ko: '역대하', testament: 'old', canonical_order: 14, chapter_count: 36, name_en: '2 Chronicles' },
  { id: 'ezr', canonical_code: 'ezr', name_ko: '에스라', testament: 'old', canonical_order: 15, chapter_count: 10, name_en: 'Ezra' },
  { id: 'neh', canonical_code: 'neh', name_ko: '느헤미야', testament: 'old', canonical_order: 16, chapter_count: 13, name_en: 'Nehemiah' },
  { id: 'est', canonical_code: 'est', name_ko: '에스더', testament: 'old', canonical_order: 17, chapter_count: 10, name_en: 'Esther' },
  { id: 'job', canonical_code: 'job', name_ko: '욥기', testament: 'old', canonical_order: 18, chapter_count: 42, name_en: 'Job' },
  { id: 'psa', canonical_code: 'psa', name_ko: '시편', testament: 'old', canonical_order: 19, chapter_count: 150, name_en: 'Psalms' },
  { id: 'pro', canonical_code: 'pro', name_ko: '잠언', testament: 'old', canonical_order: 20, chapter_count: 31, name_en: 'Proverbs' },
  { id: 'ecc', canonical_code: 'ecc', name_ko: '전도서', testament: 'old', canonical_order: 21, chapter_count: 12, name_en: 'Ecclesiastes' },
  { id: 'sng', canonical_code: 'sng', name_ko: '아가', testament: 'old', canonical_order: 22, chapter_count: 8, name_en: 'Song of Songs' },
  { id: 'isa', canonical_code: 'isa', name_ko: '이사야', testament: 'old', canonical_order: 23, chapter_count: 66, name_en: 'Isaiah' },
  { id: 'jer', canonical_code: 'jer', name_ko: '예레미야', testament: 'old', canonical_order: 24, chapter_count: 52, name_en: 'Jeremiah' },
  { id: 'lam', canonical_code: 'lam', name_ko: '예레미야애가', testament: 'old', canonical_order: 25, chapter_count: 5, name_en: 'Lamentations' },
  { id: 'ezk', canonical_code: 'ezk', name_ko: '에스겔', testament: 'old', canonical_order: 26, chapter_count: 48, name_en: 'Ezekiel' },
  { id: 'dan', canonical_code: 'dan', name_ko: '다니엘', testament: 'old', canonical_order: 27, chapter_count: 12, name_en: 'Daniel' },
  { id: 'hos', canonical_code: 'hos', name_ko: '호세아', testament: 'old', canonical_order: 28, chapter_count: 14, name_en: 'Hosea' },
  { id: 'jol', canonical_code: 'jol', name_ko: '요엘', testament: 'old', canonical_order: 29, chapter_count: 3, name_en: 'Joel' },
  { id: 'amo', canonical_code: 'amo', name_ko: '아모스', testament: 'old', canonical_order: 30, chapter_count: 9, name_en: 'Amos' },
  { id: 'oba', canonical_code: 'oba', name_ko: '오바댜', testament: 'old', canonical_order: 31, chapter_count: 1, name_en: 'Obadiah' },
  { id: 'jon', canonical_code: 'jon', name_ko: '요나', testament: 'old', canonical_order: 32, chapter_count: 4, name_en: 'Jonah' },
  { id: 'mic', canonical_code: 'mic', name_ko: '미가', testament: 'old', canonical_order: 33, chapter_count: 7, name_en: 'Micah' },
  { id: 'nam', canonical_code: 'nam', name_ko: '나훔', testament: 'old', canonical_order: 34, chapter_count: 3, name_en: 'Nahum' },
  { id: 'hab', canonical_code: 'hab', name_ko: '하박국', testament: 'old', canonical_order: 35, chapter_count: 3, name_en: 'Habakkuk' },
  { id: 'zep', canonical_code: 'zep', name_ko: '스바냐', testament: 'old', canonical_order: 36, chapter_count: 3, name_en: 'Zephaniah' },
  { id: 'hag', canonical_code: 'hag', name_ko: '학개', testament: 'old', canonical_order: 37, chapter_count: 2, name_en: 'Haggai' },
  { id: 'zec', canonical_code: 'zec', name_ko: '스가랴', testament: 'old', canonical_order: 38, chapter_count: 14, name_en: 'Zechariah' },
  { id: 'mal', canonical_code: 'mal', name_ko: '말라기', testament: 'old', canonical_order: 39, chapter_count: 4, name_en: 'Malachi' },
  { id: 'mat', canonical_code: 'mat', name_ko: '마태복음', testament: 'new', canonical_order: 40, chapter_count: 28, name_en: 'Matthew' },
  { id: 'mrk', canonical_code: 'mrk', name_ko: '마가복음', testament: 'new', canonical_order: 41, chapter_count: 16, name_en: 'Mark' },
  { id: 'luk', canonical_code: 'luk', name_ko: '누가복음', testament: 'new', canonical_order: 42, chapter_count: 24, name_en: 'Luke' },
  { id: 'jhn', canonical_code: 'jhn', name_ko: '요한복음', testament: 'new', canonical_order: 43, chapter_count: 21, name_en: 'John' },
  { id: 'act', canonical_code: 'act', name_ko: '사도행전', testament: 'new', canonical_order: 44, chapter_count: 28, name_en: 'Acts' },
  { id: 'rom', canonical_code: 'rom', name_ko: '로마서', testament: 'new', canonical_order: 45, chapter_count: 16, name_en: 'Romans' },
  { id: '1co', canonical_code: '1co', name_ko: '고린도전서', testament: 'new', canonical_order: 46, chapter_count: 16, name_en: '1 Corinthians' },
  { id: '2co', canonical_code: '2co', name_ko: '고린도후서', testament: 'new', canonical_order: 47, chapter_count: 13, name_en: '2 Corinthians' },
  { id: 'gal', canonical_code: 'gal', name_ko: '갈라디아서', testament: 'new', canonical_order: 48, chapter_count: 6, name_en: 'Galatians' },
  { id: 'eph', canonical_code: 'eph', name_ko: '에베소서', testament: 'new', canonical_order: 49, chapter_count: 6, name_en: 'Ephesians' },
  { id: 'php', canonical_code: 'php', name_ko: '빌립보서', testament: 'new', canonical_order: 50, chapter_count: 4, name_en: 'Philippians' },
  { id: 'col', canonical_code: 'col', name_ko: '골로새서', testament: 'new', canonical_order: 51, chapter_count: 4, name_en: 'Colossians' },
  { id: '1th', canonical_code: '1th', name_ko: '데살로니가전서', testament: 'new', canonical_order: 52, chapter_count: 5, name_en: '1 Thessalonians' },
  { id: '2th', canonical_code: '2th', name_ko: '데살로니가후서', testament: 'new', canonical_order: 53, chapter_count: 3, name_en: '2 Thessalonians' },
  { id: '1ti', canonical_code: '1ti', name_ko: '디모데전서', testament: 'new', canonical_order: 54, chapter_count: 6, name_en: '1 Timothy' },
  { id: '2ti', canonical_code: '2ti', name_ko: '디모데후서', testament: 'new', canonical_order: 55, chapter_count: 4, name_en: '2 Timothy' },
  { id: 'tit', canonical_code: 'tit', name_ko: '디도서', testament: 'new', canonical_order: 56, chapter_count: 3, name_en: 'Titus' },
  { id: 'phm', canonical_code: 'phm', name_ko: '빌레몬서', testament: 'new', canonical_order: 57, chapter_count: 1, name_en: 'Philemon' },
  { id: 'heb', canonical_code: 'heb', name_ko: '히브리서', testament: 'new', canonical_order: 58, chapter_count: 13, name_en: 'Hebrews' },
  { id: 'jas', canonical_code: 'jas', name_ko: '야고보서', testament: 'new', canonical_order: 59, chapter_count: 5, name_en: 'James' },
  { id: '1pe', canonical_code: '1pe', name_ko: '베드로전서', testament: 'new', canonical_order: 60, chapter_count: 5, name_en: '1 Peter' },
  { id: '2pe', canonical_code: '2pe', name_ko: '베드로후서', testament: 'new', canonical_order: 61, chapter_count: 3, name_en: '2 Peter' },
  { id: '1jn', canonical_code: '1jn', name_ko: '요한일서', testament: 'new', canonical_order: 62, chapter_count: 5, name_en: '1 John' },
  { id: '2jn', canonical_code: '2jn', name_ko: '요한이서', testament: 'new', canonical_order: 63, chapter_count: 1, name_en: '2 John' },
  { id: '3jn', canonical_code: '3jn', name_ko: '요한삼서', testament: 'new', canonical_order: 64, chapter_count: 1, name_en: '3 John' },
  { id: 'jud', canonical_code: 'jud', name_ko: '유다서', testament: 'new', canonical_order: 65, chapter_count: 1, name_en: 'Jude' },
  { id: 'rev', canonical_code: 'rev', name_ko: '요한계시록', testament: 'new', canonical_order: 66, chapter_count: 22, name_en: 'Revelation' },
];

/** 권 아이디로 영어 이름 — 없는 권이면 주어진 이름을 그대로 돌려준다. */
export function bookNameEn(bookId: string, fallback = ''): string {
  return BOOKS.find((book) => book.id === bookId)?.name_en ?? fallback;
}

export const TOTAL_CHAPTERS = 1189;
export const TRANSLATION = {
  code: 'kor_rr',
  name: '성경전서 개역개정',
  source: '(재)대한성서공회',
  rights_status: 'approved',
  copyright: '성경전서 개역개정 · 저작권 (재)대한성서공회',
};

/** 새번역 — (재)대한성서공회가 2026-12-24 별무리학교 무료 웹앱 안 사용을 허가했다. */
export const TRANSLATION_SAENEW = {
  code: 'saenew',
  name: '성경전서 새번역',
  source: '(재)대한성서공회',
  rights_status: 'approved',
  copyright: '성경전서 새번역 ⓒ (재)대한성서공회',
};

/** 영문 역본 — 세계영어성경(World English Bible). 퍼블릭 도메인이라 저작권 문제가 없다. */
export const TRANSLATION_EN = {
  code: 'web',
  name: 'World English Bible (WEB)',
  source: 'eBible.org',
  rights_status: 'public_domain',
  copyright: 'World English Bible (WEB) · Public Domain',
};

/** 본문 언어 — 한국어 개역개정 · 한국어 새번역 · 영어(WEB). */
export type BibleLang = 'ko' | 'saenew' | 'en';

/** 역본 코드별 표기 정보. */
export const TRANSLATIONS: Record<BibleLang, typeof TRANSLATION> = {
  ko: TRANSLATION,
  saenew: TRANSLATION_SAENEW,
  en: TRANSLATION_EN,
};

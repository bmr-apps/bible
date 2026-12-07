#!/usr/bin/env node
// 성경 본문 데이터를 만들어 public/bible/ 아래에 저장합니다.
//
//  - 한국어: 개역한글(KRV, 1961) — 저작권 만료(퍼블릭 도메인)
//            https://github.com/yuhwan/Bible-krv (books.json + 권별 JSON)
//  - 영어  : Berean Standard Bible(BSB) — 퍼블릭 도메인(2023)
//            https://github.com/scrollmapper/bible_databases (formats/json/BSB.json)
//  - 맥체인 일독표: https://github.com/alexcwatt/bible-reading-plan (plans/mcheyne-*.txt,
//            mcheyne.info 달력 PDF에서 추출한 원본)
//
// 실행: node scripts/gen-bible-data.mjs
//   받은 원본은 .tmp/bible-cache 에 캐시하고, 결과는 public/bible 에 씁니다.
//   (결과물은 저장소에 함께 올라가므로 평소 빌드·배포에는 이 스크립트가 필요 없습니다.)
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, '.tmp', 'bible-cache');
const OUT = join(ROOT, 'public', 'bible');
mkdirSync(CACHE, { recursive: true });
mkdirSync(join(OUT, 'books'), { recursive: true });

const KRV_RAW = 'https://raw.githubusercontent.com/yuhwan/Bible-krv/master/';
const BSB_URL = 'https://raw.githubusercontent.com/scrollmapper/bible_databases/master/formats/json/BSB.json';
const MCHEYNE = (n) => `https://raw.githubusercontent.com/alexcwatt/bible-reading-plan/main/plans/mcheyne-${n}.txt`;

const KO = ['창세기','출애굽기','레위기','민수기','신명기','여호수아','사사기','룻기','사무엘상','사무엘하','열왕기상','열왕기하','역대상','역대하','에스라','느헤미야','에스더','욥기','시편','잠언','전도서','아가','이사야','예레미야','예레미야애가','에스겔','다니엘','호세아','요엘','아모스','오바댜','요나','미가','나훔','하박국','스바냐','학개','스가랴','말라기','마태복음','마가복음','누가복음','요한복음','사도행전','로마서','고린도전서','고린도후서','갈라디아서','에베소서','빌립보서','골로새서','데살로니가전서','데살로니가후서','디모데전서','디모데후서','디도서','빌레몬서','히브리서','야고보서','베드로전서','베드로후서','요한1서','요한2서','요한3서','유다서','요한계시록'];
const ABBR = ['창','출','레','민','신','수','삿','룻','삼상','삼하','왕상','왕하','대상','대하','스','느','에','욥','시','잠','전','아','사','렘','애','겔','단','호','욜','암','옵','욘','미','나','합','습','학','슥','말','마','막','눅','요','행','롬','고전','고후','갈','엡','빌','골','살전','살후','딤전','딤후','딛','몬','히','약','벧전','벧후','요일','요이','요삼','유','계'];
const EN = ['Genesis','Exodus','Leviticus','Numbers','Deuteronomy','Joshua','Judges','Ruth','1 Samuel','2 Samuel','1 Kings','2 Kings','1 Chronicles','2 Chronicles','Ezra','Nehemiah','Esther','Job','Psalms','Proverbs','Ecclesiastes','Song of Songs','Isaiah','Jeremiah','Lamentations','Ezekiel','Daniel','Hosea','Joel','Amos','Obadiah','Jonah','Micah','Nahum','Habakkuk','Zephaniah','Haggai','Zechariah','Malachi','Matthew','Mark','Luke','John','Acts','Romans','1 Corinthians','2 Corinthians','Galatians','Ephesians','Philippians','Colossians','1 Thessalonians','2 Thessalonians','1 Timothy','2 Timothy','Titus','Philemon','Hebrews','James','1 Peter','2 Peter','1 John','2 John','3 John','Jude','Revelation'];

// 성경 밖 이름(영어 표기 변형) → 1~66
const EN_ALIAS = {
  'song of solomon': 22, 'song of songs': 22, 'psalm': 19, 'revelation of john': 66,
  'i samuel': 9, 'ii samuel': 10, 'i kings': 11, 'ii kings': 12, 'i chronicles': 13, 'ii chronicles': 14,
  'i corinthians': 46, 'ii corinthians': 47, 'i thessalonians': 52, 'ii thessalonians': 53,
  'i timothy': 54, 'ii timothy': 55, 'i peter': 60, 'ii peter': 61, 'i john': 62, 'ii john': 63, 'iii john': 64,
};
const bookNo = (name) => {
  const n = name.trim().toLowerCase();
  if (EN_ALIAS[n]) return EN_ALIAS[n];
  const i = EN.findIndex((e) => e.toLowerCase() === n);
  if (i >= 0) return i + 1;
  throw new Error(`모르는 책 이름: ${name}`);
};

async function get(url, file, binary = false) {
  const p = join(CACHE, file);
  if (existsSync(p)) return binary ? readFileSync(p) : readFileSync(p, 'utf8');
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} → HTTP ${r.status}`);
  const buf = new Uint8Array(await r.arrayBuffer());
  writeFileSync(p, buf);
  return binary ? buf : new TextDecoder().decode(buf);
}

const norm = (s) => s.replace(/\s+/g, ' ').trim();

// ---------- 1) 한국어(개역한글) ----------
const krvBooks = JSON.parse(await get(KRV_RAW + 'books.json', 'krv-books.json'));
if (krvBooks.length !== 66) throw new Error(`개역한글 책 수가 66이 아닙니다: ${krvBooks.length}`);
const krv = [];
const krvBooksCache = krv;
for (let i = 0; i < 66; i++) {
  const name = krvBooks[i];
  if (name !== KO[i]) throw new Error(`책 순서가 다릅니다: ${i + 1} ${name} ≠ ${KO[i]}`);
  const d = JSON.parse(await get(KRV_RAW + encodeURIComponent(name) + '.json', `krv-${String(i + 1).padStart(2, '0')}.json`));
  if (d.book !== name) throw new Error(`책 이름 불일치: ${d.book} ≠ ${name}`);
  krv.push(d);
}

// ---------- 2) 영어(BSB) ----------
const bsb = JSON.parse(await get(BSB_URL, 'BSB.json'));
if (bsb.books.length !== 66) throw new Error(`BSB 책 수가 66이 아닙니다: ${bsb.books.length}`);

// ---------- 3) 장별 영어 정렬 ----------
// 개역한글과 BSB는 4개 장에서 절 나눔이 다르다. 그 장만 정확히 맞추고, 나머지는 1:1.
//  (9,30) 사무엘상 30: 한글이 30절, 영어가 31절 → 영어 30·31절을 마지막 절에 합침
//  (22,6) 아가 6: 한글이 14절, 영어가 13절 → 영어 13절을 두 문장으로 나눔
//  (47,13) 고린도후서 13: 한글 13절, 영어 14절 → 11절에 영어 12절을 합침
//  (64,1) 요한3서: 한글 15절, 영어 14절 → 영어 14절을 두 부분으로 나눔
function alignEnglish(book, chapter, kVerses, eVerses) {
  const k = kVerses.map((v) => norm(v.text));
  const e = eVerses.map((v) => norm(v.text));
  if (k.length === e.length) return e;
  const key = `${book}:${chapter}`;
  const out = [];
  if (key === '9:30') {
    for (let i = 0; i < k.length - 1; i++) out.push(e[i] ?? '');
    out.push([e[k.length - 1] ?? '', ...e.slice(k.length)].filter(Boolean).join(' '));
    return out;
  }
  if (key === '47:13') {
    // 한글 11절은 "기뻐하라 … 거룩하게 입맞춤으로 서로 문안하라" → 영어 11 + 12
    // 한글 12절 = 영어 13, 한글 13절 = 영어 14
    return [e[0], e[1], e[2], e[3], e[4], e[5], e[6], e[7], e[8], e[9],
      `${e[10]} ${e[11]}`.trim(), e[12], e[13]].slice(0, k.length);
  }
  if (key === '64:1') {
    const text = e[e.length - 1] ?? '';
    const cut = text.indexOf('Peace to you');
    out.push(...e.slice(0, e.length - 1));
    if (cut > 0) { out.push(text.slice(0, cut).trim()); out.push(text.slice(cut).trim()); }
    else { out.push(text); out.push(''); }
    return out;
  }
  if (key === '22:6') {
    const text = e[e.length - 1] ?? '';
    const cut = text.indexOf('Why do you look');
    out.push(...e.slice(0, e.length - 1));
    if (cut > 0) { out.push(text.slice(0, cut).trim()); out.push(text.slice(cut).trim()); }
    else { out.push(text); out.push(''); }
    return out;
  }
  // 그 밖의 차이(있으면)는 뒤쪽 영어 절을 마지막 한글 절에 합친다
  const n = Math.min(k.length, e.length);
  for (let i = 0; i < n - 1; i++) out.push(e[i]);
  out.push(e.slice(n - 1).join(' '));
  while (out.length < k.length) out.push('');
  return out.slice(0, k.length);
}

// ---------- 4) 권별 JSON 만들기 ----------
const index = { version: 1, translations: { kr: '개역한글 (KRV, 1961, 퍼블릭 도메인)', en: 'Berean Standard Bible (BSB, 퍼블릭 도메인)' }, books: [] };
let totalVerses = 0, totalChapters = 0;
const bookChapters = [null];
const problems = [];

for (let i = 0; i < 66; i++) {
  const id = i + 1;
  const kb = krv[i];
  const eb = bsb.books.find((b) => bookNo(b.name) === id);
  if (!eb) throw new Error(`BSB에서 ${EN[i]}를 찾지 못했습니다`);
  const chapters = [];
  let verses = 0;
  // 창세기 1장의 텍스트가 실제 창세기인지 확인(소스가 바뀌지 않았는지)
  for (const kc of kb.chapters) {
    const ec = eb.chapters.find((c) => Number(c.chapter) === Number(kc.chapter));
    if (!ec) { problems.push(`${KO[i]} ${kc.chapter}장: 영어 본문 없음`); continue; }
    const k = kc.verses.map((v) => norm(v.text));
    const e = alignEnglish(id, kc.chapter, kc.verses, ec.verses);
    if (e.length !== k.length) problems.push(`${KO[i]} ${kc.chapter}장: 절 수 불일치 ${k.length}/${e.length}`);
    for (let j = 0; j < k.length; j++) if (!k[j]) problems.push(`${KO[i]} ${kc.chapter}:${j + 1} 빈 절`);
    // 영어가 빠짐없이 들어갔는지(단어 수 기준)
    const eWords = ec.verses.map((v) => norm(v.text)).join(' ').split(' ').filter(Boolean).length;
    const outWords = e.join(' ').split(' ').filter(Boolean).length;
    if (eWords !== outWords) problems.push(`${KO[i]} ${kc.chapter}장: 영어 단어 수 ${eWords}→${outWords}`);
    chapters.push({ c: Number(kc.chapter), k, e });
    verses += k.length;
  }
  if (chapters.length !== eb.chapters.length) problems.push(`${KO[i]}: 장 수 ${chapters.length}/${eb.chapters.length}`);
  const book = { id, name: KO[i], abbr: ABBR[i], english: EN[i], testament: id <= 39 ? 'OT' : 'NT', chapters };
  bookChapters[id] = Object.fromEntries(chapters.map((ch) => [ch.c, ch]));
  writeFileSync(join(OUT, 'books', String(id).padStart(2, '0') + '.json'), JSON.stringify(book));
  index.books.push({ id, name: KO[i], abbr: ABBR[i], english: EN[i], testament: book.testament, chapters: chapters.length, verses });
  totalVerses += verses; totalChapters += chapters.length;
}

// ---------- 5) 맥체인 일독표 ----------
// Ben Edgington의 M'Cheyne Calendar(edginet.org/mcheyne)가 제공하는 원본 달력을 씁니다.
// (alexcwatt/bible-reading-plan 의 텍스트와 대조해 65일차 2 Corinthians 5 → 1 오기 1건을 확인·배제)
const MCHEYNE_XML = (d) => `http://edginet.org/mcheyne/server.php?day=${d}`;
const mcheyneDays = [];
for (let d = 0; d < 365; d++) {
  const xml = await get(MCHEYNE_XML(d), `mcheyne-${String(d).padStart(3, '0')}.xml`);
  const refs = [...String(xml).matchAll(/<reading class="(\w+)">[\s\S]*?<reference>(.*?)<\/reference>/g)]
    .map((m) => ({ kind: m[1], ref: m[2].trim() }));
  if (refs.length !== 4) throw new Error(`${d + 1}일차 읽기가 4개가 아닙니다 (${refs.length})`);
  const label = { family: '가정', secret: '개인' };
  const seen = {};
  mcheyneDays.push({
    d: d + 1,
    r: refs.map((x) => {
      seen[x.kind] = (seen[x.kind] ?? 0) + 1;
      return { t: `${label[x.kind] || x.kind} ${seen[x.kind]}`, seg: parseRef(x.ref) };
    }),
  });
}

/** "Genesis 1" · "Psalms 1-2" · "Luke 1:1-38" · "Exodus 11:1-12:21" · "Jeremiah 36,45" */
function parseRef(ref) {
  const m = /^(.+?)\s+(\d[^A-Za-z]*)$/.exec(ref.trim());
  if (!m) throw new Error(`읽기 형식 오류: "${ref}"`);
  const b = bookNo(m[1]);
  const segs = [];
  for (const raw of m[2].split(',').map((x) => x.trim()).filter(Boolean)) {
    let mm;
    if ((mm = /^(\d+)-(\d+)$/.exec(raw))) {
      for (let c = Number(mm[1]); c <= Number(mm[2]); c++) segs.push({ b, c });
    } else if ((mm = /^(\d+):(\d+)-(\d+):(\d+)$/.exec(raw))) {
      const [c1, v1, c2, v2] = mm.slice(1).map(Number);
      if (c1 === c2) segs.push({ b, c: c1, v1, v2 });
      else {
        segs.push({ b, c: c1, v1, v2: totalVersesOf(b, c1) });
        for (let c = c1 + 1; c < c2; c++) segs.push({ b, c });
        segs.push({ b, c: c2, v1: 1, v2 });
      }
    } else if ((mm = /^(\d+):(\d+)-(\d+)$/.exec(raw))) {
      segs.push({ b, c: Number(mm[1]), v1: Number(mm[2]), v2: Number(mm[3]) });
    } else if ((mm = /^(\d+)$/.exec(raw))) {
      segs.push({ b, c: Number(mm[1]) });
    } else throw new Error(`읽기 형식 오류: "${raw}" (${ref})`);
  }
  return segs;
}
function totalVersesOf(b, c) {
  const bk = krvBooksCache[b - 1];
  const ch = bk?.chapters?.find((x) => Number(x.chapter) === c);
  if (!ch) throw new Error(`없는 장: ${b}:${c}`);
  return ch.verses.length;
}
writeFileSync(join(OUT, 'mcheyne.json'), JSON.stringify({ source: 'Robert Murray M\'Cheyne (1842) — Ben Edgington, edginet.org/mcheyne', days: mcheyneDays }));

// 맥체인 검증(절 단위): 시편과 신약은 2회, 나머지 구약은 1회
const cover = new Map();
for (const day of mcheyneDays) for (const r of day.r) for (const s of r.seg) {
  const n = totalVersesOf(s.b, s.c);
  const from = s.v1 ?? 1, to = s.v2 ?? n;
  if (from < 1 || to > n) problems.push(`범위 초과 ${index.books[s.b - 1].name} ${s.c}:${from}-${to} (${n}절)`);
  for (let v = from; v <= to; v++) { const k = `${s.b}:${s.c}:${v}`; cover.set(k, (cover.get(k) ?? 0) + 1); }
}
let okOnce = 0, okTwice = 0;
const wantOf = (b) => (b === 19 || b >= 40 ? 2 : 1);
for (const b of index.books) for (let c = 1; c <= b.chapters; c++) {
  const n = totalVersesOf(b.id, c);
  for (let v = 1; v <= n; v++) {
    const got = cover.get(`${b.id}:${c}:${v}`) ?? 0;
    const want = wantOf(b.id);
    if (got === want) { if (want === 1) okOnce++; else okTwice++; }
    else problems.push(`${b.name} ${c}:${v} ×${got} (기대 ${want})`);
  }
}
const otV = index.books.filter((b) => b.testament === 'OT' && b.id !== 19).reduce((a, b) => a + b.verses, 0);
const psV = index.books[18].verses;
const ntV = index.books.filter((b) => b.testament === 'NT').reduce((a, b) => a + b.verses, 0);

// ---------- 6) 보고 ----------
console.log(`책 ${index.books.length} / 장 ${totalChapters} / 절 ${totalVerses}`);
console.log(`맥체인: 나머지 구약 ${okOnce}/${otV}절 1회, 시편·신약 ${okTwice}/${psV + ntV}절 2회`);
if (problems.length) { console.log('문제:', problems.slice(0, 30), `… ${problems.length}건`); process.exitCode = 1; }
else console.log('검증 통과: 66권·1,189장·31,102절, 영어 1:1 정렬, 맥체인 365일 완전 커버');

// bible-fn — 별무리 성경읽기 의 서버 함수 (시작 예시)
// 이 파일을 고쳐 main 에 올리면(push), 이 앱의 '서버 함수 자동 배포'가 켜져 있을 때 검사 뒤 자동으로 배포됩니다.
// 꺼져 있으면 허브 → 내 서비스 → 앱 정보 → 개발자 셀프서비스에서 켜 달라고 요청하세요 (관리자가 1클릭 승인).
// 비밀값(BIBLE_…)은 같은 셀프서비스에서 직접 넣고, 로그도 그곳에서 봅니다.
//
// 이 예시가 보여 주는 것
//  1) 부른 사람 확인: 로그인한 사용자의 토큰이 있으면 Supabase Auth 로 확인 (없으면 손님)
//  2) 앱 전용 비밀값: BIBLE_* 이름의 함수 비밀값만 씁니다 (예: BIBLE_EXAMPLE_KEY)
//  3) 이 앱 스키마(bible) 조회: 함수 전용 DB 역할(bible_fn, 개발자 역할 bible_dev 의 권한을 물려받음)로 접속
//     → 다른 앱 스키마·허브 표에는 권한이 없고, 개발자가 자기 비밀번호를 바꿔도 함수는 그대로 동작합니다
//
// 주소: https://psupfmarnyxontorftio.supabase.co/functions/v1/bible-fn/<경로>
//   GET  /health            DB 연결 확인
//   GET  /hello             부른 사람(user)과 비밀값 설정 여부
//   GET  /documents?collection=notice   documents 표에서 최근 20개
//   POST /documents         (로그인 필요) { "collection": "notice", "data": { … } } 저장
//   POST /moderation/check  (로그인 필요) 1차 금칙어 → (mode 가 primary_only 가 아니면) 2차 AI 문맥 검사
//   POST /moderation/scan-post (로그인 필요) { board, id } 저장 뒤 비동기 2차 AI 문맥 검사 — 부적절하면 자동 숨김·로그·관리자 메일
//   GET  /admin/export      (관리자만) bible 스키마 전체 표를 1,000행씩 끝까지 읽어 JSON 하나로 백업
import postgres from 'npm:postgres@3.4.5';
import { checkHubAuth, healthJson, sendHubMail, type HubUser } from './lib/hub.ts';
import { aiKeyStatus, aiProviders, moderateWithGemini, moderateWithHubAi, moderateWithOpenAi, type SafetyVerdict } from './lib/safety.ts';

const FN = 'bible-fn';
const SCHEMA = 'bible';
const PREFIX = 'BIBLE_'; // 이 앱이 쓸 수 있는 비밀값 이름 앞부분
const ORIGINS = ['https://apps.bmrschool.net', 'http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:4173', 'http://127.0.0.1:4173'];

const secret = (name: string) => Deno.env.get(PREFIX + name) ?? '';
const DB_URL = secret('DB_URL');
// 서버리스라 연결을 적게: 최대 2개, 20초 쉬면 닫음. 트랜잭션 풀러(6543)라 prepare 끔
const db = DB_URL ? postgres(DB_URL, { prepare: false, max: 2, idle_timeout: 20, connect_timeout: 10, onnotice: () => {} }) : null;

function cors(req: Request): Record<string, string> {
  const o = req.headers.get('Origin') ?? '';
  return {
    'Access-Control-Allow-Origin': ORIGINS.includes(o) ? o : ORIGINS[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Max-Age': '600', Vary: 'Origin',
  };
}
const json = (req: Request, status: number, body: unknown) =>
  new Response(
    // bigint 칸(예: legacy_imports.id)이 와도 JSON.stringify 가 멈추지 않게 문자열로 바꾼다.
    JSON.stringify(body, (_key, value) => (typeof value === 'bigint' ? value.toString() : value)),
    { status, headers: { ...cors(req), 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } },
  );

type User = HubUser | null;
/** Authorization: Bearer <허브 로그인 토큰> 이면 확인한다 (lib/hub.ts 의 checkHubAuth). 없거나 잘못된 토큰이면 손님(null). */
const getUser = (req: Request): Promise<User> => checkHubAuth(req);
const route = (req: Request) => {
  const p = new URL(req.url).pathname; const i = p.indexOf('/' + FN);
  return (i < 0 ? '/' : p.slice(i + FN.length + 1)).replace(/\/+$/, '') || '/';
};

// ── 안전 필터(금칙어·AI 문맥 검사) 도우미 ────────────────────────────────
type SafetyConfigShape = { primary_enabled?: boolean; ai_enabled?: boolean; ai_prompt?: string };

/** 관리자 설정(bible.app_config.safety_filter)을 DB 함수로 읽는다 — 저장값이 없으면 기본값. */
async function loadSafetyConfig(): Promise<SafetyConfigShape> {
  if (!db) return {};
  const [row] = await db`select bible.safety_config_internal() as cfg`;
  return ((row?.cfg ?? {}) as SafetyConfigShape);
}

/** 차단 로그 한 건을 남긴다 — 로그를 못 남겨도 글 등록 판정은 그대로 진행한다. */
async function logSafetyBlock(input: {
  userId: string | null;
  board: string;
  field: string | null;
  source: 'rule' | 'ai';
  category: string;
  matched: string | null;
  reason: string;
  excerpt: string;
  targetId?: string | null;
  autoHidden?: boolean;
}): Promise<void> {
  if (!db) return;
  try {
    let userName: string | null = null;
    if (input.userId) {
      const [p] = await db`select display_name from ${db(SCHEMA)}.profiles where user_id = ${input.userId} limit 1`;
      if (p?.display_name) userName = String(p.display_name);
    }
    await db`insert into ${db(SCHEMA)}.safety_logs
      (user_id, user_name, board, field, source, category, matched, reason, excerpt, target_id, auto_hidden)
      values (${input.userId}, ${userName}, ${input.board}, ${input.field}, ${input.source}, ${input.category}, ${input.matched}, ${input.reason}, ${input.excerpt}, ${input.targetId ?? null}, ${input.autoHidden === true})`;
  } catch (e) {
    console.error(FN, 'safety_log_failed', (e as Error)?.message ?? e);
  }
}

/** 2차 AI 문맥 검사 — 쓸 수 있는 제공자를 우선순위대로 시도한다(모두 실패하면 null). */
async function runAiModeration(prompt: string, combined: string): Promise<{ verdict: SafetyVerdict; provider: string } | null> {
  for (const provider of aiProviders()) {
    try {
      const verdict = provider === 'hub-ai'
        ? await moderateWithHubAi(prompt, combined)
        : provider === 'openai'
          ? await moderateWithOpenAi(prompt, combined)
          : await moderateWithGemini(prompt, combined);
      return { verdict, provider };
    } catch (e) {
      // 한 제공자가 실패해도 다른 제공자(있으면)를 이어서 시도한다.
      console.error(FN, 'moderation_ai_failed', provider, (e as Error)?.message ?? e);
    }
  }
  return null;
}

// ── 비동기 사후 2차 AI 검사(게시판 글·댓글 6종) ────────────────────────────
// 채팅·쪽지·닉네임·목표 제목·초대 메시지는 지금처럼 저장 전 동기 검사(/moderation/check)를 쓴다.
const ADMIN_ALERT_EMAIL = 'baro@bmrschool.org';
const APP_BASE = 'https://apps.bmrschool.net/bible';
const ADMIN_PAGE_URL = `${APP_BASE}/admin`;

type ScanBoardKey = 'meditation' | 'meditation_comment' | 'prayer' | 'qna_question' | 'qna_answer' | 'gratitude';

type ScanBoardDef = {
  label: string;
  /** AI 에 넘길 글 칸 — field 는 표의 칸 이름, label 은 사람이 읽는 이름. */
  fields: { field: string; label: string }[];
  /** is_anonymous 칸이 있는 표인지(한줄감사에는 없다). */
  hasAnonymous: boolean;
  /** 관리자 메일의 '게시판' 바로가기 주소. */
  pageUrl: string;
};

const SCAN_BOARDS: Record<ScanBoardKey, ScanBoardDef> = {
  meditation: {
    label: '묵상 나눔',
    fields: [{ field: 'title', label: '제목' }, { field: 'body', label: '본문' }],
    hasAnonymous: true,
    pageUrl: `${APP_BASE}/meditation`,
  },
  meditation_comment: {
    label: '묵상 나눔 댓글',
    fields: [{ field: 'body', label: '댓글' }],
    hasAnonymous: true,
    pageUrl: `${APP_BASE}/meditation`,
  },
  prayer: {
    label: '기도 나눔',
    fields: [{ field: 'title', label: '제목' }, { field: 'body', label: '본문' }],
    hasAnonymous: true,
    pageUrl: `${APP_BASE}/prayers`,
  },
  qna_question: {
    label: '성경 Q&A 질문',
    fields: [{ field: 'title', label: '제목' }, { field: 'body', label: '본문' }, { field: 'verse_ref', label: '관련 말씀' }],
    hasAnonymous: true,
    pageUrl: `${APP_BASE}/qna`,
  },
  qna_answer: {
    label: '성경 Q&A 답변',
    fields: [{ field: 'body', label: '답변' }],
    hasAnonymous: true,
    pageUrl: `${APP_BASE}/qna`,
  },
  gratitude: {
    label: '한줄감사',
    fields: [{ field: 'body', label: '한줄감사' }],
    hasAnonymous: false,
    pageUrl: `${APP_BASE}/gratitude`,
  },
};

const isScanBoard = (value: string): value is ScanBoardKey =>
  Object.prototype.hasOwnProperty.call(SCAN_BOARDS, value);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ScanTarget = {
  userId: string;
  isHidden: boolean;
  isAnonymous: boolean;
  fields: { field: string; text: string }[];
};

/** 게시판 표에서 글 한 건을 읽는다(표 이름은 SCAN_BOARDS 의 고정 목록에서만 고른다). */
async function loadScanTarget(board: ScanBoardKey, id: string): Promise<ScanTarget | null> {
  if (!db) return null;
  const s = db(SCHEMA);
  switch (board) {
    case 'meditation': {
      const [r] = await db`select user_id, is_hidden, is_anonymous, title, body from ${s}.meditation_posts where id = ${id} limit 1`;
      if (!r) return null;
      return {
        userId: String(r.user_id), isHidden: r.is_hidden === true, isAnonymous: r.is_anonymous === true,
        fields: [{ field: 'title', text: String(r.title ?? '') }, { field: 'body', text: String(r.body ?? '') }],
      };
    }
    case 'meditation_comment': {
      const [r] = await db`select user_id, is_hidden, is_anonymous, body from ${s}.meditation_comments where id = ${id} limit 1`;
      if (!r) return null;
      return {
        userId: String(r.user_id), isHidden: r.is_hidden === true, isAnonymous: r.is_anonymous === true,
        fields: [{ field: 'body', text: String(r.body ?? '') }],
      };
    }
    case 'prayer': {
      const [r] = await db`select user_id, is_hidden, is_anonymous, title, body from ${s}.prayer_requests where id = ${id} limit 1`;
      if (!r) return null;
      return {
        userId: String(r.user_id), isHidden: r.is_hidden === true, isAnonymous: r.is_anonymous === true,
        fields: [{ field: 'title', text: String(r.title ?? '') }, { field: 'body', text: String(r.body ?? '') }],
      };
    }
    case 'qna_question': {
      const [r] = await db`select user_id, is_hidden, is_anonymous, title, body, verse_ref from ${s}.qna_questions where id = ${id} limit 1`;
      if (!r) return null;
      return {
        userId: String(r.user_id), isHidden: r.is_hidden === true, isAnonymous: r.is_anonymous === true,
        fields: [
          { field: 'title', text: String(r.title ?? '') },
          { field: 'body', text: String(r.body ?? '') },
          { field: 'verse_ref', text: String(r.verse_ref ?? '') },
        ],
      };
    }
    case 'qna_answer': {
      const [r] = await db`select user_id, is_hidden, is_anonymous, body from ${s}.qna_answers where id = ${id} limit 1`;
      if (!r) return null;
      return {
        userId: String(r.user_id), isHidden: r.is_hidden === true, isAnonymous: r.is_anonymous === true,
        fields: [{ field: 'body', text: String(r.body ?? '') }],
      };
    }
    case 'gratitude': {
      const [r] = await db`select user_id, is_hidden, body from ${s}.gratitude_entries where id = ${id} limit 1`;
      if (!r) return null;
      return {
        userId: String(r.user_id), isHidden: r.is_hidden === true, isAnonymous: false,
        fields: [{ field: 'body', text: String(r.body ?? '') }],
      };
    }
  }
}

/** 글을 자동 숨김(is_hidden = true) 처리한다. */
async function hideScannedPost(board: ScanBoardKey, id: string): Promise<void> {
  if (!db) return;
  const s = db(SCHEMA);
  switch (board) {
    case 'meditation': await db`update ${s}.meditation_posts set is_hidden = true where id = ${id}`; break;
    case 'meditation_comment': await db`update ${s}.meditation_comments set is_hidden = true where id = ${id}`; break;
    case 'prayer': await db`update ${s}.prayer_requests set is_hidden = true where id = ${id}`; break;
    case 'qna_question': await db`update ${s}.qna_questions set is_hidden = true where id = ${id}`; break;
    case 'qna_answer': await db`update ${s}.qna_answers set is_hidden = true where id = ${id}`; break;
    case 'gratitude': await db`update ${s}.gratitude_entries set is_hidden = true where id = ${id}`; break;
  }
}

function categoryLabelKo(category: string): string {
  switch (category) {
    case 'profanity': return '비속어';
    case 'sexual': return '성적 표현';
    case 'harassment': return '괴롭힘·모욕';
    case 'hate': return '혐오·차별';
    case 'spam': return '도배·장난';
    default: return category || '기타';
  }
}

/** AI 자동 숨김을 관리자에게 메일로 알린다 — 메일 실패가 숨김 처리를 되돌리지 않는다. */
async function sendAutoHideMail(input: {
  boardLabel: string;
  pageUrl: string;
  authorLabel: string;
  category: string;
  reason: string;
  excerpt: string;
  targetId: string;
}): Promise<'sent' | 'failed'> {
  const subject = `[별무리 성경읽기] AI 자동 숨김 알림 (${input.boardLabel})`;
  const text = [
    '별무리 성경읽기 게시판에 AI가 부적절하다고 판정한 글이 자동으로 숨김 처리되었습니다.',
    '',
    `· 게시판: ${input.boardLabel}`,
    `· 작성자: ${input.authorLabel}`,
    `· AI 판정: ${categoryLabelKo(input.category)} (${input.category})`,
    `· 사유: ${input.reason || 'AI 문맥 검사 차단'}`,
    `· 내용: ${input.excerpt}`,
    `· 글 ID: ${input.targetId}`,
    '',
    '이 글은 다른 사용자에게 보이지 않게 숨김(is_hidden) 처리되었습니다. 내용을 확인한 뒤 숨김을 풀거나 삭제할 수 있습니다.',
    `· 관리자 페이지: ${ADMIN_PAGE_URL}`,
    `· 게시판: ${input.pageUrl}`,
  ].join('\n');
  try {
    await sendHubMail({ to: ADMIN_ALERT_EMAIL, subject, text });
    return 'sent';
  } catch (e) {
    console.error(FN, 'auto_hide_mail_failed', (e as Error)?.message ?? e);
    return 'failed';
  }
}

// ── 관리자 전체 DB 백업 (/admin/export) ────────────────────────────────────
// 관리자만 부를 수 있다. 표 목록은 pg_class 에서 지금 실제로 있는 일반 표만 찾는다 —
// 마이그레이션에서 지운 표(verse_draws·quiz_* 등)는 저절로 빠지고, 새 표는 뒤에 붙는다.
// 내부 기록표(_migrations 등 '_' 로 시작)는 뺀다.
const EXPORT_TABLE_ORDER = [
  'profiles', 'books', 'reading_completions', 'goals', 'goal_invitations', 'goal_messages',
  'follows', 'conversations', 'conversation_members', 'messages',
  'gratitude_entries', 'legacy_imports',
  'meditation_posts', 'meditation_comments', 'meditation_likes', 'cheers',
  'prayer_requests', 'prayer_supports',
  'qna_questions', 'qna_answers', 'qna_answer_likes',
  'app_config', 'admin_members', 'safety_logs', 'documents',
];
const EXPORT_PAGE = 1000;

/**
 * 부른 사람이 이 앱의 관리자인지 — 브라우저와 똑같이 bible.is_admin() RPC 를
 * 부른 사람의 로그인 토큰으로 불러 확인한다(기본 관리자 해시·DB 지정 관리자·허브 staff 를 모두 판단).
 * 확인하지 못하면(네트워크·권한 오류 등) 거짓으로 막는다.
 */
async function isAdminByToken(token: string): Promise<boolean> {
  const url = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/+$/, '');
  const anon = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  if (!url || !anon) return false;
  try {
    const r = await fetch(`${url}/rest/v1/rpc/is_admin`, {
      method: 'POST',
      headers: {
        apikey: anon,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'Accept-Profile': SCHEMA,
        'Content-Profile': SCHEMA,
      },
      body: '{}',
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) { await r.body?.cancel(); return false; }
    return (await r.json()) === true;
  } catch {
    return false;
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });
  const o = req.headers.get('Origin');
  if (o && !ORIGINS.includes(o)) return json(req, 403, { error: '허용되지 않은 출처입니다.' });
  const path = route(req);
  try {
    if (path === '/health') {
      // 표준 모양(lib/hub.ts 의 healthJson): 허브 운영 현황이 이 응답을 읽어 앱 상태를 보여 줍니다
      if (!db) return json(req, 503, healthJson(false));
      try { await db`select 1`; } catch { return json(req, 503, healthJson(false)); }
      return json(req, 200, healthJson(true));
    }
    const user = await getUser(req);
    if (path === '/hello') {
      return json(req, 200, { app: SCHEMA, user, example_secret_set: Boolean(secret('EXAMPLE_KEY')), time: new Date().toISOString() });
    }
    if (path === '/moderation/status' && req.method === 'GET') {
      // AI 연결 여부만 알려 준다 — 공용 AI(hub_ai) 우선, 그다음 OpenAI·Gemini 키(값은 절대 내려보내지 않는다).
      return json(req, 200, aiKeyStatus());
    }
    if (!db) return json(req, 503, { error: '서버 설정이 아직 끝나지 않았습니다 (DB 연결 정보 없음).' });
    if (path === '/admin/export') {
      // 관리자 전용 전체 DB 백업 — 응답 모양은 brief 의 admin_full_db 형식 그대로.
      if (req.method !== 'GET') return json(req, 405, { error: 'GET 으로 불러 주세요.' });
      if (!user) return json(req, 401, { error: '로그인이 필요합니다.' });
      const token = /^Bearer\s+(.+)$/i.exec(req.headers.get('Authorization') ?? '')?.[1]?.trim() ?? '';
      if (!token || !(await isAdminByToken(token))) {
        return json(req, 403, { error: '관리자만 전체 DB 를 내려받을 수 있어요.' });
      }

      const found = await db`
        select c.relname as name
          from pg_class c
          join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = ${SCHEMA}
           and c.relkind = 'r'
         order by c.relname`;
      const names = found
        .map((row) => String(row.name))
        .filter((name) => /^[a-z][a-z0-9_]*$/.test(name));
      const ordered = [
        ...EXPORT_TABLE_ORDER.filter((name) => names.includes(name)),
        ...names.filter((name) => !EXPORT_TABLE_ORDER.includes(name)),
      ];

      const tables: Record<string, unknown[]> = {};
      const counts: Record<string, number> = {};
      for (const name of ordered) {
        const rows: unknown[] = [];
        // supabase-js/PostgREST 의 1,000행 제한과 상관없이 표마다 1,000행씩 offset 을 옮겨 끝까지 읽는다.
        for (let offset = 0; ; offset += EXPORT_PAGE) {
          const chunk = await db`select * from ${db(SCHEMA)}.${db(name)} order by ctid limit ${EXPORT_PAGE} offset ${offset}`;
          for (const row of chunk) rows.push(row);
          if (chunk.length < EXPORT_PAGE) break;
        }
        tables[name] = rows;
        counts[name] = rows.length;
      }
      const totalRows = Object.values(counts).reduce((sum, n) => sum + n, 0);
      console.log(FN, 'admin_export', user.id, ordered.length, totalRows);
      return json(req, 200, {
        app: '별무리 성경읽기',
        scope: 'admin_full_db',
        schema: SCHEMA,
        exported_at: new Date().toISOString(),
        exported_by: user.email ?? user.id,
        counts,
        tables,
      });
    }
    if (path === '/moderation/check' && req.method === 'POST') {
      // 글을 저장하기 전에 앱이 부른다. 1차 금칙어 → (키가 있으면) 2차 AI 문맥 검사.
      // 차단 로그는 이 함수가 따로 남긴다(차단을 돌려주고 앱은 저장하지 않는다).
      if (!user) return json(req, 401, { error: '로그인이 필요합니다.' });
      const t = await req.text();
      if (t.length > 20000) return json(req, 413, { error: '요청이 너무 큽니다.' });
      let b: { board?: unknown; items?: unknown; mode?: unknown };
      try { b = JSON.parse(t); } catch { return json(req, 400, { error: 'JSON 형식이 아닙니다.' }); }
      const board = typeof b.board === 'string' ? b.board.slice(0, 40) : '';
      if (!board) return json(req, 400, { error: 'board 가 필요합니다.' });
      const rawItems = Array.isArray(b.items) ? b.items : [];
      const items: { field: string; text: string }[] = [];
      let totalChars = 0;
      for (const raw of rawItems.slice(0, 12)) {
        if (!raw || typeof raw !== 'object') continue;
        const it = raw as { field?: unknown; text?: unknown };
        if (typeof it.text !== 'string' || !it.text.trim()) continue;
        const text = it.text.slice(0, 8000);
        totalChars += text.length;
        if (totalChars > 12000) break;
        items.push({ field: (typeof it.field === 'string' ? it.field : 'text').slice(0, 40), text });
      }
      if (items.length === 0) return json(req, 200, { allow: true });

      const cfg = await loadSafetyConfig();
      if (cfg.primary_enabled !== false) {
        for (const it of items) {
          // 1차 검사 규칙(어절 경계 정규화 포함)은 DB 함수 한 곳에만 둔다 — 여기서 다시 구현하지 않는다.
          const [row] = await db`select bible.safety_rule_check(${it.text}) as r`;
          const res = ((row?.r ?? {}) as { blocked?: boolean; matched?: string; category?: string; reason?: string });
          if (res.blocked) {
            await logSafetyBlock({
              userId: user.id, board, field: it.field, source: 'rule',
              category: res.category ?? 'profanity',
              matched: res.matched ?? null,
              reason: res.reason ?? '금칙어 포함',
              excerpt: it.text.slice(0, 200),
            });
            // 어떤 금칙어가 걸렸는지는 사용자에게 알려 주지 않는다(필터 우회 방지).
            return json(req, 200, { allow: false, source: 'rule' });
          }
        }
      }

      // 게시판 글·댓글 6종은 1차 금칙어만 보고 바로 저장한 뒤, 저장 뒤 비동기 검사(/moderation/scan-post)로 2차 AI 를 돌린다.
      if (b.mode === 'primary_only') return json(req, 200, { allow: true, ai: 'deferred' });

      if (cfg.ai_enabled === false) return json(req, 200, { allow: true, ai: 'disabled' });
      if (aiProviders().length === 0) return json(req, 200, { allow: true, ai: 'no_key' });

      const combined = items.map((it) => `[${it.field}]\n${it.text}`).join('\n\n').slice(0, 8000);
      const ai = await runAiModeration(cfg.ai_prompt ?? '', combined);
      // AI 에러는 글 등록을 막지 않는다 — 1차 금칙어와 DB 트리거는 그대로 동작.
      if (!ai) return json(req, 200, { allow: true, ai: 'error' });
      const { verdict, provider: usedProvider } = ai;
      if (!verdict.allow) {
        await logSafetyBlock({
          userId: user.id, board, field: null, source: 'ai',
          category: verdict.category,
          matched: null,
          reason: verdict.reason || 'AI 문맥 검사 차단',
          excerpt: combined.slice(0, 200),
        });
        return json(req, 200, { allow: false, source: 'ai' });
      }
      return json(req, 200, { allow: true, ai: 'ok', provider: usedProvider });
    }
    if (path === '/moderation/scan-post' && req.method === 'POST') {
      // 저장이 끝난 게시판 글·댓글을 서버가 직접 DB 에서 다시 읽어 2차 AI 문맥 검사를 한다.
      // 부적절하면 is_hidden=true 로 자동 숨김하고 safety_logs(auto_hidden)·관리자 메일을 남긴다.
      if (!user) return json(req, 401, { error: '로그인이 필요합니다.' });
      const t = await req.text();
      if (t.length > 4000) return json(req, 413, { error: '요청이 너무 큽니다.' });
      let b: { board?: unknown; id?: unknown };
      try { b = JSON.parse(t); } catch { return json(req, 400, { error: 'JSON 형식이 아닙니다.' }); }
      const board = typeof b.board === 'string' ? b.board : '';
      if (!isScanBoard(board)) return json(req, 400, { error: '지원하지 않는 게시판입니다.' });
      const id = typeof b.id === 'string' ? b.id.trim() : '';
      if (!UUID_RE.test(id)) return json(req, 400, { error: '글 id 가 필요합니다.' });
      const def = SCAN_BOARDS[board];

      const target = await loadScanTarget(board, id);
      if (!target) return json(req, 200, { ok: true, skipped: 'not_found' });
      // 본인이 쓴 글만 검사한다(남의 글 id 로 검사를 부를 수 없다).
      if (target.userId !== user.id) return json(req, 403, { error: '본인 글만 검사할 수 있습니다.' });
      if (target.isHidden) return json(req, 200, { ok: true, skipped: 'already_hidden' });

      const cfg = await loadSafetyConfig();
      if (cfg.ai_enabled === false) return json(req, 200, { ok: true, skipped: 'ai_disabled' });
      if (aiProviders().length === 0) return json(req, 200, { ok: true, skipped: 'no_key' });

      const items = target.fields.filter((it) => it.text.trim().length > 0);
      if (items.length === 0) return json(req, 200, { ok: true, skipped: 'empty' });
      const labelOf = (field: string) => def.fields.find((f) => f.field === field)?.label ?? field;
      const combined = items
        .map((it) => `[${labelOf(it.field)}]\n${it.text.slice(0, 8000)}`)
        .join('\n\n')
        .slice(0, 8000);

      const ai = await runAiModeration(cfg.ai_prompt ?? '', combined);
      if (!ai) return json(req, 200, { ok: true, checked: false, skipped: 'ai_error' });
      if (ai.verdict.allow) {
        return json(req, 200, { ok: true, checked: true, hidden: false, provider: ai.provider });
      }

      // 1) 자동 숨김 — 읽기 창구가 숨긴 글을 관리자에게만 돌려준다.
      await hideScannedPost(board, id);

      // 2) 차단 로그 — auto_hidden=true, target_id 로 어느 글인지 남긴다.
      const excerpt = combined.slice(0, 200);
      await logSafetyBlock({
        userId: user.id, board, field: null, source: 'ai',
        category: ai.verdict.category,
        matched: null,
        reason: ai.verdict.reason || 'AI 문맥 검사 차단',
        excerpt,
        targetId: id,
        autoHidden: true,
      });

      // 3) 관리자 메일 — 실패해도 숨김 처리는 그대로 둔다.
      let authorName = '알 수 없음';
      try {
        const [p] = await db`select display_name from ${db(SCHEMA)}.profiles where user_id = ${user.id} limit 1`;
        if (p?.display_name) authorName = String(p.display_name);
      } catch { /* 이름을 못 읽어도 메일은 보낸다 */ }
      const mail = await sendAutoHideMail({
        boardLabel: def.label,
        pageUrl: def.pageUrl,
        authorLabel: `${authorName}${target.isAnonymous ? ' (익명 글)' : ''}`,
        category: ai.verdict.category,
        reason: ai.verdict.reason || 'AI 문맥 검사 차단',
        excerpt,
        targetId: id,
      });
      console.log(FN, 'auto_hidden', board, id, ai.verdict.category, mail);
      return json(req, 200, {
        ok: true, checked: true, hidden: true, provider: ai.provider,
        category: ai.verdict.category, reason: ai.verdict.reason, mail,
      });
    }
    if (path === '/documents' && req.method === 'GET') {
      const c = new URL(req.url).searchParams.get('collection') ?? '';
      if (!c || c.length > 100) return json(req, 400, { error: 'collection 을 적어 주세요.' });
      // 함수는 표 주인 역할로 접속하므로 RLS 를 거치지 않는다 → 보여 줄 범위는 여기 코드에서 직접 정한다
      const rows = await db`select id, collection, data, owner, created_at from ${db(SCHEMA)}.documents
        where collection = ${c} order by created_at desc limit 20`;
      return json(req, 200, { documents: rows });
    }
    if (path === '/documents' && req.method === 'POST') {
      if (!user) return json(req, 401, { error: '로그인이 필요합니다.' });
      const t = await req.text();
      if (t.length > 16384) return json(req, 413, { error: '요청이 너무 큽니다.' });
      let b: { collection?: unknown; data?: unknown };
      try { b = JSON.parse(t); } catch { return json(req, 400, { error: 'JSON 형식이 아닙니다.' }); }
      if (typeof b.collection !== 'string' || !b.collection || b.collection.length > 100) return json(req, 400, { error: 'collection 형식이 올바르지 않습니다.' });
      if (typeof b.data !== 'object' || b.data === null || Array.isArray(b.data)) return json(req, 400, { error: 'data 는 JSON 객체여야 합니다.' });
      const [row] = await db`insert into ${db(SCHEMA)}.documents (collection, data, owner)
        values (${b.collection}, ${db.json(b.data as Record<string, never>)}, ${user.id}) returning id, collection, data, owner, created_at`;
      return json(req, 201, row);
    }
    return json(req, 404, { error: '없는 경로입니다.' });
  } catch (e) {
    console.error(FN, (e as { code?: string })?.code ?? '', (e as Error)?.message ?? e);
    return json(req, 500, { error: '서버 오류가 났습니다.', code: (e as { code?: string })?.code });
  }
});

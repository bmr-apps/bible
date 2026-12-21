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
import postgres from 'npm:postgres@3.4.5';
import { checkHubAuth, healthJson, type HubUser } from './lib/hub.ts';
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
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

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
}): Promise<void> {
  if (!db) return;
  try {
    let userName: string | null = null;
    if (input.userId) {
      const [p] = await db`select display_name from ${db(SCHEMA)}.profiles where user_id = ${input.userId} limit 1`;
      if (p?.display_name) userName = String(p.display_name);
    }
    await db`insert into ${db(SCHEMA)}.safety_logs
      (user_id, user_name, board, field, source, category, matched, reason, excerpt)
      values (${input.userId}, ${userName}, ${input.board}, ${input.field}, ${input.source}, ${input.category}, ${input.matched}, ${input.reason}, ${input.excerpt})`;
  } catch (e) {
    console.error(FN, 'safety_log_failed', (e as Error)?.message ?? e);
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
    if (path === '/moderation/check' && req.method === 'POST') {
      // 글을 저장하기 전에 앱이 부른다. 1차 금칙어 → (키가 있으면) 2차 AI 문맥 검사.
      // 차단 로그는 이 함수가 따로 남긴다(차단을 돌려주고 앱은 저장하지 않는다).
      if (!user) return json(req, 401, { error: '로그인이 필요합니다.' });
      const t = await req.text();
      if (t.length > 20000) return json(req, 413, { error: '요청이 너무 큽니다.' });
      let b: { board?: unknown; items?: unknown };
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

      if (cfg.ai_enabled === false) return json(req, 200, { allow: true, ai: 'disabled' });
      const providers = aiProviders();
      if (providers.length === 0) return json(req, 200, { allow: true, ai: 'no_key' });

      const combined = items.map((it) => `[${it.field}]\n${it.text}`).join('\n\n').slice(0, 8000);
      let verdict: SafetyVerdict | null = null;
      let usedProvider = '';
      for (const provider of providers) {
        try {
          verdict = provider === 'hub-ai'
            ? await moderateWithHubAi(cfg.ai_prompt ?? '', combined)
            : provider === 'openai'
              ? await moderateWithOpenAi(cfg.ai_prompt ?? '', combined)
              : await moderateWithGemini(cfg.ai_prompt ?? '', combined);
          usedProvider = provider;
          break;
        } catch (e) {
          // 한 제공자가 실패해도 다른 제공자(있으면)를 이어서 시도한다. 모두 실패하면 글 등록을 막지 않는다.
          console.error(FN, 'moderation_ai_failed', provider, (e as Error)?.message ?? e);
        }
      }
      // AI 에러는 글 등록을 막지 않는다 — 1차 금칙어와 DB 트리거는 그대로 동작.
      if (!verdict) return json(req, 200, { allow: true, ai: 'error' });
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

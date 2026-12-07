// bible-fn — 별무리 성경 읽기 서버 함수
//   GET  /health   DB 연결·토큰 상태 (허브 운영 현황이 읽는 표준 모양)
//   GET  /hello    부른 사람 확인
//   POST /ai       AI 말씀 도우미 — 로그인한 사람만, hub-ai(gemini)로 배경·요약·묵상 질문 생성
import postgres from 'npm:postgres@3.4.5';
import { askHubAi, checkHubAuth, healthJson, type HubUser } from './lib/hub.ts';

const FN = 'bible-fn';
const SCHEMA = 'bible';
const PREFIX = 'BIBLE_';
const ORIGINS = ['https://apps.bmrschool.net', 'http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:4173', 'http://127.0.0.1:4173'];
const AI_MODELS = ['gemini:gemini-3.8-flash', 'gemini:gemini-3.5-flash'];

const secret = (name: string) => Deno.env.get(PREFIX + name) ?? '';
const DB_URL = secret('DB_URL');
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
const getUser = (req: Request): Promise<User> => checkHubAuth(req);
const route = (req: Request) => {
  const p = new URL(req.url).pathname; const i = p.indexOf('/' + FN);
  return (i < 0 ? '/' : p.slice(i + FN.length + 1)).replace(/\/+$/, '') || '/';
};

const BOOKS = 66;
const MAX_CHAPTER = 150;
const int = (v: unknown, min: number, max: number): number | null => {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};

function buildPrompt(body: Record<string, unknown>) {
  const b = int(body.b, 1, BOOKS);
  const c = int(body.c, 1, MAX_CHAPTER);
  if (!b || !c) throw new Error('본문 위치(책·장)가 올바르지 않습니다.');
  const v1 = body.v1 == null ? null : int(body.v1, 1, 200);
  const v2 = body.v2 == null ? null : int(body.v2, 1, 200);
  if (body.v1 != null && !v1) throw new Error('절 번호가 올바르지 않습니다.');
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (text.length < 10) throw new Error('본문이 비어 있습니다.');
  const scope = v1 ? 'verse' : 'chapter';
  const ref = `${b}번 책 ${c}장${v1 ? ` ${v1}${v2 && v2 !== v1 ? '-' + v2 : ''}절` : ''}`;
  const system = [
    '너는 별무리학교(기독교 대안학교)의 성경 읽기를 돕는 조용하고 정확한 해설 도우미다.',
    '학생과 교사가 개역한글 본문(필요하면 영어 BSB)을 읽으며 스스로 묵상하도록 돕는다.',
    '반드시 한국어로, 존중하는 말투로 답한다.',
    '본문에 근거해 설명하고, 본문에 없는 내용이나 확실하지 않은 배경은 지어내지 말고 "전해지는 해석"이라고 밝힌다.',
    '설교하지 말고, 정답을 강요하지 말고, 질문은 스스로 생각할 수 있게 연다.',
    '번호를 붙인 세 부분으로만 답한다: 1) 배경 2) 핵심 요약 3) 묵상 질문.',
    '배경은 3~4문장, 요약은 3줄, 묵상 질문은 3개(각 한 문장)로 짧게.',
  ].join(' ');
  const ask = typeof body.question === 'string' ? body.question.trim().slice(0, 300) : '';
  const user = [
    `성경 본문(${ref}, ${scope === 'verse' ? '한 절' : '한 장'}):`,
    '"""',
    text.slice(0, 6000),
    '"""',
    '',
    '위 본문을 읽는 사람을 위해 1) 배경 2) 핵심 요약 3) 묵상 질문을 정리해 주세요.',
    ask ? `\n읽는 사람이 따로 물었습니다: ${ask}\n이 질문에도 3) 안에서 한 줄로 짧게 답해 주세요.` : '',
  ].join('\n');
  return { system, user, ref };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });
  const o = req.headers.get('Origin');
  if (o && !ORIGINS.includes(o)) return json(req, 403, { error: '허용되지 않은 출처입니다.' });
  const path = route(req);
  try {
    if (path === '/health') {
      if (!db) return json(req, 503, healthJson(false));
      try { await db`select 1`; } catch { return json(req, 503, healthJson(false)); }
      return json(req, 200, healthJson(true));
    }
    const user = await getUser(req);
    if (path === '/hello') {
      return json(req, 200, { app: SCHEMA, user, ai_token_set: Boolean(secret('AI_TOKEN')), time: new Date().toISOString() });
    }
    if (path === '/ai' && req.method === 'POST') {
      if (!user) return json(req, 401, { error: '로그인하면 AI 말씀 도우미를 쓸 수 있어요.' });
      const raw = await req.text();
      if (raw.length > 12000) return json(req, 413, { error: '요청이 너무 큽니다.' });
      let body: Record<string, unknown>;
      try { body = JSON.parse(raw); } catch { return json(req, 400, { error: 'JSON 형식이 아닙니다.' }); }
      let prompt: { system: string; user: string; ref: string };
      try { prompt = buildPrompt(body); } catch (e) { return json(req, 400, { error: (e as Error).message }); }

      let lastErr = '';
      for (const model of AI_MODELS) {
        try {
          const r = await askHubAi({
            system: prompt.system,
            prompt: prompt.user,
            model,
            max_tokens: 1200,
            temperature: 0.6,
          });
          const text = String(r.text || '').trim();
          if (!text) { lastErr = '빈 응답'; continue; }
          return json(req, 200, { ok: true, ref: prompt.ref, text, model: r.model || model, tokens: r.tokens });
        } catch (e) {
          lastErr = (e as Error).message || String(e);
          console.warn(FN, 'ai 실패', model, lastErr);
        }
      }
      return json(req, 502, { error: 'AI 도우미가 잠시 응답하지 않아요. 조금 뒤 다시 시도해 주세요.', detail: lastErr.slice(0, 200) });
    }
    return json(req, 404, { error: '없는 경로입니다.' });
  } catch (e) {
    console.error(FN, (e as { code?: string })?.code ?? '', (e as Error)?.message ?? e);
    return json(req, 500, { error: '서버 오류가 났습니다.', code: (e as { code?: string })?.code });
  }
});

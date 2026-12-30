// BMR APPS(Supabase 공용 프로젝트, bible 스키마)에서 직접 읽고 쓴다.
// 화면 코드는 예전 REST API 때와 같은 api.* 모양을 그대로 쓴다 — 안쪽만 supabase-js 로 바뀌었다.
import { supabase, FN_URL } from '../supabase.js';
import { BOOKS, TOTAL_CHAPTERS, TRANSLATION, TRANSLATION_EN, TRANSLATION_SAENEW, type BibleLang, type BookMeta } from './catalog';
import { normalizeScopeInput, resolveScope, scopeMetrics, type ScopeSpec } from './scope';
import { APP_VERSION } from '../lib/settings';
import { DEFAULT_SITE_DISPLAY, normalizeSiteDisplay, type SiteDisplayConfig } from '../lib/site-display';
import { cohortsOf, type MemberRoleChoice } from '../lib/cohort';
import type {
  AdminFlag,
  BoardSettings,
  Book,
  BookBulk,
  BookList,
  ChapterContent,
  ChapterList,
  Completion,
  CompletionDelete,
  CompletionList,
  CompletionWrite,
  Conversation,
  ConversationList,
  FollowList,
  FollowState,
  Goal,
  GoalChat,
  GoalList,
  GoalMessage,
  GoalParticipants,
  GoalScopeInput,
  GoalSummary,
  GratitudeChallenge,
  GratitudeDay,
  GratitudeEntry,
  GratitudeHistoryDay,
  Invitation,
  InvitationList,
  JoinedGoalList,
  Me,
  MeditationComment,
  MeditationInput,
  MeditationList,
  MeditationPost,
  MeditationPostDetail,
  Message,
  MessageList,
  Passage,
  PassageVerse,
  CheerItem,
  GratitudeFeed,
  GratitudeFeedItem,
  TodayCheers,
  Progress,
  ProgressBucket,
  PublicChecklist,
  PublicProfile,
  PublicUser,
  PrayerInput,
  PrayerList,
  PrayerRequest,
  QnaAnswer,
  QnaQuestion,
  QnaQuestionDetail,
  QnaQuestionInput,
  QnaQuestionList,
  SafetyConfig,
  SafetyLog,
  SafetyServerStatus,
  SiteBanner,
  User,
  UserCard,
  UserList,
  UserSearch,
  UserSearchItem,
} from './types';
import { tpl } from "../lib/i18n";
import { safetyBlockedMessage } from "../lib/safety";
import { DEFAULT_NAV_CONFIG, DEFAULT_NAV_ORDER, type NavConfig } from "../lib/nav";
import {
  DEFAULT_THEME_CONFIG,
  DEFAULT_THEME_ORDER,
  type ThemeConfig,
} from "../lib/settings";

const db = supabase;
const SCHOOL_DOMAIN = '@bmrschool.org';
const MAX_MESSAGE = 2000;
const MAX_GRATITUDE = 50;
const MAX_MEDITATION_TITLE = 80;
const MAX_MEDITATION_BODY = 4000;
const MAX_MEDITATION_COMMENT = 1000;
const MAX_PRAYER_BODY = 1500;
const MAX_QNA_TITLE = 120;
const MAX_QNA_BODY = 3000;
const DEFAULT_GOAL_TITLE = '나의 읽기 목표';

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

/** Supabase 오류를 화면이 쓰는 ApiError 로 바꾼다. */
function fail(error: { message?: string; code?: string; details?: string } | null, fallback: string): never {
  const message = error?.message || fallback;
  // DB 트리거(bible.safety_guard)가 1차 금칙어로 막으면 SQLSTATE BB001 로 거절한다.
  if (error?.code === 'BB001' || /safety_blocked/i.test(message)) {
    throw new ApiError(400, 'safety_blocked', safetyBlockedMessage());
  }
  if (error?.code === '42501' || /permission denied|row-level security/i.test(message)) {
    // 화면에는 짧게 알리고, 원인은 콘솔에 남긴다.
    console.error('[bible] 권한 오류', error?.code, message);
    throw new ApiError(403, 'not_allowed', '이 작업을 할 수 없어요. @bmrschool.org 계정으로 로그인했는지 확인해 주세요.');
  }
  // 로그인이 오래되어 토큰이 만료된 경우·인터넷이 잠시 불안정한 경우도 사람이 읽을 수 있게 알린다.
  if (error?.code === 'PGRST301' || /jwt expired|invalid refresh token/i.test(message)) {
    throw new ApiError(401, 'session_expired', '로그인이 오래되었어요. 새로고침한 뒤 다시 시도해 주세요.');
  }
  if (/failed to fetch|networkerror|load failed/i.test(message)) {
    throw new ApiError(503, 'network_error', '인터넷 연결이 잠시 불안정해요. 잠시 뒤 다시 시도해 주세요.');
  }
  if (error?.code === '23505') {
    throw new ApiError(409, 'duplicate', '이미 있는 기록이에요.');
  }
  throw new ApiError(400, error?.code ?? 'unknown_error', message);
}

/**
 * 저장 전 안전 검사 — 서버 함수(bible-fn)가 1차 금칙어와 (키가 있으면) 2차 AI 문맥 검사를 한다.
 * 차단이면 안내 문구와 함께 ApiError 를 던진다. 서버 함수에 닿지 않으면 그냥 넘긴다 —
 * DB 트리거(bible.safety_guard)가 저장 직전에 1차 금칙어를 다시 막기 때문이다.
 *
 * 게시판 글·댓글 6종(DEFERRED_AI_BOARDS)은 1차 금칙어만 저장 전에 보고(mode: 'primary_only'),
 * 2차 AI 문맥 검사는 저장 뒤 scanPostSafety()로 비동기로 돌린다. 채팅·쪽지·닉네임·목표 제목·초대는
 * 지금처럼 저장 전에 1·2차를 한 번에 검사한다.
 */
const DEFERRED_AI_BOARDS = new Set([
  'meditation',
  'meditation_comment',
  'prayer',
  'qna_question',
  'qna_answer',
  'gratitude',
]);

type SafetyScanBoard = 'meditation' | 'meditation_comment' | 'prayer' | 'qna_question' | 'qna_answer' | 'gratitude';

async function checkSafety(board: string, items: { field: string; text: string }[]): Promise<void> {
  const list = items
    .map((item) => ({ field: item.field, text: (item.text ?? '').trim() }))
    .filter((item) => item.text.length > 0);
  if (list.length === 0) return;
  try {
    const primaryOnly = DEFERRED_AI_BOARDS.has(board);
    const { data, error } = await db.functions.invoke('bible-fn/moderation/check', {
      body: primaryOnly ? { board, items: list, mode: 'primary_only' } : { board, items: list },
    });
    if (!error && data && typeof data === 'object' && (data as { allow?: unknown }).allow === false) {
      throw new ApiError(400, 'safety_blocked', safetyBlockedMessage());
    }
  } catch (caught) {
    if (caught instanceof ApiError) throw caught;
    // 서버 함수를 부르지 못해도 저장은 DB 트리거가 다시 검사한다.
  }
}

/**
 * 저장이 끝난 글·댓글의 2차 AI 문맥 검사를 서버 함수에 맡긴다(fire-and-forget).
 * 응답을 기다리지 않아 화면에는 바로 보이고, keepalive: true 로 페이지를 옮겨도 요청이 이어진다.
 * 서버가 부적절하다고 판정하면 그 글을 숨기고(is_hidden=true) 차단 로그·관리자 메일을 남긴다.
 */
function scanPostSafety(board: SafetyScanBoard, id: string): void {
  void (async () => {
    try {
      const { data } = await db.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return;
      await fetch(`${FN_URL}/moderation/scan-post`, {
        method: 'POST',
        keepalive: true,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          apikey: String(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? ''),
        },
        body: JSON.stringify({ board, id }),
      });
    } catch {
      // 백그라운드 검사 — 실패해도 글 등록과 화면 동작에는 영향이 없다.
    }
  })();
}

// ── 기준 자료 ────────────────────────────────────────────────────────────

export function booksMeta(): BookMeta[] {
  return BOOKS;
}

function bookName(bookId: string): string {
  return BOOKS.find((book) => book.id === bookId)?.name_ko ?? bookId;
}

function bucket(completed: number, total: number): ProgressBucket {
  const percent = total ? Math.round((completed / total) * 1000) / 10 : 0;
  return { completed, total, percent };
}

type CompletionRow = {
  user_id?: string;
  book_id: string;
  chapter_number: number;
  completed_at: string;
};

function groupByBook(rows: CompletionRow[]): Map<string, Set<number>> {
  const map = new Map<string, Set<number>>();
  for (const row of rows) {
    if (!map.has(row.book_id)) map.set(row.book_id, new Set());
    map.get(row.book_id)!.add(row.chapter_number);
  }
  return map;
}

function buildProgress(rows: CompletionRow[]): Progress {
  const done = groupByBook(rows);
  const byBook = BOOKS.map((book) => {
    const count = done.get(book.id)?.size ?? 0;
    return {
      book_id: book.id,
      name_ko: book.name_ko,
      testament: book.testament,
      canonical_order: book.canonical_order,
      chapter_count: book.chapter_count,
      completed_count: count,
      percent: book.chapter_count ? Math.round((count / book.chapter_count) * 1000) / 10 : 0,
    };
  });
  const oldTotal = BOOKS.filter((book) => book.testament === 'old').reduce((sum, book) => sum + book.chapter_count, 0);
  const newTotal = TOTAL_CHAPTERS - oldTotal;
  const oldCompleted = byBook.filter((book) => book.testament === 'old').reduce((sum, book) => sum + book.completed_count, 0);
  const newCompleted = byBook.filter((book) => book.testament === 'new').reduce((sum, book) => sum + book.completed_count, 0);

  const last = [...rows].sort((a, b) => (a.completed_at < b.completed_at ? -1 : a.completed_at > b.completed_at ? 1 : 0)).pop();
  let nextChapter: Progress['next_chapter'] = null;
  if (rows.length < TOTAL_CHAPTERS) {
    const positions: { book: BookMeta; chapter: number }[] = [];
    for (const book of BOOKS) {
      for (let chapter = 1; chapter <= book.chapter_count; chapter += 1) positions.push({ book, chapter });
    }
    let startIndex = 0;
    if (last) {
      const found = positions.findIndex((p) => p.book.id === last.book_id && p.chapter === last.chapter_number);
      if (found >= 0) startIndex = found + 1;
    }
    const ordered = [...positions.slice(startIndex), ...positions.slice(0, startIndex)];
    const next = ordered.find((p) => !(done.get(p.book.id)?.has(p.chapter) ?? false));
    if (next) nextChapter = { book_id: next.book.id, book_name: next.book.name_ko, chapter_number: next.chapter };
  }

  return {
    total: bucket(rows.length, TOTAL_CHAPTERS),
    old: bucket(oldCompleted, oldTotal),
    new: bucket(newCompleted, newTotal),
    by_book: byBook,
    last_completed_at: last?.completed_at ?? null,
    next_chapter: nextChapter,
  };
}

// ── 로그인 사용자 · 프로필 ────────────────────────────────────────────────

type ProfileRow = {
  user_id: string;
  email: string;
  display_name: string;
  nickname: string | null;
  avatar_url: string | null;
  role: string;
  checklist_visibility: string;
  hide_follow_counts: boolean;
  /** 66권 완독 현황을 읽기표 위 카드에 보일지(기본값 거짓). */
  show_completed_books: boolean;
  is_muted: boolean;
  /** 관리자가 /admin 에서 직접 정한 기수 — 없으면 null(이메일 해시로 추론). */
  cohort: string | null;
  is_active: boolean;
  created_at: string;
  last_login_at: string | null;
};

/** 역할 동기화(sync_my_role)는 페이지를 열 때 한 번만 부른다. */
let roleSyncedOnce = false;

async function authUser() {
  const { data, error } = await db.auth.getUser();
  if (error || !data.user) throw new ApiError(401, 'unauthenticated', '로그인이 필요합니다.');
  return data.user;
}

function displayNameFrom(user: { email?: string | null; user_metadata?: Record<string, unknown> }): string {
  const meta = user.user_metadata ?? {};
  const named = [meta.name, meta.full_name, meta.display_name].find(
    (value) => typeof value === 'string' && value.trim().length > 0,
  );
  if (named) return String(named).trim().slice(0, 40);
  return (user.email ?? '별무리').split('@')[0].slice(0, 40);
}

/** 로그인한 사람의 프로필을 확인하고, 처음이면 만든다. @bmrschool.org 만 허용한다. */
export async function ensureProfile(): Promise<ProfileRow> {
  const user = await authUser();
  const email = (user.email ?? '').toLowerCase();
  if (!email.endsWith(SCHOOL_DOMAIN)) {
    await db.auth.signOut({ scope: 'local' });
    throw new ApiError(
      403,
      'email_domain_not_allowed',
      '@bmrschool.org 학교 계정만 사용할 수 있습니다. 다른 계정으로 다시 로그인해 주세요.',
    );
  }

  const existing = await db.from('profiles').select('*').eq('user_id', user.id).maybeSingle();
  if (existing.error) fail(existing.error, '내 정보를 불러오지 못했습니다.');
  if (existing.data) {
    const row = existing.data as ProfileRow;
    // 마지막 로그인 시각은 한 시간에 한 번만 남긴다(화면을 막지 않는다).
    const stale = !row.last_login_at || Date.now() - Date.parse(row.last_login_at) > 3_600_000;
    if (stale) void db.from('profiles').update({ last_login_at: new Date().toISOString() }).eq('user_id', user.id);
    // 교사 계정(@bmrschool.org 중 staff)은 로그인 직후 한 번 'teacher' 로 맞춘다.
    // 올릴지 말지는 DB(bible.is_staff)가 정하고, 학생 계정은 그대로 둔다.
    if (row.role === 'student' && !roleSyncedOnce) {
      roleSyncedOnce = true;
      const synced = await db.rpc('sync_my_role');
      if (!synced.error && typeof synced.data === 'string' && synced.data) row.role = synced.data;
    }
    return row;
  }

  const meta = user.user_metadata ?? {};
  const inserted = await db
    .from('profiles')
    .insert({
      user_id: user.id,
      email,
      display_name: displayNameFrom(user),
      avatar_url: typeof meta.avatar_url === 'string' ? meta.avatar_url : typeof meta.picture === 'string' ? meta.picture : null,
      role: 'student',
      checklist_visibility: 'school',
      last_login_at: new Date().toISOString(),
    })
    .select('*')
    .single();
  if (inserted.error) {
    // 다른 탭이 먼저 만든 경우 등 — 다시 읽어 본다.
    const again = await db.from('profiles').select('*').eq('user_id', user.id).maybeSingle();
    if (again.data) return again.data as ProfileRow;
    fail(inserted.error, '내 정보를 만들지 못했습니다.');
  }
  return inserted.data as ProfileRow;
}

function userOut(row: ProfileRow): User {
  return {
    id: row.user_id,
    email: row.email,
    display_name: row.display_name,
    nickname: row.nickname ?? null,
    avatar_url: row.avatar_url,
    role: row.role,
    checklist_visibility: row.checklist_visibility,
    hide_follow_counts: Boolean(row.hide_follow_counts),
    show_completed_books: Boolean(row.show_completed_books),
    is_muted: Boolean(row.is_muted),
    is_active: row.is_active,
    created_at: row.created_at,
    last_login_at: row.last_login_at,
  };
}

function publicUser(row: {
  user_id: string;
  display_name: string;
  nickname?: string | null;
  avatar_url: string | null;
  role: string;
  show_completed_books?: boolean | null;
}): PublicUser {
  return {
    id: row.user_id,
    display_name: row.display_name,
    nickname: row.nickname ?? null,
    avatar_url: row.avatar_url,
    role: row.role,
    show_completed_books: Boolean(row.show_completed_books),
  };
}

let profileCache = new Map<string, ProfileRow>();

async function profilesByIds(ids: string[]): Promise<Map<string, ProfileRow>> {
  const need = [...new Set(ids)].filter((id) => !profileCache.has(id));
  if (need.length > 0) {
    const { data, error } = await db.from('profiles').select('*').in('user_id', need);
    if (error) fail(error, '사용자 정보를 불러오지 못했습니다.');
    for (const row of (data ?? []) as ProfileRow[]) profileCache.set(row.user_id, row);
  }
  const out = new Map<string, ProfileRow>();
  for (const id of ids) {
    const row = profileCache.get(id);
    if (row) out.set(id, row);
  }
  return out;
}

async function myCompletions(userId?: string): Promise<CompletionRow[]> {
  const id = userId ?? (await authUser()).id;
  const { data, error } = await db
    .from('reading_completions')
    .select('user_id, book_id, chapter_number, completed_at')
    .eq('user_id', id)
    .order('completed_at', { ascending: true });
  if (error) fail(error, '읽기 기록을 불러오지 못했습니다.');
  return (data ?? []) as CompletionRow[];
}

// ── 목표 ──────────────────────────────────────────────────────────────────

type GoalRow = {
  id: string;
  user_id: string;
  title: string;
  goal_type: string;
  start_date: string;
  end_date: string;
  status: string;
  scope_preset: string;
  scope_spec: ScopeSpec;
  /** 참 — 수락한 참여자도 친구를 초대할 수 있다. */
  allow_member_invite?: boolean | null;
  /** 거짓 — 목표 카드에 전용 채팅방을 숨긴다. */
  enable_chat?: boolean | null;
  created_at: string;
  updated_at: string;
};

function daysBetween(endDate: string): number {
  const end = Date.parse(`${endDate}T00:00:00+09:00`);
  const now = Date.now();
  return Math.round((end - Date.parse(new Date(now).toLocaleDateString('en-CA') + 'T00:00:00+09:00')) / 86_400_000);
}

function goalOut(row: GoalRow, done: Map<string, Set<number>>): Goal {
  const scope = resolveScope(BOOKS, row.scope_preset, row.scope_spec);
  const { completed, total } = scopeMetrics(scope, done);
  const scopeOut = {
    preset: scope.preset,
    book_ids: scope.book_ids,
    start: scope.start,
    end: scope.end,
    book_count: scope.book_count,
    chapters_total: scope.chapters_total,
    label: scope.label,
  };
  return {
    id: row.id,
    title: row.title,
    goal_type: row.goal_type,
    start_date: row.start_date,
    end_date: row.end_date,
    status: row.status as Goal['status'],
    completed_chapters: completed,
    chapters_total: total,
    percent: total ? Math.round((completed / total) * 1000) / 10 : 0,
    days_left: daysBetween(row.end_date),
    scope: scopeOut,
    scope_label: scope.label,
    // 18차 개편 이전에 만든 목표도 화면이 깨지지 않게 기본값을 쓴다.
    allow_member_invite: row.allow_member_invite ?? false,
    enable_chat: row.enable_chat ?? true,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

async function goalRows(userId?: string, status?: string): Promise<GoalRow[]> {
  const id = userId ?? (await authUser()).id;
  let query = db.from('goals').select('*').eq('user_id', id);
  if (status) query = query.eq('status', status);
  const { data, error } = await query.order('created_at', { ascending: false });
  if (error) fail(error, '목표를 불러오지 못했습니다.');
  return (data ?? []) as GoalRow[];
}

// ── 팔로우 · 사용자 카드 ──────────────────────────────────────────────────

type FollowRow = { follower_id: string; followed_id: string };

async function allFollows(): Promise<FollowRow[]> {
  const { data, error } = await db.from('follows').select('follower_id, followed_id');
  if (error) fail(error, '팔로우 정보를 불러오지 못했습니다.');
  return (data ?? []) as FollowRow[];
}

type CountRow = { user_id: string; completed: number };

async function progressCounts(ids: string[]): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (ids.length === 0) return map;
  const { data, error } = await db.from('progress_counts').select('user_id, completed').in('user_id', ids);
  if (error) fail(error, '진행률을 불러오지 못했습니다.');
  for (const row of (data ?? []) as CountRow[]) map.set(row.user_id, Number(row.completed));
  return map;
}

function cardOf(
  row: ProfileRow,
  meId: string,
  follows: FollowRow[],
  counts?: Map<string, number>,
): UserCard & { progress?: ProgressBucket | null } {
  const card: UserCard & { progress?: ProgressBucket | null } = {
    ...publicUser(row),
    checklist_visibility: row.checklist_visibility,
    hide_follow_counts: Boolean(row.hide_follow_counts),
    is_following: follows.some((f) => f.follower_id === meId && f.followed_id === row.user_id),
    is_followed_by: follows.some((f) => f.follower_id === row.user_id && f.followed_id === meId),
  };
  if (counts) {
    // 읽기표는 별무리학교 계정이면 모두 공개된다(비공개 설정 없음).
    card.progress = row.is_active ? bucket(counts.get(row.user_id) ?? 0, TOTAL_CHAPTERS) : null;
  }
  return card;
}

// ── 본문 ──────────────────────────────────────────────────────────────────

const contentCache = new Map<string, { chapters: { verse: number; text: string; label?: string }[][] }>();

/** 본문 파일 — 개역개정은 bible/NN.json, 새번역은 bible/saenew/NN.json, 영어(WEB)는 bible/web/NN.json 에 있다. */
async function loadBookContent(order: number, lang: BibleLang = 'ko') {
  const dir = lang === 'en' ? 'bible/web' : lang === 'saenew' ? 'bible/saenew' : 'bible';
  const key = `${dir}/${String(order).padStart(2, '0')}`;
  const cached = contentCache.get(key);
  if (cached) return cached;
  const url = `${import.meta.env.BASE_URL}${dir}/${String(order).padStart(2, '0')}.json`;
  const response = await fetch(url);
  if (!response.ok) throw new ApiError(502, 'content_unavailable', '본문을 불러오지 못했어요.');
  const data = (await response.json()) as { chapters: { verse: number; text: string; label?: string }[][] };
  contentCache.set(key, data);
  return data;
}

function bookOut(meta: BookMeta, done: Set<number>): Book {
  const chapters = [...done].sort((a, b) => a - b);
  return {
    id: meta.id,
    canonical_code: meta.canonical_code,
    name_ko: meta.name_ko,
    name_en: meta.name_en,
    testament: meta.testament,
    canonical_order: meta.canonical_order,
    chapter_count: meta.chapter_count,
    completed_count: chapters.length,
    completed_chapters: chapters,
  };
}

// ── 한줄감사 날짜 경계(한국 시간) ────────────────────────────────────────

function kstDay(date?: string): string {
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
  const now = new Date();
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(now);
}

function dayBounds(date?: string): { start: string; end: string; day: string } {
  const day = kstDay(date);
  const start = new Date(`${day}T00:00:00+09:00`);
  const end = new Date(start.getTime() + 86_400_000);
  return { start: start.toISOString(), end: end.toISOString(), day };
}

// ── api ──────────────────────────────────────────────────────────────────

export const api = {
  async getMe(): Promise<Me> {
    const profile = await ensureProfile();
    const [rows, goals] = await Promise.all([myCompletions(profile.user_id), goalRows(profile.user_id, 'active')]);
    const done = groupByBook(rows);
    return {
      user: userOut(profile),
      progress: buildProgress(rows),
      active_goal: goals[0] ? goalOut(goals[0], done) : null,
    };
  },

  async patchMe(body: {
    display_name?: string;
    /** 닉네임 — 비우면(null 또는 빈 문자열) 성명만 쓰게 된다. */
    nickname?: string | null;
    checklist_visibility?: 'school' | 'private';
    /** 프로필 사진 — null 이면 이름 첫 글자(이니셜)로 되돌린다. */
    avatar_url?: string | null;
    /** 다른 사람에게 팔로우·팔로잉 숫자를 감춘다. */
    hide_follow_counts?: boolean;
    /** 읽기표 위 카드에 66권 완독 현황(N / 66권 + 66권 칩)을 보일지. */
    show_completed_books?: boolean;
  }): Promise<User> {
    const user = await authUser();
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (body.display_name !== undefined) patch.display_name = body.display_name.trim().slice(0, 40);
    if (body.nickname !== undefined) {
      // 앞뒤 공백을 지우고 20자까지만 — 비어 있으면 null 로 저장해 성명 표시로 돌아간다.
      const nick = (body.nickname ?? '').trim().slice(0, 20);
      if (nick.length > 0) await checkSafety('profile', [{ field: 'nickname', text: nick }]);
      patch.nickname = nick.length > 0 ? nick : null;
    }
    if (body.checklist_visibility !== undefined) patch.checklist_visibility = body.checklist_visibility;
    if (body.hide_follow_counts !== undefined) patch.hide_follow_counts = body.hide_follow_counts;
    if (body.show_completed_books !== undefined) patch.show_completed_books = body.show_completed_books;
    if (body.avatar_url !== undefined) {
      const avatar = body.avatar_url;
      if (avatar !== null && (typeof avatar !== 'string' || avatar.length > 200_000)) {
        throw new ApiError(400, 'avatar_too_large', '사진이 너무 커요. 다른 사진으로 시도해 주세요.');
      }
      patch.avatar_url = avatar;
    }
    const { data, error } = await db.from('profiles').update(patch).eq('user_id', user.id).select('*').single();
    if (error) fail(error, '내 정보를 저장하지 못했습니다.');
    profileCache.set(user.id, data as ProfileRow);
    return userOut(data as ProfileRow);
  },

  /** 로그인한 구글 계정의 프로필 사진 주소 — 있으면 '기본 사진으로' 되돌릴 수 있다. */
  async myGoogleAvatar(): Promise<string | null> {
    const user = await authUser();
    const meta = user.user_metadata ?? {};
    const url = typeof meta.avatar_url === 'string' ? meta.avatar_url : typeof meta.picture === 'string' ? meta.picture : null;
    return url && url.startsWith('https://') ? url : null;
  },

  async logout(): Promise<{ ok: boolean }> {
    await db.auth.signOut({ scope: 'local' });
    return { ok: true };
  },

  async getBooks(): Promise<BookList> {
    const rows = await myCompletions();
    const done = groupByBook(rows);
    const items = BOOKS.map((meta) => bookOut(meta, done.get(meta.id) ?? new Set()));
    return {
      total: BOOKS.length,
      chapters_total: TOTAL_CHAPTERS,
      old_books: BOOKS.filter((book) => book.testament === 'old').length,
      new_books: BOOKS.filter((book) => book.testament === 'new').length,
      items,
    };
  },

  async getChapters(bookId: string): Promise<ChapterList> {
    const meta = BOOKS.find((book) => book.id === bookId);
    if (!meta) throw new ApiError(404, 'book_not_found', '해당 성경을 찾을 수 없습니다.');
    const rows = await myCompletions();
    const done = groupByBook(rows).get(meta.id) ?? new Set<number>();
    return {
      book: bookOut(meta, done),
      translation: TRANSLATION,
      items: Array.from({ length: meta.chapter_count }, (_, index) => ({
        chapter_number: index + 1,
        completed: done.has(index + 1),
        content_status: 'available' as const,
      })),
    };
  },

  /** 묵상 글에 곁들일 본문 — 고른 절 범위만 골라 돌려준다(합절은 겹치면 함께 넣는다). */
  async getPassage(
    bookId: string,
    chapterNumber: number,
    verseStart: number,
    verseEnd: number,
  ): Promise<Passage> {
    const meta = BOOKS.find((book) => book.id === bookId);
    if (!meta) throw new ApiError(404, 'book_not_found', '해당 성경을 찾을 수 없습니다.');
    if (chapterNumber < 1 || chapterNumber > meta.chapter_count) {
      throw new ApiError(404, 'chapter_not_found', tpl`${meta.name_ko}은(는) ${meta.chapter_count}장까지 있습니다.`);
    }
    const start = Math.max(1, Math.round(verseStart));
    const end = Math.max(start, Math.round(verseEnd));
    const content = await loadBookContent(meta.canonical_order);
    const verses = content.chapters[chapterNumber - 1] ?? [];
    const picked: PassageVerse[] = verses
      .filter((row) => {
        const [from, to] = verseSpan(row);
        return to >= start && from <= end;
      })
      .map((row) => ({ verse: row.verse, text: row.text, label: row.label ?? null }));
    return {
      book_name: meta.name_ko,
      chapter_number: chapterNumber,
      verse_start: start,
      verse_end: end,
      verses: picked,
      copyright: TRANSLATION.copyright,
    };
  },

  async getChapter(bookId: string, chapterNumber: number, lang: BibleLang = 'ko'): Promise<ChapterContent> {
    const meta = BOOKS.find((book) => book.id === bookId);
    if (!meta) throw new ApiError(404, 'book_not_found', '해당 성경을 찾을 수 없습니다.');
    if (chapterNumber < 1 || chapterNumber > meta.chapter_count) {
      throw new ApiError(404, 'chapter_not_found', tpl`${meta.name_ko}은(는) ${meta.chapter_count}장까지 있습니다.`);
    }
    const rows = await myCompletions();
    const done = groupByBook(rows).get(meta.id) ?? new Set<number>();
    const book = bookOut(meta, done);
    const translation = lang === 'en' ? TRANSLATION_EN : lang === 'saenew' ? TRANSLATION_SAENEW : TRANSLATION;
    try {
      const content = await loadBookContent(meta.canonical_order, lang);
      const verses = content.chapters[chapterNumber - 1] ?? [];
      if (verses.length === 0) {
        return {
          book,
          chapter_number: chapterNumber,
          translation,
          status: 'unavailable',
          reason: 'empty_chapter',
          message: '이 장의 본문이 아직 준비되지 않았어요.',
          content: null,
        };
      }
      return {
        book,
        chapter_number: chapterNumber,
        translation,
        status: 'available',
        reason: null,
        message: null,
        content: { verses },
      };
    } catch {
      return {
        book,
        chapter_number: chapterNumber,
        translation,
        status: 'unavailable',
        reason: 'content_unavailable',
        message: '본문을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.',
        content: null,
      };
    }
  },

  async getProgress(): Promise<Progress> {
    return buildProgress(await myCompletions());
  },

  async getCompletions(): Promise<CompletionList> {
    const rows = await myCompletions();
    const items: Completion[] = rows
      .slice()
      .sort((a, b) => (a.completed_at < b.completed_at ? -1 : a.completed_at > b.completed_at ? 1 : 0))
      .map((row) => ({
        book_id: row.book_id,
        book_name: bookName(row.book_id),
        chapter_number: row.chapter_number,
        completed_at: row.completed_at,
      }));
    return { total: items.length, chapters_total: TOTAL_CHAPTERS, items };
  },

  async complete(bookId: string, chapterNumber: number): Promise<CompletionWrite> {
    const user = await authUser();
    const meta = BOOKS.find((book) => book.id === bookId);
    if (!meta || chapterNumber < 1 || chapterNumber > meta.chapter_count) {
      throw new ApiError(404, 'chapter_not_found', '해당 장을 찾을 수 없습니다.');
    }
    const now = new Date().toISOString();
    const { data, error } = await db
      .from('reading_completions')
      .upsert(
        { user_id: user.id, book_id: bookId, chapter_number: chapterNumber, completed_at: now },
        { onConflict: 'user_id,book_id,chapter_number', ignoreDuplicates: true },
      )
      .select('completed_at')
      .maybeSingle();
    if (error) fail(error, '저장하지 못했어요. 다시 시도해 주세요.');
    const rows = await myCompletions(user.id);
    return {
      created: Boolean(data),
      completion: {
        book_id: bookId,
        book_name: meta.name_ko,
        chapter_number: chapterNumber,
        completed_at: (data as { completed_at?: string } | null)?.completed_at ?? now,
      },
      progress: buildProgress(rows).total,
    };
  },

  async uncomplete(bookId: string, chapterNumber: number): Promise<CompletionDelete> {
    const user = await authUser();
    const { error } = await db
      .from('reading_completions')
      .delete()
      .eq('user_id', user.id)
      .eq('book_id', bookId)
      .eq('chapter_number', chapterNumber);
    if (error) fail(error, '완료를 취소하지 못했어요.');
    const rows = await myCompletions(user.id);
    return { deleted: true, progress: buildProgress(rows).total };
  },

  async completeBook(bookId: string): Promise<BookBulk> {
    const user = await authUser();
    const meta = BOOKS.find((book) => book.id === bookId);
    if (!meta) throw new ApiError(404, 'book_not_found', '해당 성경을 찾을 수 없습니다.');
    const rows = await myCompletions(user.id);
    const done = groupByBook(rows).get(bookId) ?? new Set<number>();
    const now = new Date().toISOString();
    const missing = Array.from({ length: meta.chapter_count }, (_, index) => index + 1).filter((n) => !done.has(n));
    if (missing.length > 0) {
      const { error } = await db.from('reading_completions').upsert(
        missing.map((chapter) => ({
          user_id: user.id,
          book_id: bookId,
          chapter_number: chapter,
          completed_at: now,
        })),
        { onConflict: 'user_id,book_id,chapter_number', ignoreDuplicates: true },
      );
      if (error) fail(error, '저장하지 못했어요. 다시 시도해 주세요.');
    }
    const fresh = await myCompletions(user.id);
    const chapters = [...(groupByBook(fresh).get(bookId) ?? new Set<number>())].sort((a, b) => a - b);
    return {
      book_id: bookId,
      book_name: meta.name_ko,
      read: true,
      changed: missing.length,
      completed_chapters: chapters,
      progress: buildProgress(fresh).total,
    };
  },

  async uncompleteBook(bookId: string): Promise<BookBulk> {
    const user = await authUser();
    const meta = BOOKS.find((book) => book.id === bookId);
    if (!meta) throw new ApiError(404, 'book_not_found', '해당 성경을 찾을 수 없습니다.');
    const { error } = await db.from('reading_completions').delete().eq('user_id', user.id).eq('book_id', bookId);
    if (error) fail(error, '읽음 표시를 지우지 못했어요.');
    const fresh = await myCompletions(user.id);
    return {
      book_id: bookId,
      book_name: meta.name_ko,
      read: false,
      changed: 0,
      completed_chapters: [],
      progress: buildProgress(fresh).total,
    };
  },

  async getGoals(): Promise<GoalList> {
    const user = await authUser();
    const [rows, completions] = await Promise.all([goalRows(user.id), myCompletions(user.id)]);
    const done = groupByBook(completions);
    return { items: rows.map((row) => goalOut(row, done)) };
  },

  async createGoal(body: {
    title?: string;
    start_date: string;
    end_date: string;
    scope?: GoalScopeInput;
    allow_member_invite?: boolean;
    enable_chat?: boolean;
  }): Promise<Goal> {
    const user = await authUser();
    const { preset, spec } = normalizeScopeInput(BOOKS, body.scope);
    if (body.end_date < body.start_date) {
      throw new ApiError(400, 'invalid_goal_dates', '종료일은 시작일보다 빠를 수 없어요.');
    }
    const title = (body.title ?? '').trim() || DEFAULT_GOAL_TITLE;
    await checkSafety('goal', [{ field: 'title', text: title }]);
    // INSERT … RETURNING 은 새 행에 목표 SELECT 정책(bible.is_goal_member)을 다시 적용하는데,
    // 같은 문장 안에서는 방금 넣은 행이 보이지 않아 'row-level security policy for table goals'(42501)로
    // 거절된다. 그래서 표 주인 권한으로 도는 DB 함수가 넣고 그 행을 그대로 돌려준다.
    const { data, error } = await db.rpc('create_goal', {
      p_title: title,
      p_start_date: body.start_date,
      p_end_date: body.end_date,
      p_scope_preset: preset,
      p_scope_spec: spec,
      p_allow_member_invite: body.allow_member_invite ?? false,
      p_enable_chat: body.enable_chat ?? true,
    });
    if (error) fail(error, '목표를 저장하지 못했어요.');
    const row = Array.isArray(data) ? (data as GoalRow[])[0] : (data as GoalRow | null);
    if (!row) throw new ApiError(400, 'goal_not_created', '목표를 저장하지 못했어요.');
    return goalOut(row, groupByBook(await myCompletions(user.id)));
  },

  async updateGoal(
    goalId: string,
    body: {
      title?: string;
      start_date?: string;
      end_date?: string;
      status?: string;
      scope?: GoalScopeInput;
      allow_member_invite?: boolean;
      enable_chat?: boolean;
    },
  ): Promise<Goal> {
    const user = await authUser();
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (body.title !== undefined) {
      const title = body.title.trim() || DEFAULT_GOAL_TITLE;
      await checkSafety('goal', [{ field: 'title', text: title }]);
      patch.title = title;
    }
    if (body.start_date !== undefined) patch.start_date = body.start_date;
    if (body.end_date !== undefined) patch.end_date = body.end_date;
    if (body.status !== undefined) patch.status = body.status;
    if (body.allow_member_invite !== undefined) patch.allow_member_invite = body.allow_member_invite;
    if (body.enable_chat !== undefined) patch.enable_chat = body.enable_chat;
    if (body.scope !== undefined) {
      const { preset, spec } = normalizeScopeInput(BOOKS, body.scope);
      patch.scope_preset = preset;
      patch.scope_spec = spec;
    }
    if (body.start_date && body.end_date && body.end_date < body.start_date) {
      throw new ApiError(400, 'invalid_goal_dates', '종료일은 시작일보다 빠를 수 없어요.');
    }
    const { data, error } = await db.from('goals').update(patch).eq('id', goalId).select('*').single();
    if (error) fail(error, '목표를 저장하지 못했어요.');
    return goalOut(data as GoalRow, groupByBook(await myCompletions(user.id)));
  },

  async deleteGoal(goalId: string): Promise<{ ok: boolean }> {
    const { error } = await db.from('goals').delete().eq('id', goalId);
    if (error) fail(error, '목표를 삭제하지 못했어요.');
    return { ok: true };
  },

  async listMembers(query?: string): Promise<UserList> {
    const user = await authUser();
    // 전체 회원 목록에는 나도 함께 보여 준다(내 줄은 화면에서 '(나)' 로 표시).
    // 글쓰기 제한(is_muted)은 관리자 화면에만 필요한 값이라 여기서 내려보내지 않는다(admin_flags 가 따로 준다).
    let request = db
      .from('profiles')
      .select(
        'user_id, email, display_name, nickname, avatar_url, role, checklist_visibility, hide_follow_counts, is_active, created_at, last_login_at, cohort',
      )
      .eq('is_active', true);
    const needle = (query ?? '').trim();
    if (needle) request = request.ilike('display_name', `%${needle}%`);
    const { data, error } = await request.order('display_name', { ascending: true }).limit(300);
    if (error) fail(error, '친구 목록을 불러오지 못했습니다.');
    const rows = (data ?? []) as ProfileRow[];
    const [follows, counts] = await Promise.all([
      allFollows(),
      progressCounts(rows.map((row) => row.user_id)),
    ]);
    // 기수·교사 구분 — 공개 저장소에 원문을 두지 않으려고 이메일 해시 표로 판단한다.
    const cohorts = await cohortsOf(rows);
    const items = rows.map(
      (row, index) => ({ ...cardOf(row, user.id, follows, counts), cohort: cohorts[index] }) as UserSearchItem,
    );
    return { total: items.length, items };
  },

  async searchUsers(query: string): Promise<UserSearch> {
    const needle = query.trim();
    if (!needle) return { query: needle, items: [] };
    const user = await authUser();
    const { data, error } = await db
      .from('profiles')
      .select('*')
      .eq('is_active', true)
      .neq('user_id', user.id)
      .ilike('display_name', `%${needle}%`)
      .order('display_name', { ascending: true })
      .limit(20);
    if (error) fail(error, '사용자를 찾지 못했습니다.');
    const rows = (data ?? []) as ProfileRow[];
    const [follows, counts] = await Promise.all([allFollows(), progressCounts(rows.map((row) => row.user_id))]);
    const cohorts = await cohortsOf(rows);
    return {
      query: needle,
      items: rows.map(
        (row, index) =>
          ({ ...cardOf(row, user.id, follows, counts), cohort: cohorts[index] }) as UserSearchItem,
      ),
    };
  },

  async getUserProfile(userId: string): Promise<PublicProfile> {
    const user = await authUser();
    const map = await profilesByIds([userId]);
    const row = map.get(userId);
    if (!row || !row.is_active) throw new ApiError(404, 'user_not_found', '사용자를 찾을 수 없습니다.');
    const follows = await allFollows();
    // 읽기표는 학교 구성원이면 항상 볼 수 있다.
    const canView = true;
    let progress: Progress | null = null;
    if (canView) progress = buildProgress(await myCompletions(userId));
    // 팔로우 수 감추기를 켜 둔 사람은 다른 사람에게 숫자 대신 '비공개'로만 보인다.
    const countsHidden = Boolean(row.hide_follow_counts) && row.user_id !== user.id;
    return {
      user: cardOf(row, user.id, follows),
      follower_count: countsHidden ? null : follows.filter((f) => f.followed_id === userId).length,
      following_count: countsHidden ? null : follows.filter((f) => f.follower_id === userId).length,
      follow_counts_hidden: countsHidden,
      progress,
      can_view_checklist: canView,
    };
  },

  async getUserChecklist(userId: string): Promise<PublicChecklist> {
    await authUser();
    const map = await profilesByIds([userId]);
    const row = map.get(userId);
    if (!row || !row.is_active) throw new ApiError(404, 'user_not_found', '사용자를 찾을 수 없습니다.');
    const rows = await myCompletions(userId);
    const done = groupByBook(rows);
    return {
      user: publicUser(row),
      progress: buildProgress(rows),
      items: BOOKS.map((meta) => bookOut(meta, done.get(meta.id) ?? new Set())),
    };
  },

  async getFollows(): Promise<FollowList> {
    const user = await authUser();
    const follows = await allFollows();
    const followingIds = follows.filter((f) => f.follower_id === user.id).map((f) => f.followed_id);
    const followerIds = follows.filter((f) => f.followed_id === user.id).map((f) => f.follower_id);
    const map = await profilesByIds([...followingIds, ...followerIds]);
    const cards = (ids: string[]) =>
      ids
        .map((id) => map.get(id))
        .filter((row): row is ProfileRow => Boolean(row) && row!.is_active)
        .sort((a, b) => a.display_name.localeCompare(b.display_name, 'ko'))
        .map((row) => cardOf(row, user.id, follows));
    return { following: cards(followingIds), followers: cards(followerIds) };
  },

  async follow(userId: string): Promise<FollowState> {
    const user = await authUser();
    if (userId === user.id) throw new ApiError(400, 'cannot_follow_self', '자기 자신은 팔로우할 수 없습니다.');
    const { error } = await db
      .from('follows')
      .upsert({ follower_id: user.id, followed_id: userId }, { onConflict: 'follower_id,followed_id', ignoreDuplicates: true });
    if (error) fail(error, '팔로우하지 못했습니다.');
    const follows = await allFollows();
    return {
      user_id: userId,
      following: true,
      follower_count: follows.filter((f) => f.followed_id === userId).length,
    };
  },

  async unfollow(userId: string): Promise<FollowState> {
    const user = await authUser();
    const { error } = await db.from('follows').delete().eq('follower_id', user.id).eq('followed_id', userId);
    if (error) fail(error, '팔로우를 취소하지 못했습니다.');
    const follows = await allFollows();
    return {
      user_id: userId,
      following: false,
      follower_count: follows.filter((f) => f.followed_id === userId).length,
    };
  },

  async getConversations(): Promise<ConversationList> {
    const user = await authUser();
    const { data, error } = await db
      .from('conversation_members')
      .select('conversation_id, last_read_at, joined_at')
      .eq('user_id', user.id);
    if (error) fail(error, '대화 목록을 불러오지 못했습니다.');
    const mine = (data ?? []) as { conversation_id: string; last_read_at: string | null; joined_at: string }[];
    if (mine.length === 0) return { items: [], unread_total: 0 };
    const ids = mine.map((row) => row.conversation_id);

    const [members, messages] = await Promise.all([
      db.from('conversation_members').select('conversation_id, user_id').in('conversation_id', ids),
      db
        .from('messages')
        .select('id, conversation_id, sender_id, body, created_on:created_at, deleted_at')
        .in('conversation_id', ids)
        .order('created_at', { ascending: true }),
    ]);
    if (members.error) fail(members.error, '대화 목록을 불러오지 못했습니다.');
    if (messages.error) fail(messages.error, '대화 목록을 불러오지 못했습니다.');

    const memberRows = (members.data ?? []) as { conversation_id: string; user_id: string }[];
    const partnerOf = new Map<string, string>();
    for (const row of memberRows) {
      if (row.user_id !== user.id) partnerOf.set(row.conversation_id, row.user_id);
    }
    const map = await profilesByIds([...partnerOf.values()]);

    const items: Conversation[] = [];
    let unreadTotal = 0;
    for (const member of mine) {
      const partnerId = partnerOf.get(member.conversation_id);
      const partnerRow = partnerId ? map.get(partnerId) : undefined;
      if (!partnerRow) continue;
      const rows = (messages.data ?? []).filter(
        (row) =>
          row.conversation_id === member.conversation_id &&
          !(row as { deleted_at?: string | null }).deleted_at,
      ) as { id: string; conversation_id: string; sender_id: string; body: string; created_on: string }[];
      const last = rows[rows.length - 1] ?? null;
      const unread = rows.filter(
        (row) =>
          row.sender_id !== user.id &&
          (!member.last_read_at || row.created_on > member.last_read_at),
      ).length;
      unreadTotal += unread;
      items.push({
        id: member.conversation_id,
        partner: publicUser(partnerRow),
        last_message: last
          ? {
              id: last.id,
              sender_id: last.sender_id,
              mine: last.sender_id === user.id,
              body: last.body,
              created_at: last.created_on,
            }
          : null,
        unread_count: unread,
        created_at: member.joined_at,
        updated_at: last?.created_on ?? member.joined_at,
      });
    }
    items.sort((a, b) => {
      const aTime = a.last_message?.created_at ?? a.created_at;
      const bTime = b.last_message?.created_at ?? b.created_at;
      return aTime < bTime ? 1 : aTime > bTime ? -1 : 0;
    });
    return { items, unread_total: unreadTotal };
  },

  async createConversation(userId: string): Promise<Conversation> {
    const user = await authUser();
    if (userId === user.id) throw new ApiError(400, 'cannot_message_self', '자기 자신과는 대화를 시작할 수 없습니다.');

    // 대화 행 + 두 사람의 멤버 행을 DB 함수(security definer)가 한 번에 만든다.
    // 앱에서 conversations 에 먼저 insert 하면 아직 멤버가 아니라 RLS(42501)에 막힌다.
    const { data, error } = await db.rpc('create_direct_conversation', { partner_id: userId });
    if (error) fail(error, '대화를 시작하지 못했습니다.');
    const conversationId = String(data ?? '');
    if (!conversationId) fail(null, '대화를 시작하지 못했습니다.');

    // 방금 만든(또는 있던) 대화를 목록에서 찾아 화면이 쓰는 모양으로 돌려준다.
    const existing = (await api.getConversations()).items.find((item) => item.id === conversationId);
    if (existing) return existing;

    const map = await profilesByIds([userId]);
    const partnerRow = map.get(userId);
    const now = new Date().toISOString();
    return {
      id: conversationId,
      partner: partnerRow ? publicUser(partnerRow) : { id: userId, display_name: '친구', nickname: null, avatar_url: null, role: 'student' },
      last_message: null,
      unread_count: 0,
      created_at: now,
      updated_at: now,
    };
  },

  async getMessages(conversationId: string): Promise<MessageList> {
    const user = await authUser();
    const { data, error } = await db
      .from('messages')
      .select('id, conversation_id, sender_id, body, created_on:created_at, deleted_at')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: true });
    if (error) fail(error, '메시지를 불러오지 못했습니다.');
    type RawMessage = {
      id: string;
      conversation_id: string;
      sender_id: string;
      body: string;
      created_on: string;
      deleted_at: string | null;
    };
    const partnerId = await (async () => {
      const { data: members } = await db
        .from('conversation_members')
        .select('user_id')
        .eq('conversation_id', conversationId)
        .neq('user_id', user.id);
      return ((members ?? []) as { user_id: string }[])[0]?.user_id ?? null;
    })();
    const map = partnerId ? await profilesByIds([partnerId]) : new Map<string, ProfileRow>();
    const partnerRow = partnerId ? map.get(partnerId) : undefined;
    const items: Message[] = ((data ?? []) as RawMessage[])
      .filter((row) => !row.deleted_at)
      .map((row) => ({
        id: row.id,
        conversation_id: row.conversation_id,
        sender_id: row.sender_id,
        mine: row.sender_id === user.id,
        body: row.body,
        created_at: row.created_on,
      }));
    return {
      conversation_id: conversationId,
      partner: partnerRow
        ? publicUser(partnerRow)
        : { id: partnerId ?? '', display_name: '친구', nickname: null, avatar_url: null, role: 'student' },
      items,
      has_more: false,
    };
  },

  async sendMessage(conversationId: string, body: string): Promise<Message> {
    const user = await authUser();
    const text = body.trim();
    if (!text) throw new ApiError(400, 'empty_message', '메시지 내용을 입력해 주세요.');
    if (text.length > MAX_MESSAGE) throw new ApiError(400, 'message_too_long', tpl`메시지는 ${MAX_MESSAGE}자까지 보낼 수 있습니다.`);
    await checkSafety('message', [{ field: 'body', text }]);
    const now = new Date().toISOString();
    const { data, error } = await db
      .from('messages')
      .insert({ conversation_id: conversationId, sender_id: user.id, body: text, created_at: now })
      .select('*')
      .single();
    if (error) fail(error, '메시지를 보내지 못했습니다.');
    await db.from('conversations').update({ updated_at: now }).eq('id', conversationId);
    await db
      .from('conversation_members')
      .update({ last_read_at: now })
      .eq('conversation_id', conversationId)
      .eq('user_id', user.id);
    return {
      id: (data as { id: string }).id,
      conversation_id: conversationId,
      sender_id: user.id,
      mine: true,
      body: text,
      created_at: now,
    };
  },

  async markConversationRead(conversationId: string): Promise<{ conversation_id: string; unread_count: number; read_at: string }> {
    const user = await authUser();
    const now = new Date().toISOString();
    const { error } = await db
      .from('conversation_members')
      .update({ last_read_at: now })
      .eq('conversation_id', conversationId)
      .eq('user_id', user.id);
    if (error) fail(error, '읽음 표시를 저장하지 못했습니다.');
    return { conversation_id: conversationId, unread_count: 0, read_at: now };
  },

  async getGoalInvitations(status?: string): Promise<InvitationList> {
    await authUser();
    // 목표 표(goals)는 '내 목표 + 수락한 목표'만 읽히므로, 받은 제안은 DB 함수로 받는다.
    // 함수가 제안 + 목표 제목·범위·기간을 함께 내려 주어, 아직 수락 전이어도 카드가 채워진다.
    const { data, error } = await db.rpc('goal_invitations_for_me', status ? { p_status: status } : {});
    if (error) fail(error, '목표읽기 제안을 불러오지 못했습니다.');
    const rows = (data ?? []) as InvitedGoalRow[];
    return { items: await invitationsOut(rows, invitationGoalSummaries(rows)) };
  },

  async inviteToGoal(goalId: string, inviteeIds: string[], message?: string): Promise<InvitationList> {
    const user = await authUser();
    const follows = await allFollows();
    const rounds = await profilesByIds(inviteeIds);
    for (const inviteeId of [...new Set(inviteeIds)]) {
      if (inviteeId === user.id) throw new ApiError(400, 'cannot_invite_self', '자기 자신은 초대할 수 없습니다.');
      // 내가 팔로우한 사람과 나를 팔로우한 사람 모두 초대할 수 있다.
      const connected = follows.some(
        (f) =>
          (f.follower_id === inviteeId && f.followed_id === user.id) ||
          (f.follower_id === user.id && f.followed_id === inviteeId),
      );
      if (!connected) {
        const name = rounds.get(inviteeId)?.display_name ?? '이 사람';
        throw new ApiError(400, 'invitee_not_follower', tpl`${name}님과는 아직 팔로우로 이어져 있지 않아 초대할 수 없습니다.`);
      }
    }
    const note = (message ?? '').trim().slice(0, 200);
    if (note) await checkSafety('goal_invitation', [{ field: 'message', text: note }]);
    const { error } = await db.from('goal_invitations').upsert(
      [...new Set(inviteeIds)].map((inviteeId) => ({
        goal_id: goalId,
        inviter_id: user.id,
        invitee_id: inviteeId,
        message: note || null,
        status: 'pending',
      })),
      { onConflict: 'goal_id,invitee_id', ignoreDuplicates: true },
    );
    if (error) fail(error, '제안을 보내지 못했습니다.');
    const { data } = await db.from('goal_invitations').select('*').eq('goal_id', goalId).eq('inviter_id', user.id);
    return { items: await invitationsOut((data ?? []) as InvitationRow[]) };
  },

  async respondInvitation(invitationId: string, action: 'accept' | 'decline'): Promise<InvitationList> {
    const user = await authUser();
    const { error } = await db
      .from('goal_invitations')
      .update({ status: action === 'accept' ? 'accepted' : 'declined', responded_at: new Date().toISOString() })
      .eq('id', invitationId)
      .eq('invitee_id', user.id);
    if (error) fail(error, '응답하지 못했습니다.');
    return api.getGoalInvitations();
  },

  /** 내가 보낸(아직 응답 없는) 목표읽기 제안을 거둔다 — 초대한 사람만 취소할 수 있다. */
  async cancelGoalInvitation(goalId: string, inviteeId: string): Promise<void> {
    const user = await authUser();
    const { error } = await db
      .from('goal_invitations')
      .delete()
      .eq('goal_id', goalId)
      .eq('invitee_id', inviteeId)
      .eq('inviter_id', user.id)
      .eq('status', 'pending');
    if (error) fail(error, '제안을 취소하지 못했습니다.');
  },

  async getGoalParticipants(goalId: string): Promise<GoalParticipants> {
    const user = await authUser();
    const { data: goalRow, error } = await db.from('goals').select('*').eq('id', goalId).maybeSingle();
    if (error) fail(error, '목표를 불러오지 못했습니다.');
    if (!goalRow) throw new ApiError(404, 'goal_not_found', '목표를 찾을 수 없습니다.');
    const row = goalRow as GoalRow;

    const { data: invites } = await db
      .from('goal_invitations')
      .select('invitee_id, inviter_id, status')
      .eq('goal_id', goalId);
    const inviteRows = (invites ?? []) as { invitee_id: string; inviter_id: string; status: string }[];

    const participantIds = [row.user_id, ...inviteRows.map((item) => item.invitee_id)];
    const map = await profilesByIds(participantIds);
    const scope = resolveScope(BOOKS, row.scope_preset, row.scope_spec);

    const completionRows = await (async () => {
      const { data, error: compError } = await db
        .from('reading_completions')
        .select('user_id, book_id, chapter_number, completed_at')
        .in('user_id', participantIds);
      if (compError) return [] as CompletionRow[];
      return (data ?? []) as CompletionRow[];
    })();

    const byUser = new Map<string, CompletionRow[]>();
    for (const item of completionRows) {
      if (!byUser.has(item.user_id!)) byUser.set(item.user_id!, []);
      byUser.get(item.user_id!)!.push(item);
    }

    // 만든 사람은 participants 가 아니라 owner·goal 로 따로 보낸다(화면이 +1 해서 '함께 N명'을 센다).
    const ownerRow = map.get(row.user_id);
    const participants = inviteRows
      .filter((item) => item.invitee_id !== row.user_id)
      .map((item) => {
        const profile = map.get(item.invitee_id);
        return {
          user: profile
            ? publicUser(profile)
            : { id: item.invitee_id, display_name: '친구', nickname: null, avatar_url: null, role: 'student' },
          status: item.status as 'pending' | 'accepted' | 'declined' | 'cancelled',
          inviter_id: item.inviter_id,
          ...metricsFor(scope, byUser.get(item.invitee_id) ?? []),
        };
      });

    return {
      goal: goalOut(row, groupByBook(await myCompletions(user.id))),
      owner: ownerRow ? publicUser(ownerRow) : { id: row.user_id, display_name: '나', nickname: null, avatar_url: null, role: 'student' },
      // 만든 사람(리더) 본인의 달성률 — goal 은 '보는 사람' 기준이라 팀 평균에는 쓸 수 없다.
      owner_progress: metricsFor(scope, byUser.get(row.user_id) ?? []),
      participants,
    };
  },

  async getJoinedGoals(): Promise<JoinedGoalList> {
    const user = await authUser();
    const { data, error } = await db
      .from('goal_invitations')
      .select('goal_id, status')
      .eq('invitee_id', user.id)
      .eq('status', 'accepted');
    if (error) fail(error, '함께 읽는 목표를 불러오지 못했습니다.');
    const goalIds = ((data ?? []) as { goal_id: string }[]).map((row) => row.goal_id);
    if (goalIds.length === 0) return { items: [] };
    const { data: goals, error: goalError } = await db.from('goals').select('*').in('id', goalIds);
    if (goalError) fail(goalError, '함께 읽는 목표를 불러오지 못했습니다.');
    const rows = (goals ?? []) as GoalRow[];
    const map = await profilesByIds(rows.map((row) => row.user_id));
    const completions = await myCompletions(user.id);
    const done = groupByBook(completions);
    return {
      items: rows.map((row) => {
        const scope = resolveScope(BOOKS, row.scope_preset, row.scope_spec);
        const { completed, total } = scopeMetrics(scope, done);
        const ownerRow = map.get(row.user_id);
        return {
          goal: {
            id: row.id,
            title: row.title,
            start_date: row.start_date,
            end_date: row.end_date,
            status: row.status,
            scope_label: scope.label,
            chapters_total: total,
            allow_member_invite: row.allow_member_invite ?? false,
            enable_chat: row.enable_chat ?? true,
          },
          owner: ownerRow ? publicUser(ownerRow) : { id: row.user_id, display_name: '친구', nickname: null, avatar_url: null, role: 'student' },
          completed_chapters: completed,
          chapters_total: total,
          percent: total ? Math.round((completed / total) * 1000) / 10 : 0,
          scope_label: scope.label,
        };
      }),
    };
  },

  async getGoalChat(goalId: string): Promise<GoalChat> {
    const user = await authUser();
    const { data, error } = await db
      .from('goal_messages')
      .select('id, goal_id, sender_id, body, created_at, deleted_at')
      .eq('goal_id', goalId)
      .order('created_at', { ascending: true });
    if (error) fail(error, '목표 대화를 불러오지 못했습니다.');
    const rows = ((data ?? []) as { id: string; goal_id: string; sender_id: string; body: string; created_at: string; deleted_at: string | null }[]).filter(
      (row) => !row.deleted_at,
    );

    const { data: goalRow } = await db.from('goals').select('user_id').eq('id', goalId).maybeSingle();
    const { data: invites } = await db
      .from('goal_invitations')
      .select('invitee_id, status')
      .eq('goal_id', goalId)
      .eq('status', 'accepted');
    const memberIds = [
      (goalRow as { user_id?: string } | null)?.user_id,
      ...((invites ?? []) as { invitee_id: string }[]).map((row) => row.invitee_id),
    ].filter((id): id is string => Boolean(id));
    const map = await profilesByIds(memberIds);

    return {
      goal_id: goalId,
      items: rows.map((row) => ({
        id: row.id,
        goal_id: row.goal_id,
        sender_id: row.sender_id,
        sender_name: map.get(row.sender_id)?.display_name ?? '친구',
        mine: row.sender_id === user.id,
        body: row.body,
        created_at: row.created_at,
      })),
      members: memberIds.map((id) => {
        const row = map.get(id);
        return row ? publicUser(row) : { id, display_name: '친구', nickname: null, avatar_url: null, role: 'student' };
      }),
      server_time: new Date().toISOString(),
    };
  },

  async sendGoalMessage(goalId: string, body: string): Promise<GoalMessage> {
    const user = await authUser();
    const text = body.trim();
    if (!text) throw new ApiError(400, 'empty_message', '메시지 내용을 입력해 주세요.');
    if (text.length > MAX_MESSAGE) throw new ApiError(400, 'message_too_long', tpl`메시지는 ${MAX_MESSAGE}자까지 보낼 수 있습니다.`);
    await checkSafety('goal_message', [{ field: 'body', text }]);
    const { data, error } = await db
      .from('goal_messages')
      .insert({ goal_id: goalId, sender_id: user.id, body: text })
      .select('*')
      .single();
    if (error) fail(error, '메시지를 보내지 못했어요.');
    const map = await profilesByIds([user.id]);
    return {
      id: (data as { id: string }).id,
      goal_id: goalId,
      sender_id: user.id,
      sender_name: map.get(user.id)?.display_name ?? '나',
      mine: true,
      body: text,
      created_at: (data as { created_at: string }).created_at,
    };
  },

  // ── 한줄감사 ────────────────────────────────────────────────────────────

  async getMyGratitude(date?: string): Promise<GratitudeDay> {
    const user = await authUser();
    return gratitudeDay(user.id, date);
  },

  async writeGratitude(body: string): Promise<GratitudeDay> {
    const user = await authUser();
    const text = body.trim();
    if (!text) throw new ApiError(400, 'empty_gratitude', '한줄감사를 입력해 주세요.');
    if (text.length > MAX_GRATITUDE) {
      throw new ApiError(400, 'gratitude_too_long', tpl`한줄감사는 ${MAX_GRATITUDE}자까지 쓸 수 있어요.`);
    }
    await checkSafety('gratitude', [{ field: 'body', text }]);
    const { data: inserted, error } = await db
      .from('gratitude_entries')
      .insert({ user_id: user.id, body: text })
      .select('id')
      .single();
    if (error) fail(error, '한줄감사를 저장하지 못했어요.');
    scanPostSafety('gratitude', (inserted as { id: string }).id);
    return gratitudeDay(user.id);
  },

  async updateGratitude(entryId: string, body: string): Promise<GratitudeDay> {
    const user = await authUser();
    const text = body.trim();
    if (!text) throw new ApiError(400, 'empty_gratitude', '한줄감사를 입력해 주세요.');
    if (text.length > MAX_GRATITUDE) {
      throw new ApiError(400, 'gratitude_too_long', tpl`한줄감사는 ${MAX_GRATITUDE}자까지 쓸 수 있어요.`);
    }
    await checkSafety('gratitude', [{ field: 'body', text }]);
    const { data: current, error: readError } = await db
      .from('gratitude_entries')
      .select('edit_count')
      .eq('id', entryId)
      .eq('user_id', user.id)
      .maybeSingle();
    if (readError) fail(readError, '한줄감사를 고치지 못했어요.');
    if (!current) throw new ApiError(404, 'gratitude_not_found', '감사 기록을 찾을 수 없습니다.');
    const { error } = await db
      .from('gratitude_entries')
      .update({
        body: text,
        edit_count: Number((current as { edit_count: number }).edit_count ?? 0) + 1,
        updated_at: new Date().toISOString(),
      })
      .eq('id', entryId)
      .eq('user_id', user.id);
    if (error) fail(error, '한줄감사를 고치지 못했어요.');
    scanPostSafety('gratitude', entryId);
    return gratitudeDay(user.id);
  },

  /** 감사 한 줄을 지운다 — 내 글은 누구나, 남의 글은 관리자만(RLS 가 함께 막는다). */
  async deleteGratitude(entryId: string): Promise<{ deleted: boolean; id: string }> {
    await authUser();
    const { error } = await db.from('gratitude_entries').delete().eq('id', entryId);
    if (error) fail(error, '한줄감사를 지우지 못했어요.');
    return { deleted: true, id: entryId };
  },

  async getGratitudeChallenge(date?: string): Promise<GratitudeChallenge> {
    return gratitudeChallenge(date);
  },

  async getUserGratitude(userId: string, date?: string): Promise<GratitudeDay> {
    return gratitudeDay(userId, date);
  },

  /** 내가 지난 날 남긴 한줄감사 — 본인 기록만 나온다(RLS 보호). */
  async getGratitudeHistory(): Promise<GratitudeHistoryDay[]> {
    return gratitudeHistory();
  },

  // ── 묵상나눔 ────────────────────────────────────────────────

  async listMeditations(): Promise<MeditationList> {
    // 작성자 정보를 가려 주는 DB 함수(bible.meditation_feed)로 읽는다 — 익명 글의 실제 작성자는 내려오지 않는다.
    const { data, error } = await db
      .rpc('meditation_feed')
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) fail(error, '묵상나눔을 불러오지 못했어요.');
    const items = await meditationOut((data ?? []) as MeditationRow[]);
    return { total: items.length, items };
  },

  async getMeditation(postId: string): Promise<MeditationPostDetail> {
    return meditationDetail(postId);
  },

  async writeMeditation(input: MeditationInput): Promise<MeditationPostDetail> {
    const user = await authUser();
    const clean = cleanMeditation(input);
    await checkSafety('meditation', [
      { field: 'title', text: clean.title },
      { field: 'body', text: clean.body },
    ]);
    const { data, error } = await db
      .from('meditation_posts')
      .insert({ user_id: user.id, ...clean })
      .select('id')
      .single();
    if (error) fail(error, '묵상을 올리지 못했어요.');
    const newId = (data as { id: string }).id;
    scanPostSafety('meditation', newId);
    return meditationDetail(newId);
  },

  async updateMeditation(postId: string, input: MeditationInput): Promise<MeditationPostDetail> {
    const clean = cleanMeditation(input);
    // 고칠 수 있는 글인지(내 글인지)는 보기에서 확인한다 — 원본 표에서는 작성자 id 를 읽을 수 없다.
    const { data: current, error: readError } = await db
      .rpc('meditation_feed')
      .select('edited_count, mine')
      .eq('id', postId)
      .maybeSingle();
    if (readError) fail(readError, '묵상을 고치지 못했어요.');
    if (!current || !(current as { mine: boolean }).mine) {
      throw new ApiError(404, 'meditation_not_found', '묵상 글을 찾을 수 없습니다.');
    }
    await checkSafety('meditation', [
      { field: 'title', text: clean.title },
      { field: 'body', text: clean.body },
    ]);
    // 고치기·지우기는 RLS(내 글만)가 막아 주므로 표에서는 id 로만 고른다.
    const { error } = await db
      .from('meditation_posts')
      .update({
        ...clean,
        edited_count: Number((current as { edited_count: number }).edited_count ?? 0) + 1,
        updated_at: new Date().toISOString(),
      })
      .eq('id', postId);
    if (error) fail(error, '묵상을 고치지 못했어요.');
    scanPostSafety('meditation', postId);
    return meditationDetail(postId);
  },

  async deleteMeditation(postId: string): Promise<{ deleted: boolean; id: string }> {
    await authUser();
    // 지우기는 RLS(내 글만)가 막아 준다.
    const { error } = await db.from('meditation_posts').delete().eq('id', postId);
    if (error) fail(error, '묵상을 지우지 못했어요.');
    return { deleted: true, id: postId };
  },

  /** 공감(하트) 누르기/취소. */
  async toggleMeditationLike(postId: string): Promise<{ liked: boolean; like_count: number }> {
    const user = await authUser();
    const { data: existing, error: readError } = await db
      .from('meditation_likes')
      .select('post_id')
      .eq('post_id', postId)
      .eq('user_id', user.id)
      .maybeSingle();
    if (readError) fail(readError, '공감을 남기지 못했어요.');
    if (existing) {
      const { error } = await db
        .from('meditation_likes')
        .delete()
        .eq('post_id', postId)
        .eq('user_id', user.id);
      if (error) fail(error, '공감을 남기지 못했어요.');
    } else {
      const { error } = await db
        .from('meditation_likes')
        .insert({ post_id: postId, user_id: user.id });
      if (error) fail(error, '공감을 남기지 못했어요.');
    }
    const { count, error } = await db
      .from('meditation_likes')
      .select('post_id', { count: 'exact', head: true })
      .eq('post_id', postId);
    if (error) fail(error, '공감을 남기지 못했어요.');
    return { liked: !existing, like_count: count ?? 0 };
  },

  async addMeditationComment(
    postId: string,
    body: string,
    isAnonymous = false,
  ): Promise<MeditationComment> {
    const user = await authUser();
    const text = body.trim();
    if (!text) throw new ApiError(400, 'empty_comment', '댓글 내용을 입력해 주세요.');
    if (text.length > MAX_MEDITATION_COMMENT) {
      throw new ApiError(400, 'comment_too_long', tpl`댓글은 ${MAX_MEDITATION_COMMENT}자까지 쓸 수 있어요.`);
    }
    await checkSafety('meditation_comment', [{ field: 'body', text }]);
    const { data, error } = await db
      .from('meditation_comments')
      .insert({ post_id: postId, user_id: user.id, body: text, is_anonymous: isAnonymous })
      .select('id')
      .single();
    if (error) fail(error, '댓글을 남기지 못했어요.');
    const newCommentId = (data as { id: string }).id;
    scanPostSafety('meditation_comment', newCommentId);
    // 작성자를 가려서 돌려주는 창구(meditation_comment_feed)로 새 댓글을 다시 읽는다.
    const { data: row, error: readError } = await db
      .rpc('meditation_comment_feed', { p_post: postId })
      .select('*')
      .eq('id', newCommentId)
      .maybeSingle();
    if (readError) fail(readError, '댓글을 불러오지 못했어요.');
    if (!row) throw new ApiError(404, 'comment_not_found', '댓글을 찾을 수 없어요.');
    return meditationCommentOut(row as MeditationCommentRow);
  },

  async deleteMeditationComment(commentId: string): Promise<{ deleted: boolean; id: string }> {
    await authUser();
    // 지우기는 RLS 가 막아 준다(내 댓글 또는 관리자).
    const { error } = await db.from('meditation_comments').delete().eq('id', commentId);
    if (error) fail(error, '댓글을 지우지 못했어요.');
    return { deleted: true, id: commentId };
  },

  // ── 기도 나눔 ────────────────────────────────────────────────

  async listPrayers(): Promise<PrayerList> {
    // 작성자 정보를 가려 주는 DB 함수(bible.prayer_feed)로 읽는다 — 익명 글의 실제 작성자는 내려오지 않는다.
    const { data, error } = await db
      .rpc('prayer_feed')
      .order('created_at', { ascending: false })
      .limit(300);
    if (error) fail(error, '기도 나눔을 불러오지 못했어요.');
    const items = ((data ?? []) as PrayerRow[]).map(prayerOut);
    return { total: items.length, items };
  },

  async writePrayer(input: PrayerInput): Promise<PrayerRequest> {
    const user = await authUser();
    const clean = cleanPrayer(input);
    await checkSafety('prayer', [
      { field: 'title', text: clean.title },
      { field: 'body', text: clean.body },
    ]);
    const { data, error } = await db
      .from('prayer_requests')
      .insert({ user_id: user.id, ...clean })
      .select('id')
      .single();
    if (error) fail(error, '기도 제목을 올리지 못했어요.');
    const newPrayerId = (data as { id: string }).id;
    scanPostSafety('prayer', newPrayerId);
    return prayerOut(await prayerRow(newPrayerId));
  },

  async updatePrayer(prayerId: string, input: PrayerInput): Promise<PrayerRequest> {
    const clean = cleanPrayer(input);
    const current = await prayerRow(prayerId);
    if (!current.mine) {
      throw new ApiError(404, 'prayer_not_found', '기도 제목을 찾을 수 없어요.');
    }
    await checkSafety('prayer', [
      { field: 'title', text: clean.title },
      { field: 'body', text: clean.body },
    ]);
    // 고치기·지우기는 RLS(내 글만)가 막아 준다.
    const { error } = await db
      .from('prayer_requests')
      .update({
        ...clean,
        edited_count: Number(current.edited_count ?? 0) + 1,
        updated_at: new Date().toISOString(),
      })
      .eq('id', prayerId);
    if (error) fail(error, '기도 제목을 고치지 못했어요.');
    scanPostSafety('prayer', prayerId);
    return prayerOut(await prayerRow(prayerId));
  },

  async deletePrayer(prayerId: string): Promise<{ deleted: boolean; id: string }> {
    await authUser();
    const { error } = await db.from('prayer_requests').delete().eq('id', prayerId);
    if (error) fail(error, '기도 제목을 지우지 못했어요.');
    return { deleted: true, id: prayerId };
  },

  /** 🙏 함께 기도했어요 — 누르면 참여, 다시 누르면 취소. */
  async togglePrayerSupport(prayerId: string): Promise<{ supported: boolean; support_count: number }> {
    await authUser();
    const { data, error } = await db.rpc('toggle_prayer_support', { p_request: prayerId });
    if (error) fail(error, '함께 기도함을 남기지 못했어요.');
    const row = ((data ?? []) as { supported: boolean; support_count: number }[])[0];
    return row ?? { supported: false, support_count: 0 };
  },

  // ── 성경 Q&A ────────────────────────────────────────────────

  async listQuestions(): Promise<QnaQuestionList> {
    const { data, error } = await db
      .rpc('qna_question_feed')
      .order('created_at', { ascending: false })
      .limit(300);
    if (error) fail(error, '성경 Q&A를 불러오지 못했어요.');
    const items = ((data ?? []) as QnaQuestionRow[]).map(qnaQuestionOut);
    return { total: items.length, items };
  },

  async getQuestion(questionId: string): Promise<QnaQuestionDetail> {
    const [questionResult, answers] = await Promise.all([
      db.rpc('qna_question_feed').select('*').eq('id', questionId).maybeSingle(),
      db.rpc('qna_answer_feed', { p_question: questionId }).order('created_at', { ascending: true }),
    ]);
    if (questionResult.error) fail(questionResult.error, '질문을 불러오지 못했어요.');
    if (answers.error) fail(answers.error, '답변을 불러오지 못했어요.');
    if (!questionResult.data) {
      throw new ApiError(404, 'question_not_found', '질문을 찾을 수 없어요.');
    }
    return {
      question: qnaQuestionOut(questionResult.data as QnaQuestionRow),
      answers: ((answers.data ?? []) as QnaAnswerRow[]).map(qnaAnswerOut),
    };
  },

  async writeQuestion(input: QnaQuestionInput): Promise<QnaQuestion> {
    const user = await authUser();
    const clean = cleanQuestion(input);
    await checkSafety('qna_question', [
      { field: 'title', text: clean.title },
      { field: 'body', text: clean.body },
      { field: 'verse_ref', text: clean.verse_ref ?? '' },
    ]);
    const { data, error } = await db
      .from('qna_questions')
      .insert({ user_id: user.id, ...clean })
      .select('id')
      .single();
    if (error) fail(error, '질문을 올리지 못했어요.');
    const newQuestionId = (data as { id: string }).id;
    scanPostSafety('qna_question', newQuestionId);
    return qnaQuestionOut(await qnaQuestionRow(newQuestionId));
  },

  async updateQuestion(questionId: string, input: QnaQuestionInput): Promise<QnaQuestion> {
    const clean = cleanQuestion(input);
    const current = await qnaQuestionRow(questionId);
    if (!current.mine) throw new ApiError(404, 'question_not_found', '질문을 찾을 수 없어요.');
    await checkSafety('qna_question', [
      { field: 'title', text: clean.title },
      { field: 'body', text: clean.body },
      { field: 'verse_ref', text: clean.verse_ref ?? '' },
    ]);
    const { error } = await db
      .from('qna_questions')
      .update({
        ...clean,
        edited_count: Number(current.edited_count ?? 0) + 1,
        updated_at: new Date().toISOString(),
      })
      .eq('id', questionId);
    if (error) fail(error, '질문을 고치지 못했어요.');
    scanPostSafety('qna_question', questionId);
    return qnaQuestionOut(await qnaQuestionRow(questionId));
  },

  async deleteQuestion(questionId: string): Promise<{ deleted: boolean; id: string }> {
    await authUser();
    const { error } = await db.from('qna_questions').delete().eq('id', questionId);
    if (error) fail(error, '질문을 지우지 못했어요.');
    return { deleted: true, id: questionId };
  },

  async writeAnswer(
    questionId: string,
    body: string,
    isAnonymous = false,
  ): Promise<QnaAnswer> {
    const user = await authUser();
    const text = body.trim();
    if (!text) throw new ApiError(400, 'empty_answer', '답변 내용을 입력해 주세요.');
    if (text.length > MAX_QNA_BODY) {
      throw new ApiError(400, 'answer_too_long', tpl`답변은 ${MAX_QNA_BODY}자까지 쓸 수 있어요.`);
    }
    await checkSafety('qna_answer', [{ field: 'body', text }]);
    const { data, error } = await db
      .from('qna_answers')
      .insert({ question_id: questionId, user_id: user.id, body: text, is_anonymous: isAnonymous })
      .select('id')
      .single();
    if (error) fail(error, '답변을 남기지 못했어요.');
    const newAnswerId = (data as { id: string }).id;
    scanPostSafety('qna_answer', newAnswerId);
    const { data: row, error: readError } = await db
      .rpc('qna_answer_feed', { p_question: questionId })
      .select('*')
      .eq('id', newAnswerId)
      .maybeSingle();
    if (readError) fail(readError, '답변을 불러오지 못했어요.');
    return qnaAnswerOut(row as QnaAnswerRow);
  },

  async deleteAnswer(answerId: string): Promise<{ deleted: boolean; id: string }> {
    await authUser();
    const { error } = await db.from('qna_answers').delete().eq('id', answerId);
    if (error) fail(error, '답변을 지우지 못했어요.');
    return { deleted: true, id: answerId };
  },

  /** 답변 좋아요 — 누르면 남기고 다시 누르면 취소한다. 누가 눌렀는지는 돌려받지 않는다. */
  async toggleAnswerLike(answerId: string): Promise<{ liked: boolean; like_count: number }> {
    const { data, error } = await db.rpc('toggle_qna_answer_like', { p_answer: answerId });
    if (error) fail(error, '좋아요를 남기지 못했어요.');
    const row = ((data ?? []) as { liked: boolean; like_count: number }[])[0];
    return row ?? { liked: false, like_count: 0 };
  },

  async health(): Promise<{ status: string; bible: { books: number; chapters: number } | null }> {
    return { status: 'ok', bible: { books: BOOKS.length, chapters: TOTAL_CHAPTERS } };
  },

  // ── 알림 배지 ────────────────────────────────────────────────────────

  /** 이 시각 뒤에 올라온 묵상 글·댓글 수 */
  /** 내가 팔로우한 사람이 올린 새 묵상 글 수 — '팔로잉 새 묵상' 알림용. */
  async countFollowingMeditationSince(since: string): Promise<number> {
    const user = await authUser();
    const follows = await allFollows();
    const followingIds = follows.filter((f) => f.follower_id === user.id).map((f) => f.followed_id);
    if (followingIds.length === 0) return 0;
    // 익명 글은 작성자 id 가 가려져 오므로(관리자·본인 제외) 이 수에 들어가지 않는다.
    const { data, error } = await db
      .rpc('meditation_feed')
      .select('id')
      .in('author_id', followingIds)
      .gt('created_at', since)
      .limit(500);
    if (error) fail(error, '팔로잉 새 묵상을 확인하지 못했어요.');
    return ((data ?? []) as { id: string }[]).length;
  },

  // ── 친구 응원(👏) ───────────────────────────────────────────

  /** 오늘 보낸·받은 응원. 같은 사람에게는 하루 한 번만 보낼 수 있다. */
  async getTodayCheers(): Promise<TodayCheers> {
    const user = await authUser();
    const { start, day } = dayBounds();
    const { data, error } = await db
      .from('cheers')
      .select('*')
      .eq('cheer_date', day)
      .or(`sender_id.eq.${user.id},recipient_id.eq.${user.id}`)
      .gte('created_at', start);
    if (error) fail(error, '응원을 불러오지 못했어요.');
    const rows = (data ?? []) as {
      id: string;
      sender_id: string;
      recipient_id: string;
      created_at: string;
    }[];
    const receivedRows = rows.filter((row) => row.recipient_id === user.id);
    const map = await profilesByIds(receivedRows.map((row) => row.sender_id));
    const received: CheerItem[] = receivedRows
      .map((row) => {
        const sender = map.get(row.sender_id);
        return {
          id: row.id,
          sender: sender ? publicUser(sender) : fallbackUser(row.sender_id),
          created_at: row.created_at,
        };
      })
      .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    return {
      date: day,
      received,
      sent_to: rows.filter((row) => row.sender_id === user.id).map((row) => row.recipient_id),
    };
  },

  /** 친구에게 응원 한 번 보내기(오늘 이미 보냈으면 그대로 둔다). */
  async sendCheer(recipientId: string): Promise<TodayCheers> {
    const user = await authUser();
    if (recipientId === user.id) {
      throw new ApiError(400, 'cannot_cheer_self', '자기 자신은 응원할 수 없어요.');
    }
    const { day } = dayBounds();
    const { error } = await db
      .from('cheers')
      .insert({ sender_id: user.id, recipient_id: recipientId, cheer_date: day });
    // unique 제약(같은 사람·같은 날)에 걸리면 이미 보낸 것 — 실패로 보지 않는다.
    if (error && error.code !== '23505') fail(error, '응원을 보내지 못했어요.');
    return api.getTodayCheers();
  },

  // ── 오늘 함께 나눈 한줄감사 ─────────────────────────────────

  /**
   * 오늘 학교 식구들이 남긴 한줄감사 전부(내 것 포함).
   * 각 글에 '오늘 전체 멤버 가운데 몇 번째 감사'인지(entry_index)를 붙여 최신 순으로 준다.
   * 화면에서 전체/팔로잉으로 거르고, 내 글은 따로 모아 [오늘의 내 감사]에 보여 준다.
   */
  async getGratitudeFeed(): Promise<GratitudeFeed> {
    const { day } = dayBounds();
    const { data, error } = await db.rpc('gratitude_today');
    if (error) fail(error, '오늘의 감사를 불러오지 못했어요.');
    const rows = (data ?? []) as {
      id: string;
      user_id: string;
      display_name: string;
      nickname: string | null;
      avatar_url: string | null;
      role: string;
      body: string;
      created_at: string;
      entry_index: number;
      mine: boolean;
      is_hidden: boolean;
    }[];
    const items: GratitudeFeedItem[] = rows.map((row) => ({
      id: row.id,
      user: {
        id: row.user_id,
        display_name: row.display_name,
        nickname: row.nickname ?? null,
        avatar_url: row.avatar_url,
        role: row.role,
      },
      body: row.body,
      created_at: row.created_at,
      index: Number(row.entry_index),
      mine: Boolean(row.mine),
      is_hidden: Boolean(row.is_hidden),
    }));
    return { date: day, total: items.length, items };
  },

  async countMeditationSince(since: string): Promise<number> {
    const [posts, comments] = await Promise.all([
      db
        .rpc('meditation_feed')
        .select('id')
        .eq('mine', false)
        .gt('created_at', since)
        .limit(500),
      db
        .rpc('meditation_comment_feed', { p_post: null })
        .select('id')
        .eq('mine', false)
        .gt('created_at', since)
        .limit(500),
    ]);
    if (posts.error) fail(posts.error, '새 묵상 소식을 확인하지 못했어요.');
    if (comments.error) fail(comments.error, '새 묵상 소식을 확인하지 못했어요.');
    return (
      ((posts.data ?? []) as { id: string }[]).length +
      ((comments.data ?? []) as { id: string }[]).length
    );
  },

  /** 오늘 다른 사람이 남긴 감사 중 이 시각 뒤에 올라온 수 */
  async countGratitudeSince(since: string): Promise<number> {
    const user = await authUser();
    const { start } = dayBounds();
    const from = since > start ? since : start;
    const { count, error } = await db
      .from('gratitude_entries')
      .select('id', { count: 'exact', head: true })
      .neq('user_id', user.id)
      .gte('created_at', from);
    if (error) fail(error, '새 감사 소식을 확인하지 못했어요.');
    return count ?? 0;
  },

  /** 나에게 온, 아직 답하지 않은 목표읽기 초대 수 */
  async countPendingInvitations(): Promise<number> {
    const user = await authUser();
    const { count, error } = await db
      .from('goal_invitations')
      .select('id', { count: 'exact', head: true })
      .eq('invitee_id', user.id)
      .eq('status', 'pending');
    if (error) fail(error, '초대 소식을 확인하지 못했어요.');
    return count ?? 0;
  },

  /** 이 시각 뒤에 다른 사람이 올린 기도 제목 수 — '기도 나눔' 알림용.
   *  읽기는 prayer_feed 창구로만 한다(원본 표는 작성자 id 를 내보내지 않고, 익명 글은 mine 이 false 로 온다). */
  async countPrayerSince(since: string): Promise<number> {
    const { data, error } = await db
      .rpc('prayer_feed')
      .select('id')
      .eq('mine', false)
      .gt('created_at', since)
      .limit(500);
    if (error) fail(error, '새 기도 소식을 확인하지 못했어요.');
    return ((data ?? []) as { id: string }[]).length;
  },

  /** 이 시각 뒤의 성경 Q&A 새 소식 수 — 다른 사람의 새 질문 + 내 질문에 새로 달린 답변.
   *  질문은 qna_question_feed(작성자 id 를 가리는 창구)로, 답변은 질문 id 로 거른 수만 센다. */
  async countQnaSince(since: string): Promise<number> {
    const { data, error } = await db
      .rpc('qna_question_feed')
      .select('id, mine, created_at')
      .order('created_at', { ascending: false })
      .limit(300);
    if (error) fail(error, '새 성경 Q&A 소식을 확인하지 못했어요.');
    const rows = (data ?? []) as { id: string; mine: boolean; created_at: string }[];
    const freshQuestions = rows.filter((row) => !row.mine && row.created_at > since).length;
    const myQuestionIds = rows.filter((row) => row.mine).map((row) => row.id);
    if (myQuestionIds.length === 0) return freshQuestions;
    const answers = await db
      .from('qna_answers')
      .select('id', { count: 'exact', head: true })
      .in('question_id', myQuestionIds)
      .gt('created_at', since);
    if (answers.error) fail(answers.error, '새 성경 Q&A 소식을 확인하지 못했어요.');
    return freshQuestions + (answers.count ?? 0);
  },

  /** 오늘 친구가 나에게 보낸 응원 중 이 시각 뒤에 온 수 — '친구 응원' 알림용. */
  async countCheersSince(since: string): Promise<number> {
    const user = await authUser();
    const { start } = dayBounds();
    const from = since > start ? since : start;
    const { count, error } = await db
      .from('cheers')
      .select('id', { count: 'exact', head: true })
      .eq('recipient_id', user.id)
      .gte('created_at', from);
    if (error) fail(error, '받은 응원 소식을 확인하지 못했어요.');
    return count ?? 0;
  },

  /** 내 읽기 기록·감사 기록을 JSON 으로 내보낸다(백업). */
  async exportMyData(): Promise<{
    app: string;
    version: string;
    exported_at: string;
    user: { email: string; display_name: string };
    completions: { book_id: string; book_name: string; chapter_number: number; completed_at: string }[];
    gratitude: { body: string; created_at: string; updated_at: string }[];
  }> {
    const profile = await ensureProfile();
    const rows = await myCompletions(profile.user_id);
    const { data, error } = await db
      .from('gratitude_entries')
      .select('body, created_at, updated_at')
      .eq('user_id', profile.user_id)
      .order('created_at', { ascending: true })
      .limit(5000);
    if (error) fail(error, '감사 기록을 내보내지 못했어요.');
    return {
      app: '별무리 성경읽기',
      version: APP_VERSION,
      exported_at: new Date().toISOString(),
      user: { email: profile.email, display_name: profile.display_name },
      completions: rows
        .map((row) => ({
          book_id: row.book_id,
          book_name: bookName(row.book_id),
          chapter_number: row.chapter_number,
          completed_at: row.completed_at,
        }))
        .sort((a, b) => (a.book_id + a.chapter_number < b.book_id + b.chapter_number ? -1 : 1)),
      gratitude: ((data ?? []) as { body: string; created_at: string; updated_at: string }[]).map(
        (row) => ({ body: row.body, created_at: row.created_at, updated_at: row.updated_at }),
      ),
    };
  },
};

// ── 목표 참여자 진행률 ────────────────────────────────────────────────────

function metricsFor(scope: ReturnType<typeof resolveScope>, rows: CompletionRow[]) {
  const { ranges } = scope;
  let completed = 0;
  for (const row of rows) {
    const range = ranges[row.book_id];
    if (range && row.chapter_number >= range[0] && row.chapter_number <= range[1]) completed += 1;
  }
  const total = scope.chapters_total;
  return { completed_chapters: completed, chapters_total: total, percent: total ? Math.round((completed / total) * 1000) / 10 : 0 };
}

// ── 목표읽기 제안 ────────────────────────────────────────────────────────

type InvitationRow = {
  id: string;
  goal_id: string;
  inviter_id: string;
  invitee_id: string;
  message: string | null;
  status: string;
  created_at: string;
  responded_at: string | null;
};

/** 받은 제안 — DB 함수 goal_invitations_for_me() 가 목표 요약까지 함께 돌려준 모양. */
type InvitedGoalRow = InvitationRow & {
  goal_title: string | null;
  goal_start_date: string | null;
  goal_end_date: string | null;
  goal_status: string | null;
  goal_scope_preset: string | null;
  goal_scope_spec: ScopeSpec;
};

type GoalSummaryRow = {
  id: string;
  title: string;
  start_date: string;
  end_date: string;
  status: string;
  scope_preset: string | null;
  scope_spec: ScopeSpec;
};

/** 목표 한 줄 요약 — 받은 제안 카드에 제목·범위·기간을 채우는 데 쓴다. */
function goalSummaryOut(row: GoalSummaryRow): GoalSummary {
  const scope = resolveScope(BOOKS, row.scope_preset ?? 'all', row.scope_spec);
  return {
    id: row.id,
    title: row.title,
    start_date: row.start_date ?? '',
    end_date: row.end_date ?? '',
    status: row.status ?? 'active',
    scope_label: scope.label,
    chapters_total: scope.chapters_total,
  };
}

/** 함수가 돌려준 초대 줄에 붙은 목표 요약을 goal_id 별로 모은다. */
function invitationGoalSummaries(rows: InvitedGoalRow[]): Map<string, GoalSummary> {
  const map = new Map<string, GoalSummary>();
  for (const row of rows) {
    if (!row.goal_title) continue;
    map.set(
      row.goal_id,
      goalSummaryOut({
        id: row.goal_id,
        title: row.goal_title,
        start_date: row.goal_start_date ?? '',
        end_date: row.goal_end_date ?? '',
        status: row.goal_status ?? 'active',
        scope_preset: row.goal_scope_preset,
        scope_spec: row.goal_scope_spec,
      }),
    );
  }
  return map;
}

async function invitationsOut(
  rows: InvitationRow[],
  summaries?: Map<string, GoalSummary>,
): Promise<Invitation[]> {
  if (rows.length === 0) return [];
  const goalMap = summaries ?? new Map<string, GoalSummary>();
  if (!summaries) {
    // 내가 보낸 제안(목표 주인)은 목표 표를 직접 읽을 수 있다.
    const goalIds = [...new Set(rows.map((row) => row.goal_id))];
    const { data: goals } = await db
      .from('goals')
      .select('id, title, start_date, end_date, status, scope_preset, scope_spec')
      .in('id', goalIds);
    for (const goal of (goals ?? []) as GoalSummaryRow[]) goalMap.set(goal.id, goalSummaryOut(goal));
  }
  const map = await profilesByIds([...rows.map((row) => row.inviter_id), ...rows.map((row) => row.invitee_id)]);
  return rows.map((row) => {
    const goal = goalMap.get(row.goal_id);
    const inviter = map.get(row.inviter_id);
    const invitee = map.get(row.invitee_id);
    const fallback = { id: '', display_name: '친구', nickname: null, avatar_url: null, role: 'student' };
    return {
      id: row.id,
      goal: goal ?? {
        id: row.goal_id,
        title: '목표읽기',
        start_date: '',
        end_date: '',
        status: 'active',
        scope_label: '',
        chapters_total: 0,
      },
      inviter: inviter ? publicUser(inviter) : fallback,
      invitee: invitee ? publicUser(invitee) : fallback,
      message: row.message,
      status: row.status as Invitation['status'],
      created_at: row.created_at,
      responded_at: row.responded_at,
    };
  });
}

// ── 한줄감사 조회 ─────────────────────────────────────────────────────────

type GratitudeRow = {
  id: string;
  user_id: string;
  body: string;
  edit_count: number;
  created_at: string;
  updated_at: string;
};

async function gratitudeDay(userId: string, date?: string): Promise<GratitudeDay> {
  const { start, end, day } = dayBounds(date);
  const { data, error } = await db
    .from('gratitude_entries')
    .select('*')
    .eq('user_id', userId)
    .gte('created_at', start)
    .lt('created_at', end)
    .order('created_at', { ascending: true });
  if (error) fail(error, '한줄감사를 불러오지 못했어요.');
  const rows = (data ?? []) as GratitudeRow[];
  const map = await profilesByIds([userId]);
  const owner = map.get(userId);
  const me = (await authUser()).id;
  const items: GratitudeEntry[] = rows.map((row, index) => ({
    id: row.id,
    user: owner ? publicUser(owner) : { id: userId, display_name: '친구', nickname: null, avatar_url: null, role: 'student' },
    body: row.body,
    index: index + 1,
    mine: row.user_id === me,
    created_at: row.created_at,
    updated_at: row.updated_at,
    edited: Number(row.edit_count ?? 0) > 0,
  }));
  return {
    date: day,
    user: owner ? publicUser(owner) : null,
    items,
    total: items.length,
  };
}

async function gratitudeChallenge(date?: string): Promise<GratitudeChallenge> {
  const { start, end, day } = dayBounds(date);
  const { data, error } = await db
    .from('gratitude_entries')
    .select('*')
    .gte('created_at', start)
    .lt('created_at', end)
    .order('created_at', { ascending: true });
  if (error) fail(error, '감사챌린지 순위를 불러오지 못했어요.');
  const rows = (data ?? []) as GratitudeRow[];
  const map = await profilesByIds(rows.map((row) => row.user_id));
  const byUser = new Map<string, { count: number; last: string }>();
  for (const row of rows) {
    const current = byUser.get(row.user_id);
    if (!current) byUser.set(row.user_id, { count: 1, last: row.created_at });
    else {
      current.count += 1;
      if (row.created_at > current.last) current.last = row.created_at;
    }
  }
  const ordered = [...byUser.entries()].sort((a, b) => {
    if (b[1].count !== a[1].count) return b[1].count - a[1].count;
    return a[1].last < b[1].last ? 1 : a[1].last > b[1].last ? -1 : 0;
  });
  const items = ordered.map(([userId, info], index) => {
    const row = map.get(userId);
    return {
      rank: index + 1,
      user: row ? publicUser(row) : { id: userId, display_name: '친구', nickname: null, avatar_url: null, role: 'student' },
      count: info.count,
      last_created_at: info.last,
    };
  });
  return {
    date: day,
    server_time: new Date().toISOString(),
    participant_count: items.length,
    entry_count: rows.length,
    items,
  };
}

export function clearProfileCache() {
  profileCache = new Map();
}

// ── 내 지난 한줄감사(본인만) ───────────────────────────────────────────

async function gratitudeHistory(): Promise<GratitudeHistoryDay[]> {
  const user = await authUser();
  // 오늘 이전에 쓴 것만 모은다(오늘 것은 위 화면에 있다).
  const { start } = dayBounds();
  const { data, error } = await db
    .from('gratitude_entries')
    .select('*')
    .eq('user_id', user.id)
    .lt('created_at', start)
    .order('created_at', { ascending: false })
    .limit(500);
  if (error) fail(error, '지난 감사를 불러오지 못했어요.');
  const rows = (data ?? []) as GratitudeRow[];
  const map = await profilesByIds([user.id]);
  const owner = map.get(user.id);
  const me = user.id;

  const groups = new Map<string, GratitudeRow[]>();
  for (const row of rows) {
    const day = kstDayOf(row.created_at);
    if (!groups.has(day)) groups.set(day, []);
    groups.get(day)!.push(row);
  }

  return [...groups.entries()].map(([day, dayRows]) => {
    // 그날 안에서는 쓴 순서(1번째·2번째…)로 보여 준다.
    const ordered = [...dayRows].sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
    return {
      date: day,
      total: ordered.length,
      items: ordered.map((row, index) => ({
        id: row.id,
        user: owner
          ? publicUser(owner)
          : { id: me, display_name: '나', nickname: null, avatar_url: null, role: 'student' },
        body: row.body,
        index: index + 1,
        mine: true,
        created_at: row.created_at,
        updated_at: row.updated_at,
        edited: Number(row.edit_count ?? 0) > 0,
      })),
    };
  });
}

/** ISO 시각을 한국 시간 날짜(YYYY-MM-DD)로 바꾼다. */
function kstDayOf(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(date);
}

// ── 묵상나눔 ──────────────────────────────────────────────────────────

/** 묵상 글 한 줄 — 서버의 보기(bible.meditation_feed)가 작성자 정보를 가려서 돌려준다. */
type MeditationRow = {
  id: string;
  /** 익명 글은 다른 사람에게 null 로 온다(관리자·본인에게만 채워진다). */
  author_id: string | null;
  author_name: string;
  author_avatar_url: string | null;
  author_role: string;
  mine: boolean;
  book_id: string | null;
  chapter_number: number | null;
  verse_start: number | null;
  verse_end: number | null;
  title: string;
  body: string;
  is_private: boolean;
  is_anonymous: boolean;
  created_at: string;
  updated_at: string;
  edited_count: number;
  /** 관리자가 숨긴 글 — 관리자에게만 내려온다. */
  is_hidden: boolean;
};

type MeditationCommentRow = {
  id: string;
  post_id: string;
  /** 익명 댓글은 다른 사람에게 null 로 온다(관리자·본인에게만 채워진다). */
  author_id: string | null;
  author_name: string;
  author_avatar_url: string | null;
  author_role: string;
  mine: boolean;
  body: string;
  is_anonymous: boolean;
  created_at: string;
  is_hidden: boolean;
};

function meditationCommentOut(row: MeditationCommentRow): MeditationComment {
  return {
    id: row.id,
    // 익명 댓글은 id 가 비어 있다 — 화면에서 이름을 누를 수 없게 하려는 표시다.
    author: {
      id: row.author_id ?? '',
      display_name: row.author_name,
      nickname: null,
      avatar_url: row.author_avatar_url,
      role: row.author_role,
    },
    body: row.body,
    mine: Boolean(row.mine),
    is_anonymous: Boolean(row.is_anonymous),
    created_at: row.created_at,
    is_hidden: Boolean(row.is_hidden),
  };
}

function fallbackUser(id: string): PublicUser {
  return { id, display_name: '친구', nickname: null, avatar_url: null, role: 'student' };
}

/** 글 목록 → 화면용. 공감 수·내 공감 여부·댓글 수를 함께 붙인다. */
async function meditationOut(rows: MeditationRow[]): Promise<MeditationPost[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);
  const me = (await authUser()).id;
  const [likes, comments] = await Promise.all([
    db.from('meditation_likes').select('post_id, user_id').in('post_id', ids),
    db.from('meditation_comments').select('post_id').in('post_id', ids),
  ]);
  if (likes.error) fail(likes.error, '공감을 불러오지 못했어요.');
  if (comments.error) fail(comments.error, '댓글을 불러오지 못했어요.');

  const likeCount = new Map<string, number>();
  const likedByMe = new Set<string>();
  for (const row of (likes.data ?? []) as { post_id: string; user_id: string }[]) {
    likeCount.set(row.post_id, (likeCount.get(row.post_id) ?? 0) + 1);
    if (row.user_id === me) likedByMe.add(row.post_id);
  }
  const commentCount = new Map<string, number>();
  for (const row of (comments.data ?? []) as { post_id: string }[]) {
    commentCount.set(row.post_id, (commentCount.get(row.post_id) ?? 0) + 1);
  }

  return rows.map((row) => {
    return {
      id: row.id,
      // 익명 글은 id 가 비어 있다 — 화면에서 이름을 누를 수 없게 하려는 표시다.
      author: {
        id: row.author_id ?? '',
        display_name: row.author_name,
        nickname: null,
        avatar_url: row.author_avatar_url,
        role: row.author_role,
      },
      book_id: row.book_id,
      book_name: row.book_id ? bookName(row.book_id) : null,
      chapter_number: row.chapter_number,
      verse_start: row.verse_start ?? null,
      verse_end: row.verse_end ?? null,
      title: row.title,
      body: row.body,
      mine: row.mine,
      is_private: Boolean(row.is_private),
      is_anonymous: Boolean(row.is_anonymous),
      like_count: likeCount.get(row.id) ?? 0,
      liked: likedByMe.has(row.id),
      comment_count: commentCount.get(row.id) ?? 0,
      created_at: row.created_at,
      updated_at: row.updated_at,
      edited: Number(row.edited_count ?? 0) > 0,
      is_hidden: Boolean(row.is_hidden),
    };
  });
}

async function meditationDetail(postId: string): Promise<MeditationPostDetail> {
  const { data, error } = await db
    .rpc('meditation_feed')
    .eq('id', postId)
    .maybeSingle();
  if (error) fail(error, '묵상 글을 불러오지 못했어요.');
  if (!data) throw new ApiError(404, 'meditation_not_found', '묵상 글을 찾을 수 없습니다.');
  const [post] = await meditationOut([data as MeditationRow]);

  // 댓글은 작성자를 가려서 돌려주는 DB 함수(meditation_comment_feed)로 읽는다 —
  // 익명 댓글의 실제 작성자는 관리자·본인에게만 내려온다.
  const { data: rows, error: commentError } = await db
    .rpc('meditation_comment_feed', { p_post: postId })
    .select('*')
    .order('created_at', { ascending: true });
  if (commentError) fail(commentError, '댓글을 불러오지 못했어요.');
  const comments: MeditationComment[] = ((rows ?? []) as MeditationCommentRow[]).map(
    meditationCommentOut,
  );
  return { ...post, comments };
}

function cleanMeditation(input: MeditationInput) {
  const title = (input.title ?? '').trim();
  const body = (input.body ?? '').trim();
  if (!title) throw new ApiError(400, 'empty_title', '묵상 제목을 입력해 주세요.');
  if (title.length > MAX_MEDITATION_TITLE) {
    throw new ApiError(400, 'title_too_long', tpl`제목은 ${MAX_MEDITATION_TITLE}자까지 쓸 수 있어요.`);
  }
  if (!body) throw new ApiError(400, 'empty_body', '묵상 내용을 입력해 주세요.');
  if (body.length > MAX_MEDITATION_BODY) {
    throw new ApiError(400, 'body_too_long', tpl`묵상은 ${MAX_MEDITATION_BODY}자까지 쓸 수 있어요.`);
  }
  const bookId = input.book_id ? String(input.book_id) : null;
  const chapter = bookId ? Math.round(Number(input.chapter_number)) : NaN;
  const chapterNumber = bookId && Number.isFinite(chapter) && chapter > 0 ? chapter : null;
  return {
    title,
    body,
    book_id: bookId,
    chapter_number: chapterNumber,
    is_private: Boolean(input.is_private),
    is_anonymous: Boolean(input.is_anonymous),
    ...cleanVerseRange(input, chapterNumber),
  };
}

/** 절 범위 정리 — 장을 고르지 않았거나 절이 비면 둘 다 null(장만 고른 글). */
function cleanVerseRange(
  input: MeditationInput,
  chapterNumber: number | null,
): { verse_start: number | null; verse_end: number | null } {
  if (!chapterNumber) return { verse_start: null, verse_end: null };
  const start = Math.round(Number(input.verse_start));
  const end = Math.round(Number(input.verse_end ?? input.verse_start));
  if (!Number.isFinite(start) || start < 1) return { verse_start: null, verse_end: null };
  const safeEnd = Number.isFinite(end) && end >= start ? end : start;
  return { verse_start: start, verse_end: safeEnd };
}

/** 합절 표기("18-19")까지 고려한 절 범위. */
function verseSpan(verse: { verse: number; label?: string | null }): [number, number] {
  const label = (verse.label ?? '').match(/^(\d+)\s*[-~]\s*(\d+)$/);
  if (label) return [Number(label[1]), Number(label[2])];
  return [verse.verse, verse.verse];
}
// ── 예전 앱(Render·Supabase)에서 옮겨 온 기록 ─────────────────────────────
//
// 이전 환경(별도 Supabase 프로젝트)의 데이터는 로그인 아이디(user_id UUID)가 달라서
// 이메일로 맞춘다. 옮길 자료는 `bible.legacy_imports` 에 이메일별로 한 줄씩 두고,
// 각자 처음 로그인할 때 자기 이메일 줄을 자기 계정으로 옮긴다(claim).

export type LegacyPayload = {
  display_name?: string;
  role?: string;
  checklist_visibility?: string;
  completions?: { book_id: string; chapter_number: number; completed_at?: string }[];
  goals?: {
    title?: string;
    start_date: string;
    end_date: string;
    status?: string;
    scope_preset?: string;
    scope_spec?: ScopeSpec;
    created_at?: string;
  }[];
  gratitude?: { body: string; edit_count?: number; created_at?: string; updated_at?: string }[];
  following?: string[];
  followers?: string[];
  conversations?: {
    partner_email: string;
    my_last_read_at?: string | null;
    messages: { sender: 'me' | 'partner'; body: string; created_at?: string }[];
  }[];
};

type LegacyRow = { id: number; email: string; payload: LegacyPayload; claimed_at: string | null };

/**
 * 이전 앱에서 내가 팔로우하던 사람을 이메일로 이어 준다.
 * 그 사람이 아직 이 앱에 들어오지 않았으면 이번에는 건너뛰고, 다음 로그인에 다시 시도한다.
 */
export async function resolveLegacyFollows(following?: string[]): Promise<void> {
  const user = await authUser();
  let emails = (following ?? []).map((email) => email.toLowerCase()).filter(Boolean);
  if (!following) {
    const { data } = await db.from('legacy_imports').select('payload').eq('email', (user.email ?? '').toLowerCase());
    emails = ((data ?? []) as { payload: LegacyPayload }[]).flatMap((row) =>
      (row.payload?.following ?? []).map((email) => email.toLowerCase()),
    );
  }
  if (emails.length === 0) return;
  const { data: profiles } = await db.from('profiles').select('user_id, email').in('email', [...new Set(emails)]);
  const links = ((profiles ?? []) as { user_id: string; email: string }[])
    .filter((row) => row.user_id !== user.id)
    .map((row) => ({ follower_id: user.id, followed_id: row.user_id }));
  if (links.length > 0) {
    await db.from('follows').upsert(links, { onConflict: 'follower_id,followed_id', ignoreDuplicates: true });
  }
}

let legacyChecked = false;

/** 내 이메일로 남아 있는 이전 기록을 지금 계정으로 옮긴다. 옮길 게 없으면 null. */
export async function claimLegacyRecords(force = false): Promise<string | null> {
  // 로그인 직후 한 번만 확인한다(새로고침하면 다시 확인).
  if (legacyChecked && !force) return null;
  const user = await authUser();
  const email = (user.email ?? '').toLowerCase();
  const { data, error } = await db
    .from('legacy_imports')
    .select('id, email, payload, claimed_at')
    .eq('email', email)
    .is('claimed_at', null);
  if (error || !data || data.length === 0) {
    legacyChecked = true;
    return null;
  }

  const rows = data as LegacyRow[];
  const payload: LegacyPayload = rows.reduce<LegacyPayload>((acc, row) => {
    const item = row.payload ?? {};
    return {
      completions: [...(acc.completions ?? []), ...(item.completions ?? [])],
      goals: [...(acc.goals ?? []), ...(item.goals ?? [])],
      gratitude: [...(acc.gratitude ?? []), ...(item.gratitude ?? [])],
      following: [...(acc.following ?? []), ...(item.following ?? [])],
      followers: [...(acc.followers ?? []), ...(item.followers ?? [])],
      conversations: [...(acc.conversations ?? []), ...(item.conversations ?? [])],
    };
  }, {});

  let chapters = 0;
  let importedAt = new Date().toISOString();

  // 1) 읽기 기록 — 같은 장은 한 번만.
  const completions = (payload.completions ?? []).filter(
    (row) => row?.book_id && Number(row.chapter_number) > 0 && BOOKS.some((book) => book.id === row.book_id),
  );
  if (completions.length > 0) {
    const { error: insertError } = await db.from('reading_completions').upsert(
      completions.map((row) => ({
        user_id: user.id,
        book_id: row.book_id,
        chapter_number: Number(row.chapter_number),
        completed_at: row.completed_at ?? importedAt,
      })),
      { onConflict: 'user_id,book_id,chapter_number', ignoreDuplicates: true },
    );
    if (insertError) throw insertError;
    chapters = completions.length;
  }

  // 2) 목표 — 같은 이름·기간의 목표가 이미 있으면 건너뛴다.
  const goals = payload.goals ?? [];
  if (goals.length > 0) {
    const { data: existing } = await db.from('goals').select('title, start_date, end_date').eq('user_id', user.id);
    const seen = new Set(
      ((existing ?? []) as { title: string; start_date: string; end_date: string }[]).map(
        (row) => `${row.title}|${row.start_date}|${row.end_date}`,
      ),
    );
    const fresh = goals
      .filter((goal) => goal?.start_date && goal?.end_date)
      .filter((goal) => !seen.has(`${goal.title ?? DEFAULT_GOAL_TITLE}|${goal.start_date}|${goal.end_date}`));
    if (fresh.length > 0) {
      const { error: goalError } = await db.from('goals').insert(
        fresh.map((goal) => ({
          user_id: user.id,
          title: (goal.title ?? '').trim() || DEFAULT_GOAL_TITLE,
          goal_type: 'whole_bible_once',
          start_date: goal.start_date,
          end_date: goal.end_date,
          status: goal.status ?? 'active',
          scope_preset: goal.scope_preset ?? 'all',
          scope_spec: goal.scope_spec ?? null,
          created_at: goal.created_at ?? importedAt,
        })),
      );
      if (goalError) throw goalError;
    }
  }

  // 3) 한줄감사 — 작성 시각을 그대로 살린다.
  const gratitude = (payload.gratitude ?? []).filter((row) => row?.body?.trim());
  if (gratitude.length > 0) {
    const { error: gratitudeError } = await db.from('gratitude_entries').insert(
      gratitude.map((row) => ({
        user_id: user.id,
        body: row.body.trim(),
        edit_count: Number(row.edit_count ?? 0),
        created_at: row.created_at ?? importedAt,
        updated_at: row.updated_at ?? row.created_at ?? importedAt,
      })),
    );
    if (gratitudeError) throw gratitudeError;
  }

  // 4) 팔로우 — 이메일로 사람을 찾아 잇는다. 내가 팔로우하던 사람만 내가 만들 수 있으므로
  //    (상대가 팔로우하던 쪽은 상대가 로그인할 때 그 사람 계정에서 만들어진다) 내 목록만 잇는다.
  await resolveLegacyFollows(payload.following ?? []);

  // 5) 1:1 대화 — 상대가 이미 이 앱에 들어와 있으면 옮긴다.
  for (const talk of payload.conversations ?? []) {
    const partnerEmail = (talk.partner_email ?? '').toLowerCase();
    if (!partnerEmail) continue;
    const { data: partner } = await db.from('profiles').select('user_id').eq('email', partnerEmail).maybeSingle();
    const partnerId = (partner as { user_id?: string } | null)?.user_id;
    if (!partnerId) continue;
    let conversationId: string | null = null;
    const { data: mine } = await db.from('conversation_members').select('conversation_id').eq('user_id', user.id);
    const ids = ((mine ?? []) as { conversation_id: string }[]).map((row) => row.conversation_id);
    if (ids.length > 0) {
      const { data: members } = await db
        .from('conversation_members')
        .select('conversation_id, user_id')
        .in('conversation_id', ids);
      const rowsIn = (members ?? []) as { conversation_id: string; user_id: string }[];
      conversationId =
        ids.find((id) => {
          const list = rowsIn.filter((row) => row.conversation_id === id).map((row) => row.user_id);
          return list.length === 2 && list.includes(partnerId);
        }) ?? null;
    }
    if (!conversationId) {
      const { data: created, error: conversationError } = await db.from('conversations').insert({}).select('id').single();
      if (conversationError) continue;
      conversationId = (created as { id: string }).id;
      await db.from('conversation_members').insert([{ conversation_id: conversationId, user_id: user.id }]);
      await db.from('conversation_members').insert([{ conversation_id: conversationId, user_id: partnerId }]);
    }
    if (!conversationId) continue;
    const messages = talk.messages ?? [];
    if (messages.length > 0) {
      const { data: have } = await db.from('messages').select('body, created_at').eq('conversation_id', conversationId);
      const seen = new Set(
        ((have ?? []) as { body: string; created_at: string }[]).map((row) => `${row.body}|${row.created_at}`),
      );
      // 상대가 보낸 메시지는 내 계정으로 대신 넣을 수 없다(RLS). 내가 쓴 것만 옮긴다.
      const fresh = messages.filter(
        (row) => row.sender === 'me' && row.body?.trim() && !seen.has(`${row.body.trim()}|${row.created_at}`),
      );
      if (fresh.length > 0) {
        await db.from('messages').insert(
          fresh.map((row) => ({
            conversation_id: conversationId,
            sender_id: row.sender === 'me' ? user.id : partnerId,
            body: row.body.trim().slice(0, MAX_MESSAGE),
            created_at: row.created_at ?? importedAt,
          })),
        );
      }
    }
  }

  const { error: markError } = await db
    .from('legacy_imports')
    .update({ claimed_at: importedAt })
    .in('id', rows.map((row) => row.id))
    .eq('email', email);
  if (markError) throw markError;
  legacyChecked = true;

  return chapters > 0
    ? tpl`이전 성경읽기표에서 읽은 기록 ${chapters.toLocaleString('ko-KR')}장을 이어받았어요.`
    : '이전 성경읽기표 기록을 이어받았어요.';
}

/**
 * 이 앱의 관리자인지 — 허브 staff 이거나, 앱이 정한 관리자 계정(이메일 SHA-256 해시로만 비교)이다.
 * 판별은 DB 함수 bible.is_admin() 이 하고, 앱은 참·거짓만 받는다(이메일 원문은 어디에도 남기지 않는다).
 */
export async function isAdmin(): Promise<boolean> {
  const { data, error } = await db.rpc('is_admin');
  if (error) return false;
  return Boolean(data);
}

// ── 관리자 전체 DB 백업(/admin/export) ─────────────────────────────────────

export type AdminDbBackup = {
  app: string;
  scope: string;
  schema: string;
  exported_at: string;
  exported_by: string;
  counts: Record<string, number>;
  tables: Record<string, unknown[]>;
};

/**
 * 관리자만 — bible 스키마의 모든 표를 JSON 하나로 내려받는다(서버 함수 bible-fn GET /admin/export).
 * 서버 함수가 로그인 토큰으로 bible.is_admin() 을 다시 확인한다 — 비로그인 401 · 비관리자 403 이다.
 */
export async function exportAdminDbBackup(): Promise<AdminDbBackup> {
  const { data } = await db.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new ApiError(401, 'not_logged_in', '로그인이 필요해요. 다시 로그인한 뒤 시도해 주세요.');
  }
  let res: Response;
  try {
    res = await fetch(`${FN_URL}/admin/export`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: String(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? ''),
      },
    });
  } catch {
    throw new ApiError(0, 'network_error', '서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  }
  if (res.status === 401) {
    throw new ApiError(401, 'not_logged_in', '로그인이 필요해요. 다시 로그인한 뒤 시도해 주세요.');
  }
  if (res.status === 403) {
    throw new ApiError(403, 'not_allowed', '관리자만 전체 DB 백업을 내려받을 수 있어요.');
  }
  if (!res.ok) {
    let message = '';
    try {
      const body = (await res.json()) as { error?: unknown };
      if (typeof body?.error === 'string') message = body.error;
    } catch {
      // 오류 본문을 읽지 못하면 아래 기본 문구를 쓴다.
    }
    throw new ApiError(res.status, 'export_failed', message || '전체 DB 백업을 만들지 못했어요.');
  }
  try {
    return (await res.json()) as AdminDbBackup;
  } catch {
    throw new ApiError(500, 'bad_response', '백업 파일을 읽지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  }
}

// ── 관리자 화면(/admin) ──────────────────────────────────────────────────

/**
 * 지금 적용 중인 메뉴 순서·숨김 — DB(bible.app_config)에 저장된 값을 모든 사용자가 함께 읽는다.
 * 값을 못 읽어도(첫 배포 직후 등) 화면이 비지 않게 기본 순서를 돌려준다.
 */
export async function getNavConfig(): Promise<NavConfig> {
  const { data, error } = await db.rpc('nav_config');
  if (error || !data || typeof data !== 'object') return DEFAULT_NAV_CONFIG;
  return navConfigOut(data);
}

/** DB 가 돌려준 메뉴 설정을 화면용 값으로 정리한다(순서·숨김·사용자 지정 이름). */
function navConfigOut(value: unknown): NavConfig {
  const row = (value ?? {}) as { order?: unknown; hidden?: unknown; labels?: unknown };
  const labels: Record<string, string> = {};
  if (row.labels && typeof row.labels === 'object') {
    for (const [key, label] of Object.entries(row.labels as Record<string, unknown>)) {
      if (typeof label === 'string' && label.trim()) labels[key] = label.trim();
    }
  }
  return {
    order: Array.isArray(row.order) ? row.order.map(String) : DEFAULT_NAV_ORDER,
    hidden: Array.isArray(row.hidden) ? row.hidden.map(String) : [],
    labels,
  };
}

/** 메뉴 순서·숨김을 저장한다(관리자만). 저장값을 정리해서 돌려받는다. */
export async function saveNavConfig(
  order: string[],
  hidden: string[],
  labels: Record<string, string> = {},
): Promise<NavConfig> {
  const { data, error } = await db.rpc('save_nav_config', {
    p_order: order,
    p_hidden: hidden,
    p_labels: labels,
  });
  if (error) fail(error, '메뉴 설정을 저장하지 못했어요.');
  return navConfigOut(data ?? { order, hidden, labels });
}

/**
 * 지금 적용 중인 테마 순서·숨김·이름 — DB(bible.app_config)에 저장된 값을 모든 사용자가 함께 읽는다.
 * 값을 못 읽어도(첫 배포 직후·로그인 전) 화면이 비지 않게 기본 목록을 돌려준다.
 */
export async function getThemeConfig(): Promise<ThemeConfig> {
  const { data, error } = await db.rpc('get_theme_config');
  if (error || !data || typeof data !== 'object') return DEFAULT_THEME_CONFIG;
  return themeConfigOut(data);
}

/** DB 가 돌려준 테마 설정을 화면용 값으로 정리한다(순서·숨김·사용자 지정 이름). */
function themeConfigOut(value: unknown): ThemeConfig {
  const row = (value ?? {}) as { order?: unknown; hidden?: unknown; names?: unknown };
  const names: Record<string, string> = {};
  if (row.names && typeof row.names === 'object') {
    for (const [key, name] of Object.entries(row.names as Record<string, unknown>)) {
      if (typeof name === 'string' && name.trim()) names[key] = name.trim();
    }
  }
  return {
    order: Array.isArray(row.order) ? row.order.map(String) : DEFAULT_THEME_ORDER,
    hidden: Array.isArray(row.hidden) ? row.hidden.map(String) : [],
    names,
  };
}

/** 테마 순서·숨김·이름을 저장한다(관리자만). 저장값을 정리해서 돌려받는다. */
export async function saveThemeConfig(
  order: string[],
  hidden: string[],
  names: Record<string, string> = {},
): Promise<ThemeConfig> {
  const { data, error } = await db.rpc('save_theme_config', {
    p_order: order,
    p_hidden: hidden,
    p_names: names,
  });
  if (error) fail(error, '테마 설정을 저장하지 못했어요.');
  return themeConfigOut(data ?? { order, hidden, names });
}

/**
 * 지금 적용 중인 사이트 표시 설정 — 닉네임 사용 여부와 테마 카드 불투명도.
 * DB(bible.app_config 의 site_display)에 저장된 값을 모든 사용자가 함께 읽는다.
 * 값을 못 읽어도(첫 배포 직후·로그인 전) 화면이 그대로 뜨게 기본값을 돌려준다.
 */
export async function getSiteDisplayConfig(): Promise<SiteDisplayConfig> {
  const { data, error } = await db.rpc('get_site_display_config');
  if (error || !data || typeof data !== 'object') return { ...DEFAULT_SITE_DISPLAY };
  return siteDisplayOut(data);
}

/** DB 가 돌려준 사이트 표시 설정을 화면용 값으로 정리한다(닉네임 사용 여부·카드 불투명도). */
function siteDisplayOut(value: unknown): SiteDisplayConfig {
  const row = (value ?? {}) as { allow_nickname?: unknown; card_opacity?: unknown };
  return normalizeSiteDisplay({
    allowNickname: row.allow_nickname !== false,
    cardOpacity: row.card_opacity ?? null,
  });
}

/** 닉네임 사용 여부와 카드 불투명도를 저장한다(관리자만). 저장값을 정리해서 돌려받는다. */
export async function saveSiteDisplayConfig(
  allowNickname: boolean,
  cardOpacity: number | null,
): Promise<SiteDisplayConfig> {
  const { data, error } = await db.rpc('save_site_display_config', {
    p_allow_nickname: allowNickname,
    p_card_opacity: cardOpacity,
  });
  if (error) fail(error, '사이트 표시 설정을 저장하지 못했어요.');
  return siteDisplayOut(data ?? { allow_nickname: allowNickname, card_opacity: cardOpacity });
}

/** 회원별 관리자 여부·직접 지정한 역할인지 — 관리자만 받을 수 있다. */
export async function getAdminFlags(): Promise<AdminFlag[]> {
  const { data, error } = await db.rpc('admin_flags');
  if (error) fail(error, '관리자 정보를 불러오지 못했어요.');
  type Row = {
    m_user_id: string;
    is_admin_member: boolean;
    is_builtin_admin: boolean;
    is_db_admin: boolean;
    role_manual: boolean;
    is_muted: boolean;
    cohort: string | null;
  };
  return ((data ?? []) as Row[]).map((row) => ({
    user_id: row.m_user_id,
    is_admin: Boolean(row.is_admin_member),
    is_builtin_admin: Boolean(row.is_builtin_admin),
    is_db_admin: Boolean(row.is_db_admin),
    role_manual: Boolean(row.role_manual),
    is_muted: Boolean(row.is_muted),
    cohort: row.cohort === '11기' || row.cohort === '12기' || row.cohort === '13기' ? row.cohort : null,
  }));
}

/** 회원 닉네임을 비워 성명 표시로 되돌린다(관리자만). */
export async function resetMemberNickname(userId: string): Promise<string> {
  const { data, error } = await db.rpc('reset_member_nickname', { p_user: userId });
  if (error) fail(error, '닉네임을 초기화하지 못했어요.');
  return typeof data === 'string' ? data : '';
}

/** 회원 글쓰기를 제한하거나 풀어 준다(관리자만, 자기 자신은 제한할 수 없다). */
export async function setMemberMuted(userId: string, muted: boolean): Promise<boolean> {
  const { data, error } = await db.rpc('set_member_muted', { p_user: userId, p_muted: muted });
  if (error) fail(error, '글쓰기 제한을 바꾸지 못했어요.');
  return Boolean(data);
}

// ── 홈 전체 공지 배너 · 게시판 익명 설정(app_config) ──────────────────

const DEFAULT_BANNER: SiteBanner = { enabled: false, title: '', body: '', tone: 'info', auto_hide_seconds: 0 };
const DEFAULT_BOARDS: BoardSettings = {
  allow_anonymous_meditation: true,
  allow_anonymous_prayer: true,
  allow_anonymous_qna: true,
};

function bannerOut(value: unknown): SiteBanner {
  if (!value || typeof value !== 'object') return { ...DEFAULT_BANNER };
  const row = value as {
    enabled?: unknown;
    title?: unknown;
    body?: unknown;
    tone?: unknown;
    auto_hide_seconds?: unknown;
  };
  const tone = row.tone === 'warm' || row.tone === 'alert' || row.tone === 'info' ? row.tone : 'info';
  const rawHide = Number(row.auto_hide_seconds);
  const autoHide = Number.isFinite(rawHide) ? Math.min(10, Math.max(0, Math.round(rawHide))) : 0;
  return {
    enabled: row.enabled === true,
    title: typeof row.title === 'string' ? row.title : '',
    body: typeof row.body === 'string' ? row.body : '',
    tone,
    auto_hide_seconds: autoHide,
  };
}

/** 홈 화면 위 전체 공지 배너 — 저장값이 없으면 꺼진 상태. */
export async function getSiteBanner(): Promise<SiteBanner> {
  const { data, error } = await db.rpc('site_banner_config');
  if (error) return { ...DEFAULT_BANNER };
  return bannerOut(data);
}

/** 공지 배너를 저장한다(관리자만). 저장된 값을 돌려받는다. */
export async function saveSiteBanner(input: SiteBanner): Promise<SiteBanner> {
  const { data, error } = await db.rpc('save_site_banner', {
    p_enabled: input.enabled,
    p_title: input.title,
    p_body: input.body,
    p_tone: input.tone,
    p_auto_hide_seconds: input.auto_hide_seconds,
  });
  if (error) fail(error, '공지 배너를 저장하지 못했어요.');
  return bannerOut(data);
}

/** 게시판별 익명 작성 허용 여부 — 저장값이 없으면 모두 허용. */
export async function getBoardSettings(): Promise<BoardSettings> {
  const { data, error } = await db.rpc('board_settings_config');
  if (error || !data || typeof data !== 'object') return { ...DEFAULT_BOARDS };
  const row = data as Record<string, unknown>;
  return {
    allow_anonymous_meditation: row.allow_anonymous_meditation !== false,
    allow_anonymous_prayer: row.allow_anonymous_prayer !== false,
    allow_anonymous_qna: row.allow_anonymous_qna !== false,
  };
}

/** 게시판별 익명 작성 허용 여부를 저장한다(관리자만). */
export async function saveBoardSettings(settings: BoardSettings): Promise<BoardSettings> {
  const { data, error } = await db.rpc('save_board_settings', {
    p_meditation: settings.allow_anonymous_meditation,
    p_prayer: settings.allow_anonymous_prayer,
    p_qna: settings.allow_anonymous_qna,
  });
  if (error) fail(error, '익명 설정을 저장하지 못했어요.');
  if (!data || typeof data !== 'object') return { ...settings };
  const row = data as Record<string, unknown>;
  return {
    allow_anonymous_meditation: row.allow_anonymous_meditation !== false,
    allow_anonymous_prayer: row.allow_anonymous_prayer !== false,
    allow_anonymous_qna: row.allow_anonymous_qna !== false,
  };
}

/** DB 관리자로 지정하거나 해제한다(관리자만, 자기 자신은 스스로 해제할 수 없다). */
export async function setDbAdmin(userId: string, admin: boolean): Promise<boolean> {
  const { data, error } = await db.rpc('set_db_admin', { p_user: userId, p_admin: admin });
  if (error) fail(error, '관리자 지정을 바꾸지 못했어요.');
  return Boolean(data);
}

/**
 * 회원 역할을 바꾼다(관리자만) — 교사 / 11기 / 12기 / 13기.
 * null 을 주면 '자동 판정'으로 되돌린다(교사 이메일 규칙 + 학번 추론).
 */
export async function setMemberRole(
  userId: string,
  role: MemberRoleChoice | null,
): Promise<{ role: string; cohort: '11기' | '12기' | '13기' | null; role_manual: boolean }> {
  const { data, error } = await db.rpc('set_member_role', { p_user: userId, p_role: role });
  if (error) fail(error, '역할을 바꾸지 못했어요.');
  const row = (data ?? {}) as { role?: unknown; cohort?: unknown; role_manual?: unknown };
  const cohort = row.cohort === '11기' || row.cohort === '12기' || row.cohort === '13기' ? row.cohort : null;
  return {
    role: typeof row.role === 'string' ? row.role : role === '교사' ? 'teacher' : 'student',
    cohort,
    role_manual: row.role_manual !== false,
  };
}

/** 회원 닉네임을 관리자가 직접 정한다(관리자만). 비우면 성명 표시로 돌아간다. */
export async function setMemberNickname(userId: string, nickname: string): Promise<string> {
  const nick = nickname.trim();
  if (nick) await checkSafety('profile', [{ field: 'nickname', text: nick }]);
  const { data, error } = await db.rpc('set_member_nickname', {
    p_user: userId,
    p_nickname: nick,
  });
  if (error) fail(error, '닉네임을 바꾸지 못했어요.');
  return typeof data === 'string' ? data : nick;
}

/** 멤버를 삭제한다(관리자만) — 앱 안의 프로필과 그 회원의 글·기록이 함께 지워진다. */
export async function deleteMember(userId: string): Promise<boolean> {
  const { data, error } = await db.rpc('delete_member', { p_user: userId });
  if (error) fail(error, '멤버를 삭제하지 못했어요.');
  return Boolean(data);
}

/** 게시글 종류 — 관리자 모드에서 숨기기·삭제에 쓴다. */
export type PostKind =
  | 'meditation'
  | 'meditation_comment'
  | 'prayer'
  | 'gratitude'
  | 'qna_question'
  | 'qna_answer';

/** 게시글을 숨기거나 숨김을 푼다(관리자만). 숨긴 글은 관리자에게만 내려간다. */
export async function setPostHidden(kind: PostKind, id: string, hidden: boolean): Promise<boolean> {
  const { data, error } = await db.rpc('set_post_hidden', {
    p_kind: kind,
    p_id: id,
    p_hidden: hidden,
  });
  if (error) fail(error, '글을 숨기지 못했어요.');
  return Boolean(data);
}

// ── 금칙어 · AI 안전 필터 (/admin → [금칙어 · 안전 필터]) ─────────────────

function safetyConfigOut(value: unknown): SafetyConfig {
  const row = (value ?? {}) as Record<string, unknown>;
  const words: string[] = [];
  if (Array.isArray(row.banned_words)) {
    for (const item of row.banned_words) {
      if (typeof item === 'string' && item.trim()) words.push(item.trim());
    }
  }
  const defaultWords: string[] = Array.isArray(row.default_banned_words)
    ? row.default_banned_words.filter((item): item is string => typeof item === 'string')
    : [];
  return {
    primary_enabled: row.primary_enabled !== false,
    ai_enabled: row.ai_enabled !== false,
    banned_words: words,
    banned_words_custom: row.banned_words_custom === true,
    ai_prompt: typeof row.ai_prompt === 'string' ? row.ai_prompt : '',
    default_ai_prompt: typeof row.default_ai_prompt === 'string' ? row.default_ai_prompt : '',
    default_banned_words: defaultWords,
  };
}

/** 금칙어·안전 필터 설정 — 관리자만 받는다. */
export async function getSafetyConfig(): Promise<SafetyConfig> {
  const { data, error } = await db.rpc('get_safety_config');
  if (error) fail(error, '안전 필터 설정을 불러오지 못했어요.');
  return safetyConfigOut(data);
}

/** 금칙어·안전 필터 설정을 저장한다(관리자만). */
export async function saveSafetyConfig(input: {
  primary_enabled: boolean;
  ai_enabled: boolean;
  banned_words: string[];
  ai_prompt: string;
}): Promise<SafetyConfig> {
  const { data, error } = await db.rpc('save_safety_config', {
    p_primary_enabled: input.primary_enabled,
    p_ai_enabled: input.ai_enabled,
    p_banned_words: input.banned_words,
    p_ai_prompt: input.ai_prompt,
  });
  if (error) fail(error, '안전 필터 설정을 저장하지 못했어요.');
  return safetyConfigOut(data);
}

/** 차단 로그 — 최신 순, 관리자만. AI 자동 숨김 기록은 target_id·auto_hidden·acknowledged 를 함께 준다. */
export async function getSafetyLogs(limit = 100): Promise<SafetyLog[]> {
  const { data, error } = await db.rpc('safety_logs_list', { p_limit: limit });
  if (error) fail(error, '차단 기록을 불러오지 못했어요.');
  type Row = {
    id: number | string;
    created_at: string;
    user_id: string | null;
    user_name: string | null;
    board: string;
    field: string | null;
    source: string;
    category: string;
    matched: string | null;
    reason: string | null;
    excerpt: string | null;
    target_id?: string | null;
    auto_hidden?: boolean | null;
    acknowledged?: boolean | null;
  };
  return ((data ?? []) as Row[]).map((row) => ({
    id: Number(row.id),
    created_at: row.created_at,
    user_id: row.user_id ?? null,
    user_name: row.user_name ?? null,
    board: row.board ?? '',
    field: row.field ?? null,
    source: row.source === 'ai' ? 'ai' : 'rule',
    category: row.category ?? '',
    matched: row.matched ?? null,
    reason: row.reason ?? null,
    excerpt: row.excerpt ?? null,
    target_id: row.target_id ?? null,
    auto_hidden: row.auto_hidden === true,
    acknowledged: row.acknowledged === true,
  }));
}

/** 관리자가 아직 확인하지 않은 AI 자동 숨김 알림 수 — 관리자 메뉴 배지에 쓴다(관리자만). */
export async function getSafetyAlertCount(): Promise<number> {
  const { data, error } = await db.rpc('safety_alert_count');
  if (error) fail(error, '자동 숨김 알림을 불러오지 못했어요.');
  return Number(data ?? 0);
}

/** AI 자동 숨김 알림 한 건을 확인 처리한다(관리자만). */
export async function acknowledgeSafetyAlert(id: number): Promise<boolean> {
  const { data, error } = await db.rpc('acknowledge_safety_alert', { p_id: id });
  if (error) fail(error, '자동 숨김 알림을 확인 처리하지 못했어요.');
  return Boolean(data);
}

/** AI 자동 숨김 알림을 모두 확인 처리한다(관리자만). 처리한 건수를 돌려준다. */
export async function acknowledgeSafetyAlerts(): Promise<number> {
  const { data, error } = await db.rpc('acknowledge_safety_alerts');
  if (error) fail(error, '자동 숨김 알림을 확인 처리하지 못했어요.');
  return Number(data ?? 0);
}

/** 차단 로그 한 건을 지운다(관리자만). */
export async function deleteSafetyLog(id: number): Promise<boolean> {
  const { data, error } = await db.rpc('delete_safety_log', { p_id: id });
  if (error) fail(error, '차단 기록을 지우지 못했어요.');
  return Boolean(data);
}

/** 차단 로그를 모두 지운다(관리자만). 지운 건수를 돌려준다. */
export async function clearSafetyLogs(): Promise<number> {
  const { data, error } = await db.rpc('clear_safety_logs');
  if (error) fail(error, '차단 기록을 모두 지우지 못했어요.');
  return Number(data ?? 0);
}

/** 서버 함수(bible-fn)의 AI 연결 상태 — 토큰·키 값은 받지 않고 연결 여부만 본다. */
export async function getSafetyServerStatus(): Promise<SafetyServerStatus> {
  try {
    const { data, error } = await db.functions.invoke('bible-fn/moderation/status', { method: 'GET' });
    if (error || !data || typeof data !== 'object') {
      return { ok: false, hub_ai: false, openai: false, gemini: false, provider: null };
    }
    const row = data as { hub_ai?: unknown; openai?: unknown; gemini?: unknown; provider?: unknown };
    const provider = row.provider === 'hub-ai' || row.provider === 'openai' || row.provider === 'gemini' ? row.provider : null;
    return {
      ok: true,
      hub_ai: row.hub_ai === true,
      openai: row.openai === true,
      gemini: row.gemini === true,
      provider,
    };
  } catch {
    return { ok: false, hub_ai: false, openai: false, gemini: false, provider: null };
  }
}

// ── 기도 나눔 ──────────────────────────────────────────────────────────

/** 기도제목 한 줄 — 서버의 함수(bible.prayer_feed)가 작성자 정보를 가려서 돌려준다. */
type PrayerRow = {
  id: string;
  /** 익명 글은 다른 사람에게 null 로 온다(본인·시스템 관리자에게만 채워진다). */
  author_id: string | null;
  author_name: string;
  author_avatar_url: string | null;
  author_role: string;
  mine: boolean;
  title: string;
  body: string;
  is_anonymous: boolean;
  support_count: number;
  supported: boolean;
  created_at: string;
  updated_at: string;
  edited_count: number;
  is_hidden: boolean;
};

function prayerOut(row: PrayerRow): PrayerRequest {
  return {
    id: row.id,
    author: {
      id: row.author_id ?? '',
      display_name: row.author_name,
      nickname: null,
      avatar_url: row.author_avatar_url,
      role: row.author_role,
    },
    title: row.title,
    body: row.body,
    is_anonymous: row.is_anonymous,
    support_count: Number(row.support_count ?? 0),
    supported: Boolean(row.supported),
    mine: Boolean(row.mine),
    created_at: row.created_at,
    updated_at: row.updated_at,
    edited: Number(row.edited_count ?? 0) > 0,
    is_hidden: Boolean(row.is_hidden),
  };
}

async function prayerRow(prayerId: string): Promise<PrayerRow> {
  const { data, error } = await db.rpc('prayer_feed').select('*').eq('id', prayerId).maybeSingle();
  if (error) fail(error, '기도 제목을 불러오지 못했어요.');
  if (!data) throw new ApiError(404, 'prayer_not_found', '기도 제목을 찾을 수 없어요.');
  return data as PrayerRow;
}

// 제목과 내용을 나누지 않는다 — 쓴 글 전체가 body 이고 title 은 빈 값으로 둔다.
// (2026-12-17 이전에 쓴 글은 title·body 가 따로 남아 있고, 화면에서 합쳐서 보여 준다.)
function cleanPrayer(input: PrayerInput) {
  const body = input.body.trim();
  if (!body) throw new ApiError(400, 'empty_body', '기도제목을 적어 주세요.');
  if (body.length > MAX_PRAYER_BODY) {
    throw new ApiError(400, 'body_too_long', tpl`기도제목은 ${MAX_PRAYER_BODY}자까지 쓸 수 있어요.`);
  }
  return {
    title: '',
    body,
    is_anonymous: Boolean(input.is_anonymous),
  };
}

// ── 성경 Q&A ────────────────────────────────────────────────────────────

type QnaQuestionRow = {
  id: string;
  author_id: string | null;
  author_name: string;
  author_avatar_url: string | null;
  author_role: string;
  mine: boolean;
  title: string;
  body: string;
  verse_ref: string | null;
  is_anonymous: boolean;
  is_resolved: boolean;
  answer_count: number;
  created_at: string;
  updated_at: string;
  edited_count: number;
  is_hidden: boolean;
};

type QnaAnswerRow = {
  id: string;
  question_id: string;
  author_id: string | null;
  author_name: string;
  author_avatar_url: string | null;
  author_role: string;
  is_teacher_answer: boolean;
  mine: boolean;
  body: string;
  is_anonymous: boolean;
  like_count: number | null;
  liked_by_me: boolean | null;
  created_at: string;
  updated_at: string;
  edited_count: number;
  is_hidden: boolean;
};

function qnaQuestionOut(row: QnaQuestionRow): QnaQuestion {
  return {
    id: row.id,
    author: {
      id: row.author_id ?? '',
      display_name: row.author_name,
      nickname: null,
      avatar_url: row.author_avatar_url,
      role: row.author_role,
    },
    title: row.title,
    body: row.body,
    verse_ref: row.verse_ref,
    is_anonymous: row.is_anonymous,
    is_resolved: row.is_resolved,
    answer_count: Number(row.answer_count ?? 0),
    mine: Boolean(row.mine),
    created_at: row.created_at,
    updated_at: row.updated_at,
    edited: Number(row.edited_count ?? 0) > 0,
    is_hidden: Boolean(row.is_hidden),
  };
}

function qnaAnswerOut(row: QnaAnswerRow): QnaAnswer {
  return {
    id: row.id,
    question_id: row.question_id,
    author: {
      id: row.author_id ?? '',
      display_name: row.author_name,
      nickname: null,
      avatar_url: row.author_avatar_url,
      role: row.author_role,
    },
    is_teacher_answer: Boolean(row.is_teacher_answer),
    is_anonymous: row.is_anonymous,
    body: row.body,
    mine: Boolean(row.mine),
    like_count: Number(row.like_count ?? 0),
    liked_by_me: Boolean(row.liked_by_me),
    created_at: row.created_at,
    updated_at: row.updated_at,
    edited: Number(row.edited_count ?? 0) > 0,
    is_hidden: Boolean(row.is_hidden),
  };
}

async function qnaQuestionRow(questionId: string): Promise<QnaQuestionRow> {
  const { data, error } = await db
    .rpc('qna_question_feed')
    .select('*')
    .eq('id', questionId)
    .maybeSingle();
  if (error) fail(error, '질문을 불러오지 못했어요.');
  if (!data) throw new ApiError(404, 'question_not_found', '질문을 찾을 수 없어요.');
  return data as QnaQuestionRow;
}

function cleanQuestion(input: QnaQuestionInput) {
  const title = input.title.trim();
  const body = input.body.trim();
  if (!title) throw new ApiError(400, 'empty_title', '질문 제목을 적어 주세요.');
  if (title.length > MAX_QNA_TITLE) {
    throw new ApiError(400, 'title_too_long', tpl`제목은 ${MAX_QNA_TITLE}자까지 쓸 수 있어요.`);
  }
  if (!body) throw new ApiError(400, 'empty_body', '질문 내용을 적어 주세요.');
  if (body.length > MAX_QNA_BODY) {
    throw new ApiError(400, 'body_too_long', tpl`질문 내용은 ${MAX_QNA_BODY}자까지 쓸 수 있어요.`);
  }
  const verseRef = (input.verse_ref ?? '').trim();
  return {
    title,
    body,
    verse_ref: verseRef ? verseRef.slice(0, 60) : null,
    // 질문은 익명이 기본 — 실명을 고르면 false 로 온다.
    is_anonymous: input.is_anonymous ?? true,
  };
}

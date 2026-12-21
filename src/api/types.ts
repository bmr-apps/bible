/** 백엔드 `/api/v1` 응답 타입 (snake_case). */

export interface User {
  id: string;
  email: string;
  display_name: string;
  /** 홈 인사·친구 목록에 쓰는 닉네임. 비어 있으면 성명(display_name)을 그대로 쓴다. */
  nickname: string | null;
  avatar_url: string | null;
  role: "student" | "teacher" | "admin" | string;
  checklist_visibility: "school" | "private" | string;
  /** 참이면 다른 사람에게 팔로워·팔로잉 숫자를 감춘다(본인에게는 그대로). */
  hide_follow_counts: boolean;
  /** 참이면 읽기표 위 카드에 66권 완독 현황(N / 66권 + 66권 칩)을 보여 준다(기본값 거짓). */
  show_completed_books: boolean;
  /** 관리자가 글쓰기를 제한했는지 — 참이면 새 글·댓글·메시지를 쓸 수 없다. */
  is_muted: boolean;
  is_active: boolean;
  created_at: string;
  last_login_at: string | null;
}

export interface ProgressBucket {
  completed: number;
  total: number;
  percent: number;
}

export interface BookProgress {
  book_id: string;
  name_ko: string;
  testament: "old" | "new";
  canonical_order: number;
  chapter_count: number;
  completed_count: number;
  percent: number;
}

export interface NextChapter {
  book_id: string;
  book_name: string;
  chapter_number: number;
}

export interface Progress {
  total: ProgressBucket;
  old: ProgressBucket;
  new: ProgressBucket;
  by_book: BookProgress[];
  last_completed_at: string | null;
  next_chapter: NextChapter | null;
}

export interface Book {
  id: string;
  canonical_code: string;
  name_ko: string;
  /** 영어 이름 — 영어 화면·영문 본문에 쓴다. */
  name_en: string;
  testament: "old" | "new";
  canonical_order: number;
  chapter_count: number;
  completed_count: number;
  completed_chapters: number[];
}

export interface BookList {
  total: number;
  chapters_total: number;
  old_books: number;
  new_books: number;
  items: Book[];
}

export interface Translation {
  code: string;
  name: string;
  source: string | null;
  rights_status: string;
  /** 화면에 그대로 보여 줄 저작권 문구 (승인된 번역본만). */
  copyright: string | null;
}

export interface ChapterItem {
  chapter_number: number;
  completed: boolean;
  content_status: "available" | "unavailable";
}

export interface ChapterList {
  book: Book;
  translation: Translation;
  items: ChapterItem[];
}

export interface Verse {
  verse: number;
  text: string;
  /** 인쇄본에서 두 절을 합쳐 찍은 경우의 표기(예: "18-19"). 보통은 없음. */
  label?: string | null;
}

export interface ChapterContent {
  book: Book;
  chapter_number: number;
  translation: Translation;
  status: "available" | "unavailable";
  reason: string | null;
  message: string | null;
  content: { verses: Verse[] } | null;
}

export interface Completion {
  book_id: string;
  book_name: string;
  chapter_number: number;
  completed_at: string;
}

export interface CompletionList {
  total: number;
  chapters_total: number;
  items: Completion[];
}

export interface CompletionWrite {
  created: boolean;
  completion: Completion;
  progress: ProgressBucket;
}

export interface CompletionDelete {
  deleted: boolean;
  progress: ProgressBucket;
}

export interface GoalScopePoint {
  book_id: string;
  book_name: string;
  chapter: number;
}

/** 목표 대상 성경 범위. preset: all(전체) / old(구약) / new(신약) / custom(직접). */
export interface GoalScope {
  preset: "all" | "old" | "new" | "custom" | string;
  book_ids: string[];
  start: GoalScopePoint | null;
  end: GoalScopePoint | null;
  book_count: number;
  chapters_total: number;
  label: string;
}

export interface GoalScopeInput {
  preset: "all" | "old" | "new" | "custom";
  book_ids?: string[];
  start?: { book_id: string; chapter: number } | null;
  end?: { book_id: string; chapter: number } | null;
}

export interface Goal {
  id: string;
  title: string;
  goal_type: string;
  start_date: string;
  end_date: string;
  status: "active" | "completed" | "archived";
  completed_chapters: number;
  chapters_total: number;
  percent: number;
  days_left: number;
  scope: GoalScope;
  scope_label: string;
  /** 참 — 수락한 참여자(멤버)도 자기 친구를 초대할 수 있다. */
  allow_member_invite: boolean;
  /** 거짓 — 이 목표 카드에 전용 채팅방을 보여 주지 않는다. */
  enable_chat: boolean;
  created_at: string;
  updated_at: string;
}

export interface GoalList {
  items: Goal[];
}

export interface Me {
  user: User;
  progress: Progress;
  active_goal: Goal | null;
}

/** 로그인 응답 — 사용자 정보와, 쿠키가 막히는 브라우저에서도 쓸 세션 토큰. */
export interface SessionUser extends User {
  session_token: string;
}

// ── 2단계 공동체 ────────────────────────────────────────────────────────

export interface PublicUser {
  id: string;
  display_name: string;
  /** 닉네임이 있으면 친구 목록에 '닉네임(성명)'으로 보여 준다. */
  nickname: string | null;
  avatar_url: string | null;
  role: string;
  /** 그 사람이 66권 완독 현황을 켜 두었는지 — 켠 사람의 읽기표에만 칩을 보여 준다(모르면 없음=숨김). */
  show_completed_books?: boolean;
}

// ── 관리자 화면 ──────────────────────────────────────────────────────────

/** 로그인한 사람이 앱 관리자인지 — DB(bible.is_admin())가 정한다. */
export interface AdminState {
  admin: boolean;
}

/** 회원 한 명의 관리자 여부와, 역할을 관리자가 직접 정했는지. */
export interface AdminFlag {
  user_id: string;
  is_admin: boolean;
  /** 앱에 해시로 박아 둔 기본 관리자(해제 불가). */
  is_builtin_admin: boolean;
  /** 관리자 화면에서 지정한 DB 관리자. */
  is_db_admin: boolean;
  /** 로그인 자동 판정 대신 관리자가 직접 정한 역할. */
  role_manual: boolean;
  /** 관리자가 글쓰기를 제한한 회원인지. */
  is_muted: boolean;
  /** 관리자가 직접 정한 기수(11기·12기·13기). 교사이거나 아직 안 정했으면 null. */
  cohort: "11기" | "12기" | "13기" | null;
}

/** 홈 화면 위에 띄우는 전체 공지 배너 — 관리자 화면에서 정한다. */
export interface SiteBanner {
  enabled: boolean;
  title: string;
  body: string;
  /** info(안내) · warm(따뜻한 소식) · alert(꼭 봐야 할 일) */
  tone: "info" | "warm" | "alert";
  /** 홈에서 자동으로 사라지는 시간(초). 0이면 계속 띄운다(기본값), 1~10이면 그 초 뒤 부드럽게 사라진다. */
  auto_hide_seconds: number;
}

/** 게시판별 익명 작성 허용 여부 — 기본값은 모두 허용. */
export interface BoardSettings {
  allow_anonymous_meditation: boolean;
  allow_anonymous_prayer: boolean;
  allow_anonymous_qna: boolean;
}

/** 금칙어·AI 안전 필터 설정 (/admin → [금칙어 · 안전 필터]). */
export interface SafetyConfig {
  /** 1차 금칙어·우회 패턴 필터를 켤지. */
  primary_enabled: boolean;
  /** 2차 AI 문맥 검사를 켤지. */
  ai_enabled: boolean;
  /** 지금 쓰는 금칙어 전체 목록(정규화된 모양). */
  banned_words: string[];
  /** 관리자가 따로 고친 목록인지(거짓이면 기본 목록). */
  banned_words_custom: boolean;
  /** 2차 AI 판정 프롬프트 — 지금 적용 중인 문장. */
  ai_prompt: string;
  /** 기본 AI 프롬프트 — 되돌리기에 쓴다. */
  default_ai_prompt: string;
  /** 기본 금칙어 목록 — 되돌리기에 쓴다. */
  default_banned_words: string[];
}

/** 서버 함수(bible-fn)가 보고하는 AI 연결 상태(공용 AI 토큰 또는 OpenAI·Gemini 키). */
export interface SafetyServerStatus {
  /** 서버 함수에 닿았는지. */
  ok: boolean;
  /** BMR APPS 허브 공용 AI(hub-ai) 토큰이 있는지. */
  hub_ai: boolean;
  openai: boolean;
  gemini: boolean;
  provider: "hub-ai" | "openai" | "gemini" | null;
}

/** 차단 로그 한 건 — 누가, 어느 게시판에서, 어떤 사유/표현으로 막혔는지. */
export interface SafetyLog {
  id: number;
  created_at: string;
  user_id: string | null;
  user_name: string | null;
  board: string;
  field: string | null;
  source: "rule" | "ai" | string;
  category: string;
  matched: string | null;
  reason: string | null;
  excerpt: string | null;
  /** AI 가 자동 숨김 처리한 글·댓글의 id(저장 전에 막힌 시도는 null). */
  target_id: string | null;
  /** AI 문맥 검사로 글을 자동 숨김(is_hidden=true) 처리한 기록인지. */
  auto_hidden: boolean;
  /** 관리자가 자동 숨김 알림을 확인했는지. */
  acknowledged: boolean;
}

export interface UserCard extends PublicUser {
  checklist_visibility: "school" | "private" | string;
  /** 이 사람이 팔로우 수 감추기를 켜 두었는지. */
  hide_follow_counts: boolean;
  is_following: boolean;
  is_followed_by: boolean;
  /** 기수·교사 구분 — 명단(listMembers)·검색에서 채운다. 알 수 없으면 null. */
  cohort?: "11기" | "12기" | "13기" | "교사" | null;
}

export interface UserSearchItem extends UserCard {
  progress: ProgressBucket | null;
}

export interface UserSearch {
  query: string;
  items: UserSearchItem[];
}

export interface FollowState {
  user_id: string;
  following: boolean;
  follower_count: number;
}

export interface FollowList {
  following: UserCard[];
  followers: UserCard[];
}

export interface PublicProfile {
  user: UserCard;
  /** 상대가 팔로우 수 감추기를 켜 두었으면 null(내 프로필에서는 항상 숫자). */
  follower_count: number | null;
  following_count: number | null;
  follow_counts_hidden: boolean;
  progress: Progress | null;
  can_view_checklist: boolean;
}

export interface PublicChecklist {
  user: PublicUser;
  progress: Progress;
  items: Book[];
}

export interface Message {
  id: string;
  conversation_id: string;
  sender_id: string;
  mine: boolean;
  body: string;
  created_at: string;
}

export interface LastMessage {
  id: string;
  sender_id: string;
  mine: boolean;
  body: string;
  created_at: string;
}

export interface Conversation {
  id: string;
  partner: PublicUser;
  last_message: LastMessage | null;
  unread_count: number;
  created_at: string;
  updated_at: string;
}

export interface ConversationList {
  items: Conversation[];
  unread_total: number;
}

export interface MessageList {
  conversation_id: string;
  partner: PublicUser;
  items: Message[];
  has_more: boolean;
}

export interface GoalSummary {
  id: string;
  title: string;
  start_date: string;
  end_date: string;
  status: string;
  /** 읽을 범위 — 예: '시편 1장 ~ 잠언 31장 · 2권 182장' */
  scope_label: string;
  chapters_total: number;
  /** 참 — 수락한 참여자(멤버)도 자기 친구를 초대할 수 있다. */
  allow_member_invite?: boolean;
  /** 거짓 — 이 목표 카드에 전용 채팅방을 보여 주지 않는다. */
  enable_chat?: boolean;
}

export interface Invitation {
  id: string;
  goal: GoalSummary;
  inviter: PublicUser;
  invitee: PublicUser;
  message: string | null;
  status: "pending" | "accepted" | "declined" | "cancelled";
  created_at: string;
  responded_at: string | null;
}

export interface InvitationList {
  items: Invitation[];
}

export interface GoalParticipant {
  user: PublicUser;
  status: "owner" | "pending" | "accepted" | "declined" | "cancelled";
  completed_chapters: number;
  chapters_total: number;
  percent: number;
  /** 이 사람을 초대한 사람 — 내가 보낸 제안만 화면에서 취소할 수 있게 한다. */
  inviter_id?: string;
}

export interface GoalParticipants {
  goal: Goal;
  owner: PublicUser;
  /** 목표를 만든 사람(리더) 본인의 달성률 — 팀 평균을 낼 때 쓴다. */
  owner_progress: Pick<GoalParticipant, "completed_chapters" | "chapters_total" | "percent">;
  participants: GoalParticipant[];
}

export interface GoalMessage {
  id: string;
  goal_id: string;
  sender_id: string;
  sender_name: string;
  mine: boolean;
  body: string;
  created_at: string;
}

export interface GoalChat {
  goal_id: string;
  items: GoalMessage[];
  members: PublicUser[];
  server_time: string;
}

/** 내가 수락해 함께 읽고 있는 남의 목표. */
export interface JoinedGoal {
  goal: GoalSummary;
  owner: PublicUser;
  completed_chapters: number;
  chapters_total: number;
  percent: number;
  scope_label: string;
}

export interface JoinedGoalList {
  items: JoinedGoal[];
}

/** 친구들 탭 기본 명단. */
export interface UserList {
  total: number;
  items: UserSearchItem[];
}

/** 한 권 전체 읽음/해제 결과. */
export interface BookBulk {
  book_id: string;
  book_name: string;
  read: boolean;
  changed: number;
  completed_chapters: number[];
  progress: ProgressBucket;
}

// ── 한줄감사 · 감사챌린지 ───────────────────────────────────────────────

export interface GratitudeEntry {
  id: string;
  user: PublicUser;
  body: string;
  /** 그날 그 사람이 남긴 순서 — 1번째 감사, 2번째 감사… */
  index: number;
  mine: boolean;
  created_at: string;
  updated_at: string;
  /** 작성 뒤 고친 적이 있는지 */
  edited: boolean;
}

/** 한 사람의 하루(한국 시간) 한줄감사 묶음. */
export interface GratitudeDay {
  date: string;
  user: PublicUser | null;
  items: GratitudeEntry[];
  total: number;
}

export interface GratitudeRankItem {
  rank: number;
  user: PublicUser;
  count: number;
  last_created_at: string;
}

/** 오늘(KST) 한줄감사 순위(오늘의 감사 TOP) — 1개 이상 남긴 사람만. */
export interface GratitudeChallenge {
  date: string;
  server_time: string;
  participant_count: number;
  entry_count: number;
  items: GratitudeRankItem[];
}

/** 내가 지난 날 남긴 한줄감사 — 본인만 본다. */
export interface GratitudeHistoryDay {
  date: string;
  items: GratitudeEntry[];
  total: number;
}

// ── 묵상 나눔 ────────────────────────────────────────────────────────────

export interface MeditationPost {
  id: string;
  author: PublicUser;
  /** 읽은 말씀 — 고르지 않았으면 null */
  book_id: string | null;
  book_name: string | null;
  chapter_number: number | null;
  /** 읽은 말씀 시작 절 — 장만 골랐으면 null */
  verse_start: number | null;
  /** 읽은 말씀 끝 절 — 한 절이면 verse_start 와 같다 */
  verse_end: number | null;
  title: string;
  body: string;
  mine: boolean;
  /** 나만 보기 — 글쓴이에게만 보인다(관리자 포함 다른 사람에게는 내려가지 않는다). */
  is_private: boolean;
  /** 익명으로 올린 글 — 작성자 이름이 '익명'으로 가려진다(관리자에게는 '익명 (실명)'). */
  is_anonymous: boolean;
  like_count: number;
  /** 내가 공감(하트)을 눌렀는지 */
  liked: boolean;
  comment_count: number;
  created_at: string;
  updated_at: string;
  edited: boolean;
  /** 관리자가 숨긴 글 — 관리자에게만 내려오고, 앱은 관리자 모드에서만 보여 준다. */
  is_hidden: boolean;
}

export interface MeditationComment {
  id: string;
  /** 익명 댓글은 id 가 빈 문자열 — 화면에서 이름을 누를 수 없게 하려는 표시다. */
  author: PublicUser;
  body: string;
  mine: boolean;
  /** 익명으로 남긴 댓글 — 작성자 이름이 '익명'으로 가려진다(관리자에게는 '익명 (실명)'). */
  is_anonymous: boolean;
  created_at: string;
  is_hidden: boolean;
}

export interface MeditationList {
  total: number;
  items: MeditationPost[];
}

export interface MeditationPostDetail extends MeditationPost {
  comments: MeditationComment[];
}

export interface MeditationInput {
  title: string;
  body: string;
  book_id?: string | null;
  chapter_number?: number | null;
  verse_start?: number | null;
  verse_end?: number | null;
  /** 나만 보기로 올릴지(기본값 거짓 = 전체 공개) */
  is_private?: boolean;
  /** 익명으로 올릴지(기본값 거짓) */
  is_anonymous?: boolean;
}

/** 묵상 글에 함께 보여 줄 본문(개역개정) — 5절 이하면 자동으로 펼친다. */
export interface PassageVerse {
  verse: number;
  text: string;
  /** 합절 표기(예: "18-19") */
  label: string | null;
}

export interface Passage {
  book_name: string;
  chapter_number: number;
  verse_start: number;
  verse_end: number;
  verses: PassageVerse[];
  /** 저작권 표기 (재)대한성서공회 */
  copyright: string | null;
}

// ── 친구 응원(👏) ───────────────────────────────────────────────────────

export interface CheerItem {
  id: string;
  sender: PublicUser;
  created_at: string;
}

export interface TodayCheers {
  date: string;
  /** 오늘 나에게 응원을 보낸 사람들 */
  received: CheerItem[];
  /** 오늘 내가 응원을 보낸 사람 id */
  sent_to: string[];
}

// ── 오늘 함께 나눈 한줄감사(전체/팔로잉 필터) ──────────────────────────────

export interface GratitudeFeedItem {
  id: string;
  user: PublicUser;
  body: string;
  created_at: string;
  /** 오늘(한국 시간) 전체 멤버 가운데 몇 번째 감사인지 — 오래된 것이 1번째. */
  index: number;
  /** 내가 쓴 감사인지 */
  mine: boolean;
  /** 관리자가 숨긴 감사 — 관리자에게만 내려온다. */
  is_hidden: boolean;
}

export interface GratitudeFeed {
  date: string;
  /** 오늘 전체 멤버가 남긴 감사 수(내 것 포함) */
  total: number;
  items: GratitudeFeedItem[];
}

// ── 기도 나눔 ────────────────────────────────────────────────────────────

export interface PrayerRequest {
  id: string;
  /** 익명 글은 id 가 빈 문자열 — 화면에서 이름을 누를 수 없게 하려는 표시다. */
  author: PublicUser;
  /** 2026-12-17 이전에 쓴 글의 제목 — 이제는 빈 값이고, 화면은 title+body를 합쳐 보여 준다. */
  title: string;
  body: string;
  /** 익명으로 올린 글 — 작성자 이름이 '익명'으로 가려진다(관리자에게는 '익명 (실명)'). */
  is_anonymous: boolean;
  /** 함께 기도했어요 참여 수 */
  support_count: number;
  /** 내가 함께 기도했는지 */
  supported: boolean;
  mine: boolean;
  created_at: string;
  updated_at: string;
  edited: boolean;
  is_hidden: boolean;
}

export interface PrayerList {
  total: number;
  items: PrayerRequest[];
}

export interface PrayerInput {
  /** 기도제목 한 덩어리 — 제목과 내용을 나누지 않는다(2026-12-17 개편). */
  body: string;
  is_anonymous?: boolean;
}

// ── 성경 Q&A ─────────────────────────────────────────────────────────────

export interface QnaQuestion {
  id: string;
  author: PublicUser;
  title: string;
  body: string;
  /** 관련 성경 장・절 태그(선택) — 예: '요한복음 3:16' */
  verse_ref: string | null;
  is_anonymous: boolean;
  is_resolved: boolean;
  answer_count: number;
  mine: boolean;
  created_at: string;
  updated_at: string;
  edited: boolean;
  is_hidden: boolean;
}

export interface QnaAnswer {
  id: string;
  question_id: string;
  author: PublicUser;
  is_teacher_answer: boolean;
  is_anonymous: boolean;
  body: string;
  mine: boolean;
  /** 이 답변을 누가 눌렀는지는 주지 않고 수만 준다. */
  like_count: number;
  liked_by_me: boolean;
  created_at: string;
  updated_at: string;
  edited: boolean;
  is_hidden: boolean;
}

export interface QnaQuestionList {
  total: number;
  items: QnaQuestion[];
}

export interface QnaQuestionDetail {
  question: QnaQuestion;
  answers: QnaAnswer[];
}

export interface QnaQuestionInput {
  title: string;
  body: string;
  verse_ref?: string | null;
  is_anonymous?: boolean;
}

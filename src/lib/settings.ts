// 앱 설정 — 테마·언어·읽기 화면·알림. 값은 이 브라우저에만 저장한다(store.js 가 'bible:' 를 붙인다).
import { local } from "../store.js";
import type { Lang } from "./i18n";

export const APP_VERSION = "2026.12.17";

export const THEMES = [
  { id: "default", name: "Sage", desc: "선명한 세이지그린 · 또렷한 대비" },
  { id: "classic", name: "Navy", desc: "흰 배경 · 차분한 네이비" },
  { id: "dark", name: "Dark", desc: "어두운 배경, 눈이 편하게" },
  { id: "night", name: "Space", desc: "별이 반짝이는 우주, 별빛 골드" },
  { id: "pastel", name: "Yellow", desc: "흰 꽃과 별, 포근한 노랑" },
  { id: "sky", name: "Sky", desc: "하얀 구름과 별, 맑은 하늘색" },
  { id: "pink", name: "Pink", desc: "연분홍 편지지, 손그림 크레용 하트" },
  { id: "starry", name: "Night", desc: "보라빛 별밤과 소나무 실루엣" },
  { id: "cross", name: "Cross", desc: "따뜻한 나무 책상 위 성경과 십자가" },
  { id: "sea", name: "Emerald", desc: "맑은 청록 바다와 하얀 모래사장" },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];

/* 테마 목록도 관리자가 정한다 — /admin 의 [테마 설정]에서 순서를 바꾸고, 이름을 고치고, 숨긴다.
   저장은 DB(bible.app_config)에 하고 모든 사용자가 같은 목록을 함께 쓴다.
   이 파일은 기본값(위 THEMES)과 화면이 쓸 정리 규칙만 들고 있다. */

/** 테마 열쇠 10가지 — DB(bible.theme_keys())와 같은 순서로 적는다. */
export const DEFAULT_THEME_ORDER: string[] = THEMES.map((item) => item.id);

/** DB 에 함께 저장되는 테마 설정 — 순서·숨김·관리자가 정한 이름. */
export type ThemeConfig = {
  order: string[];
  hidden: string[];
  /** 테마 열쇠 → 관리자가 정한 이름. 비어 있으면 기본 이름을 쓴다. */
  names?: Record<string, string>;
};

export const DEFAULT_THEME_CONFIG: ThemeConfig = {
  order: DEFAULT_THEME_ORDER,
  hidden: [],
  names: {},
};

/** 설정 창에 그릴 테마 한 칸. */
export type ThemeOption = {
  id: ThemeId;
  name: string;
  desc: string;
};

const KNOWN_THEMES = new Set<string>(DEFAULT_THEME_ORDER);

/** DB 에서 온 값을 화면이 쓸 수 있게 정리한다 — 모르는 열쇠는 버리고, 빠진 테마는 뒤에 붙이며,
 *  모두 숨겨지는 경우는 없게 한다(맨 앞 기본 테마는 늘 남긴다). */
export function normalizeThemeConfig(config: ThemeConfig | null | undefined): {
  order: ThemeId[];
  hidden: Set<ThemeId>;
  names: Record<string, string>;
} {
  const seen = new Set<ThemeId>();
  const order: ThemeId[] = [];
  for (const key of config?.order ?? []) {
    if (!KNOWN_THEMES.has(key) || seen.has(key as ThemeId)) continue;
    seen.add(key as ThemeId);
    order.push(key as ThemeId);
  }
  for (const key of DEFAULT_THEME_ORDER) {
    if (!seen.has(key as ThemeId)) order.push(key as ThemeId);
  }
  const hidden = new Set<ThemeId>();
  for (const key of config?.hidden ?? []) {
    if (KNOWN_THEMES.has(key)) hidden.add(key as ThemeId);
  }
  // 최소 한 가지 테마는 보여야 한다 — 전부 숨기려 하면 기본 테마를 남긴다.
  if (order.every((key) => hidden.has(key))) hidden.delete("default");
  const names: Record<string, string> = {};
  for (const [key, value] of Object.entries(config?.names ?? {})) {
    if (!KNOWN_THEMES.has(key)) continue;
    const text = String(value ?? "").trim().slice(0, 20);
    if (text) names[key] = text;
  }
  return { order, hidden, names };
}

/** 설정 창에 보일 테마 — 관리자가 숨긴 것은 빼고, 정한 순서·이름으로. */
export function visibleThemes(config: ThemeConfig | null | undefined): ThemeOption[] {
  const { order, hidden, names } = normalizeThemeConfig(config);
  const items: ThemeOption[] = [];
  for (const key of order) {
    if (hidden.has(key)) continue;
    const theme = THEMES.find((item) => item.id === key);
    if (!theme) continue;
    items.push({ id: theme.id, name: names[key] || theme.name, desc: theme.desc });
  }
  return items;
}

/** 테마 열쇠 하나의 기본 모습 — 관리자가 이름을 바꿨는지와 상관없이 원래 이름·설명. */
export function themeById(id: string) {
  return THEMES.find((item) => item.id === id);
}

/** 예전 이름으로 저장된 테마를 지금 이름으로 옮긴다.
 *  'vivid'(선명한 기본)는 새 기본 테마가 되었고, 'default'(연한 세이지)는 없어졌다.
 *  두 값 모두 새 기본 테마로 자연스럽게 이어진다. */
const THEME_ALIASES: Record<string, ThemeId> = {
  vivid: "default",
  sage: "default",
  ivory: "default",
};

export function normalizeTheme(value: unknown): ThemeId {
  const raw = typeof value === "string" ? value : "";
  const mapped = THEME_ALIASES[raw] ?? raw;
  return THEMES.some((item) => item.id === mapped) ? (mapped as ThemeId) : "default";
}

export const READER_SIZES = [
  { id: "sm", name: "작게", px: 16 },
  { id: "md", name: "보통", px: 18 },
  { id: "lg", name: "크게", px: 21 },
  { id: "xl", name: "아주 크게", px: 24 },
] as const;

export type ReaderSize = (typeof READER_SIZES)[number]["id"];

/** 성경 본문 글씨체 — 읽기 화면 본문과 묵상 나눔의 자동 본문 박스에 함께 쓰인다. */
export const READER_FONTS = [
  { id: "myeongjo", name: "기본 명조", desc: "차분한 명조체 (나눔명조)", sample: "태초에 하나님이" },
  {
    id: "nanumround",
    name: "나눔스퀘어라운드",
    desc: "둥글고 부드러운 고딕",
    sample: "태초에 하나님이",
  },
  { id: "pretendard", name: "프리텐다드", desc: "깔끔한 현대 고딕", sample: "태초에 하나님이" },
  { id: "malgun", name: "맑은 고딕", desc: "익숙하고 편한 정석 고딕", sample: "태초에 하나님이" },
] as const;

export type ReaderFont = (typeof READER_FONTS)[number]["id"];

/* 알림 설정 9가지 — 기도 나눔·성경 Q&A·친구 응원까지 새 화면을 모두 담는다.
   순서는 '읽기 → 나눔 → 사람' 흐름: 매일 리마인더, 한줄감사, 묵상 나눔, 팔로잉 새 묵상,
   기도 나눔, 성경 Q&A, 함께 읽기 초대, 1:1 메시지, 친구 응원. */
export const NOTIFY_ITEMS = [
  { id: "reminder", name: "오늘의 성경읽기 리마인더", desc: "지정한 시각에 하루 한 번" },
  { id: "gratitude", name: "한줄감사", desc: "오늘의 감사 TOP, 새 감사" },
  { id: "meditation", name: "묵상 나눔", desc: "새 글·댓글·공감" },
  { id: "following", name: "팔로잉 새 묵상", desc: "내가 팔로우한 사람의 새 묵상" },
  { id: "prayer", name: "기도 나눔", desc: "새 기도 제목" },
  { id: "qna", name: "성경 Q&A", desc: "새 질문과 내 질문에 달린 답변" },
  { id: "goal", name: "함께 읽기 초대", desc: "목표 초대와 참여 소식" },
  { id: "message", name: "1:1 메시지", desc: "받은 메시지와 멤버 소식" },
  { id: "cheer", name: "친구 응원", desc: "오늘 친구가 나에게 보낸 응원" },
] as const;

export type NotifyId = (typeof NOTIFY_ITEMS)[number]["id"];

/** 본문 줄간격(배율) — 설정 슬라이더로 1.5 ~ 2.5 사이를 고른다. */
export const READER_LINE = {
  min: 1.5,
  max: 2.5,
  step: 0.05,
  /** 예전 기본값 */
  def: 1.95,
  /** 예전 '줄간격 넉넉하게' 를 켠 사람에게 이어 줄 값 */
  roomy: 2.35,
} as const;

export function clampLineHeight(value: unknown): number {
  const number = Number(value);
  if (!Number.isFinite(number)) return READER_LINE.def;
  const clamped = Math.min(READER_LINE.max, Math.max(READER_LINE.min, number));
  // 0.05 단위로 맞춘다(슬라이더 step 과 같은 값).
  return Math.round(clamped * 20) / 20;
}

export type ReaderPrefs = {
  size: ReaderSize;
  /** 성경 본문 글씨체 */
  font: ReaderFont;
  /** 본문 줄간격 배율(1.5 ~ 2.5) */
  lineHeight: number;
};

export type AppSettings = {
  theme: ThemeId;
  /** 화면 언어 — 'ko' 한국어 / 'en' English. 바꾸면 화면을 새로 고친다. */
  language: Lang;
  reader: ReaderPrefs;
  notify: Record<NotifyId, boolean>;
  /** 리마인더 시각(HH:MM) */
  reminderTime: string;
  /** 왼쪽 사이드바 아래 '진행 중인 함께 읽기' 목표 카드를 보일지 — 이 브라우저에만 저장한다(기본 켜짐). */
  showSidebarGoal: boolean;
};

const KEY = "settings";
const OLD_FONT_KEY = "reader.fontSize";

export const DEFAULT_SETTINGS: AppSettings = {
  theme: "default",
  language: "ko",
  reader: { size: "md", font: "myeongjo", lineHeight: READER_LINE.def },
  notify: {
    reminder: true,
    gratitude: true,
    meditation: true,
    following: true,
    prayer: true,
    qna: true,
    goal: true,
    message: true,
    cheer: true,
  },
  reminderTime: "20:00",
  showSidebarGoal: true,
};

export function readerPx(size: ReaderSize): number {
  return READER_SIZES.find((item) => item.id === size)?.px ?? 18;
}

/** 저장된 값을 기본값과 합쳐 읽는다. 처음이면 예전 글자 크기 설정을 이어받는다. */
export function loadSettings(): AppSettings {
  // 예전 저장값에는 reader.roomy(boolean), theme='vivid' 같은 값이 남아 있을 수 있어 느슨하게 받는다.
  const saved = (local.get(KEY) ?? {}) as {
    theme?: unknown;
    language?: unknown;
    reader?: Partial<ReaderPrefs> & { roomy?: boolean };
    notify?: Partial<Record<NotifyId, boolean>>;
    reminderTime?: string;
    showSidebarGoal?: unknown;
  };
  const oldFont = Number(local.get(OLD_FONT_KEY) ?? 0);
  const size: ReaderSize =
    saved.reader?.size ??
    (oldFont >= 24 ? "xl" : oldFont >= 21 ? "lg" : oldFont >= 18 ? "md" : oldFont > 0 ? "sm" : "md");
  const font: ReaderFont = READER_FONTS.some((item) => item.id === saved.reader?.font)
    ? (saved.reader!.font as ReaderFont)
    : "myeongjo";
  return {
    theme: normalizeTheme(saved.theme),
    language: saved.language === "en" ? "en" : "ko",
    reader: {
      size: READER_SIZES.some((item) => item.id === size) ? size : "md",
      font,
      // 예전 boolean('줄간격 넉넉하게') 설정도 숫자로 안전하게 옮긴다.
      lineHeight:
        typeof saved.reader?.lineHeight === "number"
          ? clampLineHeight(saved.reader.lineHeight)
          : saved.reader?.roomy
            ? READER_LINE.roomy
            : READER_LINE.def,
    },
    notify: {
      reminder: saved.notify?.reminder ?? true,
      gratitude: saved.notify?.gratitude ?? true,
      meditation: saved.notify?.meditation ?? true,
      following: saved.notify?.following ?? true,
      prayer: saved.notify?.prayer ?? true,
      qna: saved.notify?.qna ?? true,
      goal: saved.notify?.goal ?? true,
      message: saved.notify?.message ?? true,
      cheer: saved.notify?.cheer ?? true,
    },
    reminderTime: /^\d{2}:\d{2}$/.test(saved.reminderTime ?? "") ? saved.reminderTime! : "20:00",
    showSidebarGoal: saved.showSidebarGoal !== false,
  };
}

export function saveSettings(settings: AppSettings): void {
  local.set(KEY, settings);
}

function canTouchDocument(): boolean {
  return typeof document !== "undefined" && Boolean(document.documentElement);
}

/** 화면에 테마를 입힌다. */
export function applyTheme(theme: ThemeId): void {
  if (!canTouchDocument()) return;
  const root = document.documentElement;
  const normalized = normalizeTheme(theme);
  root.dataset.theme = normalized;
  root.style.colorScheme = normalized === "dark" ? "dark" : "light";
}

/** 읽기 화면 공통 설정(글씨체·줄간격 등)을 html 에 표시해 CSS 가 따르게 한다. */
export function applyReaderPrefs(reader: ReaderPrefs): void {
  if (!canTouchDocument()) return;
  const root = document.documentElement;
  root.dataset.readerSize = reader.size;
  // 본문 line-height 는 CSS 변수로 바로 반영된다.
  root.style.setProperty("--reader-line", String(clampLineHeight(reader.lineHeight)));
  root.dataset.readerFont = READER_FONTS.some((item) => item.id === reader.font)
    ? reader.font
    : "myeongjo";
}

/** 첫 화면이 깜빡이지 않도록 앱을 그리기 전에 부른다. */
export function bootAppearance(): AppSettings {
  const settings = loadSettings();
  applyTheme(settings.theme);
  applyReaderPrefs(settings.reader);
  return settings;
}

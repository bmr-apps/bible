// 앱 설정 — 테마·읽기 화면·알림. 값은 이 브라우저에만 저장한다(store.js 가 'bible:' 를 붙인다).
import { local } from "../store.js";

export const APP_VERSION = "2026.12.15";

export const THEMES = [
  { id: "default", name: "기본", desc: "선명한 세이지그린 · 또렷한 대비" },
  { id: "pastel", name: "파스텔 옐로우", desc: "아기 양과 별, 포근한 노랑" },
  { id: "sky", name: "파스텔 스카이", desc: "구름과 비둘기, 맑은 하늘색" },
  { id: "classic", name: "정석", desc: "흰 배경 · 차분한 네이비" },
  { id: "dark", name: "다크", desc: "어두운 배경, 눈이 편하게" },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];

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

export const NOTIFY_ITEMS = [
  { id: "meditation", name: "묵상 나눔", desc: "새 글·댓글·공감" },
  { id: "following", name: "팔로잉 새 묵상", desc: "내가 팔로우한 사람의 새 묵상" },
  { id: "gratitude", name: "오늘의 한줄감사", desc: "오늘의 감사왕, 새 감사" },
  { id: "goal", name: "함께 읽기·초대", desc: "목표 초대와 참여 소식" },
  { id: "message", name: "친구·메시지", desc: "받은 메시지와 친구 소식" },
  { id: "reminder", name: "매일 성경읽기 리마인더", desc: "하루 한 번 읽기 알림" },
] as const;

export type NotifyId = (typeof NOTIFY_ITEMS)[number]["id"];

export type ReaderPrefs = {
  size: ReaderSize;
  /** 성경 본문 글씨체 */
  font: ReaderFont;
  /** 절 번호를 본문 앞에 보여 줄지 */
  verseNumbers: boolean;
  /** 줄 사이를 넉넉하게 */
  roomy: boolean;
};

export type AppSettings = {
  theme: ThemeId;
  reader: ReaderPrefs;
  notify: Record<NotifyId, boolean>;
  /** 리마인더 시각(HH:MM) */
  reminderTime: string;
};

const KEY = "settings";
const OLD_FONT_KEY = "reader.fontSize";

export const DEFAULT_SETTINGS: AppSettings = {
  theme: "default",
  reader: { size: "md", font: "myeongjo", verseNumbers: true, roomy: false },
  notify: {
    meditation: true,
    following: true,
    gratitude: true,
    goal: true,
    message: true,
    reminder: true,
  },
  reminderTime: "20:00",
};

export function readerPx(size: ReaderSize): number {
  return READER_SIZES.find((item) => item.id === size)?.px ?? 18;
}

/** 저장된 값을 기본값과 합쳐 읽는다. 처음이면 예전 글자 크기 설정을 이어받는다. */
export function loadSettings(): AppSettings {
  const saved = (local.get(KEY) ?? {}) as Partial<AppSettings>;
  const oldFont = Number(local.get(OLD_FONT_KEY) ?? 0);
  const size: ReaderSize =
    saved.reader?.size ??
    (oldFont >= 24 ? "xl" : oldFont >= 21 ? "lg" : oldFont >= 18 ? "md" : oldFont > 0 ? "sm" : "md");
  const font: ReaderFont = READER_FONTS.some((item) => item.id === saved.reader?.font)
    ? (saved.reader!.font as ReaderFont)
    : "myeongjo";
  return {
    theme: normalizeTheme(saved.theme),
    reader: {
      size: READER_SIZES.some((item) => item.id === size) ? size : "md",
      font,
      verseNumbers: saved.reader?.verseNumbers ?? true,
      roomy: saved.reader?.roomy ?? false,
    },
    notify: {
      meditation: saved.notify?.meditation ?? true,
      following: saved.notify?.following ?? true,
      gratitude: saved.notify?.gratitude ?? true,
      goal: saved.notify?.goal ?? true,
      message: saved.notify?.message ?? true,
      reminder: saved.notify?.reminder ?? true,
    },
    reminderTime: /^\d{2}:\d{2}$/.test(saved.reminderTime ?? "") ? saved.reminderTime! : "20:00",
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
  root.dataset.roomy = reader.roomy ? "1" : "0";
  root.dataset.readerSize = reader.size;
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

// 사이드바·하단 탭에 쓰는 메뉴 목록과 순서.
//
// 순서와 숨김은 관리자 화면(/admin)에서 정하고 DB(bible.app_config)에 저장된다.
// 모든 사용자 화면이 같은 값을 함께 쓴다 — 이 파일은 그 기본값과 정리 규칙만 들고 있다.
import { ROUTES } from "./routes";

export type NavKey =
  | "home"
  | "read"
  | "checklist"
  | "goal"
  | "gratitude"
  | "meditation"
  | "prayer"
  | "qna"
  | "people"
  | "messages"
  /** 관리자 전용 메뉴 — 기본 10가지에는 들지 않는다. */
  | "admin";

export type NavItem = {
  key: NavKey;
  to: string;
  ko: string;
  en: string;
  koShort: string;
  enShort: string;
  /** 홈처럼 정확히 그 주소일 때만 켜지는 메뉴. */
  end?: boolean;
};

/** 기본 메뉴 10가지 — DB(bible.nav_keys())와 같은 순서로 적는다. */
export const NAV_ITEMS: NavItem[] = [
  { key: "home", to: ROUTES.home, ko: "홈", en: "Home", koShort: "홈", enShort: "Home", end: true },
  { key: "read", to: ROUTES.read, ko: "성경 읽기", en: "Read", koShort: "성경읽기", enShort: "Read" },
  { key: "checklist", to: ROUTES.checklist, ko: "읽기표", en: "Checklist", koShort: "읽기표", enShort: "List" },
  { key: "goal", to: ROUTES.goal, ko: "함께 읽기", en: "Read together", koShort: "목표", enShort: "Goals" },
  { key: "gratitude", to: ROUTES.gratitude, ko: "한줄감사", en: "Gratitude", koShort: "한줄감사", enShort: "Thanks" },
  { key: "meditation", to: ROUTES.meditation, ko: "묵상 나눔", en: "Meditations", koShort: "묵상", enShort: "Notes" },
  { key: "prayer", to: ROUTES.prayer, ko: "기도 나눔", en: "Prayers", koShort: "기도", enShort: "Prayer" },
  { key: "qna", to: ROUTES.qna, ko: "성경 Q&A", en: "Bible Q&A", koShort: "Q&A", enShort: "Q&A" },
  { key: "people", to: ROUTES.people, ko: "멤버", en: "Members", koShort: "멤버", enShort: "Members" },
  { key: "messages", to: ROUTES.messages, ko: "메시지", en: "Messages", koShort: "메시지", enShort: "Inbox" },
];

/** 관리자에게만 보이는 메뉴 — 순서·숨김 설정 대상이 아니다(항상 맨 끝). */
export const ADMIN_NAV_ITEM: NavItem = {
  key: "admin",
  to: ROUTES.admin,
  ko: "관리자",
  en: "Admin",
  koShort: "관리",
  enShort: "Admin",
};

export const DEFAULT_NAV_ORDER: NavKey[] = NAV_ITEMS.map((item) => item.key);

export type NavConfig = { order: string[]; hidden: string[] };

export const DEFAULT_NAV_CONFIG: NavConfig = { order: DEFAULT_NAV_ORDER, hidden: [] };

const KNOWN = new Set<string>(DEFAULT_NAV_ORDER);

/** DB 에서 온 값을 화면이 쓸 수 있게 정리한다 — 모르는 열쇠는 버리고, 빠진 메뉴는 뒤에 붙인다. */
export function normalizeNavConfig(config: NavConfig | null | undefined): {
  order: NavKey[];
  hidden: Set<NavKey>;
} {
  const seen = new Set<NavKey>();
  const order: NavKey[] = [];
  for (const key of config?.order ?? []) {
    if (!KNOWN.has(key) || seen.has(key as NavKey)) continue;
    seen.add(key as NavKey);
    order.push(key as NavKey);
  }
  for (const key of DEFAULT_NAV_ORDER) {
    if (!seen.has(key)) order.push(key);
  }
  const hidden = new Set<NavKey>();
  for (const key of config?.hidden ?? []) {
    // 홈은 어떤 경우에도 숨기지 않는다.
    if (KNOWN.has(key) && key !== "home") hidden.add(key as NavKey);
  }
  return { order, hidden };
}

/** 화면에 그릴 메뉴 — 숨긴 것은 빼고, 관리자면 맨 끝에 '관리자'를 붙인다. */
export function visibleNav(config: NavConfig | null | undefined, isAdmin: boolean): NavItem[] {
  const { order, hidden } = normalizeNavConfig(config);
  const items: NavItem[] = [];
  for (const key of order) {
    if (hidden.has(key)) continue;
    const item = NAV_ITEMS.find((entry) => entry.key === key);
    if (item) items.push(item);
  }
  if (isAdmin) items.push(ADMIN_NAV_ITEM);
  return items;
}

export function navItemOf(key: string): NavItem | undefined {
  if (key === ADMIN_NAV_ITEM.key) return ADMIN_NAV_ITEM;
  return NAV_ITEMS.find((item) => item.key === key);
}

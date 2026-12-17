// 사이트 표시 설정 — 관리자가 /admin 에서 정한 '닉네임 사용 여부'와 '테마 카드 배경 불투명도'.
// 값은 DB(bible.app_config 의 site_display)에 있고 모든 사용자가 함께 쓴다.
// 화면은 로그인 직후(bmr:site-display) 한 번 읽어 오고, 마지막으로 읽은 값은 이 브라우저에도
// 남겨 두어 새로 열 때 카드가 잠깐 다른 불투명도로 떴다 바뀌는 일을 줄인다.
import { local } from "../store.js";

/** 카드 불투명도 슬라이더 범위(%) — 관리자 화면과 CSS 가 함께 본다. */
export const CARD_OPACITY = { min: 50, max: 100, step: 1, def: 90 } as const;

export type SiteDisplayConfig = {
  /** 거짓이면 앱 전체가 닉네임 대신 성명(display_name)만 보여 준다. */
  allowNickname: boolean;
  /** 카드 배경 불투명도(%). null 이면 테마마다 정한 기본값(--card-alpha)을 쓴다. */
  cardOpacity: number | null;
};

export const DEFAULT_SITE_DISPLAY: SiteDisplayConfig = { allowNickname: true, cardOpacity: null };

const CACHE_KEY = "siteDisplay";

/** 지금 화면에 적용 중인 값 — React 밖(정리 함수·이벤트 처리)에서도 읽는다. */
let current: SiteDisplayConfig = DEFAULT_SITE_DISPLAY;

function canTouchDocument(): boolean {
  return typeof document !== "undefined" && Boolean(document.documentElement);
}

/** 50~100 사이 정수로 맞춘다. 숫자가 아니면 null(테마 기본값). */
export function clampCardOpacity(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  return Math.min(CARD_OPACITY.max, Math.max(CARD_OPACITY.min, Math.round(number)));
}

/** 들어온 값을 화면이 쓸 모양으로 정리한다. */
export function normalizeSiteDisplay(input: unknown): SiteDisplayConfig {
  const row = (input ?? {}) as { allowNickname?: unknown; cardOpacity?: unknown };
  return {
    allowNickname: row.allowNickname !== false,
    cardOpacity: clampCardOpacity(row.cardOpacity),
  };
}

export function siteDisplay(): SiteDisplayConfig {
  return current;
}

/** 닉네임을 써도 되는지 — 화면 이름 표시가 이 값을 본다. */
export function nicknameAllowed(): boolean {
  return current.allowNickname;
}

/** html 에 카드 불투명도를 입힌다. null 이면 테마 기본값으로 되돌린다. */
export function applyCardOpacity(opacity: number | null): void {
  if (!canTouchDocument()) return;
  const root = document.documentElement;
  if (opacity === null) root.style.removeProperty("--card-alpha");
  else root.style.setProperty("--card-alpha", String(opacity / 100));
}

/** DB 에서 읽은 값을 화면에 반영하고 이 브라우저에도 남긴다(다른 화면에 알리지는 않는다). */
export function setSiteDisplay(input: unknown): SiteDisplayConfig {
  current = normalizeSiteDisplay(input);
  applyCardOpacity(current.cardOpacity);
  try {
    local.set(CACHE_KEY, current);
  } catch {
    /* 저장소를 못 쓰는 브라우저는 그냥 넘어간다 */
  }
  return current;
}

/** 앱을 그리기 전에 마지막으로 읽은 값을 먼저 입힌다(깜빡임 방지). */
export function bootSiteDisplay(): SiteDisplayConfig {
  return setSiteDisplay(local.get(CACHE_KEY));
}

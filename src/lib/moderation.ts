// 관리자 모드에서만 쓰는 작은 표시 도구들.
import { bi } from "./i18n";

/**
 * 익명 글의 이름 표시.
 *  · 익명이 아니면 이름 그대로.
 *  · 관리자 모드가 켜져 있으면 DB 가 준 '익명 (실명)' 그대로.
 *  · 그 밖에는 그냥 '익명' — 관리자라도 모드가 꺼져 있으면 실명을 보여 주지 않는다.
 *  · 내 글('익명 (내 글)')은 나에게는 그대로 보여 준다.
 */
export function displayAuthorName(name: string, isAnonymous: boolean, adminMode: boolean): string {
  if (!isAnonymous) return name;
  if (adminMode) return name;
  if (name.startsWith("익명 (내 글)") || name === "익명 (내 글)") return name;
  return name.startsWith("익명 (") ? "익명" : name;
}

/** 숨김 배지 글자. */
export function hiddenLabel(): string {
  return bi("숨김", "Hidden");
}

/** 관리자 모드 배지 글자. */
export function adminModeLabel(): string {
  return bi("관리자 모드", "Admin mode");
}

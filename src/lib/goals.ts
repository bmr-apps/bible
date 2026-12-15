/** 목표 화면 공통 규칙. */

/**
 * 예전 기본값으로 만들어진 "3년 성경 한 바퀴" 목표.
 *
 * 2026-12-13 이전에는 목표 이름을 비우면 이 이름이 붙었다. 사용자가 3년 1독 문구를
 * 목표 탭에서 빼 달라고 했으므로, 이 이름의 목표는 목록에서 숨긴다.
 * (내 목표·함께 읽는 목표 모두. 함께 읽기 목표에는 범위 정보가 없어 이름으로 판단한다.)
 */
export const LEGACY_DEFAULT_GOAL_TITLE = "3년 성경 한 바퀴";

export function isLegacyDefaultGoal(goal: { title: string }): boolean {
  return goal.title.trim() === LEGACY_DEFAULT_GOAL_TITLE;
}

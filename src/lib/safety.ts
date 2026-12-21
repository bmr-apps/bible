import { bi } from "./i18n";

/** 금칙어·AI 안전 필터가 막았을 때 화면에 보여 주는 안내 문구. */
export function safetyBlockedMessage(): string {
  return bi(
    "공동체 분위기에 맞지 않는 표현이 포함되어 등록할 수 없어요.",
    "This message includes language that doesn't fit our community, so it can't be posted.",
  );
}

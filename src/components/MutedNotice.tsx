import { bi } from "../lib/i18n";

/**
 * 글쓰기 제한 안내 — 관리자가 글쓰기를 막은 회원의 작성 칸 위에 붙인다.
 * (서버도 같은 기준으로 막으므로, 화면을 지나쳐도 새 글은 올라가지 않는다.)
 */
export function MutedNotice() {
  return (
    <div className="muted-notice" role="status">
      <span aria-hidden="true">🔒</span>
      <span>
        {bi(
          "관리자에 의해 글쓰기가 제한된 상태입니다. 지금은 읽기와 성경읽기표 체크만 할 수 있어요.",
          "An administrator has restricted posting for your account. For now you can read and check off chapters only.",
        )}
      </span>
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { bi } from "../lib/i18n";

/**
 * 관리자 [테마 설정]·[메뉴 설정]에서 ⋯ 더보기 → [이름 바꾸기]를 눌렀을 때 뜨는 작은 입력 창.
 *  · 저장을 누르면 다듬은 이름(빈 칸이면 "")을 돌려준다 — 빈 칸이면 부르는 쪽이 기본 이름을 쓴다.
 *  · 저장 버튼을 누르기 전에는 바깥 목록이 바뀌지 않는다(목록 위 [저장]을 눌러야 모두에게 반영).
 */
export function AdminRenameDialog({
  eyebrow,
  currentName,
  defaultName,
  onClose,
  onSave,
}: {
  /** 창 위 작은 제목 — 예: '테마 이름' */
  eyebrow: string;
  /** 지금 적어 둔 이름(없으면 "") */
  currentName: string;
  /** 비워 둘 때 대신 쓰는 기본 이름 */
  defaultName: string;
  onClose: () => void;
  /** 다듬은 새 이름 — 빈 문자열이면 기본 이름을 쓰라는 뜻 */
  onSave: (next: string) => void;
}) {
  const [draft, setDraft] = useState(currentName);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const submit = () => {
    onSave(draft.trim().slice(0, 20));
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="card modal admin-name-modal"
        role="dialog"
        aria-modal="true"
        aria-label={bi("이름 바꾸기", "Rename")}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-head">
          <div>
            <p className="eyebrow">{eyebrow}</p>
            <h2>{bi("이름 바꾸기", "Rename")}</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={bi("닫기", "Close")}>
            ✕
          </button>
        </div>
        <label className="meditation-field">
          <span>{bi("새 이름", "New name")}</span>
          <input
            ref={inputRef}
            value={draft}
            maxLength={20}
            placeholder={defaultName}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                submit();
              }
            }}
          />
        </label>
        <p className="muted small settings-note">
          {bi(
            `비워 두면 기본 이름(${defaultName})으로 보여요. 20자까지 쓸 수 있어요.`,
            `Leave it empty to use the default name (${defaultName}). Up to 20 characters.`,
          )}
        </p>
        <div className="gratitude-compose-actions">
          <button type="button" className="text-btn" onClick={onClose}>
            {bi("취소", "Cancel")}
          </button>
          <button type="button" className="primary-btn" onClick={submit}>
            {bi("적용", "Apply")}
          </button>
        </div>
      </div>
    </div>
  );
}

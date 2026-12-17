import { useEffect, useRef, useState } from "react";
import { bi } from "../lib/i18n";

/**
 * 관리자 모드에서만 뜨는 게시글 ⋯ 메뉴.
 *
 * 누르면 [숨기기 / 숨김 해제]와 [삭제]가 열리고, 삭제는 한 번 더 확인한 뒤 실행한다.
 * 모드가 꺼져 있으면 이 컴포넌트 자체를 그리지 않는다(페이지가 판단한다).
 */
export function AdminPostMenu({
  hidden,
  label,
  disabled = false,
  onToggleHidden,
  onDelete,
}: {
  /** 지금 숨김 상태인지 — 메뉴 글자가 '숨기기'와 '숨김 해제'로 갈린다. */
  hidden: boolean;
  /** 무엇에 대한 메뉴인지(스크린리더용 이름). */
  label: string;
  disabled?: boolean;
  onToggleHidden: () => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handle = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
        setConfirming(false);
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        setConfirming(false);
      }
    };
    document.addEventListener("mousedown", handle);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", handle);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return (
    <div className="admin-post-menu" ref={wrapRef}>
      <button
        type="button"
        className="icon-btn admin-post-menu-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${label} ${bi("관리 메뉴", "admin menu")}`}
        title={bi("관리 메뉴", "Admin menu")}
        disabled={disabled}
        onClick={() => {
          setOpen((current) => !current);
          setConfirming(false);
        }}
      >
        ⋯
      </button>
      {open && (
        <div className="admin-post-menu-list" role="menu">
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onToggleHidden();
            }}
          >
            {hidden ? bi("숨김 해제", "Unhide") : bi("숨기기", "Hide")}
          </button>
          {confirming ? (
            <div className="admin-post-menu-confirm" role="alertdialog" aria-label={bi("삭제 확인", "Confirm delete")}>
              <span>{bi("지울까요?", "Delete?")}</span>
              <div>
                <button
                  type="button"
                  onClick={() => {
                    setConfirming(false);
                    setOpen(false);
                  }}
                >
                  {bi("취소", "Cancel")}
                </button>
                <button
                  type="button"
                  className="danger"
                  onClick={() => {
                    setConfirming(false);
                    setOpen(false);
                    onDelete();
                  }}
                >
                  {bi("삭제", "Delete")}
                </button>
              </div>
            </div>
          ) : (
            <button type="button" role="menuitem" className="danger" onClick={() => setConfirming(true)}>
              {bi("삭제", "Delete")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

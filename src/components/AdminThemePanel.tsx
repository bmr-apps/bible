import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, getThemeConfig, saveThemeConfig } from "../api/client";
import { bi } from "../lib/i18n";
import {
  DEFAULT_THEME_ORDER,
  normalizeThemeConfig,
  themeById,
  type ThemeConfig,
  type ThemeId,
} from "../lib/settings";
import { useSortableDrag } from "../lib/useSortableDrag";
import { AdminRenameDialog } from "./AdminRenameDialog";
import { useToast } from "./Toast";

/**
 * 관리자 화면(/admin)의 [테마 설정] 카드.
 *  · 실제 설정 창의 테마 카드와 같은 사각 미니카드로 모든 테마를 보여 준다.
 *  · 카드를 끌어(마우스는 끌어놓기, 손가락은 미리보기 그림을 잡아) 순서를 바꾼다 — 방향키도 된다.
 *  · 카드 모서리의 ⋯ 더보기에서 이름 바꾸기·숨기기/보이기를 고른다 — 최소 한 가지는 남긴다.
 *  · 저장하면 DB(bible.app_config)에 들어가 모든 사용자의 설정 창 테마 목록이 함께 바뀐다.
 *  · 기본값으로 되돌리기는 저장 전 편집만 되돌린다(저장을 눌러야 모두에게 반영된다).
 */
export function AdminThemePanel() {
  const { showToast } = useToast();

  const [config, setConfig] = useState<ThemeConfig | null>(null);
  const [order, setOrder] = useState<ThemeId[]>([]);
  const [hidden, setHidden] = useState<Set<ThemeId>>(new Set());
  const [names, setNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [menuKey, setMenuKey] = useState<ThemeId | null>(null);
  const [renamingKey, setRenamingKey] = useState<ThemeId | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const loaded = await getThemeConfig();
      const norm = normalizeThemeConfig(loaded);
      setConfig(loaded);
      setOrder(norm.order);
      setHidden(norm.hidden);
      setNames(norm.names);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // ⋯ 더보기 메뉴는 바깥을 누르거나 Escape 를 누르면 닫는다.
  useEffect(() => {
    if (!menuKey) return;
    const handle = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-admin-overflow="theme"]')) return;
      setMenuKey(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuKey(null);
    };
    document.addEventListener("mousedown", handle);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", handle);
      document.removeEventListener("keydown", escape);
    };
  }, [menuKey]);

  const saved = useMemo(() => normalizeThemeConfig(config), [config]);

  const namesMatch = (left: Record<string, string>, right: Record<string, string>) => {
    const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
    for (const key of keys) {
      if ((left[key] ?? "").trim() !== (right[key] ?? "").trim()) return false;
    }
    return true;
  };

  const dirty =
    order.join(",") !== saved.order.join(",") ||
    [...hidden].sort().join(",") !== [...saved.hidden].sort().join(",") ||
    !namesMatch(names, saved.names);

  const shownCount = order.filter((key) => !hidden.has(key)).length;

  // ── 끌기·방향키로 순서 바꾸기 ───────────────────────────────────────────
  const moveTo = useCallback((source: ThemeId, target: ThemeId) => {
    setOrder((current) => {
      const from = current.indexOf(source);
      const to = current.indexOf(target);
      if (from < 0 || to < 0 || from === to) return current;
      const next = [...current];
      next.splice(from, 1);
      next.splice(to, 0, source);
      return next;
    });
  }, []);

  const nudge = useCallback((source: ThemeId, delta: number) => {
    setOrder((current) => {
      const from = current.indexOf(source);
      const to = from + delta;
      if (from < 0 || to < 0 || to >= current.length) return current;
      const next = [...current];
      next.splice(from, 1);
      next.splice(to, 0, source);
      return next;
    });
  }, []);

  const { draggingKey, overKey, itemDragProps, handleProps } = useSortableDrag<ThemeId>({
    onMove: moveTo,
    onNudge: nudge,
    listRef,
    keyAttr: "data-theme-key",
  });

  /** 숨김 토글 — 마지막으로 남은 한 가지 테마는 숨길 수 없다(설정 창이 비지 않게). */
  const toggleHidden = (key: ThemeId) => {
    setHidden((current) => {
      const next = new Set(current);
      if (next.has(key)) {
        next.delete(key);
      } else {
        if (order.filter((item) => !next.has(item)).length <= 1) return current;
        next.add(key);
      }
      return next;
    });
  };

  const applyRename = (key: ThemeId, next: string) => {
    setNames((current) => {
      const copy = { ...current };
      if (next.trim()) copy[key] = next.trim();
      else delete copy[key];
      return copy;
    });
    setRenamingKey(null);
  };

  const resetThemes = () => {
    setOrder([...DEFAULT_THEME_ORDER] as ThemeId[]);
    setHidden(new Set());
    setNames({});
    setMenuKey(null);
    setRenamingKey(null);
  };

  const saveThemes = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const next = await saveThemeConfig(order, [...hidden], names);
      const norm = normalizeThemeConfig(next);
      setConfig(next);
      setOrder(norm.order);
      setHidden(norm.hidden);
      setNames(norm.names);
      // 열려 있는 설정 창도 바로 다시 읽게 한다.
      window.dispatchEvent(new Event("bmr:theme-config"));
      showToast(bi("테마 설정을 저장했어요. 모든 사용자의 설정 창에 반영돼요.", "Theme settings saved for everyone."));
    } catch (caught) {
      showToast(
        caught instanceof ApiError ? caught.message : bi("테마 설정을 저장하지 못했어요.", "Couldn't save theme settings."),
        { tone: "error" },
      );
    } finally {
      setBusy(false);
    }
  };

  const renamingTheme = renamingKey ? themeById(renamingKey) : undefined;

  return (
    <section className="card panel" aria-label={bi("테마 설정", "Theme settings")}>
      <div className="panel-head">
        <div>
          <h2>{bi("테마 설정", "Theme settings")}</h2>
          <p className="muted small">
            {bi(
              "테마 카드를 끌어 순서를 바꾸고, 카드 오른쪽 위 ⋯에서 이름을 고치거나 숨길 테마를 정해요. 저장하면 모든 사용자의 설정 창 테마 목록에 함께 반영돼요.",
              "Drag the theme cards to reorder them. Use ⋯ at the top-right of a card to rename or hide it. Saving applies to everyone's settings list.",
            )}
          </p>
        </div>
        {dirty && <span className="chip subtle">{bi("저장 전", "Unsaved")}</span>}
      </div>

      {loading ? (
        <p className="muted">{bi("불러오는 중…", "Loading…")}</p>
      ) : (
        <ul className="theme-grid admin-theme-grid" ref={listRef} aria-label={bi("테마 목록", "Theme list")}>
          {order.map((key) => {
            const theme = themeById(key);
            if (!theme) return null;
            const isHidden = hidden.has(key);
            const canHide = shownCount > 1 || isHidden;
            const dragging = draggingKey === key;
            const isOver = draggingKey !== null && overKey === key && !dragging;
            const menuOpen = menuKey === key;
            const shownName = names[key] || theme.name;
            return (
              <li
                key={key}
                data-theme-row
                data-theme-key={key}
                className={`theme-card admin-theme-card${isHidden ? " is-hidden" : ""}${
                  dragging ? " is-dragging" : ""
                }${isOver ? " is-over" : ""}`}
                {...itemDragProps(key)}
              >
                <span
                  className={`theme-preview ${theme.id}`}
                  {...handleProps(key)}
                  aria-label={`${shownName} ${bi("순서 바꾸기", "reorder")}`}
                  title={bi("끌어서 순서 바꾸기 (방향키도 돼요)", "Drag to reorder (arrow keys work too)")}
                >
                  <i />
                  <i />
                  <i />
                </span>
                <span className="theme-text">
                  <strong>{shownName}</strong>
                  <small>{theme.desc}</small>
                  {isHidden && (
                    <span className="chip subtle small admin-hidden-chip">{bi("숨김", "Hidden")}</span>
                  )}
                </span>
                <div className="admin-config-menu-wrap" data-admin-overflow="theme">
                  <button
                    type="button"
                    className="admin-more-btn admin-theme-more"
                    aria-haspopup="menu"
                    aria-expanded={menuOpen}
                    aria-label={`${shownName} ${bi("더보기", "more")}`}
                    title={bi("더보기", "More")}
                    onClick={() => setMenuKey((current) => (current === key ? null : key))}
                  >
                    ⋯
                  </button>
                  {menuOpen && (
                    <div className="admin-member-menu admin-config-menu" role="menu">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuKey(null);
                          setRenamingKey(key);
                        }}
                      >
                        {bi("이름 바꾸기", "Rename")}
                      </button>
                      {canHide ? (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuKey(null);
                            toggleHidden(key);
                          }}
                        >
                          {isHidden ? bi("보이기", "Show") : bi("숨기기", "Hide")}
                        </button>
                      ) : (
                        <span className="admin-member-menu-note">
                          {bi("테마는 최소 한 가지는 보여야 해요.", "At least one theme must stay visible.")}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div className="admin-actions">
        <button type="button" className="primary-btn" onClick={() => void saveThemes()} disabled={!dirty || busy}>
          {busy ? bi("저장하는 중…", "Saving…") : bi("저장", "Save")}
        </button>
        <button type="button" className="secondary-btn" onClick={resetThemes} disabled={busy}>
          {bi("기본값으로 되돌리기", "Reset to defaults")}
        </button>
        {dirty && (
          <span className="muted small">
            {bi(
              "저장을 눌러야 모든 사용자 화면에 반영돼요.",
              "Press Save to apply it for everyone.",
            )}
          </span>
        )}
      </div>

      {renamingKey && renamingTheme && (
        <AdminRenameDialog
          eyebrow={bi("테마 이름", "Theme name")}
          currentName={names[renamingKey] ?? ""}
          defaultName={renamingTheme.name}
          onClose={() => setRenamingKey(null)}
          onSave={(next) => applyRename(renamingKey, next)}
        />
      )}
    </section>
  );
}

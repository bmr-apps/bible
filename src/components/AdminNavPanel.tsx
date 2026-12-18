import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, getNavConfig, saveNavConfig } from "../api/client";
import { bi } from "../lib/i18n";
import {
  DEFAULT_NAV_ORDER,
  navItemOf,
  normalizeNavConfig,
  type NavConfig,
  type NavKey,
} from "../lib/nav";
import { useSortableDrag } from "../lib/useSortableDrag";
import { AdminRenameDialog } from "./AdminRenameDialog";
import { NAV_ICONS } from "./Icons";
import { useToast } from "./Toast";

/**
 * 관리자 화면(/admin)의 [메뉴 설정] 카드.
 *  · 실제 왼쪽 사이드바 모양(로고·'나의 공간'·아이콘+메뉴 이름 행) 그대로 세로 목록을 보여 준다.
 *  · 행을 끌어(마우스는 끌어놓기, 손가락은 아이콘을 잡아) 순서를 바꾼다 — 방향키도 된다.
 *  · 행 오른쪽의 ⋯ 더보기에서 이름 바꾸기·숨기기/보이기를 고른다.
 *    홈은 어떤 경우에도 숨기지 않는다(DB 도 한 번 더 막는다).
 *  · 저장하면 모든 사용자의 사이드바와 하단 탭이 함께 바뀐다.
 */
export function AdminNavPanel() {
  const { showToast } = useToast();

  const [config, setConfig] = useState<NavConfig | null>(null);
  const [order, setOrder] = useState<NavKey[]>([...DEFAULT_NAV_ORDER]);
  const [hidden, setHidden] = useState<Set<NavKey>>(new Set());
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [menuKey, setMenuKey] = useState<NavKey | null>(null);
  const [renamingKey, setRenamingKey] = useState<NavKey | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const loaded = await getNavConfig();
      const norm = normalizeNavConfig(loaded);
      setConfig(loaded);
      setOrder(norm.order);
      setHidden(norm.hidden);
      setLabels(norm.labels);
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
      if (target?.closest('[data-admin-overflow="nav"]')) return;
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

  const saved = useMemo(() => normalizeNavConfig(config), [config]);
  const labelsMatch = (left: Record<string, string>, right: Record<string, string>) => {
    const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
    for (const key of keys) {
      if ((left[key] ?? "").trim() !== (right[key] ?? "").trim()) return false;
    }
    return true;
  };
  const dirty =
    order.join(",") !== saved.order.join(",") ||
    [...hidden].sort().join(",") !== [...saved.hidden].sort().join(",") ||
    !labelsMatch(labels, saved.labels);

  // ── 끌기·방향키로 순서 바꾸기 ───────────────────────────────────────────
  const moveTo = useCallback((source: NavKey, target: NavKey) => {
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

  const nudge = useCallback((source: NavKey, delta: number) => {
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

  const { draggingKey, overKey, itemDragProps, handleProps } = useSortableDrag<NavKey>({
    onMove: moveTo,
    onNudge: nudge,
    listRef,
    keyAttr: "data-nav-key",
  });

  const toggleHidden = (key: NavKey) => {
    // 안전장치 — 홈은 어떤 경우에도 숨기지 않는다(DB 도 한 번 더 막는다).
    if (key === "home") return;
    setHidden((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const applyRename = (key: NavKey, next: string) => {
    setLabels((current) => {
      const copy = { ...current };
      if (next.trim()) copy[key] = next.trim();
      else delete copy[key];
      return copy;
    });
    setRenamingKey(null);
  };

  const resetMenu = () => {
    setOrder([...DEFAULT_NAV_ORDER]);
    setHidden(new Set());
    setLabels({});
    setMenuKey(null);
    setRenamingKey(null);
  };

  const saveMenu = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const next = await saveNavConfig(order, [...hidden], labels);
      const norm = normalizeNavConfig(next);
      setConfig(next);
      setOrder(norm.order);
      setHidden(norm.hidden);
      setLabels(norm.labels);
      // 사이드바·하단 탭이 바로 다시 읽게 한다.
      window.dispatchEvent(new Event("bmr:nav"));
      showToast(
        bi("메뉴 설정을 저장했어요. 모든 사용자 화면에 반영돼요.", "Menu settings saved for everyone."),
      );
    } catch (caught) {
      showToast(
        caught instanceof ApiError ? caught.message : bi("메뉴 설정을 저장하지 못했어요.", "Couldn't save menu settings."),
        { tone: "error" },
      );
    } finally {
      setBusy(false);
    }
  };

  const renamingItem = renamingKey ? navItemOf(renamingKey) : undefined;

  return (
    <section className="card panel" aria-label={bi("메뉴 설정", "Menu settings")}>
      <div className="panel-head">
        <div>
          <h2>{bi("메뉴 설정", "Menu settings")}</h2>
          <p className="muted small">
            {bi(
              "왼쪽 사이드바 모양 그대로 보이는 목록에서 메뉴를 끌어 순서를 바꾸고, 행 오른쪽 ⋯에서 이름을 고치거나 숨길 메뉴를 정해요. 저장하면 모든 사용자의 사이드바와 하단 탭에 함께 반영돼요.",
              "This list looks just like the left sidebar. Drag a row to reorder it, and use ⋯ at the row's right to rename or hide it. Saving applies to everyone's sidebar and tab bar.",
            )}
          </p>
        </div>
        {dirty && <span className="chip subtle">{bi("저장 전", "Unsaved")}</span>}
      </div>

      {loading ? (
        <p className="muted">{bi("불러오는 중…", "Loading…")}</p>
      ) : (
        <div className="admin-nav-preview">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">
              ✧
            </div>
            <div>
              <div className="brand-name">별무리 성경읽기</div>
              <div className="brand-sub">{bi("함께 읽고, 함께 자라요", "Read together, grow together")}</div>
            </div>
          </div>

          <div className="nav-label">{bi("나의 공간", "My space")}</div>
          <ul className="nav admin-nav-list" ref={listRef} aria-label={bi("메뉴 목록", "Menu list")}>
            {order.map((key) => {
              const item = navItemOf(key);
              if (!item) return null;
              const Icon = NAV_ICONS[key];
              const isHidden = hidden.has(key);
              const canHide = key !== "home";
              const dragging = draggingKey === key;
              const isOver = draggingKey !== null && overKey === key && !dragging;
              const menuOpen = menuKey === key;
              const shownLabel = bi(labels[key] || item.ko, item.en);
              return (
                <li
                  key={key}
                  data-nav-row
                  data-nav-key={key}
                  className={`admin-nav-row${isHidden ? " is-hidden" : ""}${dragging ? " is-dragging" : ""}${
                    isOver ? " is-over" : ""
                  }`}
                  {...itemDragProps(key)}
                >
                  <span
                    className="nav-icon admin-nav-grip"
                    {...handleProps(key)}
                    aria-label={`${shownLabel} ${bi("순서 바꾸기", "reorder")}`}
                    title={bi("끌어서 순서 바꾸기 (방향키도 돼요)", "Drag to reorder (arrow keys work too)")}
                  >
                    <Icon size={17} />
                  </span>
                  <span className="admin-nav-text">{shownLabel}</span>
                  {isHidden && <span className="chip subtle small admin-hidden-chip">{bi("숨김", "Hidden")}</span>}
                  <div className="admin-config-menu-wrap" data-admin-overflow="nav">
                    <button
                      type="button"
                      className="admin-more-btn"
                      aria-haspopup="menu"
                      aria-expanded={menuOpen}
                      aria-label={`${shownLabel} ${bi("더보기", "more")}`}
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
                            {bi("홈은 항상 표시돼요.", "Home is always shown.")}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="admin-actions">
        <button type="button" className="primary-btn" onClick={() => void saveMenu()} disabled={!dirty || busy}>
          {busy ? bi("저장하는 중…", "Saving…") : bi("저장", "Save")}
        </button>
        <button type="button" className="secondary-btn" onClick={resetMenu} disabled={busy}>
          {bi("기본 순서·이름으로 되돌리기", "Reset order and names")}
        </button>
        {dirty && (
          <span className="muted small">
            {bi("저장을 눌러야 모든 사용자 화면에 반영돼요.", "Press Save to apply it for everyone.")}
          </span>
        )}
      </div>

      {renamingKey && renamingItem && (
        <AdminRenameDialog
          eyebrow={bi("메뉴 이름", "Menu name")}
          currentName={labels[renamingKey] ?? ""}
          defaultName={renamingItem.ko}
          onClose={() => setRenamingKey(null)}
          onSave={(next) => applyRename(renamingKey, next)}
        />
      )}
    </section>
  );
}

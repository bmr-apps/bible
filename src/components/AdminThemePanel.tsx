import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { ApiError, getThemeConfig, saveThemeConfig } from "../api/client";
import { bi } from "../lib/i18n";
import {
  DEFAULT_THEME_ORDER,
  normalizeThemeConfig,
  themeById,
  type ThemeConfig,
  type ThemeId,
} from "../lib/settings";
import { useToast } from "./Toast";

/**
 * 관리자 화면(/admin)의 [테마 설정] 카드.
 *  · 손잡이(⋮⋮)를 끌어 테마 순서를 바꾼다(마우스·손가락 모두, 방향키도 된다).
 *  · 테마 이름을 직접 고친다 — 빈 칸이면 기본 이름(Space·Night·Cross·Emerald …)을 쓴다.
 *  · 테마를 숨기거나 보인다 — 최소 한 가지는 남긴다.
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
  const [draggingKey, setDraggingKey] = useState<ThemeId | null>(null);
  const [overKey, setOverKey] = useState<ThemeId | null>(null);
  const dragKeyRef = useRef<ThemeId | null>(null);
  const pointerKeyRef = useRef<ThemeId | null>(null);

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

  // ── 드래그로 순서 바꾸기 ───────────────────────────────────────────────
  const moveTo = useCallback((key: ThemeId, targetKey: ThemeId) => {
    setOrder((current) => {
      const from = current.indexOf(key);
      const to = current.indexOf(targetKey);
      if (from < 0 || to < 0 || from === to) return current;
      const next = [...current];
      next.splice(from, 1);
      next.splice(to, 0, key);
      return next;
    });
  }, []);

  /** 마우스는 HTML5 끌어놓기, 손가락·펜은 포인터 끌기로 순서를 바꾼다. */
  useEffect(() => {
    if (!draggingKey) return;
    const move = (event: PointerEvent) => {
      const source = pointerKeyRef.current;
      if (!source) return;
      const row = (document.elementFromPoint(event.clientX, event.clientY) as Element | null)?.closest(
        "[data-theme-row]",
      );
      const target = row?.getAttribute("data-theme-key") as ThemeId | null;
      if (target) {
        moveTo(source, target);
        setOverKey(target);
      }
    };
    const end = () => {
      pointerKeyRef.current = null;
      setDraggingKey(null);
      setOverKey(null);
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", end);
    document.addEventListener("pointercancel", end);
    return () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", end);
      document.removeEventListener("pointercancel", end);
    };
  }, [draggingKey, moveTo]);

  const onHandlePointerDown = (event: ReactPointerEvent<HTMLSpanElement>, key: ThemeId) => {
    // 마우스는 HTML5 끌어놓기가 맡는다(둘이 겹치면 두 번 움직인다).
    if (event.pointerType === "mouse") return;
    pointerKeyRef.current = key;
    setDraggingKey(key);
  };

  const nudge = (key: ThemeId, delta: number) => {
    setOrder((current) => {
      const from = current.indexOf(key);
      const to = from + delta;
      if (from < 0 || to < 0 || to >= current.length) return current;
      const next = [...current];
      next.splice(from, 1);
      next.splice(to, 0, key);
      return next;
    });
  };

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

  const resetThemes = () => {
    setOrder([...DEFAULT_THEME_ORDER] as ThemeId[]);
    setHidden(new Set());
    setNames({});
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

  return (
    <section className="card panel" aria-label={bi("테마 설정", "Theme settings")}>
      <div className="panel-head">
        <div>
          <h2>{bi("테마 설정", "Theme settings")}</h2>
          <p className="muted small">
            {bi(
              "손잡이(⋮⋮)를 끌어 테마 순서를 바꾸고, 이름을 고치고, 숨길 테마를 정해요. 저장하면 모든 사용자의 설정 창 테마 목록에 함께 반영돼요.",
              "Drag the ⋮⋮ handle to reorder themes, rename them, and choose what to hide. Saving applies to everyone's settings list.",
            )}
          </p>
        </div>
        {dirty && <span className="chip subtle">{bi("저장 전", "Unsaved")}</span>}
      </div>

      {loading ? (
        <p className="muted">{bi("불러오는 중…", "Loading…")}</p>
      ) : (
        <ul className="admin-menu-list">
          {order.map((key, index) => {
            const theme = themeById(key);
            if (!theme) return null;
            const isHidden = hidden.has(key);
            const canHide = shownCount > 1 || isHidden;
            const dragging = draggingKey === key;
            const isOver = draggingKey !== null && overKey === key && !dragging;
            return (
              <li
                key={key}
                data-theme-row
                data-theme-key={key}
                className={`admin-menu-row${isHidden ? " is-hidden" : ""}${dragging ? " is-dragging" : ""}${
                  isOver ? " is-over" : ""
                }`}
                onDragOver={(event) => {
                  if (!dragKeyRef.current) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  if (overKey !== key) setOverKey(key);
                }}
                onDrop={(event) => {
                  const source = dragKeyRef.current;
                  if (!source) return;
                  event.preventDefault();
                  moveTo(source, key);
                  dragKeyRef.current = null;
                  setDraggingKey(null);
                  setOverKey(null);
                }}
              >
                <span
                  className="admin-drag-handle"
                  role="button"
                  tabIndex={0}
                  draggable
                  aria-label={`${theme.name} ${bi("순서 바꾸기", "reorder")}`}
                  title={bi("끌어서 순서 바꾸기 (방향키도 돼요)", "Drag to reorder (arrow keys work too)")}
                  onDragStart={(event) => {
                    dragKeyRef.current = key;
                    setDraggingKey(key);
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData("text/plain", key);
                  }}
                  onDragEnd={() => {
                    dragKeyRef.current = null;
                    setDraggingKey(null);
                    setOverKey(null);
                  }}
                  onPointerDown={(event) => onHandlePointerDown(event, key)}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowUp") {
                      event.preventDefault();
                      nudge(key, -1);
                    } else if (event.key === "ArrowDown") {
                      event.preventDefault();
                      nudge(key, 1);
                    }
                  }}
                >
                  ⋮⋮
                </span>
                <span className="admin-menu-index" aria-hidden="true">
                  {index + 1}
                </span>
                <span className={`theme-preview ${theme.id}`} aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                <span className="admin-menu-name">
                  <label className="admin-menu-label">
                    <span className="sr-only">{`${theme.name} ${bi("이름", "name")}`}</span>
                    <input
                      type="text"
                      value={names[key] ?? ""}
                      maxLength={20}
                      placeholder={theme.name}
                      onChange={(event) =>
                        setNames((current) => {
                          const next = { ...current };
                          const value = event.target.value;
                          if (value.trim()) next[key] = value;
                          else delete next[key];
                          return next;
                        })
                      }
                    />
                  </label>
                  {isHidden && <span className="chip subtle small">{bi("숨김", "Hidden")}</span>}
                </span>
                <label
                  className={`admin-hide${canHide ? "" : " is-locked"}`}
                  title={
                    canHide
                      ? bi("이 테마를 숨기거나 보여요.", "Hide or show this theme.")
                      : bi("테마는 최소 한 가지는 보여야 해요.", "At least one theme must stay visible.")
                  }
                >
                  <input
                    type="checkbox"
                    checked={!isHidden}
                    onChange={() => toggleHidden(key)}
                    disabled={!canHide}
                  />
                  <span className="switch" aria-hidden="true" />
                  <span className="admin-hide-label">{bi("표시", "Show")}</span>
                </label>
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
    </section>
  );
}

// 관리자 설정 목록(테마 카드·메뉴 행)의 순서 바꾸기.
//  · 마우스: 항목 자체를 HTML5 끌어놓기로 끌어 옮긴다.
//  · 손가락·펜: 손잡이([data-sort-handle])나 항목을 눌러 끌면 포인터 아래에 있는 항목과 자리를 바꾼다.
//  · 키보드: 손잡이에 초점을 두고 방향키로 한 칸씩 옮긴다.
import {
  useCallback,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";

type SortableOptions<T extends string> = {
  /** 원본 항목을 대상 항목 자리로 옮긴다. */
  onMove: (source: T, target: T) => void;
  /** 방향키 — 한 칸 앞(-1)/뒤(+1)로 옮긴다. */
  onNudge: (source: T, delta: number) => void;
  /** 항목들이 들어 있는 상자 — 포인터 아래 항목을 이 안에서만 찾는다. */
  listRef: RefObject<HTMLElement | null>;
  /** 항목 요소에 붙는 data 속성 이름. */
  keyAttr?: string;
};

const NO_DRAG_SELECTOR = "[data-no-drag], button, a, input, textarea, select";

export function useSortableDrag<T extends string>({
  onMove,
  onNudge,
  listRef,
  keyAttr = "data-sort-key",
}: SortableOptions<T>) {
  const [draggingKey, setDraggingKey] = useState<T | null>(null);
  const [overKey, setOverKey] = useState<T | null>(null);
  const dragKeyRef = useRef<T | null>(null);
  const pointerRef = useRef<{
    key: T;
    pointerId: number;
    startX: number;
    startY: number;
    active: boolean;
  } | null>(null);

  /** 좌표 아래에 있는 항목(없으면 가장 가까운 항목)을 찾는다 — 2열 카드 그리드와 세로 목록 모두에 쓴다. */
  const findTarget = useCallback(
    (x: number, y: number): T | null => {
      const box = listRef.current;
      if (!box) return null;
      const items = Array.from(box.querySelectorAll<HTMLElement>(`[${keyAttr}]`));
      let best: { key: T; dist: number } | null = null;
      for (const el of items) {
        const key = el.getAttribute(keyAttr) as T | null;
        if (!key) continue;
        const rect = el.getBoundingClientRect();
        if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return key;
        const dx = x < rect.left ? rect.left - x : x > rect.right ? x - rect.right : 0;
        const dy = y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0;
        const dist = dx * dx + dy * dy;
        if (!best || dist < best.dist) best = { key, dist };
      }
      // 목록에서 너무 멀리 벗어난 곳이면 바꾸지 않는다.
      return best && best.dist <= 64 * 64 ? best.key : null;
    },
    [keyAttr, listRef],
  );

  // ── 포인터(손가락·펜) 끌기 ──────────────────────────────────────────────
  const onItemPointerDown = (event: ReactPointerEvent<HTMLElement>, key: T) => {
    // 마우스는 HTML5 끌어놓기가 맡는다(둘이 겹치면 두 번 움직인다).
    if (event.pointerType === "mouse") return;
    if (event.button !== 0 && event.pointerType === "pen") return;
    const target = event.target as HTMLElement | null;
    if (target?.closest(NO_DRAG_SELECTOR)) return;
    const handle = target?.closest("[data-sort-handle]");
    const item = event.currentTarget;
    try {
      item.setPointerCapture(event.pointerId);
    } catch {
      /* 포인터 캡처를 쓸 수 없는 브라우저는 그대로 진행한다 */
    }
    pointerRef.current = {
      key,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      active: Boolean(handle),
    };
    if (handle) {
      // 손잡이는 touch-action:none 이라 곧바로 끌기 시작한다.
      event.preventDefault();
      setDraggingKey(key);
      setOverKey(key);
    }
  };

  const onItemPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const state = pointerRef.current;
    if (!state || state.pointerId !== event.pointerId) return;
    if (!state.active) {
      // 항목 본체를 눌렀을 때는 손가락이 조금 움직여야 끌기로 본다(탭과 구분).
      const moved = Math.hypot(event.clientX - state.startX, event.clientY - state.startY);
      if (moved < 7) return;
      state.active = true;
      setDraggingKey(state.key);
      setOverKey(state.key);
    }
    event.preventDefault();
    const target = findTarget(event.clientX, event.clientY);
    if (target && target !== state.key) {
      onMove(state.key, target);
      setOverKey(target);
    }
    // 화면 위·아래 가장자리로 끌면 긴 목록을 따라 내려가게 한다.
    const edge = 64;
    if (event.clientY < edge) window.scrollBy(0, -14);
    else if (event.clientY > window.innerHeight - edge) window.scrollBy(0, 14);
  };

  const endPointer = (event: ReactPointerEvent<HTMLElement>) => {
    const state = pointerRef.current;
    if (!state || state.pointerId !== event.pointerId) return;
    pointerRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      /* 이미 풀렸으면 그만둔다 */
    }
    setDraggingKey(null);
    setOverKey(null);
  };

  // ── 마우스 HTML5 끌어놓기 ───────────────────────────────────────────────
  const onItemDragStart = (event: ReactDragEvent<HTMLElement>, key: T) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest(NO_DRAG_SELECTOR)) {
      event.preventDefault();
      return;
    }
    dragKeyRef.current = key;
    setDraggingKey(key);
    event.dataTransfer.effectAllowed = "move";
    try {
      event.dataTransfer.setData("text/plain", key);
    } catch {
      /* 일부 브라우저는 setData 를 막는다 */
    }
  };

  const onItemDragEnd = () => {
    dragKeyRef.current = null;
    setDraggingKey(null);
    setOverKey(null);
  };

  const onItemDragOver = (event: ReactDragEvent<HTMLElement>, key: T) => {
    if (!dragKeyRef.current) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (key !== dragKeyRef.current) setOverKey(key);
  };

  const onItemDrop = (event: ReactDragEvent<HTMLElement>, key: T) => {
    const source = dragKeyRef.current;
    if (!source) return;
    event.preventDefault();
    if (source !== key) onMove(source, key);
    dragKeyRef.current = null;
    setDraggingKey(null);
    setOverKey(null);
  };

  // ── 키보드 ──────────────────────────────────────────────────────────────
  const onHandleKeyDown = (event: ReactKeyboardEvent<HTMLElement>, key: T) => {
    if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      event.preventDefault();
      onNudge(key, -1);
    } else if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      event.preventDefault();
      onNudge(key, 1);
    }
  };

  return {
    /** 지금 끌고 있는 항목 열쇠 */
    draggingKey,
    /** 포인터·끌기가 올라가 있는 항목 열쇠 */
    overKey,
    /** 항목(<li>)에 펼쳐 넣는 속성 */
    itemDragProps: (key: T) => ({
      draggable: true,
      onDragStart: (event: ReactDragEvent<HTMLElement>) => onItemDragStart(event, key),
      onDragEnd: onItemDragEnd,
      onDragOver: (event: ReactDragEvent<HTMLElement>) => onItemDragOver(event, key),
      onDrop: (event: ReactDragEvent<HTMLElement>) => onItemDrop(event, key),
      onPointerDown: (event: ReactPointerEvent<HTMLElement>) => onItemPointerDown(event, key),
      onPointerMove: onItemPointerMove,
      onPointerUp: endPointer,
      onPointerCancel: endPointer,
      onLostPointerCapture: endPointer,
    }),
    /** 손가락으로 끌 손잡이에 펼쳐 넣는 속성 */
    handleProps: (key: T) => ({
      "data-sort-handle": "",
      role: "button" as const,
      tabIndex: 0,
      onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => onHandleKeyDown(event, key),
    }),
  };
}

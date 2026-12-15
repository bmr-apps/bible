// 팝업 창을 제목 줄(헤더)을 잡아 끌어 옮기는 동작.
// 창은 화면 가운데(flex)에 있으므로, 끈 거리만큼 transform 으로 밀어 준다 — 문서 배치는 그대로라
// 뒤에 비치는 배경(테마)을 가리지 않고 창만 옆으로 옮겨진다. 창을 닫았다 다시 열면 0(가운데)으로 돌아간다.
// 마우스·손가락·펜을 pointer 이벤트 하나로 받는다.
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

/** 창이 화면 위·아래 가장자리에서 최소한 남기는 여백(px). */
const EDGE = 24;
/** 가로로 최소한 화면 안에 남기는 창 폭(px) — 이만큼은 남아야 다시 잡아 끌 수 있다. */
const KEEP_X = 96;
/** 세로로 최소한 화면 안에 남기는 머리(제목 줄) 높이(px). */
const KEEP_HEADER = 40;

/** 옮기기 전 창의 자리 — transform 을 걷어 낸 화면 좌표. */
type Base = { left: number; top: number; width: number; height: number };

type DragState = {
  pointerId: number;
  startX: number;
  startY: number;
  fromX: number;
  fromY: number;
  base: Base;
  header: number;
};

// 누를 수 있는 요소(닫기 버튼·입력칸·고르기 버튼) 위에서 시작한 끌기는 창을 옮기지 않는다.
const NO_DRAG =
  "button, a, input, textarea, select, label, [role='radio'], [role='button'], [contenteditable='true'], [data-no-drag]";

function onGrabArea(target: EventTarget | null): boolean {
  return !(target instanceof Element) || target.closest(NO_DRAG) === null;
}

export function useDialogDrag(open: boolean) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<HTMLDivElement | null>(null);
  /** 지금까지 옮긴 거리(px). 다시 그릴 때마다 이 값을 창에 되살린다. */
  const offset = useRef({ x: 0, y: 0 });
  const dragState = useRef<DragState | null>(null);
  const [dragging, setDragging] = useState(false);

  /** 옮긴 거리를 창에 바로 반영한다 — 끄는 동안 다시 그리지 않고 style 만 고쳐 손끝을 따라오게. */
  const apply = useCallback(() => {
    const node = dialogRef.current;
    if (!node) return;
    const { x, y } = offset.current;
    if (!x && !y) {
      node.style.removeProperty("transform");
      return;
    }
    node.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  }, []);

  /** 창이 화면 밖으로 완전히 사라지지 않게 옮길 수 있는 범위 안으로 가둔다. */
  const clamp = (x: number, y: number, base: Base, header: number) => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const minX = KEEP_X - (base.left + base.width);
    const maxX = vw - KEEP_X - base.left;
    const minY = EDGE - base.top;
    // 아래로 끌어 내려도 제목 줄은 화면 안에 남긴다(닫기 버튼을 잃지 않게).
    const maxY = vh - EDGE - Math.min(header || KEEP_HEADER, base.height) - base.top;
    return {
      x: Math.min(Math.max(x, minX), Math.max(minX, maxX)),
      y: Math.min(Math.max(y, minY), Math.max(minY, maxY)),
    };
  };

  const baseNow = (): Base | null => {
    const node = dialogRef.current;
    if (!node) return null;
    const rect = node.getBoundingClientRect();
    return {
      left: rect.left - offset.current.x,
      top: rect.top - offset.current.y,
      width: rect.width,
      height: rect.height,
    };
  };

  /** 화면 크기가 바뀌면 지금 자리에서 다시 가둔다(창이 밖에 남아 있지 않게). */
  const reclamp = useCallback(() => {
    if (dragState.current) return;
    const base = baseNow();
    if (!base) return;
    offset.current = clamp(offset.current.x, offset.current.y, base, handleRef.current?.offsetHeight ?? 0);
    apply();
  }, [apply]);

  // 창을 열 때마다 가운데에서 시작한다.
  useEffect(() => {
    offset.current = { x: 0, y: 0 };
    dragState.current = null;
    setDragging(false);
    apply();
  }, [open, apply]);

  // 테마를 고르는 등 창이 다시 그려져도 옮겨 둔 자리를 잃지 않게 매번 되살린다.
  useEffect(() => {
    apply();
  });

  useEffect(() => {
    if (!open) return;
    window.addEventListener("resize", reclamp);
    window.addEventListener("orientationchange", reclamp);
    return () => {
      window.removeEventListener("resize", reclamp);
      window.removeEventListener("orientationchange", reclamp);
    };
  }, [open, reclamp]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (!onGrabArea(event.target)) return;
    const base = baseNow();
    if (!base) return;
    dragState.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      fromX: offset.current.x,
      fromY: offset.current.y,
      base,
      header: handleRef.current?.offsetHeight ?? 0,
    };
    // 손가락이 헤더를 벗어나도 계속 따라오게 하고, 끄는 동안 글자가 선택되지 않게 한다.
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* 캡처를 못 해도 창 안에서 끄는 동안은 그대로 따라온다. */
    }
    event.preventDefault();
    setDragging(true);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = dragState.current;
    if (!state || state.pointerId !== event.pointerId) return;
    offset.current = clamp(
      state.fromX + (event.clientX - state.startX),
      state.fromY + (event.clientY - state.startY),
      state.base,
      state.header,
    );
    apply();
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = dragState.current;
    if (!state || state.pointerId !== event.pointerId) return;
    dragState.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  return {
    dialogRef,
    handleRef,
    dragging,
    handleProps: {
      onPointerDown,
      onPointerMove,
      onPointerUp: endDrag,
      onPointerCancel: endDrag,
      onLostPointerCapture: endDrag,
    },
  };
}

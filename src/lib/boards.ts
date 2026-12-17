import { useEffect, useState } from "react";
import { getBoardSettings } from "../api/client";
import type { BoardSettings } from "../api/types";

/** 저장값이 없을 때의 기본값 — 두 게시판 모두 익명을 허용한다. */
export const DEFAULT_BOARDS: BoardSettings = {
  allow_anonymous_meditation: true,
  allow_anonymous_prayer: true,
  allow_anonymous_qna: true,
};

/**
 * 게시판별 익명 작성 허용 여부 — 화면에 들어올 때 한 번 읽는다.
 * 관리자가 /admin 에서 끄면 새 글부터 실명으로만 올라간다(이미 쓴 익명 글은 그대로).
 */
export function useBoardSettings(): BoardSettings {
  const [settings, setSettings] = useState<BoardSettings>(DEFAULT_BOARDS);

  useEffect(() => {
    let cancelled = false;
    getBoardSettings()
      .then((value) => {
        if (!cancelled) setSettings(value);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  return settings;
}

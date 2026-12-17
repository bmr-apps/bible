import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useAuth } from "./AuthContext";
import { local } from "../store.js";

/**
 * 관리자 모드 — 관리자만 켤 수 있는 '관리자로 보기' 스위치.
 *
 * 평소 화면은 일반 사용자와 똑같이 보이고(익명 글은 그냥 '익명', 남의 글에 손댈 버튼 없음),
 * 관리자 모드를 켜면 그때만 익명 글의 실명과 게시글 ⋯(숨기기·삭제) 메뉴가 나타난다.
 * 상태는 이 브라우저(localStorage 'bible:adminMode')에 남아 새로 고쳐도 유지된다.
 */
const KEY = "adminMode";

interface AdminModeValue {
  /** 관리자 모드가 켜져 있는지 — 관리자가 아니면 늘 false. */
  adminMode: boolean;
  /** 관리자일 때만 켜고 끌 수 있다. */
  canToggle: boolean;
  setAdminMode: (on: boolean) => void;
  toggleAdminMode: () => void;
}

const AdminModeContext = createContext<AdminModeValue | null>(null);

export function AdminModeProvider({ children }: { children: ReactNode }) {
  const { admin } = useAuth();
  const [stored, setStored] = useState(() => local.get(KEY) === true);

  // 관리자가 아니면(로그아웃·권한 해제) 모드도 함께 꺼진다.
  useEffect(() => {
    if (admin === false && stored) {
      setStored(false);
      local.set(KEY, false);
    }
  }, [admin, stored]);

  const setAdminMode = useCallback((on: boolean) => {
    setStored(on);
    local.set(KEY, on);
  }, []);

  const toggleAdminMode = useCallback(() => {
    setStored((current) => {
      const next = !current;
      local.set(KEY, next);
      return next;
    });
  }, []);

  const value = useMemo<AdminModeValue>(
    () => ({
      adminMode: admin === true && stored,
      canToggle: admin === true,
      setAdminMode,
      toggleAdminMode,
    }),
    [admin, stored, setAdminMode, toggleAdminMode],
  );

  return <AdminModeContext.Provider value={value}>{children}</AdminModeContext.Provider>;
}

export function useAdminMode(): AdminModeValue {
  const value = useContext(AdminModeContext);
  if (!value) throw new Error("useAdminMode must be used inside AdminModeProvider");
  return value;
}

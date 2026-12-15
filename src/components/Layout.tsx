import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { isLegacyDefaultGoal } from "../lib/goals";
import { formatPercent } from "../lib/format";
import { ROUTES } from "../lib/routes";

const NAV = [
  { to: ROUTES.home, label: "홈", icon: "⌂", end: true },
  { to: ROUTES.read, label: "성경 읽기", icon: "▤" },
  { to: ROUTES.checklist, label: "읽기표", icon: "▦" },
  { to: ROUTES.goal, label: "나의 목표", icon: "◎" },
  { to: ROUTES.gratitude, label: "한줄감사", icon: "✎" },
  { to: ROUTES.meditation, label: "묵상 나눔", icon: "❞" },
  { to: ROUTES.people, label: "친구들", icon: "♧" },
  { to: ROUTES.messages, label: "메시지", icon: "✉" },
];

const MOBILE_NAV = NAV;

const TITLES: Record<string, string> = {
  "/": "홈",
  "/read": "성경 읽기",
  "/checklist": "읽기표",
  "/goal": "나의 목표",
  "/gratitude": "오늘의 한줄감사",
  "/meditation": "묵상 나눔",
  "/people": "친구들",
  "/messages": "메시지",
};

function currentTitle(pathname: string): string {
  if (pathname.startsWith("/read")) return "성경 읽기";
  if (pathname.startsWith("/gratitude")) return "오늘의 한줄감사";
  if (pathname.startsWith("/meditation")) return "묵상 나눔";
  if (pathname.startsWith("/people")) return "친구들";
  if (pathname.startsWith("/messages")) return "메시지";
  return TITLES[pathname] ?? "별무리 성경읽기";
}

export function Layout() {
  const { me, logout } = useAuth();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      api
        .getConversations()
        .then((data) => {
          if (!cancelled) setUnread(data.unread_total);
        })
        .catch(() => {
          /* 배지 갱신 실패는 조용히 넘긴다 */
        });
    };
    load();
    window.addEventListener("bmr:unread", load);
    return () => {
      cancelled = true;
      window.removeEventListener("bmr:unread", load);
    };
  }, [location.pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const handle = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", handle);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", handle);
      document.removeEventListener("keydown", escape);
    };
  }, [menuOpen]);

  if (!me) return null;
  const initial = me.user.display_name.slice(0, 1) || "별";
  const progress = me.progress.total;
  // 사이드바 미니 카드 — 진행 중인 목표가 있으면 그 목표 이름과 진행률을 쓴다.
  const currentGoal =
    me.active_goal && !isLegacyDefaultGoal(me.active_goal) ? me.active_goal : null;
  const miniTitle = currentGoal?.title.trim() || "성경 전체 읽기";
  const mini = currentGoal
    ? {
        completed: currentGoal.completed_chapters,
        total: currentGoal.chapters_total,
        percent: currentGoal.percent,
      }
    : progress;

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="주요 메뉴">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            ✧
          </div>
          <div>
            <div className="brand-name">별무리 성경읽기</div>
            <div className="brand-sub">함께 읽고, 함께 자라요</div>
          </div>
        </div>

        <div className="nav-label">나의 공간</div>
        <nav className="nav">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => `nav-btn${isActive ? " active" : ""}`}
            >
              <span className="nav-icon" aria-hidden="true">
                {item.icon}
              </span>
              {item.label}
              {item.to === ROUTES.messages && unread > 0 && (
                <span className="nav-badge" aria-label={`읽지 않은 메시지 ${unread}개`}>
                  {unread}
                </span>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-spacer" />
        <div className="goal-mini">
          <div className="goal-mini-title" title={miniTitle}>🌱 {miniTitle}</div>
          <p>
            {mini.completed.toLocaleString("ko-KR")} / {mini.total.toLocaleString("ko-KR")}장
            · {formatPercent(mini.percent)}
          </p>
          <div className="mini-track" aria-hidden="true">
            <i style={{ width: `${Math.min(100, mini.percent)}%` }} />
          </div>
        </div>

        <div className="side-user">
          <div className="avatar" aria-hidden="true">
            {initial}
          </div>
          <div className="side-user-text">
            <strong>{me.user.display_name}</strong>
            <small>{me.user.email}</small>
          </div>
          <button type="button" className="icon-btn" onClick={() => void logout()} aria-label="로그아웃">
            ⏻
          </button>
        </div>
      </aside>

      <main className="main">
        <div className="mobile-head">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">
              ✧
            </div>
            <div className="brand-name">별무리 성경읽기</div>
          </div>
          <div className="avatar" aria-hidden="true">
            {initial}
          </div>
        </div>

        <header className="topbar">
          <div className="crumb">
            나의 공간&nbsp; / &nbsp;<b>{currentTitle(location.pathname)}</b>
          </div>
          <div className="top-actions">
            <span className="chip progress-chip">
              완독 {progress.completed.toLocaleString("ko-KR")}장 · {formatPercent(progress.percent)}
            </span>
            <div className="profile-wrap" ref={menuRef}>
              <button
                type="button"
                className="top-user"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((open) => !open)}
              >
                <span className="avatar" aria-hidden="true">
                  {initial}
                </span>
                <span className="top-name">{me.user.display_name}</span>
                <span aria-hidden="true" className="caret">
                  ▾
                </span>
              </button>
              {menuOpen && (
                <div className="profile-menu" role="menu">
                  <div className="profile-menu-head">
                    <strong>{me.user.display_name}</strong>
                    <small>{me.user.email}</small>
                  </div>
                  <div className="sep" />
                  <button type="button" role="menuitem" onClick={() => void logout()}>
                    로그아웃
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <div className="content">
          <Outlet />
        </div>
      </main>

      <nav className="mobile-nav" aria-label="하단 메뉴">
        {MOBILE_NAV.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) => (isActive ? "active" : "")}
          >
            <i aria-hidden="true">
              {item.icon}
              {item.to === ROUTES.messages && unread > 0 && <span className="mobile-badge">{unread}</span>}
            </i>
            {item.label === "성경 읽기"
              ? "성경읽기"
              : item.label === "묵상 나눔"
                ? "묵상"
                : item.label.replace("나의 ", "").replace("친구들", "친구")}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

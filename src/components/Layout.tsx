import { useCallback, useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { api, getNavConfig, getSafetyAlertCount } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { useAdminMode } from "../auth/AdminModeContext";
import { SettingsDialog } from "./SettingsDialog";
import { WelcomeDialog } from "./WelcomeDialog";
import { Avatar } from "./Avatar";
import { AvatarDialog } from "./AvatarDialog";
import { GearIcon, NAV_ICONS, PencilIcon, PowerIcon } from "./Icons";
import { isLegacyDefaultGoal } from "../lib/goals";
import { formatPercent } from "../lib/format";
import { navItemOf, navKeyForPath, normalizeNavConfig, visibleNav, withCustomLabel, type NavConfig } from "../lib/nav";
import { ROUTES } from "../lib/routes";
import { useSettings } from "../settings/SettingsContext";
import { local } from "../store.js";
import { bi, tpl } from "../lib/i18n";

const TITLES: Record<string, string> = {
  "/": "홈",
  "/read": "성경 읽기",
  "/checklist": "읽기표",
  "/goal": "함께 읽기",
  "/gratitude": "오늘의 한줄감사",
  "/meditation": "묵상 나눔",
  "/prayers": "기도 나눔",
  "/qna": "성경 Q&A",
  "/people": "멤버",
  "/messages": "메시지",
  "/admin": "관리자",
};

function currentTitle(pathname: string): string {
  if (pathname.startsWith("/read")) return "성경 읽기";
  if (pathname.startsWith("/gratitude")) return "오늘의 한줄감사";
  if (pathname.startsWith("/meditation")) return "묵상 나눔";
  if (pathname.startsWith("/prayers")) return "기도 나눔";
  if (pathname.startsWith("/qna")) return "성경 Q&A";
  if (pathname.startsWith("/people")) return "멤버";
  if (pathname.startsWith("/messages")) return "메시지";
  if (pathname === "/admin") return "관리자";
  return TITLES[pathname] ?? "별무리 성경읽기";
}

/** 상단 길잡이 이름 — 관리자가 메뉴 이름을 바꿨으면 그 이름을 쓴다. */
function pageTitle(pathname: string, config: NavConfig | null): string {
  const key = navKeyForPath(pathname);
  const item = key ? navItemOf(key) : undefined;
  const label = key ? normalizeNavConfig(config).labels[key] : undefined;
  if (item) {
    // 감사 화면만 메뉴 이름(한줄감사)과 화면 이름(오늘의 한줄감사)이 다르다.
    if (item.key === "gratitude") return bi("오늘의 한줄감사", "Today's gratitude");
    const custom = label ? withCustomLabel(item, { [item.key]: label }) : item;
    return bi(custom.ko, custom.en);
  }
  return bi(currentTitle(pathname), currentTitle(pathname));
}

const ONBOARDED_KEY = "onboarded";

const SEEN_KEYS = {
  meditation: "notify.seen.meditation",
  following: "notify.seen.following",
  gratitude: "notify.seen.gratitude",
  prayer: "notify.seen.prayer",
  qna: "notify.seen.qna",
  cheer: "notify.seen.cheer",
} as const;

/** 배지로 세는 소식의 종류 — 새 소식이 늘었는지 비교해 브라우저 알림을 띄운다. */
type NoticeCounts = {
  meditation: number;
  following: number;
  gratitude: number;
  goal: number;
  message: number;
  prayer: number;
  qna: number;
  cheer: number;
};

const EMPTY_COUNTS: NoticeCounts = {
  meditation: 0,
  following: 0,
  gratitude: 0,
  goal: 0,
  message: 0,
  prayer: 0,
  qna: 0,
  cheer: 0,
};

/** 처음 보는 사람도 쌓이지 않게, 저장된 시각이 없으면 최근 3일을 본 것으로 친다. */
function seenAt(key: string): string {
  const saved = local.get(key);
  if (typeof saved === "string") return saved;
  return new Date(Date.now() - 3 * 86_400_000).toISOString();
}

export function Layout() {
  const { me, logout, admin } = useAuth();
  const { adminMode, canToggle, toggleAdminMode } = useAdminMode();
  const { settings, reloadThemes, reloadSiteDisplay } = useSettings();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // 처음 로그인한 브라우저에만 웰컴 설정 창을 띄운다(bible:onboarded 가 없을 때 한 번).
  // 주소에 ?welcome=1 을 붙이면 이미 본 브라우저에서도 다시 열어 볼 수 있다(설정을 미리 볼 때).
  const [welcomeOpen, setWelcomeOpen] = useState(
    () =>
      (typeof window !== "undefined" &&
        new URLSearchParams(window.location.search).get("welcome") === "1") ||
      local.get(ONBOARDED_KEY) !== "1",
  );
  const [avatarOpen, setAvatarOpen] = useState(false);
  const finishWelcome = useCallback(() => {
    local.set(ONBOARDED_KEY, "1");
    setWelcomeOpen(false);
    // ?welcome=1 로 열어 본 경우 새로고침해도 또 뜨지 않게 주소에서 뺀다.
    if (typeof window !== "undefined" && window.location.search.includes("welcome=1")) {
      const url = new URL(window.location.href);
      url.searchParams.delete("welcome");
      window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    }
  }, []);
  const [unread, setUnread] = useState(0);
  // 관리자에게만 보이는 '미확인 AI 자동 숨김' 알림 수 — 관리자 메뉴 배지에 쓴다.
  const [adminAlerts, setAdminAlerts] = useState(0);
  // 메뉴 순서·숨김 — DB(bible.app_config)에 저장된 값을 모든 사용자가 함께 쓴다.
  const [navConfig, setNavConfig] = useState<NavConfig | null>(null);
  const [badges, setBadges] = useState({ meditation: 0, following: 0, gratitude: 0, goal: 0, prayer: 0, qna: 0 });
  const menuRef = useRef<HTMLDivElement | null>(null);
  const mobileNavRef = useRef<HTMLElement | null>(null);
  const previousBadges = useRef<NoticeCounts | null>(null);
  const notify = settings.notify;

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  // 로그인한 뒤에야 테마 설정(관리자가 정한 순서·이름·숨김)과 사이트 표시 설정(닉네임·카드 불투명도)을 읽을 수 있다 — 들어오면 한 번 읽는다.
  useEffect(() => {
    void reloadThemes();
    void reloadSiteDisplay();
  }, [reloadThemes, reloadSiteDisplay]);

  // 관리자가 메뉴를 저장하면(bmr:nav) 사이드바·하단 탭을 바로 다시 읽는다.
  const loadNav = useCallback(() => {
    void getNavConfig().then(setNavConfig);
  }, []);

  useEffect(() => {
    loadNav();
    window.addEventListener("bmr:nav", loadNav);
    return () => window.removeEventListener("bmr:nav", loadNav);
  }, [loadNav]);

  // 하단 탭이 12개로 늘어 가로로 넘친다 — 지금 화면의 탭이 가운데로 오게 옮겨 준다.
  useEffect(() => {
    const active = mobileNavRef.current?.querySelector("a.active");
    if (active instanceof HTMLElement) {
      active.scrollIntoView({ inline: "center", block: "nearest" });
    }
  }, [location.pathname]);

  // 알림 배지 — 켜 둔 카테고리만 센다.
  const loadBadges = useCallback(async () => {
    const next: NoticeCounts = { ...EMPTY_COUNTS };
    const jobs: Promise<void>[] = [];
    if (notify.meditation) {
      jobs.push(
        api
          .countMeditationSince(seenAt(SEEN_KEYS.meditation))
          .then((count) => {
            next.meditation = count;
          })
          .catch(() => {}),
      );
    }
    if (notify.following) {
      jobs.push(
        api
          .countFollowingMeditationSince(seenAt(SEEN_KEYS.following))
          .then((count) => {
            next.following = count;
          })
          .catch(() => {}),
      );
    }
    if (notify.gratitude) {
      jobs.push(
        api
          .countGratitudeSince(seenAt(SEEN_KEYS.gratitude))
          .then((count) => {
            next.gratitude = count;
          })
          .catch(() => {}),
      );
    }
    if (notify.goal) {
      jobs.push(
        api
          .countPendingInvitations()
          .then((count) => {
            next.goal = count;
          })
          .catch(() => {}),
      );
    }
    if (notify.message) {
      jobs.push(
        api
          .getConversations()
          .then((data) => {
            next.message = data.unread_total;
          })
          .catch(() => {}),
      );
    }
    if (notify.prayer) {
      jobs.push(
        api
          .countPrayerSince(seenAt(SEEN_KEYS.prayer))
          .then((count) => {
            next.prayer = count;
          })
          .catch(() => {}),
      );
    }
    if (notify.qna) {
      jobs.push(
        api
          .countQnaSince(seenAt(SEEN_KEYS.qna))
          .then((count) => {
            next.qna = count;
          })
          .catch(() => {}),
      );
    }
    if (notify.cheer) {
      jobs.push(
        api
          .countCheersSince(seenAt(SEEN_KEYS.cheer))
          .then((count) => {
            next.cheer = count;
          })
          .catch(() => {}),
      );
    }
    await Promise.all(jobs);

    setBadges({
      // 같은 글을 두 카테고리에서 겹쳐 세지 않도록 큰 쪽을 쓴다.
      meditation: Math.max(next.meditation, next.following),
      following: next.following,
      gratitude: next.gratitude,
      goal: next.goal,
      prayer: next.prayer,
      qna: next.qna,
    });
    setUnread(next.message);

    // 새 소식이 늘었고 브라우저 알림이 허용돼 있으면 한 번 알린다.
    const previous = previousBadges.current;
    previousBadges.current = next;
    if (!previous || typeof Notification === "undefined" || Notification.permission !== "granted") {
      return;
    }
    const fresh: string[] = [];
    if (next.following > previous.following && notify.following) {
      fresh.push(tpl`팔로잉 새 묵상 ${next.following}건`);
    }
    if (next.meditation > previous.meditation) fresh.push(tpl`묵상 나눔 새 소식 ${next.meditation}건`);
    if (next.gratitude > previous.gratitude) fresh.push(tpl`오늘의 한줄감사 새 글 ${next.gratitude}건`);
    if (next.prayer > previous.prayer) fresh.push(tpl`기도 나눔 새 글 ${next.prayer}건`);
    if (next.qna > previous.qna) fresh.push(tpl`성경 Q&A 새 소식 ${next.qna}건`);
    if (next.goal > previous.goal) fresh.push(tpl`함께 읽기 초대 ${next.goal}건`);
    if (next.message > previous.message) fresh.push(tpl`읽지 않은 메시지 ${next.message}건`);
    if (next.cheer > previous.cheer) fresh.push(tpl`친구 응원 ${next.cheer}건`);
    if (fresh.length > 0) {
      try {
        new Notification(bi("별무리 성경읽기", "BMR Bible Reading"), { body: fresh.join(" · "), tag: "bible-new" });
      } catch {
        /* 알림을 못 띄워도 화면은 그대로 쓴다 */
      }
    }
  }, [
    notify.meditation,
    notify.following,
    notify.gratitude,
    notify.goal,
    notify.message,
    notify.prayer,
    notify.qna,
    notify.cheer,
  ]);

  // 화면을 옮기면 그 화면의 새 소식은 확인한 것으로 친다.
  useEffect(() => {
    if (location.pathname.startsWith(ROUTES.meditation)) {
      local.set(SEEN_KEYS.meditation, new Date().toISOString());
      local.set(SEEN_KEYS.following, new Date().toISOString());
    }
    if (location.pathname.startsWith(ROUTES.gratitude)) {
      local.set(SEEN_KEYS.gratitude, new Date().toISOString());
    }
    if (location.pathname.startsWith(ROUTES.prayer)) {
      local.set(SEEN_KEYS.prayer, new Date().toISOString());
    }
    if (location.pathname.startsWith(ROUTES.qna)) {
      local.set(SEEN_KEYS.qna, new Date().toISOString());
    }
    // 받은 응원은 홈의 멤버 소식에서 보므로 홈을 열면 본 것으로 친다.
    if (location.pathname === ROUTES.home) {
      local.set(SEEN_KEYS.cheer, new Date().toISOString());
    }
    void loadBadges();
    window.addEventListener("bmr:unread", loadBadges);
    const timer = window.setInterval(() => void loadBadges(), 60_000);
    return () => {
      window.removeEventListener("bmr:unread", loadBadges);
      window.clearInterval(timer);
    };
  }, [location.pathname, loadBadges]);

  // 관리자 메뉴 배지 — 미확인 AI 자동 숨김 알림 수(관리자만). 패널에서 확인 처리하면 bmr:safety-alerts 로 바로 새로 읽는다.
  useEffect(() => {
    if (admin !== true) {
      setAdminAlerts(0);
      return;
    }
    const loadAlerts = () => {
      void getSafetyAlertCount()
        .then(setAdminAlerts)
        .catch(() => {});
    };
    loadAlerts();
    window.addEventListener("bmr:safety-alerts", loadAlerts);
    const timer = window.setInterval(loadAlerts, 60_000);
    return () => {
      window.removeEventListener("bmr:safety-alerts", loadAlerts);
      window.clearInterval(timer);
    };
  }, [admin]);

  // 매일 성경읽기 리마인더 — 앱을 열어 둔 동안, 하루 한 번.
  useEffect(() => {
    if (!notify.reminder) return;
    const check = () => {
      if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      if (hhmm < settings.reminderTime) return;
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(now);
      const key = `notify.reminder.${today}`;
      if (local.get(key)) return;
      local.set(key, new Date().toISOString());
      try {
        new Notification(bi("오늘의 성경읽기", "Today's reading"), {
          body: bi(
            "한 장이라도 좋아요. 오늘의 말씀을 함께 읽어요.",
            "Even one chapter is enough. Let's read today's word together.",
          ),
          tag: "bible-reminder",
        });
      } catch {
        /* 무시 */
      }
    };
    check();
    const timer = window.setInterval(check, 60_000);
    return () => window.clearInterval(timer);
  }, [notify.reminder, settings.reminderTime]);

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
  const navItems = visibleNav(navConfig, admin === true);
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

  const badgeFor = (to: string): number => {
    if (to === ROUTES.messages) return notify.message ? unread : 0;
    if (to === ROUTES.meditation) return notify.meditation ? badges.meditation : 0;
    if (to === ROUTES.gratitude) return notify.gratitude ? badges.gratitude : 0;
    if (to === ROUTES.goal) return notify.goal ? badges.goal : 0;
    if (to === ROUTES.prayer) return notify.prayer ? badges.prayer : 0;
    if (to === ROUTES.qna) return notify.qna ? badges.qna : 0;
    if (to === ROUTES.admin) return adminAlerts;
    return 0;
  };
  const badgeText = (count: number) => (count > 99 ? "99+" : String(count));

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

        <div className="nav-label">{bi("나의 공간", "My space")}</div>
        <nav className="nav">
          {navItems.map((item) => {
            const Icon = NAV_ICONS[item.key];
            return (
              <NavLink
                key={item.key}
                to={item.to}
                end={item.end}
                className={({ isActive }) => `nav-btn${isActive ? " active" : ""}`}
              >
                <span className="nav-icon" aria-hidden="true">
                  <Icon size={17} />
                </span>
                {bi(item.ko, item.en)}
                {badgeFor(item.to) > 0 && (
                  <span className="nav-badge" aria-label={tpl`새 알림 ${badgeFor(item.to)}개`}>
                    {badgeText(badgeFor(item.to))}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div className="sidebar-spacer" />
        {/* 개인 설정에서 끄면 이 '진행 중인 함께 읽기' 목표 카드만 감춘다. */}
        {settings.showSidebarGoal && (
          <div className="goal-mini">
            <div className="goal-mini-title" title={miniTitle}>🌱 {miniTitle}</div>
            <p>
              {mini.completed.toLocaleString("ko-KR")} / {mini.total.toLocaleString("ko-KR")}
              {bi("장", " chapters")} · {formatPercent(mini.percent)}
            </p>
            <div className="mini-track" aria-hidden="true">
              <i style={{ width: `${Math.min(100, mini.percent)}%` }} />
            </div>
          </div>
        )}

        <button
          type="button"
          className="nav-btn settings-open"
          onClick={() => setSettingsOpen(true)}
        >
          <span className="nav-icon" aria-hidden="true">
            <GearIcon size={16} />
          </span>
          {bi("설정", "Settings")}
        </button>

        <div className="side-user">
          <button
            type="button"
            className="side-avatar"
            aria-label="프로필 사진 바꾸기"
            title="프로필 사진 바꾸기"
            onClick={() => setAvatarOpen(true)}
          >
            <Avatar name={me.user.display_name} url={me.user.avatar_url} />
          </button>
          <div className="side-user-text">
            <strong>{me.user.display_name}</strong>
            <small>{me.user.email}</small>
          </div>
          <button type="button" className="icon-btn" onClick={() => void logout()} aria-label="로그아웃">
            <PowerIcon size={17} />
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
          <button
            type="button"
            className="avatar mobile-settings"
            aria-label="설정"
            onClick={() => setSettingsOpen(true)}
          >
            <GearIcon size={18} />
          </button>
        </div>

        <header className="topbar">
          <div className="crumb">
            {bi("나의 공간", "My space")}&nbsp; / &nbsp;<b>{pageTitle(location.pathname, navConfig)}</b>
          </div>
          {/* 상단 바 정중앙의 학교 이름 — 좁은 화면에서는 숨긴다. */}
          <div className="topbar-brand" aria-hidden="true">
            BMR SCHOOL
          </div>
          <div className="top-actions">
            {adminMode && (
              <button
                type="button"
                className="chip admin-mode-chip"
                onClick={toggleAdminMode}
                disabled={!canToggle}
                title={bi("누르면 일반 모드로 돌아가요.", "Press to go back to normal mode.")}
              >
                {bi("관리자 모드 ON", "Admin mode ON")} · {bi("해제", "turn off")}
              </button>
            )}
            <span className="chip progress-chip">
              {bi(
                `${progress.completed.toLocaleString("ko-KR")}장 완독`,
                `${progress.completed.toLocaleString("en-US")} chapters read`,
              )}{" "}
              · {formatPercent(progress.percent)}
            </span>
            <div className="profile-wrap" ref={menuRef}>
              <button
                type="button"
                className="top-user"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((open) => !open)}
              >
                <Avatar name={me.user.display_name} url={me.user.avatar_url} />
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
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setAvatarOpen(true);
                    }}
                  >
                    <PencilIcon size={15} /> 프로필 사진 바꾸기
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setSettingsOpen(true);
                    }}
                  >
                    <GearIcon size={15} /> 설정
                  </button>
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

      <nav className="mobile-nav" aria-label="하단 메뉴" ref={mobileNavRef}>
        {navItems.map((item) => {
          const Icon = NAV_ICONS[item.key];
          return (
            <NavLink
              key={item.key}
              to={item.to}
              end={item.end}
              className={({ isActive }) => (isActive ? "active" : "")}
            >
              <i aria-hidden="true">
                <Icon size={19} />
                {badgeFor(item.to) > 0 && (
                  <span className="mobile-badge">{badgeText(badgeFor(item.to))}</span>
                )}
              </i>
              {bi(item.koShort, item.enShort)}
            </NavLink>
          );
        })}
      </nav>

      <SettingsDialog
        open={settingsOpen && !welcomeOpen}
        onClose={() => setSettingsOpen(false)}
        onEditAvatar={() => {
          setSettingsOpen(false);
          setAvatarOpen(true);
        }}
      />
      <AvatarDialog open={avatarOpen && !welcomeOpen} onClose={() => setAvatarOpen(false)} />
      <WelcomeDialog open={welcomeOpen} onDone={finishWelcome} />
    </div>
  );
}

import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  api,
  ApiError,
  getAdminFlags,
  getBoardSettings,
  getNavConfig,
  getSiteBanner,
  resetMemberNickname,
  saveBoardSettings,
  saveNavConfig,
  saveSiteBanner,
  setDbAdmin,
  setMemberMuted,
  setMemberRole,
} from "../api/client";
import type { AdminFlag, BoardSettings, SiteBanner, UserSearchItem } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { Avatar } from "../components/Avatar";
import { useToast } from "../components/Toast";
import { nameWithNickname } from "../lib/format";
import { bi, tpl } from "../lib/i18n";
import {
  DEFAULT_NAV_ORDER,
  navItemOf,
  normalizeNavConfig,
  type NavConfig,
  type NavKey,
} from "../lib/nav";
import { ROUTES, personPath } from "../lib/routes";

/**
 * 관리자 전용 화면(/admin).
 *  · 홈 위 전체 공지 배너를 켜고 글·색을 정한다 — 모든 사용자의 홈 위에 보인다.
 *  · 게시판별(묵상·기도·Q&A) 익명 작성을 허용할지 정한다.
 *  · 사이드바·하단 탭의 메뉴 순서를 바꾸고 숨긴다 — DB(bible.app_config)에 저장돼 모두에게 함께 적용된다.
 *  · 회원을 관리자로 지정/해제하고, 역할(학생/교사)을 직접 정하며, 닉네임을 초기화하고 글쓰기를 제한한다.
 * 관리자가 아니면 안내만 보여 주고 접근을 막는다(DB 함수도 같은 기준으로 막는다).
 */
export function AdminPage() {
  const { admin, me } = useAuth();
  const { showToast } = useToast();

  // ── 홈 전체 공지 배너 ─────────────────────────────────────────────────
  const [banner, setBanner] = useState<SiteBanner>({ enabled: false, title: "", body: "", tone: "info" });
  const [bannerSaved, setBannerSaved] = useState<SiteBanner>({
    enabled: false,
    title: "",
    body: "",
    tone: "info",
  });
  const [bannerLoading, setBannerLoading] = useState(true);
  const [bannerBusy, setBannerBusy] = useState(false);

  // ── 게시판 익명 설정 ────────────────────────────────────────────────
  const [boards, setBoards] = useState<BoardSettings>({
    allow_anonymous_meditation: true,
    allow_anonymous_prayer: true,
    allow_anonymous_qna: true,
  });
  const [boardsSaved, setBoardsSaved] = useState<BoardSettings>({
    allow_anonymous_meditation: true,
    allow_anonymous_prayer: true,
    allow_anonymous_qna: true,
  });
  const [boardsLoading, setBoardsLoading] = useState(true);
  const [boardsBusy, setBoardsBusy] = useState(false);

  // ── 메뉴 관리 ─────────────────────────────────────────────────────────
  const [config, setConfig] = useState<NavConfig | null>(null);
  const [order, setOrder] = useState<NavKey[]>([...DEFAULT_NAV_ORDER]);
  const [hidden, setHidden] = useState<Set<NavKey>>(new Set());
  const [navLoading, setNavLoading] = useState(true);
  const [navBusy, setNavBusy] = useState(false);

  // ── 관리자·역할 관리 ──────────────────────────────────────────────────
  const [members, setMembers] = useState<UserSearchItem[] | null>(null);
  const [flags, setFlags] = useState<Map<string, AdminFlag>>(new Map());
  const [query, setQuery] = useState("");
  const [membersLoading, setMembersLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadNav = useCallback(async () => {
    setNavLoading(true);
    try {
      const loaded = await getNavConfig();
      const norm = normalizeNavConfig(loaded);
      setConfig(loaded);
      setOrder(norm.order);
      setHidden(norm.hidden);
    } finally {
      setNavLoading(false);
    }
  }, []);

  const loadMembers = useCallback(async () => {
    setMembersLoading(true);
    try {
      const [data, flagList] = await Promise.all([api.listMembers(), getAdminFlags()]);
      setMembers(data.items);
      setFlags(new Map(flagList.map((flag) => [flag.user_id, flag])));
      setError(null);
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : bi("회원 목록을 불러오지 못했어요.", "Couldn't load the member list."),
      );
    } finally {
      setMembersLoading(false);
    }
  }, []);

  const loadSettings = useCallback(async () => {
    setBannerLoading(true);
    setBoardsLoading(true);
    const [bannerValue, boardValue] = await Promise.all([
      getSiteBanner().catch(() => null),
      getBoardSettings().catch(() => null),
    ]);
    if (bannerValue) {
      setBanner(bannerValue);
      setBannerSaved(bannerValue);
    }
    if (boardValue) {
      setBoards(boardValue);
      setBoardsSaved(boardValue);
    }
    setBannerLoading(false);
    setBoardsLoading(false);
  }, []);

  useEffect(() => {
    if (admin !== true) return;
    void loadNav();
    void loadMembers();
    void loadSettings();
  }, [admin, loadNav, loadMembers, loadSettings]);

  const saved = useMemo(() => normalizeNavConfig(config), [config]);
  const dirty =
    order.join(",") !== saved.order.join(",") ||
    [...hidden].sort().join(",") !== [...saved.hidden].sort().join(",");

  const bannerDirty =
    banner.enabled !== bannerSaved.enabled ||
    banner.title !== bannerSaved.title ||
    banner.body !== bannerSaved.body ||
    banner.tone !== bannerSaved.tone;
  const bannerBlank = banner.enabled && !banner.title.trim() && !banner.body.trim();

  const boardsDirty =
    boards.allow_anonymous_meditation !== boardsSaved.allow_anonymous_meditation ||
    boards.allow_anonymous_prayer !== boardsSaved.allow_anonymous_prayer ||
    boards.allow_anonymous_qna !== boardsSaved.allow_anonymous_qna;

  const saveBanner = async () => {
    if (bannerBusy) return;
    setBannerBusy(true);
    try {
      const next = await saveSiteBanner(banner);
      setBanner(next);
      setBannerSaved(next);
      showToast(
        next.enabled
          ? bi("공지 배너를 켰어요. 모두의 홈 위에 보여요.", "Announcement banner is on for everyone's home.")
          : bi("공지 배너를 껐어요.", "Announcement banner is off."),
      );
    } catch (caught) {
      showToast(
        caught instanceof ApiError ? caught.message : bi("공지 배너를 저장하지 못했어요.", "Couldn't save the banner."),
        { tone: "error" },
      );
    } finally {
      setBannerBusy(false);
    }
  };

  const saveBoards = async () => {
    if (boardsBusy) return;
    setBoardsBusy(true);
    try {
      const next = await saveBoardSettings(boards);
      setBoards(next);
      setBoardsSaved(next);
      showToast(bi("익명 설정을 저장했어요.", "Anonymous settings saved."));
    } catch (caught) {
      showToast(
        caught instanceof ApiError ? caught.message : bi("익명 설정을 저장하지 못했어요.", "Couldn't save anonymous settings."),
        { tone: "error" },
      );
    } finally {
      setBoardsBusy(false);
    }
  };

  const move = (index: number, delta: number) => {
    setOrder((current) => {
      const target = index + delta;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      const value = next[index];
      next[index] = next[target];
      next[target] = value;
      return next;
    });
  };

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

  const resetOrder = () => {
    setOrder([...DEFAULT_NAV_ORDER]);
    setHidden(new Set());
  };

  const saveMenu = async () => {
    if (navBusy) return;
    setNavBusy(true);
    try {
      const next = await saveNavConfig(order, [...hidden]);
      const norm = normalizeNavConfig(next);
      setConfig(next);
      setOrder(norm.order);
      setHidden(norm.hidden);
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
      setNavBusy(false);
    }
  };

  const changeRole = async (member: UserSearchItem, role: "student" | "teacher" | null) => {
    setBusyId(member.id);
    try {
      const nextRole = await setMemberRole(member.id, role);
      setMembers((current) =>
        (current ?? []).map((item) => (item.id === member.id ? { ...item, role: nextRole } : item)),
      );
      setFlags((current) => {
        const next = new Map(current);
        const flag = next.get(member.id);
        if (flag) next.set(member.id, { ...flag, role_manual: role !== null });
        return next;
      });
      showToast(
        role === null
          ? bi("역할을 자동 판정으로 되돌렸어요.", "Role reverted to automatic.")
          : tpl`${member.display_name}님 역할을 ${role === "teacher" ? bi("교사", "teacher") : bi("학생", "student")}로 바꿨어요.`,
      );
    } catch (caught) {
      showToast(
        caught instanceof ApiError ? caught.message : bi("역할을 바꾸지 못했어요.", "Couldn't change the role."),
        { tone: "error" },
      );
    } finally {
      setBusyId(null);
    }
  };

  const changeAdmin = async (member: UserSearchItem, grant: boolean) => {
    setBusyId(member.id);
    try {
      await setDbAdmin(member.id, grant);
      setFlags((current) => {
        const next = new Map(current);
        const flag = next.get(member.id);
        if (flag) {
          next.set(member.id, { ...flag, is_db_admin: grant, is_admin: grant || flag.is_builtin_admin });
        }
        return next;
      });
      showToast(
        grant
          ? tpl`${member.display_name}님을 관리자로 지정했어요.`
          : tpl`${member.display_name}님의 관리자 권한을 해제했어요.`,
      );
    } catch (caught) {
      showToast(
        caught instanceof ApiError ? caught.message : bi("관리자 지정을 바꾸지 못했어요.", "Couldn't change the admin role."),
        { tone: "error" },
      );
    } finally {
      setBusyId(null);
    }
  };

  const changeMute = async (member: UserSearchItem, muted: boolean) => {
    setBusyId(member.id);
    try {
      const next = await setMemberMuted(member.id, muted);
      setFlags((current) => {
        const map = new Map(current);
        const flag = map.get(member.id);
        if (flag) map.set(member.id, { ...flag, is_muted: next });
        return map;
      });
      showToast(
        next
          ? bi(
              `${member.display_name}님의 글쓰기를 제한했어요. 읽기와 읽기표 체크는 그대로 할 수 있어요.`,
              `${member.display_name} can no longer post. Reading and checklist stay open.`,
            )
          : bi(`${member.display_name}님의 글쓰기 제한을 풀었어요.`, `${member.display_name} can post again.`),
      );
    } catch (caught) {
      showToast(
        caught instanceof ApiError ? caught.message : bi("글쓰기 제한을 바꾸지 못했어요.", "Couldn't change posting rights."),
        { tone: "error" },
      );
    } finally {
      setBusyId(null);
    }
  };

  const resetNickname = async (member: UserSearchItem) => {
    setBusyId(member.id);
    try {
      await resetMemberNickname(member.id);
      setMembers((current) =>
        (current ?? []).map((item) => (item.id === member.id ? { ...item, nickname: null } : item)),
      );
      showToast(
        bi(
          `${member.display_name}님의 닉네임을 지웠어요. 이제 성명으로 보여요.`,
          `${member.display_name}'s nickname was cleared. Their name shows instead.`,
        ),
      );
    } catch (caught) {
      showToast(
        caught instanceof ApiError ? caught.message : bi("닉네임을 초기화하지 못했어요.", "Couldn't reset the nickname."),
        { tone: "error" },
      );
    } finally {
      setBusyId(null);
    }
  };

  const needle = query.trim();
  const shownMembers = useMemo(() => {
    const list = members ?? [];
    const filtered = needle
      ? list.filter(
          (member) =>
            member.display_name.includes(needle) || (member.nickname ?? "").includes(needle),
        )
      : list;
    // 내 계정은 늘 맨 위, 나머지는 이름 가나다순 — 멤버 화면과 같은 순서로 본다.
    const myId = me?.user.id;
    return [...filtered].sort((a, b) => {
      const mineA = a.id === myId ? 0 : 1;
      const mineB = b.id === myId ? 0 : 1;
      if (mineA !== mineB) return mineA - mineB;
      return a.display_name.localeCompare(b.display_name, "ko");
    });
  }, [members, needle, me?.user.id]);

  const adminCount = useMemo(
    () => [...flags.values()].filter((flag) => flag.is_admin).length,
    [flags],
  );

  if (admin === null) {
    return (
      <div className="page">
        <p className="muted">{bi("권한을 확인하는 중…", "Checking permissions…")}</p>
      </div>
    );
  }

  if (!admin) {
    return (
      <div className="page">
        <section className="card panel empty" aria-label={bi("접근 안내", "Access notice")}>
          <h2>{bi("관리자만 열 수 있는 화면이에요", "Only administrators can open this")}</h2>
          <p className="muted">
            {bi(
              "메뉴 순서와 회원 역할은 앱 관리자만 바꿀 수 있어요. 관리자가 필요하면 선생님께 알려 주세요.",
              "Only app administrators can change menu order and member roles. Ask a teacher if you need one.",
            )}
          </p>
          <Link className="primary-btn" to={ROUTES.home}>
            {bi("홈으로", "Go home")}
          </Link>
        </section>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-head compact">
        <div>
          <p className="eyebrow">{bi("관리자", "Admin")}</p>
          <h1>{bi("관리자", "Admin")}</h1>
          <p className="page-copy">
            {bi(
              "홈 공지·게시판 익명 설정과 메뉴·회원을 관리해요.",
              "Manage the home banner, anonymous posting, menus, and members.",
            )}
          </p>
        </div>
        <Link className="secondary-btn" to={ROUTES.people}>
          {bi("멤버 보기", "See members")}
        </Link>
      </div>

      <section className="card panel" aria-label={bi("홈 전체 공지 배너", "Home announcement banner")}>
        <div className="panel-head">
          <div>
            <h2>{bi("홈 전체 공지 배너", "Home announcement banner")}</h2>
            <p className="muted small">
              {bi(
                "켜면 모든 사용자의 홈 화면 맨 위에 이 글이 보여요. 끄면 바로 사라져요.",
                "When on, everyone sees this at the top of their home screen. Turning it off hides it.",
              )}
            </p>
          </div>
          {bannerDirty && <span className="chip subtle">{bi("저장 전", "Unsaved")}</span>}
        </div>

        {bannerLoading ? (
          <p className="muted">{bi("불러오는 중…", "Loading…")}</p>
        ) : (
          <div className="admin-form">
            <div className="admin-switch-row">
              <label className="admin-hide" title={bi("홈 위 공지 배너를 켜거나 꺼요.", "Turn the home banner on or off.")}>
                <input
                  type="checkbox"
                  checked={banner.enabled}
                  onChange={(event) => setBanner((current) => ({ ...current, enabled: event.target.checked }))}
                />
                <span className="switch" aria-hidden="true" />
                <span className="admin-hide-label">
                  {banner.enabled ? bi("켜짐", "On") : bi("꺼짐", "Off")}
                </span>
              </label>
              <span className="muted small">
                {banner.enabled
                  ? bi("지금 홈 위에 보이고 있어요.", "It's showing on home now.")
                  : bi("지금은 홈에 보이지 않아요.", "It's hidden on home now.")}
              </span>
            </div>

            <label className="meditation-field">
              <span>{bi("제목", "Title")}</span>
              <input
                value={banner.title}
                maxLength={80}
                placeholder={bi("예) 겨울방학 성경 읽기 안내", "e.g. Winter break reading notice")}
                onChange={(event) => setBanner((current) => ({ ...current, title: event.target.value }))}
              />
            </label>

            <label className="meditation-field">
              <span>{bi("내용", "Message")}</span>
              <textarea
                value={banner.body}
                maxLength={300}
                rows={3}
                placeholder={bi(
                  "모두에게 알릴 내용을 적어 주세요. 줄을 바꿔도 그대로 보여요.",
                  "Write what everyone should know. Line breaks are kept.",
                )}
                onChange={(event) => setBanner((current) => ({ ...current, body: event.target.value }))}
              />
            </label>

            <div className="admin-tone-row">
              <span>{bi("배너 색", "Banner color")}</span>
              <div className="seg" role="group" aria-label={bi("배너 색", "Banner color")}>
                {(
                  [
                    { key: "info", ko: "안내", en: "Info" },
                    { key: "warm", ko: "따뜻한 소식", en: "Warm" },
                    { key: "alert", ko: "꼭 봐야 할 일", en: "Important" },
                  ] as const
                ).map((tone) => (
                  <button
                    key={tone.key}
                    type="button"
                    className={`seg-btn${banner.tone === tone.key ? " active" : ""}`}
                    aria-pressed={banner.tone === tone.key}
                    onClick={() => setBanner((current) => ({ ...current, tone: tone.key }))}
                  >
                    {bi(tone.ko, tone.en)}
                  </button>
                ))}
              </div>
            </div>

            {(banner.enabled || banner.title.trim() || banner.body.trim()) && (
              <div>
                <p className="muted small">{bi("홈에서 보이는 모습", "How it looks on home")}</p>
                <div className={`site-banner tone-${banner.tone}`}>
                  <span className="site-banner-mark" aria-hidden="true">
                    {banner.tone === "alert" ? "❗" : banner.tone === "warm" ? "🌷" : "📢"}
                  </span>
                  <div className="site-banner-text">
                    {banner.title.trim() ? (
                      <strong>{banner.title}</strong>
                    ) : (
                      <strong className="muted">{bi("제목 없음", "No title")}</strong>
                    )}
                    {banner.body.trim() && <p>{banner.body}</p>}
                  </div>
                </div>
              </div>
            )}

            <div className="admin-actions">
              <button
                type="button"
                className="primary-btn"
                onClick={() => void saveBanner()}
                disabled={!bannerDirty || bannerBusy || bannerBlank}
              >
                {bannerBusy ? bi("저장하는 중…", "Saving…") : bi("저장", "Save")}
              </button>
              {bannerBlank && (
                <span className="muted small">
                  {bi(
                    "배너를 켜려면 제목이나 내용을 적어 주세요.",
                    "Write a title or message to turn the banner on.",
                  )}
                </span>
              )}
            </div>
          </div>
        )}
      </section>

      <section className="card panel" aria-label={bi("메뉴 관리", "Menu settings")}>
        <div className="panel-head">
          <div>
            <h2>{bi("메뉴 순서 · 숨기기", "Menu order & visibility")}</h2>
            <p className="muted small">
              {bi(
                "저장하면 모든 사용자의 사이드바와 모바일 하단 탭에 함께 반영돼요.",
                "Saving applies to everyone's sidebar and mobile tab bar.",
              )}
            </p>
          </div>
          {dirty && <span className="chip subtle">{bi("저장 전", "Unsaved")}</span>}
        </div>

        {navLoading ? (
          <p className="muted">{bi("불러오는 중…", "Loading…")}</p>
        ) : (
          <ul className="admin-menu-list">
            {order.map((key, index) => {
              const item = navItemOf(key);
              if (!item) return null;
              const isHidden = hidden.has(key);
              const canHide = key !== "home";
              return (
                <li key={key} className={`admin-menu-row${isHidden ? " is-hidden" : ""}`}>
                  <span className="admin-menu-index" aria-hidden="true">
                    {index + 1}
                  </span>
                  <span className="admin-menu-name">
                    {bi(item.ko, item.en)}
                    {key === "home" && (
                      <span className="chip subtle small">{bi("항상 표시", "Always shown")}</span>
                    )}
                    {isHidden && <span className="chip subtle small">{bi("숨김", "Hidden")}</span>}
                  </span>
                  <span className="admin-move">
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => move(index, -1)}
                      disabled={index === 0}
                      aria-label={`${bi(item.ko, item.en)} ${bi("위로", "move up")}`}
                      title={bi("위로", "Move up")}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => move(index, 1)}
                      disabled={index === order.length - 1}
                      aria-label={`${bi(item.ko, item.en)} ${bi("아래로", "move down")}`}
                      title={bi("아래로", "Move down")}
                    >
                      ↓
                    </button>
                  </span>
                  <label
                    className={`admin-hide${canHide ? "" : " is-locked"}`}
                    title={
                      canHide
                        ? bi("이 메뉴를 숨기거나 보여요.", "Hide or show this menu.")
                        : bi("홈은 숨길 수 없어요.", "Home can't be hidden.")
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
          <button type="button" className="primary-btn" onClick={() => void saveMenu()} disabled={!dirty || navBusy}>
            {navBusy ? bi("저장하는 중…", "Saving…") : bi("저장", "Save")}
          </button>
          <button type="button" className="secondary-btn" onClick={resetOrder} disabled={navBusy}>
            {bi("기본 순서로 되돌리기", "Reset to default")}
          </button>
          {dirty && (
            <span className="muted small">
              {bi("저장을 눌러야 모든 사용자 화면에 반영돼요.", "Press Save to apply it for everyone.")}
            </span>
          )}
        </div>
      </section>

      <section className="card panel" aria-label={bi("게시판 익명 설정", "Anonymous posting settings")}>
        <div className="panel-head">
          <div>
            <h2>{bi("게시판 익명 설정", "Anonymous posting")}</h2>
            <p className="muted small">
              {bi(
                "끄면 그 게시판에서는 익명으로 쓰지 못하고 실명으로만 올라가요. 이미 올라온 익명 글은 그대로 남아요.",
                "When off, that board takes real names only. Anonymous posts already made stay as they are.",
              )}
            </p>
          </div>
          {boardsDirty && <span className="chip subtle">{bi("저장 전", "Unsaved")}</span>}
        </div>

        {boardsLoading ? (
          <p className="muted">{bi("불러오는 중…", "Loading…")}</p>
        ) : (
          <>
            <ul className="admin-board-list">
              {(
                [
                  { key: "allow_anonymous_meditation", ko: "묵상 나눔", en: "Meditation" },
                  { key: "allow_anonymous_prayer", ko: "기도 나눔", en: "Prayer" },
                  { key: "allow_anonymous_qna", ko: "성경 Q&A", en: "Bible Q&A" },
                ] as const
              ).map((board) => {
                const allowed = boards[board.key];
                return (
                  <li key={board.key} className="admin-board-row">
                    <span className="admin-board-name">{bi(board.ko, board.en)}</span>
                    <label
                      className="admin-hide"
                      title={bi("익명 작성을 허용하거나 막아요.", "Allow or block anonymous posts.")}
                    >
                      <input
                        type="checkbox"
                        checked={allowed}
                        onChange={(event) =>
                          setBoards((current) => ({ ...current, [board.key]: event.target.checked }))
                        }
                      />
                      <span className="switch" aria-hidden="true" />
                      <span className="admin-hide-label">
                        {allowed ? bi("익명 허용", "Anonymous") : bi("실명만", "Real name only")}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>

            <div className="admin-actions">
              <button
                type="button"
                className="primary-btn"
                onClick={() => void saveBoards()}
                disabled={!boardsDirty || boardsBusy}
              >
                {boardsBusy ? bi("저장하는 중…", "Saving…") : bi("저장", "Save")}
              </button>
            </div>
          </>
        )}
      </section>

      <section className="card panel" aria-label={bi("관리자·역할 관리", "Admins and roles")}>
        <div className="panel-head">
          <div>
            <h2>{bi("관리자 · 회원 역할", "Admins & member roles")}</h2>
            <p className="muted small">
              {bi(
                "관리자로 지정하면 이 화면과 삭제 권한이 함께 열려요. 역할을 직접 정하면 로그인할 때 자동 판정이 덮어쓰지 않아요.",
                "Making someone an admin opens this screen and delete rights. A role you set here is not overwritten at sign-in.",
              )}
            </p>
          </div>
          {members && (
            <span className="chip subtle">
              {`${bi("회원", "Members")} ${members.length} · ${bi("관리자", "Admins")} ${adminCount}`}
            </span>
          )}
        </div>

        <div className="toolbar">
          <label className="search">
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={bi("이름으로 찾기 (예: 박하늘)", "Find by name (e.g. Haneul Park)")}
              aria-label={bi("회원 이름 검색", "Search member names")}
            />
          </label>
        </div>

        {error && (
          <div className="alert alert-error" role="alert">
            <p>{error}</p>
            <button type="button" className="secondary-btn" onClick={() => void loadMembers()}>
              {bi("다시 시도", "Try again")}
            </button>
          </div>
        )}

        {membersLoading && <p className="muted">{bi("회원 목록을 불러오는 중…", "Loading members…")}</p>}

        {!membersLoading && members && (
          <>
            <p className="muted small list-count">
              {needle
                ? tpl`‘${needle}’로 찾은 ${shownMembers.length}명`
                : tpl`전체 회원 ${shownMembers.length}명`}
            </p>
            <ul className="user-list">
              {shownMembers.map((member) => {
                const flag = flags.get(member.id);
                const isMe = member.id === me?.user.id;
                const busy = busyId === member.id;
                return (
                  <li key={member.id} className="user-row">
                    <Avatar name={member.display_name} url={member.avatar_url} />
                    <div className="user-row-main">
                      <div className="user-row-name">
                        <Link to={personPath(member.id)}>{nameWithNickname(member)}</Link>
                        {member.cohort && <span className="chip cohort-chip">{member.cohort}</span>}
                        {isMe && <span className="chip">(나)</span>}
                        {flag?.is_builtin_admin && (
                          <span className="chip subtle">{bi("기본 관리자", "Built-in admin")}</span>
                        )}
                        {!flag?.is_builtin_admin && flag?.is_db_admin && (
                          <span className="chip subtle">{bi("관리자", "Admin")}</span>
                        )}
                        {flag?.role_manual && (
                          <span className="chip subtle">{bi("직접 지정", "Set by admin")}</span>
                        )}
                        {flag?.is_muted && (
                          <span className="chip subtle">{bi("글쓰기 제한", "Muted")}</span>
                        )}
                      </div>
                      <p className="muted small">
                        {member.role === "teacher" || member.role === "admin"
                          ? bi("교사", "Teacher")
                          : bi("학생", "Student")}
                      </p>
                    </div>
                    <div className="user-row-actions admin-member-actions">
                      <select
                        className="admin-role-select"
                        value={member.role === "teacher" || member.role === "admin" ? "teacher" : "student"}
                        onChange={(event) =>
                          void changeRole(member, event.target.value === "teacher" ? "teacher" : "student")
                        }
                        disabled={busy}
                        aria-label={`${member.display_name} ${bi("역할", "role")}`}
                      >
                        <option value="student">{bi("학생", "Student")}</option>
                        <option value="teacher">{bi("교사", "Teacher")}</option>
                      </select>
                      {flag?.role_manual && (
                        <button
                          type="button"
                          className="text-link"
                          onClick={() => void changeRole(member, null)}
                          disabled={busy}
                        >
                          {bi("자동 판정", "Automatic")}
                        </button>
                      )}
                      {flag?.is_builtin_admin ? (
                        <span className="muted small">{bi("해제 불가", "Fixed")}</span>
                      ) : isMe ? (
                        <span className="muted small">{bi("나 자신은 해제 불가", "Can't remove yourself")}</span>
                      ) : flag?.is_db_admin ? (
                        <button
                          type="button"
                          className="text-btn danger"
                          onClick={() => void changeAdmin(member, false)}
                          disabled={busy}
                        >
                          {bi("관리자 해제", "Remove admin")}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="secondary-btn small-btn"
                          onClick={() => void changeAdmin(member, true)}
                          disabled={busy}
                        >
                          {bi("관리자 지정", "Make admin")}
                        </button>
                      )}
                      {member.nickname && (
                        <button
                          type="button"
                          className="text-btn"
                          onClick={() => void resetNickname(member)}
                          disabled={busy}
                        >
                          {bi("닉네임 초기화", "Reset nickname")}
                        </button>
                      )}
                      {!isMe &&
                        (flag?.is_muted ? (
                          <button
                            type="button"
                            className="text-btn"
                            onClick={() => void changeMute(member, false)}
                            disabled={busy}
                          >
                            {bi("제한 해제", "Unmute")}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="text-btn danger"
                            onClick={() => void changeMute(member, true)}
                            disabled={busy}
                          >
                            {bi("글쓰기 제한", "Mute")}
                          </button>
                        ))}
                    </div>
                  </li>
                );
              })}
            </ul>
            {shownMembers.length === 0 && (
              <div className="empty">
                <p>{bi("찾는 회원이 없어요.", "No member matches that name.")}</p>
                <button type="button" className="text-btn" onClick={() => setQuery("")}>
                  {bi("전체 보기", "Show everyone")}
                </button>
              </div>
            )}
          </>
        )}

        <p className="muted small admin-note">
          {bi(
            "허브에서 승인된 개발자 계정은 앱 기본 관리자와 마찬가지로 이 목록과 상관없이 늘 관리자예요. 앱 기본 관리자 계정은 해제할 수 없어요.",
            "Approved hub developers stay admins regardless of this list, like the app's built-in admins. Built-in admins can't be removed.",
          )}
        </p>
      </section>

      <section className="card panel" aria-label={bi("다른 관리자 화면", "Other admin screens")}>
        <div className="panel-head">
          <h2>{bi("이전 자료 가져오기", "Import legacy data")}</h2>
        </div>
        <p className="muted small">
          {bi(
            "예전 앱에서 내려받은 자료를 이메일별로 올리는 화면이에요.",
            "Upload the JSON from the old app, split by email.",
          )}
        </p>
        <Link className="secondary-btn" to={ROUTES.import}>
          {bi("이전 자료 가져오기 열기", "Open legacy import")}
        </Link>
      </section>
    </div>
  );
}

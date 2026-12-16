import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  api,
  ApiError,
  getAdminFlags,
  getNavConfig,
  saveNavConfig,
  setDbAdmin,
  setMemberRole,
} from "../api/client";
import type { AdminFlag, UserSearchItem } from "../api/types";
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
 *  · 사이드바·하단 탭의 메뉴 순서를 바꾸고 숨긴다 — DB(bible.app_config)에 저장돼 모두에게 함께 적용된다.
 *  · 회원을 관리자로 지정/해제하고, 역할(학생/교사)을 직접 정한다.
 * 관리자가 아니면 안내만 보여 주고 접근을 막는다(DB 함수도 같은 기준으로 막는다).
 */
export function AdminPage() {
  const { admin, me } = useAuth();
  const { showToast } = useToast();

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

  useEffect(() => {
    if (admin !== true) return;
    void loadNav();
    void loadMembers();
  }, [admin, loadNav, loadMembers]);

  const saved = useMemo(() => normalizeNavConfig(config), [config]);
  const dirty =
    order.join(",") !== saved.order.join(",") ||
    [...hidden].sort().join(",") !== [...saved.hidden].sort().join(",");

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
              "메뉴 순서·표시와 회원 역할을 관리해요.",
              "Manage menu order, visibility, and member roles.",
            )}
          </p>
        </div>
        <Link className="secondary-btn" to={ROUTES.people}>
          {bi("멤버 보기", "See members")}
        </Link>
      </div>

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

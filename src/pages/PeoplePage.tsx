import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type { FollowList, TodayCheers, UserCard, UserSearchItem } from "../api/types";
import { useToast } from "../components/Toast";
import { Avatar } from "../components/Avatar";
import { useAuth } from "../auth/AuthContext";
import { COHORT_ORDER, type Cohort } from "../lib/cohort";
import { formatPercent, nameWithNickname } from "../lib/format";
import { personPath } from "../lib/routes";
import { tpl, bi } from "../lib/i18n";

type Tab = "search" | "following" | "followers";

const TAB_LABEL: Record<Tab, string> = {
  search: "전체 회원",
  following: "팔로잉",
  followers: "팔로워",
};

/** 전체 회원 명단의 묶음 필터 — 전체 / 11기 / 12기 / 13기 / 교사. */
type Group = "all" | Cohort;
const GROUP_ORDER: Group[] = ["all", ...COHORT_ORDER];
const GROUP_LABEL: Record<Group, string> = {
  all: "전체",
  "11기": "11기",
  "12기": "12기",
  "13기": "13기",
  교사: "교사",
};

/** 영어 화면에 쓰는 같은 묶음 이름 — 기수는 Cohort 11 처럼 적는다(졸업 연도로 읽히지 않게). */
const GROUP_LABEL_EN: Record<Group, string> = {
  all: "Everyone",
  "11기": "Cohort 11",
  "12기": "Cohort 12",
  "13기": "Cohort 13",
  교사: "Teachers",
};

function groupName(group: Group): string {
  return bi(GROUP_LABEL[group], GROUP_LABEL_EN[group]);
}

export function PeoplePage() {
  const navigate = useNavigate();
  const { me } = useAuth();
  const { showToast } = useToast();
  const [tab, setTab] = useState<Tab>("search");
  // 기수·교사 묶음 필터 — 회원이 180명쯤 되면 이름 찾기가 힘들어서 먼저 묶어 본다.
  const [group, setGroup] = useState<Group>("all");
  const [query, setQuery] = useState("");
  // 처음 열면 검색어 없이도 전체 회원 명단을 보여 준다.
  const [members, setMembers] = useState<UserSearchItem[] | null>(null);
  const [memberTotal, setMemberTotal] = useState(0);
  const [follows, setFollows] = useState<FollowList | null>(null);
  // 오늘 주고받은 응원 — 팔로우와 상관없이 모든 멤버에게 한 번씩 보낼 수 있다.
  const [cheers, setCheers] = useState<TodayCheers | null>(null);
  const [cheeringId, setCheeringId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadFollows = useCallback(async () => {
    try {
      setFollows(await api.getFollows());
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "팔로우 목록을 불러오지 못했어요.");
    }
  }, []);

  const loadCheers = useCallback(async () => {
    try {
      setCheers(await api.getTodayCheers());
    } catch {
      // 응원 목록을 못 불러와도 명단은 그대로 보여 준다 — 응원 버튼은 보낼 때 다시 확인한다.
    }
  }, []);

  const loadMembers = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.listMembers();
      setMembers(data.items);
      setMemberTotal(data.total);
      setError(null);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "회원 명단을 불러오지 못했어요.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMembers();
    void loadFollows();
    void loadCheers();
  }, [loadMembers, loadFollows, loadCheers]);

  const needle = query.trim();
  const groupCounts = useMemo(() => {
    const counts = { all: members?.length ?? 0 } as Record<Group, number>;
    for (const key of COHORT_ORDER) counts[key] = 0;
    for (const member of members ?? []) {
      if (member.cohort) counts[member.cohort] += 1;
    }
    return counts;
  }, [members]);

  const results = useMemo(() => {
    if (!members) return null;
    const byGroup = group === "all" ? members : members.filter((member) => member.cohort === group);
    const matched = !needle
      ? byGroup
      : // 성명과 닉네임 어느 쪽으로 찾아도 나오게 한다.
        byGroup.filter(
          (member) => member.display_name.includes(needle) || (member.nickname ?? "").includes(needle),
        );
    // 내 계정은 늘 맨 위, 나머지는 이름 가나다순(한국어 정렬).
    const myId = me?.user.id;
    return [...matched].sort((a, b) => {
      const mineA = a.id === myId ? 0 : 1;
      const mineB = b.id === myId ? 0 : 1;
      if (mineA !== mineB) return mineA - mineB;
      return a.display_name.localeCompare(b.display_name, "ko");
    });
  }, [members, needle, group, me?.user.id]);

  const toggleFollow = async (user: UserCard | UserSearchItem) => {
    setBusyId(user.id);
    try {
      if (user.is_following) {
        await api.unfollow(user.id);
        showToast(tpl`${user.display_name}님 팔로우를 취소했어요.`);
      } else {
        await api.follow(user.id);
        showToast(tpl`${user.display_name}님을 팔로우했어요.`);
      }
      setMembers((current) =>
        (current ?? []).map((item) =>
          item.id === user.id ? { ...item, is_following: !item.is_following } : item,
        ),
      );
      await loadFollows();
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "팔로우 상태를 바꾸지 못했어요.", {
        tone: "error",
      });
    } finally {
      setBusyId(null);
    }
  };

  const sendCheer = async (person: { id: string; display_name: string }) => {
    if (cheeringId) return;
    setCheeringId(person.id);
    try {
      setCheers(await api.sendCheer(person.id));
      showToast(tpl`${person.display_name}님께 응원을 보냈어요 👏`);
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "응원을 보내지 못했어요.", {
        tone: "error",
      });
    } finally {
      setCheeringId(null);
    }
  };

  const openConversation = async (user: UserCard | UserSearchItem) => {
    setBusyId(user.id);
    try {
      const conversation = await api.createConversation(user.id);
      window.dispatchEvent(new Event("bmr:unread"));
      navigate(`/messages/${conversation.id}`);
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "대화를 열지 못했어요.", {
        tone: "error",
      });
    } finally {
      setBusyId(null);
    }
  };

  const renderRow = (user: UserCard | UserSearchItem) => {
    const progress = "progress" in user ? user.progress : null;
    const isMe = user.id === me?.user.id;
    return (
      <li key={user.id} className="user-row">
        <Avatar name={user.display_name} url={user.avatar_url} />
        <div className="user-row-main">
          <div className="user-row-name">
            <Link to={personPath(user.id)}>{nameWithNickname(user)}</Link>
            {/* 배지는 기수·교사 하나만 — '선생님/학생'은 '교사/기수'와 겹쳐서 쓰지 않는다. */}
            {user.cohort && <span className="chip cohort-chip">{user.cohort}</span>}
          </div>
          <p className="muted small">
            {/* 읽기표는 모든 멤버에게 늘 공개라 '읽기표 공개' 같은 문구는 쓰지 않는다. */}
            {progress
              ? bi(
                  `${isMe ? "내 읽기표 · " : ""}완독 ${progress.completed.toLocaleString("ko-KR")}장 (${formatPercent(progress.percent)})`,
                  `${isMe ? "My checklist · " : ""}${progress.completed.toLocaleString("ko-KR")} ${
                    progress.completed === 1 ? "chapter" : "chapters"
                  } read (${formatPercent(progress.percent)})`,
                )
              : isMe
                ? "내 읽기표"
                : ""}
          </p>
        </div>
        <div className="user-row-actions">
          {isMe ? (
            <span className="chip">(나)</span>
          ) : (
            <>
              <button
                type="button"
                className={user.is_following ? "secondary-btn small-btn" : "primary-btn small-btn"}
                onClick={() => void toggleFollow(user)}
                disabled={busyId === user.id}
                aria-pressed={user.is_following}
              >
                {user.is_following ? "팔로잉" : "팔로우"}
              </button>
              <button
                type="button"
                className="text-link"
                onClick={() => void openConversation(user)}
                disabled={busyId === user.id}
              >
                메시지
              </button>
              {(() => {
                const done = cheers?.sent_to.includes(user.id) ?? false;
                return (
                  <button
                    type="button"
                    className={`cheer-btn${done ? " done" : ""}`}
                    disabled={done || cheeringId === user.id}
                    aria-label={tpl`${user.display_name}님께 응원 보내기`}
                    onClick={() => void sendCheer(user)}
                  >
                    {done ? bi("응원함 ✓", "Cheered ✓") : bi("👏 응원", "👏 Cheer")}
                  </button>
                );
              })()}
            </>
          )}
          <Link className="text-link" to={personPath(user.id)}>
            읽기표
          </Link>
        </div>
      </li>
    );
  };

  const list = tab === "following" ? follows?.following ?? [] : follows?.followers ?? [];

  return (
    <div className="page">
      <div className="page-head compact">
        <div>
          <p className="eyebrow">함께 읽는 사람들</p>
          <h1>멤버</h1>
          <p className="page-copy">별무리 공동체 일원</p>
        </div>
      </div>

      <section className="card panel" aria-label="사람 찾기">
        <div className="toolbar">
          <div className="tabs" role="group" aria-label="멤버 화면 구분">
            {(Object.keys(TAB_LABEL) as Tab[]).map((key) => (
              <button
                key={key}
                type="button"
                className={`tab${tab === key ? " active" : ""}`}
                aria-pressed={tab === key}
                onClick={() => setTab(key)}
              >
                {TAB_LABEL[key]}
                {key === "search"
                  ? !loading && memberTotal > 0 && (
                      <span className="tab-count">{memberTotal}</span>
                    )
                  : follows && (
                      <span className="tab-count">
                        {key === "following"
                          ? follows.following.length
                          : follows.followers.length}
                      </span>
                    )}
              </button>
            ))}
          </div>
          {tab === "search" && (
            <label className="search">
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="이름으로 찾기 (예: 박하늘)"
                aria-label="학교 구성원 이름 검색"
              />
            </label>
          )}
        </div>

        {tab === "search" && (
          <div className="group-filter" role="group" aria-label="기수·교사로 나눠 보기">
            {GROUP_ORDER.map((key) => (
              <button
                key={key}
                type="button"
                className={`group-chip${group === key ? " active" : ""}`}
                aria-pressed={group === key}
                onClick={() => setGroup(key)}
              >
                {groupName(key)}
                <span className="group-count">{groupCounts[key]}</span>
              </button>
            ))}
          </div>
        )}

        {error && (
          <div className="alert alert-error" role="alert">
            <p>{error}</p>
            <button
              type="button"
              className="secondary-btn"
              onClick={() => {
                void loadMembers();
                void loadFollows();
              }}
            >
              다시 시도
            </button>
          </div>
        )}

        {tab === "search" && (
          <>
            {loading && <p className="muted">불러오는 중…</p>}
            {!loading && members && members.length === 0 && (
              <div className="empty">
                <p>아직 함께 읽는 사람이 없어요.</p>
                <p className="muted small">친구가 가입하면 이곳에 이름이 나타납니다.</p>
              </div>
            )}
            {!loading && results && results.length === 0 && members && members.length > 0 && (
              <div className="empty">
                <p>
                  {needle
                    ? tpl`‘${needle}’로는 ${group === "all" ? "" : tpl`${groupName(group)}에서 `}아무도 찾지 못했어요.`
                    : tpl`${groupName(group)}에 해당하는 사람이 아직 없어요.`}
                </p>
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => {
                    setQuery("");
                    if (!needle) setGroup("all");
                  }}
                >
                  {needle ? "전체 명단 보기" : "전체 보기"}
                </button>
              </div>
            )}
            {!loading && results && results.length > 0 && (
              <>
                <p className="muted small list-count">
                  {needle
                    ? tpl`‘${needle}’로 찾은 ${results.length}명`
                    : tpl`${group === "all" ? bi("함께 읽는 사람", "People reading with you") : groupName(group)} ${results.length}명`}
                </p>
                <ul className="user-list">{results.map(renderRow)}</ul>
              </>
            )}
          </>
        )}

        {tab !== "search" && (
          <>
            {list.length === 0 ? (
              <div className="empty">
                <p>
                  {tab === "following"
                    ? "아직 팔로우한 사람이 없어요. 전체 회원에서 이름을 찾아 팔로우해 보세요."
                    : "아직 나를 팔로우한 사람이 없어요."}
                </p>
              </div>
            ) : (
              <ul className="user-list">{list.map(renderRow)}</ul>
            )}
          </>
        )}

        <p className="muted small">
          팔로우는 단방향이에요. 학교 식구의 읽기표는 누구나 볼 수 있고, 남의 읽기표는 절대 수정할
          수 없어요.
        </p>
      </section>
    </div>
  );
}

import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError, getSiteBanner } from "../api/client";
import type { Completion, GoalParticipants, SiteBanner, TodayCheers, UserCard } from "../api/types";
import { useToast } from "../components/Toast";
import { Avatar } from "../components/Avatar";
import { useAuth } from "../auth/AuthContext";
import { ProgressRing } from "../components/ProgressRing";
import { isLegacyDefaultGoal } from "../lib/goals";
import {
  callName,
  chapterHref,
  chapterLabel,
  daysLeftText,
  formatKoDate,
  formatKoDateWithDay,
  formatPercent,
  formatRelativeTime,
  greeting,
  parseDate,
  todayIso,
} from "../lib/format";
import { ROUTES } from "../lib/routes";
import { bookNameEn } from "../api/catalog";
import { bi, tpl } from "../lib/i18n";

/** 홈 '함께 읽기' 카드에 차례로 보여 주는 목표 한 개 — 내 목표와 수락한 목표를 같은 모양으로 담는다. */
type HomeGoal = {
  id: string;
  title: string;
  start_date: string;
  end_date: string;
  days_left: number;
  mine: boolean;
  owner_name: string;
  /** 참여자 정보를 읽기 전까지 보여 줄 내 달성률(불러오면 팀 평균으로 바뀐다). */
  percent: number;
};

/** 목표별 참여자 현황 — 펼쳤을 때 멤버 목록과 팀 평균을 그린다. */
type GoalBoard = {
  participants: GoalParticipants | null;
  error: boolean;
};

function daysLeftFrom(endDate: string): number {
  const end = parseDate(endDate).getTime();
  const today = parseDate(todayIso()).getTime();
  return Math.round((end - today) / 86_400_000);
}

export function HomePage() {
  const { me } = useAuth();
  const { showToast } = useToast();
  const [recent, setRecent] = useState<Completion[]>([]);
  const [recentError, setRecentError] = useState<string | null>(null);
  // getFollows 는 팔로우한 사람 카드(Ui)를 돌려준다 — 진행률은 함께 오지 않는다.
  const [friends, setFriends] = useState<UserCard[]>([]);
  const [cheers, setCheers] = useState<TodayCheers | null>(null);
  const [cheeringId, setCheeringId] = useState<string | null>(null);
  // 홈 맨 위 전체 공지 배너 — 관리자가 켜 두었을 때만 보인다.
  const [banner, setBanner] = useState<SiteBanner | null>(null);
  // 인사말은 화면에 들어올 때 한 번만 뽑는다 — 다시 그려져도 문장이 바뀌지 않고, 새로고침하면 바뀐다.
  const [hello] = useState(() => greeting());

  // 함께 읽기 — 내가 만든 목표와 수락해 참여 중인 목표를 모두 모아 보여 준다.
  const [goals, setGoals] = useState<HomeGoal[]>([]);
  const [goalsLoaded, setGoalsLoaded] = useState(false);
  const [goalsError, setGoalsError] = useState<string | null>(null);
  const [goalBoards, setGoalBoards] = useState<Record<string, GoalBoard>>({});
  // 멤버 목록은 목표마다 기본 접힘 — 펼친 목표 id만 담는다.
  const [openGoalIds, setOpenGoalIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    api
      .getCompletions()
      .then((data) => {
        if (cancelled) return;
        setRecent([...data.items].reverse().slice(0, 5));
        setRecentError(null);
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setRecentError(caught instanceof ApiError ? caught.message : "최근 기록을 불러오지 못했어요.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 친구 소식 — 내가 팔로우한 사람과 오늘 주고받은 응원.
  useEffect(() => {
    let cancelled = false;
    Promise.all([api.getFollows(), api.getTodayCheers()])
      .then(([follows, today]) => {
        if (cancelled) return;
        setFriends(follows.following);
        setCheers(today);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    getSiteBanner()
      .then((value) => {
        if (!cancelled) setBanner(value);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // 내 목표 + 수락해서 참여 중인 목표 전체. 목표마다 참여자 현황도 읽어 팀 평균과 멤버 달성률에 쓴다.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [own, joined] = await Promise.all([api.getGoals(), api.getJoinedGoals()]);
        if (cancelled) return;
        const mine: HomeGoal[] = own.items
          .filter((item) => !isLegacyDefaultGoal(item))
          .map((item) => ({
            id: item.id,
            title: item.title,
            start_date: item.start_date,
            end_date: item.end_date,
            days_left: item.days_left,
            mine: true,
            owner_name: "",
            percent: item.percent,
          }));
        const theirs: HomeGoal[] = joined.items
          .filter((item) => !isLegacyDefaultGoal(item.goal))
          .map((item) => ({
            id: item.goal.id,
            title: item.goal.title,
            start_date: item.goal.start_date,
            end_date: item.goal.end_date,
            days_left: daysLeftFrom(item.goal.end_date),
            mine: false,
            owner_name: item.owner.display_name,
            percent: item.percent,
          }));
        const all = [...mine, ...theirs];
        setGoals(all);
        setGoalsError(null);
        for (const item of all) {
          api
            .getGoalParticipants(item.id)
            .then((participants) => {
              if (!cancelled) {
                setGoalBoards((prev) => ({ ...prev, [item.id]: { participants, error: false } }));
              }
            })
            .catch(() => {
              if (!cancelled) {
                setGoalBoards((prev) => ({ ...prev, [item.id]: { participants: null, error: true } }));
              }
            });
        }
      } catch (caught) {
        if (!cancelled) {
          setGoalsError(caught instanceof ApiError ? caught.message : "목표를 불러오지 못했어요.");
        }
      } finally {
        if (!cancelled) setGoalsLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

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

  const toggleGoalMembers = (id: string) => {
    setOpenGoalIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  if (!me) return null;
  const { user, progress } = me;
  const next = progress.next_chapter;
  const nextHref = next ? chapterHref(next.book_id, next.chapter_number) : "/read";

  return (
    <div className="page">
      {banner && banner.enabled && (banner.title.trim() || banner.body.trim()) && (
        <section
          className={`site-banner tone-${banner.tone}`}
          role="status"
          aria-label={bi("전체 공지", "Announcement")}
        >
          <span className="site-banner-mark" aria-hidden="true">
            {banner.tone === "alert" ? "❗" : banner.tone === "warm" ? "🌷" : "📢"}
          </span>
          <div className="site-banner-text">
            {banner.title.trim() && <strong>{banner.title}</strong>}
            {banner.body.trim() && <p>{banner.body}</p>}
          </div>
        </section>
      )}

      <div className="page-head">
        <div>
          <p className="eyebrow">{formatKoDateWithDay(todayIso())}</p>
          <h1>
            {bi(`${callName(user)}님, ${hello} 🌿`, `${hello} 🌿`)}
          </h1>
          <p className="page-copy">한 장씩 쌓이는 읽음이 3년 뒤 큰 숲이 돼요.</p>
        </div>
      </div>

      <div className="stats">
        <article className="card stat-card">
          <div className="stat-main">
            <p className="stat-label">전체 완독</p>
            <p className="stat-percent">{formatPercent(progress.total.percent)}</p>
            <p className="stat-count">
              {progress.total.completed.toLocaleString("ko-KR")} /{" "}
              {progress.total.total.toLocaleString("ko-KR")}
              {bi("장", " chapters")}
            </p>
          </div>
          <ProgressRing percent={progress.total.percent} size={78} label={formatPercent(progress.total.percent)} />
        </article>
        <article className="card stat-card stat-card-old">
          <div className="stat-main">
            <p className="stat-label">구약</p>
            <p className="stat-percent">{formatPercent(progress.old.percent)}</p>
            <p className="stat-count">
              {progress.old.completed.toLocaleString("ko-KR")} / {progress.old.total.toLocaleString("ko-KR")}
              {bi("장", " chapters")}
            </p>
          </div>
          <ProgressRing percent={progress.old.percent} size={78} tone="blue" label={formatPercent(progress.old.percent)} />
        </article>
        <article className="card stat-card stat-card-new">
          <div className="stat-main">
            <p className="stat-label">신약</p>
            <p className="stat-percent">{formatPercent(progress.new.percent)}</p>
            <p className="stat-count">
              {progress.new.completed.toLocaleString("ko-KR")} / {progress.new.total.toLocaleString("ko-KR")}
              {bi("장", " chapters")}
            </p>
          </div>
          <ProgressRing percent={progress.new.percent} size={78} tone="pink" label={formatPercent(progress.new.percent)} />
        </article>
      </div>

      <div className="home-grid">
        <section className="card panel" aria-labelledby="home-continue">
          <div className="panel-head">
            <h2 id="home-continue">📚 이어 읽기</h2>
            <Link className="text-link" to={ROUTES.read}>
              성경 읽기 →
            </Link>
          </div>

          {next ? (
            <Link to={nextHref} className="continue-card">
              <div>
                <p className="continue-book">{bi(next.book_name, bookNameEn(next.book_id, next.book_name))}</p>
                <p className="continue-chapter">{chapterLabel(next.chapter_number)}</p>
              </div>
              <span className="continue-arrow" aria-hidden="true">
                →
              </span>
            </Link>
          ) : (
            <div className="empty">
              <p>모든 장을 한 번씩 읽었어요. 참 잘했어요! 🎉</p>
            </div>
          )}

          <div className="panel-head sub-head">
            <h3>최근 읽은 장</h3>
            <Link className="text-link" to={ROUTES.checklist}>
              읽기표 →
            </Link>
          </div>

          {recentError ? (
            <p className="muted">{recentError}</p>
          ) : recent.length === 0 ? (
            <div className="empty">
              <p>아직 기록이 없어요.</p>
              <Link className="secondary-btn" to={nextHref}>
                첫 장 읽으러 가기
              </Link>
            </div>
          ) : (
            <ul className="recent-list">
              {recent.map((item) => (
                <li key={`${item.book_id}-${item.chapter_number}`}>
                  <Link to={chapterHref(item.book_id, item.chapter_number)}>
                    <span className="recent-name">
                      {bi(item.book_name, bookNameEn(item.book_id, item.book_name))}{" "}
                      <b>{bi(`${item.chapter_number}장`, `${item.chapter_number}`)}</b>
                    </span>
                    <span className="recent-time">{formatRelativeTime(item.completed_at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card panel" aria-labelledby="home-goal">
          <div className="panel-head">
            <h2 id="home-goal">🌱 함께 읽기</h2>
            <Link className="text-link" to={ROUTES.goal}>
              자세히 →
            </Link>
          </div>

          {!goalsLoaded ? (
            <p className="muted small">{bi("목표를 불러오는 중…", "Loading goals…")}</p>
          ) : goalsError ? (
            <p className="muted small">{goalsError}</p>
          ) : goals.length === 0 ? (
            <div className="empty">
              <p>아직 목표가 없어요. 읽을 범위와 기간을 정해 목표를 세워 볼까요?</p>
              <Link className="secondary-btn" to={ROUTES.goal}>
                목표 만들기
              </Link>
            </div>
          ) : (
            <div className="home-goal-list">
              {goals.map((goal) => {
                const board = goalBoards[goal.id];
                const goalProgress = board?.participants ?? null;
                // 카드 맨 위 퍼센트는 목표 화면과 같게 팀 전체(리더 + 수락한 멤버) 달성률의 평균이다.
                const teamPercents = goalProgress
                  ? [goalProgress.owner_progress, ...goalProgress.participants.filter((row) => row.status === "accepted")]
                  : [];
                const teamPercent = teamPercents.length
                  ? Math.round(teamPercents.reduce((sum, row) => sum + row.percent, 0) / teamPercents.length)
                  : goal.percent;
                const open = openGoalIds.has(goal.id);
                const members = goalProgress
                  ? [
                      { user: goalProgress.owner, role: "owner" as const, percent: goalProgress.owner_progress.percent },
                      ...goalProgress.participants
                        .filter((row) => row.status === "accepted")
                        .map((row) => ({ user: row.user, role: "member" as const, percent: row.percent })),
                    ]
                  : [];

                return (
                  <article key={goal.id} className="home-goal" aria-label={tpl`${goal.title} 목표`}>
                    <div className="goal-line">
                      <ProgressRing percent={teamPercent} size={84} label={formatPercent(teamPercent)} />
                      <div className="goal-meta">
                        <span className="chip subtle home-goal-chip">
                          {goal.mine ? bi("내 목표", "My goal") : tpl`${goal.owner_name}님 목표`}
                        </span>
                        <b>{goal.title}</b>
                        <p>
                          {formatKoDate(goal.start_date)} — {formatKoDate(goal.end_date)}
                        </p>
                        <p className="goal-dday">
                          {daysLeftText(goal.days_left)} · {bi("팀 평균", "Team avg")} {formatPercent(teamPercent)}
                        </p>
                        <button
                          type="button"
                          className="goal-members-toggle"
                          aria-expanded={open}
                          aria-controls={`home-goal-members-${goal.id}`}
                          onClick={() => toggleGoalMembers(goal.id)}
                        >
                          <span>{open ? bi("접기", "Collapse") : bi("멤버 보기", "Members")}</span>
                          <span aria-hidden="true">{open ? "▴" : "▾"}</span>
                        </button>
                      </div>
                    </div>
                    {open && (
                      <div className="goal-members" id={`home-goal-members-${goal.id}`}>
                        {board?.error ? (
                          <p className="muted small">
                            {bi("참여자 정보를 불러오지 못했어요.", "Couldn't load participants.")}
                          </p>
                        ) : !goalProgress ? (
                          <p className="muted small">
                            {bi("참여자 정보를 불러오는 중…", "Loading participants…")}
                          </p>
                        ) : (
                          <ul className="home-member-list" aria-label={tpl`${goal.title} 참여자`}>
                            {members.map((member) => {
                              const self = member.user.id === user.id;
                              const done = cheers?.sent_to.includes(member.user.id) ?? false;
                              return (
                                <li key={member.user.id} className="home-member-row">
                                  <Avatar small name={member.user.display_name} url={member.user.avatar_url} />
                                  <span className="home-member-main">
                                    <strong>{member.user.display_name}</strong>
                                    {member.role === "owner" && (
                                      <span className="chip subtle">{bi("리더", "Leader")}</span>
                                    )}
                                  </span>
                                  <span className="home-member-percent">{formatPercent(member.percent)}</span>
                                  {!self && (
                                    <button
                                      type="button"
                                      className={`cheer-btn${done ? " done" : ""}`}
                                      disabled={done || cheeringId === member.user.id}
                                      aria-label={tpl`${member.user.display_name}님께 응원 보내기`}
                                      onClick={() => void sendCheer(member.user)}
                                    >
                                      {done ? bi("응원함 ✓", "Cheered ✓") : bi("👏 응원", "👏 Cheer")}
                                    </button>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}

          <div className="panel-head sub-head">
            <h3>🌷 멤버 소식</h3>
            <Link className="text-link" to={ROUTES.people}>
              멤버 →
            </Link>
          </div>

          {cheers && cheers.received.length > 0 && (
            <p className="cheer-summary">
              <span aria-hidden="true">👏</span>
              <span>
                {cheers.received.length > 1
                  ? bi(
                      `오늘 ${cheers.received[0].sender.display_name}님 외 ${
                        cheers.received.length - 1
                      }명이 나를 응원했어요!`,
                      `${cheers.received[0].sender.display_name} and ${
                        cheers.received.length - 1
                      } others cheered you today!`,
                    )
                  : bi(
                      `오늘 ${cheers.received[0].sender.display_name}님이 나를 응원했어요!`,
                      `${cheers.received[0].sender.display_name} cheered you today!`,
                    )}
              </span>
            </p>
          )}

          {friends.length === 0 ? (
            <p className="muted small">
              멤버 화면에서 학교 식구를 찾아 팔로우하고, 읽기표를 구경하거나 메시지를 보낼 수 있어요.
              함께 읽기에서는 함께 읽을 사람을 초대해요.
            </p>
          ) : (
            <>
              <ul className="cheer-list">
                {friends.slice(0, 5).map((friend) => {
                  const done = cheers?.sent_to.includes(friend.id) ?? false;
                  return (
                    <li key={friend.id} className="cheer-row">
                      <Avatar small name={friend.display_name} url={friend.avatar_url} />
                      <span className="cheer-row-main">
                        <strong>{friend.display_name}</strong>
                        <small>함께 읽는 친구</small>
                      </span>
                      <button
                        type="button"
                        className={`cheer-btn${done ? " done" : ""}`}
                        disabled={done || cheeringId === friend.id}
                        aria-label={tpl`${friend.display_name}님께 응원 보내기`}
                        onClick={() => void sendCheer(friend)}
                      >
                        {done ? "응원함 ✓" : "👏 응원"}
                      </button>
                    </li>
                  );
                })}
              </ul>
              <p className="muted small">
                같은 사람에게는 하루 한 번 응원할 수 있어요. 멤버 화면에서 더 많은 사람을 만나요.
              </p>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

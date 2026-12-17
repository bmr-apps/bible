import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError, getSiteBanner } from "../api/client";
import type { Completion, SiteBanner, TodayCheers, UserCard } from "../api/types";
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
  todayIso,
} from "../lib/format";
import { ROUTES } from "../lib/routes";
import { bookNameEn } from "../api/catalog";
import { bi, tpl } from "../lib/i18n";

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

  const sendCheer = async (friend: UserCard) => {
    if (cheeringId) return;
    setCheeringId(friend.id);
    try {
      setCheers(await api.sendCheer(friend.id));
      showToast(tpl`${friend.display_name}님께 응원을 보냈어요 👏`);
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "응원을 보내지 못했어요.", {
        tone: "error",
      });
    } finally {
      setCheeringId(null);
    }
  };

  if (!me) return null;
  const { user, progress } = me;
  // 예전 기본값(3년 성경 한 바퀴) 목표는 목표 탭에서 뺐으므로 홈에서도 보여 주지 않는다.
  const goal = me.active_goal && !isLegacyDefaultGoal(me.active_goal) ? me.active_goal : null;
  const next = progress.next_chapter;
  const nextHref = next ? chapterHref(next.book_id, next.chapter_number) : "/read";
  const started = progress.total.completed > 0;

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
        <Link className="primary-btn" to={nextHref}>
          {started ? "이어 읽기 →" : "첫 장 읽기 →"}
        </Link>
      </div>

      <div className="stats">
        <article className="card stat-card">
          <div>
            <p className="stat-label">전체 완독</p>
            <p className="stat-value">
              <b>{progress.total.completed.toLocaleString("ko-KR")}</b>
              <span> / {progress.total.total.toLocaleString("ko-KR")}{bi("장", " chapters")}</span>
            </p>
            <p className="stat-sub">{bi(`${formatPercent(progress.total.percent)} 진행`, `Progress ${formatPercent(progress.total.percent)}`)}</p>
          </div>
          <ProgressRing percent={progress.total.percent} size={78} label={formatPercent(progress.total.percent)} />
        </article>
        <article className="card stat-card">
          <div>
            <p className="stat-label">구약</p>
            <p className="stat-value">
              <b>{progress.old.completed.toLocaleString("ko-KR")}</b>
              <span> / {progress.old.total.toLocaleString("ko-KR")}{bi("장", " chapters")}</span>
            </p>
            <p className="stat-sub">{bi(`${formatPercent(progress.old.percent)} 진행`, `Progress ${formatPercent(progress.old.percent)}`)}</p>
          </div>
          <ProgressRing percent={progress.old.percent} size={78} tone="blue" label={formatPercent(progress.old.percent)} />
        </article>
        <article className="card stat-card">
          <div>
            <p className="stat-label">신약</p>
            <p className="stat-value">
              <b>{progress.new.completed.toLocaleString("ko-KR")}</b>
              <span> / {progress.new.total.toLocaleString("ko-KR")}{bi("장", " chapters")}</span>
            </p>
            <p className="stat-sub">{bi(`${formatPercent(progress.new.percent)} 진행`, `Progress ${formatPercent(progress.new.percent)}`)}</p>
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

          {goal ? (
            <>
              <div className="goal-line">
                <ProgressRing percent={goal.percent} size={92} label={formatPercent(goal.percent)} />
                <div className="goal-meta">
                  <b>{goal.title}</b>
                  <p>
                    {formatKoDate(goal.start_date)} — {formatKoDate(goal.end_date)}
                  </p>
                  <p className="muted">{daysLeftText(goal.days_left)}</p>
                </div>
              </div>
              <p className="goal-note">
                {bi(
                  `목표 진행률은 목표 범위(${goal.scope?.book_count ?? 66}권 ${goal.chapters_total.toLocaleString("ko-KR")}장)에서 읽은 장으로 계산해요. 남은 장 ${
                    (goal.chapters_total - goal.completed_chapters).toLocaleString("ko-KR")
                  }장.`,
                  `Goal progress counts the chapters you read inside the range (${
                    goal.scope?.book_count ?? 66
                  } books · ${goal.chapters_total.toLocaleString("ko-KR")} chapters). ${
                    (goal.chapters_total - goal.completed_chapters).toLocaleString("ko-KR")
                  } chapters to go.`,
                )}
              </p>
            </>
          ) : (
            <div className="empty">
              <p>아직 목표가 없어요. 읽을 범위와 기간을 정해 목표를 세워 볼까요?</p>
              <Link className="secondary-btn" to={ROUTES.goal}>
                목표 만들기
              </Link>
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

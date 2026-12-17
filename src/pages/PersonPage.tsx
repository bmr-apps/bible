import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type { Book, PublicChecklist, PublicProfile, TodayCheers } from "../api/types";
import { ProgressRing } from "../components/ProgressRing";
import { useToast } from "../components/Toast";
import { Avatar } from "../components/Avatar";
import { useAuth } from "../auth/AuthContext";
import { formatPercent, nameWithNickname, roleLabel } from "../lib/format";
import { ROUTES } from "../lib/routes";
import { tpl, bi } from "../lib/i18n";

export function PersonPage() {
  const { userId = "" } = useParams();
  const navigate = useNavigate();
  const { me } = useAuth();
  const { showToast } = useToast();
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [checklist, setChecklist] = useState<PublicChecklist | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // 다른 친구의 읽기표도 열면 모든 권의 장 목록이 펼쳐진 상태다. 접은 권만 여기에 담는다.
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  // 오늘 보낸 응원 — 팔로우와 상관없이 이 사람에게도 한 번 보낼 수 있다.
  const [cheers, setCheers] = useState<TodayCheers | null>(null);
  const [cheering, setCheering] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getUserProfile(userId);
      setProfile(data);
      if (data.can_view_checklist) {
        // 읽기표는 학교 구성원이면 누구나 볼 수 있다(비공개 설정 없음).
        setChecklist(await api.getUserChecklist(userId));
      }
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "프로필을 불러오지 못했어요.");
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    let cancelled = false;
    api
      .getTodayCheers()
      .then((today) => {
        if (!cancelled) setCheers(today);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const toggleFollow = async () => {
    if (!profile) return;
    setBusy(true);
    try {
      if (profile.user.is_following) {
        await api.unfollow(profile.user.id);
        showToast(tpl`${profile.user.display_name}님 팔로우를 취소했어요.`);
      } else {
        await api.follow(profile.user.id);
        showToast(tpl`${profile.user.display_name}님을 팔로우했어요.`);
      }
      await load();
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "팔로우 상태를 바꾸지 못했어요.", {
        tone: "error",
      });
    } finally {
      setBusy(false);
    }
  };

  const sendCheer = async () => {
    if (!profile || cheering) return;
    setCheering(true);
    try {
      setCheers(await api.sendCheer(profile.user.id));
      showToast(tpl`${profile.user.display_name}님께 응원을 보냈어요 👏`);
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "응원을 보내지 못했어요.", {
        tone: "error",
      });
    } finally {
      setCheering(false);
    }
  };

  const openConversation = async () => {
    if (!profile) return;
    setBusy(true);
    try {
      const conversation = await api.createConversation(profile.user.id);
      window.dispatchEvent(new Event("bmr:unread"));
      navigate(`/messages/${conversation.id}`);
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "대화를 열지 못했어요.", {
        tone: "error",
      });
    } finally {
      setBusy(false);
    }
  };

  const toggleBook = (bookId: string) => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(bookId)) next.delete(bookId);
      else next.add(bookId);
      return next;
    });
  };

  const sections = useMemo(() => {
    const books = checklist?.items ?? [];
    return {
      old: books.filter((book) => book.testament === "old"),
      new: books.filter((book) => book.testament === "new"),
    };
  }, [checklist]);

  // 모두 접혀 있으면 '모두 펼치기', 하나라도 펼쳐져 있으면 '모두 접기'.
  const allBooks = useMemo(() => checklist?.items ?? [], [checklist]);
  const allCollapsed =
    allBooks.length > 0 && allBooks.every((book) => collapsed.has(book.id));

  const toggleAllBooks = () => {
    setCollapsed(allCollapsed ? new Set() : new Set(allBooks.map((book) => book.id)));
  };

  if (loading) {
    return (
      <div className="page">
        <div className="card panel skeleton">프로필을 불러오는 중…</div>
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="page">
        <div className="alert alert-error" role="alert">
          <p>{error ?? "프로필을 불러오지 못했어요."}</p>
          <button type="button" className="secondary-btn" onClick={() => void load()}>
            다시 시도
          </button>
        </div>
        <Link className="secondary-btn" to={ROUTES.people}>
          멤버로 돌아가기
        </Link>
      </div>
    );
  }

  const progress = profile.progress;

  const renderSection = (title: string, books: Book[], tone: string) => (
    <section className={`card panel testament-block ${tone}`} aria-label={title}>
      <div className="panel-head">
        <h2>{title}</h2>
        <span className="chip subtle">
          {bi(`${books.length}권`, `${books.length} books`)}
        </span>
      </div>
      <div className="checklist readonly">
        {books.map((book) => {
          const isOpen = !collapsed.has(book.id);
          const percent = book.chapter_count
            ? Math.round((book.completed_count / book.chapter_count) * 100)
            : 0;
          return (
            <section
              key={book.id}
              className={`book-row${isOpen ? " open" : ""}`}
              aria-labelledby={`person-book-${book.id}`}
            >
              <div className="book-head">
                <span id={`person-book-${book.id}`} className="book-name">
                  {book.name_ko}
                </span>
                <span className="book-progress">
                  {book.completed_count}/{book.chapter_count} · {formatPercent(percent)}
                </span>
                <button
                  type="button"
                  className="book-toggle"
                  aria-expanded={isOpen}
                  aria-controls={`person-chapters-${book.id}`}
                  aria-label={tpl`${book.name_ko} 장 목록 ${isOpen ? "접기" : "펼치기"}`}
                  onClick={() => toggleBook(book.id)}
                >
                  <span aria-hidden="true">▾</span>
                </button>
              </div>
              <div className="chapter-grid" id={`person-chapters-${book.id}`}>
                {Array.from({ length: book.chapter_count }, (_, index) => index + 1).map((number) => {
                  const done = book.completed_chapters.includes(number);
                  return (
                    <span
                      key={number}
                      className={`ch${done ? " done" : ""}`}
                      aria-label={tpl`${bi(book.name_ko, book.name_en)} ${number}장 ${done ? bi("읽음", "read") : bi("읽지 않음", "unread")}`}
                    >
                      {number}
                    </span>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </section>
  );

  return (
    <div className="page">
      <div className="page-head compact">
        <div>
          <p className="eyebrow">
            <Link to={ROUTES.people}>멤버</Link> · {roleLabel(profile.user.role)}
          </p>
          <div className="person-title">
            <Avatar name={profile.user.display_name} url={profile.user.avatar_url} />
            <h1>{nameWithNickname(profile.user)}</h1>
          </div>
          <p className="page-copy">
            {profile.follow_counts_hidden
              ? "팔로워 · 팔로잉 수 비공개"
              : tpl`팔로워 ${profile.follower_count ?? 0}명 · 팔로잉 ${profile.following_count ?? 0}명`}
          </p>
        </div>
        <div className="action-row">
          {me?.user.id === profile.user.id ? (
            <span className="chip">(나) 내 읽기표</span>
          ) : (
            <>
              <button
                type="button"
                className={profile.user.is_following ? "secondary-btn" : "primary-btn"}
                onClick={() => void toggleFollow()}
                disabled={busy}
                aria-pressed={profile.user.is_following}
              >
                {profile.user.is_following ? "팔로잉" : "팔로우"}
              </button>
              {(() => {
                const done = cheers?.sent_to.includes(profile.user.id) ?? false;
                return (
                  <button
                    type="button"
                    className={`cheer-btn${done ? " done" : ""}`}
                    disabled={done || cheering}
                    aria-label={tpl`${profile.user.display_name}님께 응원 보내기`}
                    onClick={() => void sendCheer()}
                  >
                    {done ? bi("응원함 ✓", "Cheered ✓") : bi("👏 응원", "👏 Cheer")}
                  </button>
                );
              })()}
              <button type="button" className="secondary-btn" onClick={() => void openConversation()} disabled={busy}>
                메시지 보내기
              </button>
            </>
          )}
        </div>
      </div>

      {progress && (
        <>
          <div className="stats">
            <article className="card stat-card">
              <div>
                <p className="stat-label">전체 완독</p>
                <p className="stat-value">
                  <b>{progress.total.completed.toLocaleString("ko-KR")}</b>
                  <span> / {progress.total.total.toLocaleString("ko-KR")}{bi("장", " chapters")}</span>
                </p>
                <p className="stat-sub">{formatPercent(progress.total.percent)} 진행</p>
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
                <p className="stat-sub">{formatPercent(progress.old.percent)} 진행</p>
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
                <p className="stat-sub">{formatPercent(progress.new.percent)} 진행</p>
              </div>
              <ProgressRing percent={progress.new.percent} size={78} tone="pink" label={formatPercent(progress.new.percent)} />
            </article>
          </div>
          {checklist && (
            <>
              <div className="legend">
                <span>
                  <i className="legend-cell done" aria-hidden="true" />
                  읽음
                </span>
                <span>
                  <i className="legend-cell" aria-hidden="true" />
                  읽지 않음
                </span>
                <button
                  type="button"
                  className="text-btn legend-action"
                  onClick={toggleAllBooks}
                  disabled={allBooks.length === 0}
                  aria-label={allCollapsed ? "모두 펼치기" : "모두 접기"}
                >
                  {allCollapsed ? "모두 펼치기" : "모두 접기"}
                </button>
              </div>
              {renderSection("구약", sections.old, "old")}
              {renderSection("신약", sections.new, "new")}
            </>
          )}
        </>
      )}

      {!progress && (
        <section className="card panel empty">
          <h2>아직 읽기 기록이 없어요</h2>
          <p className="muted">이 사람이 성경을 읽기 시작하면 진행률과 읽기표가 여기에 보여요.</p>
        </section>
      )}
    </div>
  );
}

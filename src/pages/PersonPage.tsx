import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type { Book, PublicChecklist, PublicProfile } from "../api/types";
import { ProgressRing } from "../components/ProgressRing";
import { useToast } from "../components/Toast";
import { formatPercent, roleLabel } from "../lib/format";
import { ROUTES } from "../lib/routes";

export function PersonPage() {
  const { userId = "" } = useParams();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [checklist, setChecklist] = useState<PublicChecklist | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [privateNotice, setPrivateNotice] = useState(false);
  const [loading, setLoading] = useState(true);
  const [openBooks, setOpenBooks] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setPrivateNotice(false);
    try {
      const data = await api.getUserProfile(userId);
      setProfile(data);
      if (data.can_view_checklist) {
        try {
          setChecklist(await api.getUserChecklist(userId));
        } catch (caught) {
          if (caught instanceof ApiError && caught.code === "checklist_private") {
            setPrivateNotice(true);
          } else {
            throw caught;
          }
        }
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

  const toggleFollow = async () => {
    if (!profile) return;
    setBusy(true);
    try {
      if (profile.user.is_following) {
        await api.unfollow(profile.user.id);
        showToast(`${profile.user.display_name}님 팔로우를 취소했어요.`);
      } else {
        await api.follow(profile.user.id);
        showToast(`${profile.user.display_name}님을 팔로우했어요.`);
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
    setOpenBooks((current) => {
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
          친구들로 돌아가기
        </Link>
      </div>
    );
  }

  const progress = profile.progress;

  const renderSection = (title: string, books: Book[], tone: string) => (
    <section className={`card panel testament-block ${tone}`} aria-label={title}>
      <div className="panel-head">
        <h2>{title}</h2>
        <span className="chip subtle">{books.length}권</span>
      </div>
      <div className="checklist readonly">
        {books.map((book) => {
          const isOpen = openBooks.has(book.id);
          const percent = book.chapter_count
            ? Math.round((book.completed_count / book.chapter_count) * 1000) / 10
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
                  aria-label={`${book.name_ko} 장 목록 ${isOpen ? "접기" : "펼치기"}`}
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
                      aria-label={`${book.name_ko} ${number}장 ${done ? "읽음" : "읽지 않음"}`}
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
            <Link to={ROUTES.people}>친구들</Link> · {roleLabel(profile.user.role)}
          </p>
          <h1>{profile.user.display_name}</h1>
          <p className="page-copy">
            팔로워 {profile.follower_count}명 · 팔로잉 {profile.following_count}명 ·{" "}
            {profile.user.checklist_visibility === "school" ? "읽기표 공개" : "읽기표 비공개"}
          </p>
        </div>
        <div className="action-row">
          <button
            type="button"
            className={profile.user.is_following ? "secondary-btn" : "primary-btn"}
            onClick={() => void toggleFollow()}
            disabled={busy}
            aria-pressed={profile.user.is_following}
          >
            {profile.user.is_following ? "팔로잉" : "팔로우"}
          </button>
          <button type="button" className="secondary-btn" onClick={() => void openConversation()} disabled={busy}>
            메시지 보내기
          </button>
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
                  <span> / {progress.total.total.toLocaleString("ko-KR")}장</span>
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
                  <span> / {progress.old.total.toLocaleString("ko-KR")}장</span>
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
                  <span> / {progress.new.total.toLocaleString("ko-KR")}장</span>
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
                  <i className="legend-cell done" aria-hidden="true">
                    ✓
                  </i>{" "}
                  읽음
                </span>
                <span>
                  <i className="legend-cell" aria-hidden="true" />
                  읽지 않음
                </span>
                <span className="muted">읽기 전용 — 이 읽기표는 수정할 수 없어요</span>
              </div>
              {renderSection("구약", sections.old, "old")}
              {renderSection("신약", sections.new, "new")}
            </>
          )}
        </>
      )}

      {!progress && (
        <section className="card panel empty">
          <h2>읽기표를 공개하지 않았어요</h2>
          <p className="muted">
            진행률과 읽기표는 본인이 공개로 설정했을 때만 볼 수 있어요. 응원 메시지는 보낼 수 있습니다.
          </p>
        </section>
      )}

      {progress && !checklist && privateNotice && (
        <section className="card panel empty">
          <p className="muted">이 사용자는 읽기표를 공개하지 않았습니다.</p>
        </section>
      )}
    </div>
  );
}

import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type { Book, PublicChecklist, PublicProfile } from "../api/types";
import { CompletedBooks } from "../components/CompletedBooks";
import { TotalProgressCard } from "../components/TotalProgressCard";
import { useToast } from "../components/Toast";
import { Avatar } from "../components/Avatar";
import { useAuth } from "../auth/AuthContext";
import { formatPercent, nameWithNickname, roleLabel } from "../lib/format";
import { ROUTES } from "../lib/routes";
import { tpl, bi } from "../lib/i18n";
import { useSettings } from "../settings/SettingsContext";

export function PersonPage() {
  const { userId = "" } = useParams();
  const navigate = useNavigate();
  const { me } = useAuth();
  const { siteDisplay } = useSettings();
  const { showToast } = useToast();
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [checklist, setChecklist] = useState<PublicChecklist | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // 다른 친구의 읽기표도 열면 모든 권의 장 목록이 펼쳐진 상태다. 접은 권만 여기에 담는다.
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  // 위쪽 66권 완독 칩을 누르면 아래 해당 권 카드로 스크롤한다 — 펼친 뒤에 찾는다.
  const [pendingScroll, setPendingScroll] = useState<string | null>(null);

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

  /** 66권 칩 — 그 권의 장 목록을 펼치고 읽기표 그줄로 내려간다. */
  const scrollToBook = (book: Book) => {
    setCollapsed((current) => {
      if (!current.has(book.id)) return current;
      const next = new Set(current);
      next.delete(book.id);
      return next;
    });
    setPendingScroll(book.id);
  };

  useEffect(() => {
    if (!pendingScroll) return;
    const target = document.getElementById(`person-book-row-${pendingScroll}`);
    if (!target) return;
    target.scrollIntoView({ behavior: "smooth", block: "start" });
    setPendingScroll(null);
  }, [pendingScroll, collapsed]);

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
              id={`person-book-row-${book.id}`}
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
            <h1>{nameWithNickname(profile.user, siteDisplay.allowNickname)}</h1>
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
              <button type="button" className="secondary-btn" onClick={() => void openConversation()} disabled={busy}>
                메시지 보내기
              </button>
            </>
          )}
        </div>
      </div>

      {progress && (
        <>
          {/* 내 읽기표·홈과 같은 통합 카드 — 전체·구약·신약을 한 장에 모아 보여 준다.
              이 사람이 '66권 완독 표시'를 켜 두었을 때만 그 아래에 66권 완독 칩을 붙인다. */}
          <TotalProgressCard progress={progress}>
            {profile.user.show_completed_books && allBooks.length > 0 && (
              <CompletedBooks books={allBooks} onPick={scrollToBook} />
            )}
          </TotalProgressCard>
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

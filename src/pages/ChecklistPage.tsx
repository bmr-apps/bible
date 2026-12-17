import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type { Book } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { useToast } from "../components/Toast";
import {
  chapterHref,
  formatCount,
  formatKoDate,
  formatPercent,
} from "../lib/format";
import { tpl, bi } from "../lib/i18n";

type Testament = "all" | "old" | "new";
type Filter = "all" | "done" | "todo";

const TESTAMENT_LABEL: Record<Testament, string> = { all: "전체", old: "구약", new: "신약" };
const FILTER_LABEL: Record<Filter, string> = { all: "전체", done: "읽음", todo: "안 읽음" };

export function ChecklistPage() {
  const { me, refreshMe } = useAuth();
  const { showToast } = useToast();
  const [books, setBooks] = useState<Book[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [testament, setTestament] = useState<Testament>("all");
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  // 읽기표를 열면 모든 권의 장 목록이 펼쳐진 상태다. 접은 권만 여기에 담는다.
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [bulkConfirm, setBulkConfirm] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState<string | null>(null);
  // 위쪽 완독 현황 칩을 누르면 아래 해당 권 카드로 스크롤할 책 — 목록이 다시 그려진 뒤에 찾는다.
  const [pendingScroll, setPendingScroll] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getBooks();
      setBooks(data.items);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "읽기표를 불러오지 못했어요.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const applyLocal = useCallback((bookId: string, chapter: number, done: boolean) => {
    setBooks((current) =>
      (current ?? []).map((book) => {
        if (book.id !== bookId) return book;
        const numbers = new Set(book.completed_chapters);
        if (done) numbers.add(chapter);
        else numbers.delete(chapter);
        const completed = [...numbers].sort((a, b) => a - b);
        return { ...book, completed_chapters: completed, completed_count: completed.length };
      }),
    );
  }, []);

  const applyBookLocal = useCallback((bookId: string, chapters: number[]) => {
    setBooks((current) =>
      (current ?? []).map((book) =>
        book.id === bookId
          ? {
              ...book,
              completed_chapters: [...chapters].sort((a, b) => a - b),
              completed_count: chapters.length,
            }
          : book,
      ),
    );
  }, []);

  const setChapter = useCallback(
    async (book: Book, chapter: number, done: boolean, options?: { silent?: boolean }) => {
      const key = `${book.id}:${chapter}`;
      if (pending.has(key)) return;
      setPending((current) => new Set(current).add(key));
      applyLocal(book.id, chapter, done);
      try {
        if (done) await api.complete(book.id, chapter);
        else await api.uncomplete(book.id, chapter);
        await refreshMe();
        if (!options?.silent) {
          showToast(
            done ? tpl`${book.name_ko} ${chapter}장을 읽음으로 표시했어요.` : tpl`${book.name_ko} ${chapter}장 완료를 취소했어요.`,
            {
              action: {
                label: "되돌리기",
                onAction: async () => {
                  applyLocal(book.id, chapter, !done);
                  try {
                    if (done) await api.uncomplete(book.id, chapter);
                    else await api.complete(book.id, chapter);
                    await refreshMe();
                  } catch {
                    applyLocal(book.id, chapter, done);
                    showToast("되돌리지 못했어요. 잠시 후 다시 시도해 주세요.", { tone: "error" });
                  }
                },
              },
            },
          );
        }
      } catch (caught) {
        applyLocal(book.id, chapter, !done);
        showToast(
          caught instanceof ApiError ? caught.message : "저장하지 못했어요. 다시 시도해 주세요.",
          { tone: "error" },
        );
      } finally {
        setPending((current) => {
          const next = new Set(current);
          next.delete(key);
          return next;
        });
      }
    },
    [applyLocal, pending, refreshMe, showToast],
  );

  /** 한 권 전체 읽음 / 전체 해제 — 확인을 한 번 받은 뒤 실행한다. */
  const setWholeBook = useCallback(
    async (book: Book, read: boolean) => {
      setBulkBusy(book.id);
      const before = book.completed_chapters;
      try {
        const result = read ? await api.completeBook(book.id) : await api.uncompleteBook(book.id);
        applyBookLocal(book.id, result.completed_chapters);
        setBulkConfirm(null);
        await refreshMe();
        const chapters = read
          ? tpl`${book.name_ko} ${book.chapter_count}장을 모두 읽음으로 표시했어요.`
          : tpl`${book.name_ko} 읽음 표시를 모두 지웠어요.`;
        showToast(chapters, {
          action: {
            label: "되돌리기",
            onAction: async () => {
              try {
                const undo = read ? await api.uncompleteBook(book.id) : await api.completeBook(book.id);
                applyBookLocal(book.id, undo.completed_chapters);
                await refreshMe();
              } catch {
                applyBookLocal(book.id, before);
                showToast("되돌리지 못했어요. 잠시 후 다시 시도해 주세요.", { tone: "error" });
              }
            },
          },
        });
      } catch (caught) {
        showToast(
          caught instanceof ApiError ? caught.message : "저장하지 못했어요. 다시 시도해 주세요.",
          { tone: "error" },
        );
      } finally {
        setBulkBusy(null);
      }
    },
    [applyBookLocal, refreshMe, showToast],
  );

  const toggleCollapsed = (bookId: string) => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(bookId)) next.delete(bookId);
      else next.add(bookId);
      return next;
    });
  };

  const filtered = useMemo(() => {
    const needle = query.trim();
    return (books ?? [])
      .filter((book) => testament === "all" || book.testament === testament)
      .filter((book) => !needle || book.name_ko.includes(needle))
      .map((book) => {
        if (filter === "done") {
          return { ...book, visibleChapters: book.completed_chapters };
        }
        if (filter === "todo") {
          const done = new Set(book.completed_chapters);
          return {
            ...book,
            visibleChapters: Array.from({ length: book.chapter_count }, (_, index) => index + 1).filter(
              (number) => !done.has(number),
            ),
          };
        }
        return {
          ...book,
          visibleChapters: Array.from({ length: book.chapter_count }, (_, index) => index + 1),
        };
      })
      .filter((book) => filter === "all" || book.visibleChapters.length > 0);
  }, [books, filter, query, testament]);

  // 완독 현황 — 성경 66권을 정경 순서대로 늘어놓는다.
  const orderedBooks = useMemo(
    () => [...(books ?? [])].sort((a, b) => a.canonical_order - b.canonical_order),
    [books],
  );
  const completedBookCount = useMemo(
    () => orderedBooks.filter((book) => book.chapter_count > 0 && book.completed_count >= book.chapter_count).length,
    [orderedBooks],
  );

  const scrollToBook = useCallback(
    (book: Book) => {
      // 지금 고른 구분·검색·필터 때문에 이 권 카드가 숨어 있으면 전체 보기로 돌려놓는다.
      const needle = query.trim();
      const hiddenByTestament = testament !== "all" && book.testament !== testament;
      const hiddenByQuery = needle !== "" && !book.name_ko.includes(needle);
      const hiddenByFilter =
        (filter === "done" && book.completed_count === 0) ||
        (filter === "todo" && book.completed_count >= book.chapter_count);
      if (hiddenByTestament) setTestament("all");
      if (hiddenByQuery) setQuery("");
      if (hiddenByFilter) setFilter("all");
      // 접혀 있던 권이면 장 목록을 펼쳐 놓는다.
      setCollapsed((current) => {
        if (!current.has(book.id)) return current;
        const next = new Set(current);
        next.delete(book.id);
        return next;
      });
      setPendingScroll(book.id);
    },
    [filter, query, testament],
  );

  useEffect(() => {
    if (!pendingScroll) return;
    const target = document.getElementById(`book-row-${pendingScroll}`);
    if (!target) return;
    target.scrollIntoView({ behavior: "smooth", block: "start" });
    setPendingScroll(null);
  }, [pendingScroll, filtered]);

  // 모두 접혀 있으면 '모두 펼치기', 하나라도 펼쳐져 있으면 '모두 접기' — 한 버튼이 상태에 따라 바뀐다.
  const allCollapsed =
    filtered.length > 0 && filtered.every((book) => collapsed.has(book.id));

  const toggleAllBooks = () => {
    setCollapsed(allCollapsed ? new Set() : new Set(filtered.map((book) => book.id)));
  };

  if (!me) return null;
  const progress = me.progress;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">나의 읽기표</p>
          <h1>창세기부터 요한계시록까지</h1>
          <p className="page-copy">성경 전체 읽기 기록을 한눈에 확인해요.</p>
        </div>
        <Link className="primary-btn" to={progress.next_chapter ? chapterHref(progress.next_chapter.book_id, progress.next_chapter.chapter_number) : "/read"}>
          이어 읽기 →
        </Link>
      </div>

      {/* 공동 목표인 전체 1독 현황 — 전체·구약·신약을 한 장의 큰 카드에 모아 보여 준다.
          (예전에는 이 두 카드가 겹쳐 보여서 하나로 합쳤다. 모바일에서는 화면을 가리지 않게 붙여 두지 않는다.) */}
      <section
        className="total-progress"
        aria-label={bi("전체 성경 1독 달성률", "Whole Bible reading progress")}
      >
        <div className="tp-head">
          <div className="tp-head-text">
            <span className="total-progress-label">{bi("전체 1독 달성률", "Whole Bible")}</span>
            <div className="tp-main">
              <em className="tp-percent">{formatPercent(progress.total.percent)}</em>
              <p className="tp-count">
                <b>{formatCount(progress.total.completed)}</b>
                <span>
                  {` / ${formatCount(progress.total.total)}`}
                  {bi("장", " chapters")}
                </span>
              </p>
            </div>
          </div>
        </div>
        <div
          className="total-progress-track"
          role="progressbar"
          aria-label={bi("전체 1독 달성률 진행 막대", "Whole Bible progress bar")}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress.total.percent}
        >
          <i style={{ width: `${Math.min(100, progress.total.percent)}%` }} />
        </div>

        <div className="tp-split">
          <div className="tp-part old">
            <div className="tp-part-head">
              <span className="tp-part-name">{bi("구약", "Old Testament")}</span>
              <em className="tp-part-percent">{formatPercent(progress.old.percent)}</em>
            </div>
            <div className="mini-track" aria-hidden="true">
              <i style={{ width: `${Math.min(100, progress.old.percent)}%` }} />
            </div>
            <p className="tp-part-count">
              <b>{formatCount(progress.old.completed)}</b>
              <span>{`/${formatCount(progress.old.total)}`}{bi("장", " ch")}</span>
            </p>
          </div>
          <div className="tp-part new">
            <div className="tp-part-head">
              <span className="tp-part-name">{bi("신약", "New Testament")}</span>
              <em className="tp-part-percent">{formatPercent(progress.new.percent)}</em>
            </div>
            <div className="mini-track" aria-hidden="true">
              <i style={{ width: `${Math.min(100, progress.new.percent)}%` }} />
            </div>
            <p className="tp-part-count">
              <b>{formatCount(progress.new.completed)}</b>
              <span>{`/${formatCount(progress.new.total)}`}{bi("장", " ch")}</span>
            </p>
          </div>
        </div>

        <p className="tp-foot">
          {bi("최근 완료일 ", "Last read on ")}
          {formatKoDate(progress.last_completed_at)}
        </p>

        {books && (
          <div className="tp-books">
            <p className="tp-books-title">
              <b>{formatCount(completedBookCount)}</b>
              <span>
                {` / ${formatCount(orderedBooks.length)}`}
                {bi("권 완독", " books completed")}
              </span>
            </p>
            <ul className="tp-book-chips" aria-label={bi("성경 66권 완독 현황", "Bible book completion")}>
              {orderedBooks.map((book) => {
                const complete = book.chapter_count > 0 && book.completed_count >= book.chapter_count;
                return (
                  <li key={book.id}>
                    <button
                      type="button"
                      className={`tp-book-chip${complete ? " done" : ""}`}
                      onClick={() => scrollToBook(book)}
                      aria-label={bi(
                        `${book.name_ko} ${complete ? "완독" : "미완독"} — 아래 읽기표에서 보기`,
                        `${book.name_en} ${complete ? "completed" : "not completed"} — jump to checklist`,
                      )}
                    >
                      {bi(book.name_ko, book.name_en)}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </section>

      <div className="toolbar">
        <div className="tabs" role="group" aria-label="구약 신약 구분">
          {(Object.keys(TESTAMENT_LABEL) as Testament[]).map((key) => (
            <button
              key={key}
              type="button"
              className={`tab${testament === key ? " active" : ""}`}
              aria-pressed={testament === key}
              onClick={() => setTestament(key)}
            >
              {TESTAMENT_LABEL[key]}
            </button>
          ))}
        </div>
        <div className="filter-row">
          <label className="search">
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="성경 제목 찾기"
              aria-label="성경 제목 찾기"
            />
          </label>
          <div className="seg" role="group" aria-label="읽음 상태 필터">
            {(Object.keys(FILTER_LABEL) as Filter[]).map((key) => (
              <button
                key={key}
                type="button"
                className={`seg-btn${filter === key ? " active" : ""}`}
                aria-pressed={filter === key}
                onClick={() => setFilter(key)}
              >
                {FILTER_LABEL[key]}
              </button>
            ))}
          </div>
        </div>
      </div>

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
          disabled={filtered.length === 0}
          aria-label={allCollapsed ? "모두 펼치기" : "모두 접기"}
        >
          {allCollapsed ? "모두 펼치기" : "모두 접기"}
        </button>
        <span className="muted">
          {bi(`전체 표 ${filtered.length}권`, `${filtered.length} books`)}
        </span>
      </div>

      {loading && <div className="card panel skeleton">읽기표를 불러오는 중…</div>}

      {error && (
        <div className="alert alert-error" role="alert">
          <p>{error}</p>
          <button type="button" className="secondary-btn" onClick={() => void load()}>
            다시 시도
          </button>
        </div>
      )}

      {!loading && !error && filtered.length === 0 && (
        <div className="card panel empty">
          <p>조건에 맞는 성경이 없어요. 검색어나 필터를 바꿔 보세요.</p>
        </div>
      )}

      {!loading && !error && filtered.length > 0 && (
        <div className={`checklist testament-${testament}`}>
          {filtered.map((book) => {
            const isOpen = !collapsed.has(book.id);
            const allRead = book.completed_count >= book.chapter_count;
            const confirming = bulkConfirm === book.id;
            const bulkLabel = allRead ? bi("전체 해제", "Clear all") : bi("이 권 전체 읽음", "Mark book read");
            const percent = book.chapter_count
              ? Math.round((book.completed_count / book.chapter_count) * 100)
              : 0;
            return (
              <section key={book.id} id={`book-row-${book.id}`} className={`book-row${isOpen ? " open" : ""}`} aria-labelledby={`book-${book.id}`}>
                <div className="book-head">
                  <Link id={`book-${book.id}`} className="book-name" to={chapterHref(book.id, 1)}>
                    {bi(book.name_ko, book.name_en)}
                  </Link>
                  <span className="book-progress">
                    {book.completed_count}/{book.chapter_count} · {formatPercent(percent)}
                  </span>
                  <span className={`testament-dot ${book.testament}`} aria-hidden="true" />
                  {confirming ? (
                    <span className="confirm-inline bulk-confirm">
                      <span className="muted small">
                        {allRead
                          ? tpl`${book.chapter_count}장 표시를 지울까요?`
                          : tpl`${book.chapter_count}장을 한 번에 읽음 처리할까요?`}
                      </span>
                      <button
                        type="button"
                        className={allRead ? "danger-btn small-btn" : "primary-btn small-btn"}
                        onClick={() => void setWholeBook(book, !allRead)}
                        disabled={bulkBusy === book.id}
                        aria-label={tpl`${bi(book.name_ko, book.name_en)} ${bulkLabel} 확인`}
                      >
                        {bulkBusy === book.id ? "처리 중…" : allRead ? "전체 해제" : "읽음 처리"}
                      </button>
                      <button
                        type="button"
                        className="text-btn"
                        onClick={() => setBulkConfirm(null)}
                        disabled={bulkBusy === book.id}
                      >
                        취소
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="text-btn bulk-btn"
                      onClick={() => setBulkConfirm(book.id)}
                      aria-label={`${bi(book.name_ko, book.name_en)} ${bulkLabel}`}
                    >
                      {bulkLabel}
                    </button>
                  )}
                  <button
                    type="button"
                    className="book-toggle"
                    aria-expanded={isOpen}
                    aria-controls={`chapters-${book.id}`}
                    aria-label={tpl`${bi(book.name_ko, book.name_en)} 장 목록 ${isOpen ? bi("접기", "Collapse") : bi("펼치기", "Expand")}`}
                    onClick={() => toggleCollapsed(book.id)}
                  >
                    <span aria-hidden="true">▾</span>
                  </button>
                </div>
                <div className="chapter-grid" id={`chapters-${book.id}`}>
                  {book.visibleChapters.map((number) => {
                    const done = book.completed_chapters.includes(number);
                    const key = `${book.id}:${number}`;
                    const isPending = pending.has(key);
                    return (
                      <button
                        key={number}
                        type="button"
                        className={`ch${done ? " done" : ""}${isPending ? " pending" : ""}`}
                        aria-pressed={done}
                        aria-label={tpl`${bi(book.name_ko, book.name_en)} ${number}장, ${done ? bi("읽음. 누르면 완료를 취소합니다.", "Read. Press to undo.") : bi("읽지 않음. 누르면 완료로 표시합니다.", "Unread. Press to mark as read.")}`}
                        title={tpl`${bi(book.name_ko, book.name_en)} ${number}장`}
                        onClick={() => void setChapter(book, number, !done)}
                        disabled={isPending}
                      >
                        {number}
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

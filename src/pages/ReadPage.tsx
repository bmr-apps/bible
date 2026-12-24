import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type { Book, ChapterContent } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { useToast } from "../components/Toast";
import { chapterHref, formatPercent } from "../lib/format";
import { ROUTES, readPath } from "../lib/routes";
import { READER_SIZES, readerPx } from "../lib/settings";
import { useSettings } from "../settings/SettingsContext";
import { tpl, bi } from "../lib/i18n";
import { BOOKS, bookNameEn, type BibleLang } from "../api/catalog";
import { local } from "../store.js";

function neighbor(
  books: Book[],
  bookId: string,
  chapter: number,
  direction: 1 | -1,
): { bookId: string; chapter: number } | null {
  const index = books.findIndex((book) => book.id === bookId);
  if (index < 0) return null;
  const book = books[index];
  if (direction === 1) {
    if (chapter < book.chapter_count) return { bookId, chapter: chapter + 1 };
    const next = books[index + 1];
    return next ? { bookId: next.id, chapter: 1 } : null;
  }
  if (chapter > 1) return { bookId, chapter: chapter - 1 };
  const previous = books[index - 1];
  return previous ? { bookId: previous.id, chapter: previous.chapter_count } : null;
}

export function ReadPage() {
  const params = useParams();
  const navigate = useNavigate();
  const { me, refreshMe } = useAuth();
  const { showToast } = useToast();
  // 글자 크기·절 번호는 설정 화면의 값을 그대로 쓴다(A-/A+ 는 그 값을 한 단계씩 바꾼다).
  const { settings, setReader } = useSettings();
  const sizeIndex = Math.max(
    0,
    READER_SIZES.findIndex((item) => item.id === settings.reader.size),
  );
  const fontSize = readerPx(settings.reader.size);
  const changeSize = (step: number) => {
    const next = READER_SIZES[Math.min(READER_SIZES.length - 1, Math.max(0, sizeIndex + step))];
    if (next) setReader({ size: next.id });
  };

  const [books, setBooks] = useState<Book[] | null>(null);
  const [booksError, setBooksError] = useState<string | null>(null);
  const [content, setContent] = useState<ChapterContent | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // 본문 역본 — 개역개정 / 새번역 / 영어(World English Bible). 고른 값은 이 브라우저에 기억해 둔다.
  const [bibleLang, setBibleLang] = useState<BibleLang>(() => {
    const saved = local.get("reader.bible");
    return saved === "en" || saved === "saenew" ? saved : "ko";
  });
  const chooseBibleLang = (next: BibleLang) => {
    local.set("reader.bible", next);
    setBibleLang(next);
  };
  /**
   * 지금 역본에 맞는 성경 이름 — 영어 본문이면 영어 이름으로.
   * (상단 [성경] 선택 칸도 이 값을 그대로 쓴다.)
   */
  const nameFor = (book: { id: string; name_ko: string } | null | undefined): string => {
    if (!book) return "";
    if (bibleLang === "en") return BOOKS.find((item) => item.id === book.id)?.name_en ?? book.name_ko;
    return book.name_ko;
  };
  /** 본문이 한국어 역본(개역개정·새번역)이면 상단 선택 칸도 한글 — 영어 화면이어도 마찬가지. */
  const pickerKorean = bibleLang !== "en";

  const fallback = me?.progress.next_chapter;
  const bookId = params.bookId ?? fallback?.book_id ?? "gen";
  const chapterParam = Number(params.chapterNumber ?? fallback?.chapter_number ?? 1);
  const chapterNumber = Number.isFinite(chapterParam) && chapterParam > 0 ? chapterParam : 1;
  const hasRoute = Boolean(params.bookId && params.chapterNumber);

  useEffect(() => {
    let cancelled = false;
    api
      .getBooks()
      .then((data) => {
        if (!cancelled) {
          setBooks(data.items);
          setBooksError(null);
        }
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setBooksError(caught instanceof ApiError ? caught.message : "성경 목록을 불러오지 못했어요.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const loadChapter = useCallback(async () => {
    if (!hasRoute) return;
    setLoading(true);
    setLoadError(null);
    try {
      const data = await api.getChapter(bookId, chapterNumber, bibleLang);
      setContent(data);
    } catch (caught) {
      setContent(null);
      setLoadError(
        caught instanceof ApiError
          ? caught.code === "network_error"
            ? "네트워크에 연결하지 못했어요. 연결을 확인하고 다시 시도해 주세요."
            : caught.message
          : "본문을 불러오지 못했어요.",
      );
    } finally {
      setLoading(false);
    }
  }, [bookId, chapterNumber, hasRoute, bibleLang]);

  useEffect(() => {
    void loadChapter();
  }, [loadChapter]);

  const currentBook = useMemo(
    () => books?.find((book) => book.id === bookId) ?? content?.book ?? null,
    [books, bookId, content],
  );

  if (!hasRoute) {
    return <Navigate to={readPath(bookId, chapterNumber)} replace />;
  }

  const previous = books ? neighbor(books, bookId, chapterNumber, -1) : null;
  const next = books ? neighbor(books, bookId, chapterNumber, 1) : null;
  const isCompleted = content?.book.completed_chapters.includes(chapterNumber) ?? false;
  const isLastChapter = !next;

  const handleCheck = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      if (!isCompleted) {
        await api.complete(bookId, chapterNumber);
        showToast(tpl`${content?.book.name_ko ?? "이 장"} ${chapterNumber}장을 읽음으로 표시했어요.`);
      }
      await refreshMe();
      if (next) {
        navigate(chapterHref(next.bookId, next.chapter), { replace: true });
      } else {
        navigate("/checklist");
      }
    } catch (caught) {
      setSaveError(
        caught instanceof ApiError
          ? caught.message
          : "체크를 저장하지 못했어요. 본문은 그대로 있으니 다시 시도해 주세요.",
      );
      // 낙관적 표시를 하지 않는다: 저장 실패 시 완료로 보이지 않게 한다.
      await refreshMe();
    } finally {
      setSaving(false);
    }
  };

  const handleUncheck = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      await api.uncomplete(bookId, chapterNumber);
      await refreshMe();
      showToast(tpl`${content?.book.name_ko ?? "이 장"} ${chapterNumber}장 완료를 취소했어요.`);
    } catch (caught) {
      setSaveError(caught instanceof ApiError ? caught.message : "완료를 취소하지 못했어요.");
    } finally {
      setSaving(false);
    }
  };

  const selectChapter = (nextBookId: string, nextChapter: number) => {
    navigate(chapterHref(nextBookId, nextChapter));
  };

  return (
    <div className="page">
      <div className="page-head compact">
        <div>
          <p className="eyebrow">말씀 한 장</p>
          <h1>성경 읽기</h1>
          <p className="page-copy">성경 본문을 읽고 기록해요.</p>
        </div>
        <Link className="secondary-btn" to={ROUTES.checklist}>
          읽기표 보기
        </Link>
      </div>

      <section className="card picker" aria-label="성경과 장 선택">
        {/* 이 카드의 [성경]·[장] 글자는 화면 언어가 아니라 본문 역본을 따른다.
            영어 화면이라도 본문이 개역개정이면 한글로 보여 주고(사전 자동 번역을 건너뛴다),
            English (WEB) 본문일 때만 영어로 적는다. */}
        <label className="field" data-no-i18n="">
          <span>{pickerKorean ? "성경" : "Bible"}</span>
          <select
            value={bookId}
            onChange={(event) => selectChapter(event.target.value, 1)}
            aria-label={pickerKorean ? "성경 선택" : "Bible book"}
          >
            {books ? (
              <>
                <optgroup label={pickerKorean ? "구약" : "Old Testament"}>
                  {books
                    .filter((book) => book.testament === "old")
                    .map((book) => (
                      <option key={book.id} value={book.id}>
                        {nameFor(book)}
                      </option>
                    ))}
                </optgroup>
                <optgroup label={pickerKorean ? "신약" : "New Testament"}>
                  {books
                    .filter((book) => book.testament === "new")
                    .map((book) => (
                      <option key={book.id} value={book.id}>
                        {nameFor(book)}
                      </option>
                    ))}
                </optgroup>
              </>
            ) : (
              <option value={bookId}>{nameFor(currentBook) || bi("불러오는 중", "Loading")}</option>
            )}
          </select>
        </label>
        <label className="field" data-no-i18n="">
          <span>{pickerKorean ? "장" : "Chapter"}</span>
          <select
            value={chapterNumber}
            onChange={(event) => selectChapter(bookId, Number(event.target.value))}
            aria-label={pickerKorean ? "장 선택" : "Chapter select"}
          >
            {Array.from({ length: currentBook?.chapter_count ?? 1 }, (_, index) => index + 1).map(
              (number) => (
                <option key={number} value={number}>
                  {pickerKorean ? `${number}장` : `Chapter ${number}`}
                </option>
              ),
            )}
          </select>
        </label>
        {currentBook && (
          <p className="picker-meta">
            {bi(
              `${currentBook.name_ko} · ${currentBook.chapter_count}장 · 완료 ${
                currentBook.completed_chapters.length
              }장 (${formatPercent(
                currentBook.chapter_count
                  ? Math.round((currentBook.completed_chapters.length / currentBook.chapter_count) * 1000) / 10
                  : 0,
              )})`,
              `${bookNameEn(currentBook.id, currentBook.name_ko)} · ${currentBook.chapter_count} chapters · ${
                currentBook.completed_chapters.length
              } read (${formatPercent(
                currentBook.chapter_count
                  ? Math.round((currentBook.completed_chapters.length / currentBook.chapter_count) * 1000) / 10
                  : 0,
              )})`,
            )}
          </p>
        )}
        {booksError && <p className="muted small">{booksError}</p>}
      </section>

      <article className="reader-card card" aria-labelledby="reader-title">
        <div className="reader-top">
          <div>
            <p className="reader-label">
              {content?.translation.name ??
                (bibleLang === "en"
                  ? "World English Bible (WEB)"
                  : bibleLang === "saenew"
                    ? "성경전서 새번역"
                    : bi("성경전서 개역개정", "Korean Revised Version"))} ·{" "}
              {bi(
                currentBook?.testament === "new" ? "신약" : "구약",
                currentBook?.testament === "new" ? "New Testament" : "Old Testament",
              )}
              {isCompleted && <span className="badge-done">{bi("✓ 읽음", "✓ Read")}</span>}
            </p>
            {/* 이 제목도 화면 언어가 아니라 본문 역본을 따른다 — 개역개정이면 영어 화면에서도 '전도서 1장'.
                사전 자동 번역이 책 이름(전도서→Ecclesiastes)과 '장'(→Chapter)을 바꿔 버리지 않게 표시한다. */}
            <h2 id="reader-title" data-no-i18n="">
              {nameFor(content?.book ?? currentBook) || bi("성경", "Bible")}
              {` ${chapterNumber}${bibleLang === "en" ? "" : "장"}`}
            </h2>
          </div>
          <div className="reader-nav">
            {/* 역본 이름은 화면 언어가 아니라 본문 역본을 따른다 — 영어 화면에서도 한국어 역본 이름은 한글로 둔다. */}
            <div
              className="seg version-seg"
              role="group"
              aria-label={bi("본문 역본", "Bible version")}
              data-no-i18n=""
            >
              <button
                type="button"
                className={`seg-btn${bibleLang === "ko" ? " active" : ""}`}
                aria-pressed={bibleLang === "ko"}
                onClick={() => chooseBibleLang("ko")}
              >
                개역개정
              </button>
              <button
                type="button"
                className={`seg-btn${bibleLang === "saenew" ? " active" : ""}`}
                aria-pressed={bibleLang === "saenew"}
                onClick={() => chooseBibleLang("saenew")}
              >
                새번역
              </button>
              <button
                type="button"
                className={`seg-btn${bibleLang === "en" ? " active" : ""}`}
                aria-pressed={bibleLang === "en"}
                onClick={() => chooseBibleLang("en")}
              >
                English
              </button>
            </div>
            <button
              type="button"
              className="icon-btn"
              aria-label="이전 장"
              disabled={!previous}
              onClick={() => previous && selectChapter(previous.bookId, previous.chapter)}
            >
              ←
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label="다음 장"
              disabled={!next}
              onClick={() => next && selectChapter(next.bookId, next.chapter)}
            >
              →
            </button>
            <span className="font-controls" role="group" aria-label="본문 글자 크기">
              <button
                type="button"
                className="icon-btn"
                aria-label="글자 작게"
                onClick={() => changeSize(-1)}
                disabled={sizeIndex <= 0}
              >
                A-
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label="글자 크게"
                onClick={() => changeSize(1)}
                disabled={sizeIndex >= READER_SIZES.length - 1}
              >
                A+
              </button>
            </span>
          </div>
        </div>

        <div className="reader-body">
          {loading && <div className="skeleton lines" aria-live="polite">본문을 불러오는 중…</div>}

          {!loading && loadError && (
            <div className="alert alert-error" role="alert">
              <p>{loadError}</p>
              <button type="button" className="secondary-btn" onClick={() => void loadChapter()}>
                다시 시도
              </button>
            </div>
          )}

          {!loading && !loadError && content && content.status === "unavailable" && (
            <div className="content-missing">
              <div className="content-missing-mark" aria-hidden="true">
                📖
              </div>
              <h3>본문은 아직 준비 중이에요</h3>
              <p>{content.message}</p>
              <p className="muted small">
                화면 구성과 읽기 기록은 그대로 쓸 수 있어요. 본문 공급이 연결되면 이 자리에 본문이
                표시됩니다.
              </p>
            </div>
          )}

          {!loading && !loadError && content && content.status === "available" && content.content && (
            <>
              <div className="verses" style={{ fontSize: `${fontSize}px` }}>
                {content.content.verses.map((verse) => (
                  <p key={verse.verse} className="verse">
                    {/* 절 번호는 언제나 보여 준다(설정에서 끄지 않는다). */}
                    <span className="verse-num" aria-hidden="true">
                      {verse.label ?? verse.verse}
                    </span>
                    <span className="verse-text">{verse.text}</span>
                  </p>
                ))}
              </div>
              <footer className="reader-source">
                {content.translation.copyright ? (
                  <p className="reader-copyright">{content.translation.copyright}</p>
                ) : (
                  <p>
                    본문: <b>{content.translation.name}</b>
                    {content.translation.source ? tpl` · 출처 ${content.translation.source}` : ""}
                    {content.translation.rights_status === "public_domain"
                      ? " · 저작권 만료(퍼블릭 도메인)"
                      : content.translation.rights_status === "approved"
                        ? " · 사용 허가"
                        : ""}
                  </p>
                )}
              </footer>
            </>
          )}
        </div>

        <div className="reader-actions">
          {saveError && (
            <div className="alert alert-error" role="alert">
              <p>{saveError}</p>
              <button type="button" className="secondary-btn" onClick={() => void handleCheck()}>
                다시 시도
              </button>
            </div>
          )}
          <div className="action-row">
            <button
              type="button"
              className="primary-btn wide-btn"
              onClick={() => void handleCheck()}
              disabled={saving || loading || Boolean(loadError)}
            >
              {saving
                ? "저장 중…"
                : isLastChapter
                  ? isCompleted
                    ? "읽기표 보기 →"
                    : "읽기 완료 체크하고 읽기표 보기"
                  : isCompleted
                    ? "다음 장으로 →"
                    : "읽기 완료 체크 후 다음 장"}
            </button>
            {isCompleted && (
              <button
                type="button"
                className="text-btn"
                onClick={() => void handleUncheck()}
                disabled={saving}
              >
                완료 취소
              </button>
            )}
          </div>
          <p className="reader-hint muted small">
            체크는 성경 제목과 장 번호 단위로만 기록돼요. 같은 장을 다시 읽어도 진행률은 늘지 않아요.
          </p>
        </div>
      </article>
    </div>
  );
}

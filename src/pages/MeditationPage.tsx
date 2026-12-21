import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
} from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, ApiError, isAdmin, setPostHidden } from "../api/client";
import { BOOKS } from "../api/catalog";
import type {
  MeditationComment,
  MeditationInput,
  MeditationPost,
  MeditationPostDetail,
  Passage,
} from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { useAdminMode } from "../auth/AdminModeContext";
import { AdminPostMenu } from "../components/AdminPostMenu";
import { useToast } from "../components/Toast";
import { Avatar } from "../components/Avatar";
import { MutedNotice } from "../components/MutedNotice";
import { useBoardSettings } from "../lib/boards";
import {
  chapterHref,
  chapterLabel,
  countText,
  formatKoDateWithDay,
  formatRelativeTime,
} from "../lib/format";
import { ROUTES, meditationPath, personPath } from "../lib/routes";
import { tpl, bi } from "../lib/i18n";
import { displayAuthorName, hiddenLabel } from "../lib/moderation";

const MAX_TITLE = 80;
const MAX_BODY = 4000;
const MAX_COMMENT = 1000;

type VerseRef = {
  book_id?: string | null;
  book_name: string | null;
  chapter_number: number | null;
  verse_start?: number | null;
  verse_end?: number | null;
};

/** '창세기 1:1', '시편 23:1-6', '창세기 1장' 처럼 말씀 위치를 짧게 적는다. */
function verseLabel(post: VerseRef): string {
  if (!post.book_name) return "";
  if (!post.chapter_number) return post.book_name;
  const start = post.verse_start ?? null;
  const end = post.verse_end ?? start;
  if (start && end && end > start) {
    return `${post.book_name} ${post.chapter_number}:${start}-${end}`;
  }
  if (start) return `${post.book_name} ${post.chapter_number}:${start}`;
  return tpl`${post.book_name} ${post.chapter_number}장`;
}

/** 5절 이하로 고른 말씀은 클릭 없이 본문을 펼쳐 보여 준다. */
const AUTO_PASSAGE_MAX = 5;

/** 작성 시각 — 한국 시간 날짜와 시:분. */
function kstStamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(date);
  const time = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
  return `${formatKoDateWithDay(day)} ${time}`;
}

/** 고른 절 범위의 개역개정 본문 — 5절 이하면 자동으로 펼쳐 보여 준다. */
function MeditationPassage({
  bookId,
  bookName,
  chapterNumber,
  verseStart,
  verseEnd,
  label,
}: {
  bookId: string;
  bookName: string | null;
  chapterNumber: number;
  verseStart: number;
  verseEnd: number;
  /** 장 전체처럼 절 범위로 적기 어려울 때 보여 줄 이름(없으면 절 범위로 만든다). */
  label?: string;
}) {
  const [passage, setPassage] = useState<Passage | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setPassage(null);
    setError(null);
    api
      .getPassage(bookId, chapterNumber, verseStart, verseEnd)
      .then((data) => {
        if (!cancelled) setPassage(data);
      })
      .catch(() => {
        if (!cancelled) setError("본문을 불러오지 못했어요.");
      });
    return () => {
      cancelled = true;
    };
  }, [bookId, chapterNumber, verseStart, verseEnd]);

  const ref =
    label ??
    verseLabel({
      book_name: bookName,
      chapter_number: chapterNumber,
      verse_start: verseStart,
      verse_end: verseEnd,
    });

  return (
    <section className="meditation-passage" aria-label={tpl`읽은 말씀 본문 ${ref}`}>
      <div className="meditation-passage-head">
        <span className="meditation-passage-ref">{ref}</span>
        <Link className="text-btn" to={chapterHref(bookId, chapterNumber)}>
          이 장 전체 읽기 →
        </Link>
      </div>

      {error && <p className="muted small">{error}</p>}
      {!error && !passage && <p className="muted small">본문을 불러오는 중…</p>}

      {passage && (
        <>
          <ol className="meditation-passage-list">
            {passage.verses.map((verse) => (
              <li key={verse.verse} className="meditation-passage-verse">
                <span className="meditation-passage-num" aria-hidden="true">
                  {verse.label ?? verse.verse}
                </span>
                <span>{verse.text}</span>
              </li>
            ))}
          </ol>
          <p className="meditation-passage-copy">
            {passage.copyright ?? "성경전서 개역개정 · 저작권 (재)대한성서공회"}
          </p>
        </>
      )}
    </section>
  );
}

/**
 * 목록에 함께 보여 주는 읽은 말씀 본문.
 * 5절 이하는 그대로 펼쳐 두고, 6절 이상이거나 장 전체를 고른 글은
 * [말씀 펼치기] 버튼으로 접었다 펼 수 있게 해 목록이 지나치게 길어지지 않게 한다.
 */
function MeditationVerseSection({ post }: { post: VerseRef }) {
  const [open, setOpen] = useState(false);
  const bookId = post.book_id ?? "";
  const chapter = post.chapter_number ?? 0;
  const start = post.verse_start ?? null;
  const end = post.verse_end ?? start;
  if (!bookId || !chapter) return null;

  const chapterOnly = !start || !end;
  const span = chapterOnly ? 0 : end! - start! + 1;
  const label = chapterOnly ? verseLabel(post) : undefined;

  if (!chapterOnly && span <= AUTO_PASSAGE_MAX) {
    return (
      <MeditationPassage
        bookId={bookId}
        bookName={post.book_name}
        chapterNumber={chapter}
        verseStart={start!}
        verseEnd={end!}
      />
    );
  }

  return (
    <div className="meditation-verse-toggle">
      <button
        type="button"
        className="secondary-btn small-btn"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        {open ? "말씀 접기" : chapterOnly ? "말씀 펼치기 (이 장 전체)" : tpl`말씀 펼치기 (${span}절)`}
      </button>
      {open && (
        <MeditationPassage
          bookId={bookId}
          bookName={post.book_name}
          chapterNumber={chapter}
          verseStart={start ?? 1}
          verseEnd={end ?? 999}
          label={label}
        />
      )}
    </div>
  );
}

/**
 * 글쓴이 줄 — 익명 글은 이름을 눌러 그 사람의 읽기표로 갈 수 없다(작성자가 드러나지 않게).
 * 관리자에게는 '익명 (실명)'으로 오므로 이름은 그대로 보여 주되 링크는 걸지 않는다.
 */
function MeditationAuthor({
  post,
  detail = false,
  adminMode,
}: {
  post: MeditationPost;
  detail?: boolean;
  adminMode: boolean;
}) {
  const name = displayAuthorName(post.author.display_name, post.is_anonymous, adminMode);
  const inner = (
    <>
      <Avatar name={name} url={post.author.avatar_url} />
      <span className="meditation-author-text">
        <strong>{name}</strong>
        <small className="muted">
          {detail
            ? `${kstStamp(post.created_at)} · ${formatRelativeTime(post.created_at)}`
            : formatRelativeTime(post.created_at)}
        </small>
      </span>
    </>
  );
  if (post.is_anonymous || !post.author.id) {
    return <div className="meditation-author">{inner}</div>;
  }
  return (
    <Link className="meditation-author" to={personPath(post.author.id)}>
      {inner}
    </Link>
  );
}

export function MeditationPage() {
  const { showToast } = useToast();
  const navigate = useNavigate();
  const boards = useBoardSettings();
  const { adminMode } = useAdminMode();

  const [posts, setPosts] = useState<MeditationPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [composerOpen, setComposerOpen] = useState(false);
  const [busyLike, setBusyLike] = useState<string | null>(null);
  const [scope, setScope] = useState<"all" | "following">("all");
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.listMeditations();
      setPosts(data.items);
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "묵상 나눔을 불러오지 못했어요.", {
        tone: "error",
      });
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void load();
  }, [load]);

  // 팔로잉 필터용 — 내가 팔로우한 사람 목록.
  useEffect(() => {
    let cancelled = false;
    api
      .getFollows()
      .then((data) => {
        if (!cancelled) setFollowingIds(new Set(data.following.map((row) => row.id)));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const toggleLike = async (post: MeditationPost) => {
    if (busyLike) return;
    setBusyLike(post.id);
    // 먼저 화면을 바꾸고, 서버 응답으로 바로잡는다.
    setPosts((current) =>
      current.map((row) =>
        row.id === post.id
          ? {
              ...row,
              liked: !row.liked,
              like_count: row.like_count + (row.liked ? -1 : 1),
            }
          : row,
      ),
    );
    try {
      const result = await api.toggleMeditationLike(post.id);
      setPosts((current) =>
        current.map((row) =>
          row.id === post.id ? { ...row, liked: result.liked, like_count: result.like_count } : row,
        ),
      );
    } catch (caught) {
      setPosts((current) =>
        current.map((row) =>
          row.id === post.id
            ? { ...row, liked: post.liked, like_count: post.like_count }
            : row,
        ),
      );
      showToast(caught instanceof ApiError ? caught.message : "공감을 남기지 못했어요.", {
        tone: "error",
      });
    } finally {
      setBusyLike(null);
    }
  };

  /** 관리자 모드 — 글 숨기기/숨김 해제. */
  const toggleHidden = async (post: MeditationPost) => {
    try {
      const next = await setPostHidden("meditation", post.id, !post.is_hidden);
      setPosts((current) => current.map((row) => (row.id === post.id ? { ...row, is_hidden: next } : row)));
      showToast(
        next
          ? bi("이 묵상을 숨겼어요. 관리자 모드에서만 보여요.", "Devotion hidden. Only admin mode shows it now.")
          : bi("이 묵상을 다시 보이게 했어요.", "Devotion is visible again."),
      );
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : bi("글을 숨기지 못했어요.", "Couldn't hide the post."), {
        tone: "error",
      });
    }
  };

  /** 관리자 모드 — 남의 글도 지운다. */
  const removePost = async (post: MeditationPost) => {
    try {
      await api.deleteMeditation(post.id);
      setPosts((current) => current.filter((row) => row.id !== post.id));
      showToast(bi("묵상을 지웠어요.", "Devotion deleted."));
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : bi("묵상을 지우지 못했어요.", "Couldn't delete the devotion."), {
        tone: "error",
      });
    }
  };

  const visiblePosts =
    scope === "following"
      ? posts.filter((post) => (adminMode || !post.is_hidden) && (post.mine || followingIds.has(post.author.id)))
      : posts.filter((post) => adminMode || !post.is_hidden);

  return (
    <div className="page">
      <div className="page-head compact">
        <div>
          <p className="eyebrow">말씀 나눔</p>
          <h1>묵상 나눔</h1>
          <p className="page-copy">읽은 말씀에서 받은 은혜를 나눠 보세요.</p>
        </div>
        <button
          type="button"
          className={composerOpen ? "secondary-btn" : "primary-btn"}
          onClick={() => setComposerOpen((open) => !open)}
        >
          {composerOpen ? "닫기" : "✎ 글쓰기"}
        </button>
      </div>

      {(composerOpen || (!loading && posts.length === 0)) && (
        <MeditationComposer
          allowAnonymous={boards.allow_anonymous_meditation}
          onDone={(created) => {
            setComposerOpen(false);
            navigate(meditationPath(created.id));
          }}
          onCancel={posts.length === 0 ? undefined : () => setComposerOpen(false)}
        />
      )}

      <section className="card panel" aria-label="묵상 나눔 글 목록">
        <div className="panel-head">
          <h2>나눔 목록</h2>
          <div className="panel-head-actions">
            <div className="seg" role="tablist" aria-label="묵상 나눔 보기 범위">
              <button
                type="button"
                role="tab"
                aria-selected={scope === "all"}
                className={`seg-btn${scope === "all" ? " active" : ""}`}
                onClick={() => setScope("all")}
              >
                전체
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={scope === "following"}
                className={`seg-btn${scope === "following" ? " active" : ""}`}
                onClick={() => setScope("following")}
              >
                팔로잉
              </button>
            </div>
            <span className="chip">{bi(`${visiblePosts.length}편`, `${visiblePosts.length} posts`)}</span>
          </div>
        </div>

        {loading && <p className="muted">불러오는 중…</p>}

        {!loading && posts.length === 0 && (
          <div className="empty">
            <div className="coming-mark" aria-hidden="true">
              ❞
            </div>
            <h3>아직 나눈 묵상이 없어요</h3>
            <p className="muted">첫 번째 묵상을 남겨 보세요.</p>
          </div>
        )}

        {!loading && posts.length > 0 && scope === "following" && visiblePosts.length === 0 && (
          <div className="empty">
            <div className="coming-mark" aria-hidden="true">
              ♧
            </div>
            <h3>팔로우한 친구의 묵상이 아직 없어요</h3>
            <p className="muted">멤버 화면에서 팔로우하면 그 사람의 묵상을 여기 모아 볼 수 있어요.</p>
          </div>
        )}

        <ul className="meditation-list">
          {visiblePosts.map((post) => (
            <li key={post.id}>
              <article className="meditation-card">
                <header className="meditation-head">
                  <MeditationAuthor post={post} adminMode={adminMode} />
                  <div className="meditation-badges">
                    {post.is_private && <span className="chip meditation-private">🔒 나만 보기</span>}
                    {post.is_hidden && (
                      <span className="chip admin-hidden-chip">{hiddenLabel()}</span>
                    )}
                    {post.book_name && (
                      <span className="chip meditation-verse">{verseLabel(post)}</span>
                    )}
                    {adminMode && (
                      <AdminPostMenu
                        hidden={post.is_hidden}
                        label={post.title}
                        onToggleHidden={() => void toggleHidden(post)}
                        onDelete={() => void removePost(post)}
                      />
                    )}
                  </div>
                </header>

                {/* 성경 본문은 작성자 바로 아래, 글 제목보다 위에 둔다. */}
                <MeditationVerseSection post={post} />
                <Link className="meditation-title" to={meditationPath(post.id)}>
                  {post.title}
                </Link>
                {/* 목록에서도 본문을 자르지 않고 그대로 다 보여 준다(줄바꿈 유지). */}
                <p className="meditation-body-full">{post.body}</p>

                <footer className="meditation-foot">
                  <button
                    type="button"
                    className={`meditation-like${post.liked ? " on" : ""}`}
                    aria-pressed={post.liked}
                    aria-label={tpl`공감 ${post.like_count}개`}
                    disabled={busyLike === post.id}
                    onClick={() => void toggleLike(post)}
                  >
                    <span aria-hidden="true">{post.liked ? "♥" : "♡"}</span>
                    {post.like_count}
                  </button>
                  <Link className="meditation-comment-link" to={meditationPath(post.id)}>
                    <span aria-hidden="true">💬</span> {bi(`댓글 ${post.comment_count}`, `${post.comment_count} comments`)}
                  </Link>
                  {post.mine && <span className="meditation-mine">내 글</span>}
                </footer>
              </article>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

type ComposerProps = {
  initial?: MeditationPostDetail | null;
  onDone: (post: MeditationPost) => void;
  onCancel?: () => void;
  submitLabel?: string;
  /** 관리자가 묵상 나눔의 익명 작성을 꺼 두었는지 — 끄면 익명 고르는 칸을 숨긴다. */
  allowAnonymous: boolean;
};

function MeditationComposer({ initial, onDone, onCancel, submitLabel, allowAnonymous }: ComposerProps) {
  const { showToast } = useToast();
  const { me } = useAuth();
  const muted = Boolean(me?.user.is_muted);
  const [bookId, setBookId] = useState(initial?.book_id ?? "");
  const [chapter, setChapter] = useState<string>(
    initial?.chapter_number ? String(initial.chapter_number) : "",
  );
  const [verseStart, setVerseStart] = useState<string>(
    initial?.verse_start ? String(initial.verse_start) : "",
  );
  const [verseEnd, setVerseEnd] = useState<string>(
    initial?.verse_end ? String(initial.verse_end) : "",
  );
  const [verseCount, setVerseCount] = useState<number | null>(null);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [body, setBody] = useState(initial?.body ?? "");
  // 공개 범위(나만 보기)와 익명 — 새 글·고치기 모두에서 고를 수 있다.
  const [isPrivate, setIsPrivate] = useState(initial?.is_private ?? false);
  const [isAnonymous, setIsAnonymous] = useState(initial?.is_anonymous ?? false);
  const [saving, setSaving] = useState(false);

  const book = BOOKS.find((item) => item.id === bookId) ?? null;
  const chapters = book ? Array.from({ length: book.chapter_count }, (_, i) => i + 1) : [];

  // 익명 작성을 꺼 두었을 때 — 새 글은 실명으로만 올라간다(이미 쓴 익명 글을 고칠 때는 그대로 둔다).
  useEffect(() => {
    if (!allowAnonymous && !initial) setIsAnonymous(false);
  }, [allowAnonymous, initial]);

  // 고른 장의 절 개수를 알려면 본문을 한 번 읽어야 한다(정적 JSON 이라 빠르다).
  useEffect(() => {
    if (!book || !chapter) {
      setVerseCount(null);
      return;
    }
    let cancelled = false;
    api
      .getChapter(book.id, Number(chapter))
      .then((data) => {
        if (cancelled) return;
        setVerseCount(data.content?.verses.length ?? null);
      })
      .catch(() => {
        if (!cancelled) setVerseCount(null);
      });
    return () => {
      cancelled = true;
    };
  }, [book, chapter]);

  const verseNumbers = Array.from({ length: verseCount ?? 0 }, (_, i) => i + 1);
  const startNumber = verseStart ? Number(verseStart) : null;
  const endNumber = verseEnd ? Number(verseEnd) : startNumber;
  const previewRange =
    book && chapter && startNumber && endNumber && endNumber >= startNumber
      ? endNumber - startNumber + 1 <= AUTO_PASSAGE_MAX
        ? { start: startNumber, end: endNumber }
        : null
      : null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const input: MeditationInput = {
      title,
      body,
      book_id: bookId || null,
      chapter_number: chapter ? Number(chapter) : null,
      verse_start: bookId && chapter && verseStart ? Number(verseStart) : null,
      verse_end: bookId && chapter && verseStart ? Number(verseEnd || verseStart) : null,
      is_private: isPrivate,
      is_anonymous: isPrivate ? false : allowAnonymous ? isAnonymous : Boolean(initial?.is_anonymous),
    };
    setSaving(true);
    try {
      const saved = initial
        ? await api.updateMeditation(initial.id, input)
        : await api.writeMeditation(input);
      showToast(initial ? "묵상을 고쳤어요." : "묵상을 올렸어요.");
      onDone(saved);
      if (!initial) {
        setBookId("");
        setChapter("");
        setVerseStart("");
        setVerseEnd("");
        setTitle("");
        setBody("");
        setIsPrivate(false);
        setIsAnonymous(false);
      }
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "묵상을 저장하지 못했어요.", {
        tone: "error",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="card meditation-composer" onSubmit={(event) => void submit(event)}>
      <div className="meditation-composer-head">
        <strong>{initial ? "묵상 고치기" : "새 묵상"}</strong>
        <span className="muted small">
          {isPrivate ? "나만 볼 수 있는 글이에요" : "별무리 학교 로그인한 모두에게 공개돼요"}
        </span>
      </div>

      {muted && <MutedNotice />}

      <div className="meditation-visibility">
        <div className="seg" role="group" aria-label="공개 범위">
          <button
            type="button"
            className={`seg-btn${isPrivate ? "" : " active"}`}
            aria-pressed={!isPrivate}
            onClick={() => {
              setIsPrivate(false);
            }}
          >
            전체 공개
          </button>
          <button
            type="button"
            className={`seg-btn${isPrivate ? " active" : ""}`}
            aria-pressed={isPrivate}
            onClick={() => {
              setIsPrivate(true);
              setIsAnonymous(false);
            }}
          >
            🔒 나만 보기
          </button>
        </div>
        {allowAnonymous && (
          <label className="checkline">
            <input
              type="checkbox"
              checked={isPrivate ? false : isAnonymous}
              disabled={isPrivate}
              onChange={(event) => setIsAnonymous(event.target.checked)}
            />
            <span>익명으로 올리기</span>
          </label>
        )}
      </div>
      <p className="muted small">
        {isPrivate
          ? "나만 보기 글은 내 화면에만 보이고, 관리자를 포함한 다른 사람에게는 보이지 않아요."
          : isAnonymous
            ? "익명 글은 작성자 이름 대신 '익명'으로 보여요. 실제 이름은 시스템 관리자에게만 보여요."
            : allowAnonymous
              ? "전체 공개 글은 별무리 학교 식구 모두가 읽을 수 있어요."
              : bi(
                  "지금은 익명으로 올릴 수 없어 실명으로 올라가요.",
                  "Anonymous posts are off right now, so this goes up under your name.",
                )}
      </p>

      <div className="meditation-verse-row">
        <label className="meditation-field">
          <span>읽은 말씀 (선택)</span>
          <select
            value={bookId}
            onChange={(event) => {
              setBookId(event.target.value);
              setChapter("");
              setVerseStart("");
              setVerseEnd("");
            }}
          >
            <option value="">말씀 고르지 않음</option>
            <option value="" disabled>
              ─ 구약 ─
            </option>
            {BOOKS.filter((item) => item.testament === "old").map((item) => (
              <option key={item.id} value={item.id}>
                {item.name_ko}
              </option>
            ))}
            <option value="" disabled>
              ─ 신약 ─
            </option>
            {BOOKS.filter((item) => item.testament === "new").map((item) => (
              <option key={item.id} value={item.id}>
                {item.name_ko}
              </option>
            ))}
          </select>
        </label>

        <label className="meditation-field chapter">
          <span>장</span>
          <select
            value={chapter}
            onChange={(event) => {
              setChapter(event.target.value);
              setVerseStart("");
              setVerseEnd("");
            }}
            disabled={!book}
          >
            <option value="">{book ? "장 선택" : "권 먼저"}</option>
            {chapters.map((number) => (
              <option key={number} value={number}>
                {chapterLabel(number)}
              </option>
            ))}
          </select>
        </label>

        <label className="meditation-field verse">
          <span>시작 절</span>
          <select
            value={verseStart}
            onChange={(event) => {
              const next = event.target.value;
              setVerseStart(next);
              // 시작 절만 고르면 한 절로 본다.
              if (!next) setVerseEnd("");
              else if (!verseEnd || Number(verseEnd) < Number(next)) setVerseEnd(next);
            }}
            disabled={!chapter || verseNumbers.length === 0}
          >
            <option value="">{chapter ? "장 전체" : "장 먼저"}</option>
            {verseNumbers.map((number) => (
              <option key={number} value={number}>
                {number}절
              </option>
            ))}
          </select>
        </label>

        <label className="meditation-field verse">
          <span>끝 절</span>
          <select
            value={verseEnd}
            onChange={(event) => setVerseEnd(event.target.value)}
            disabled={!startNumber}
          >
            <option value="">{startNumber ? "한 절" : "시작 절 먼저"}</option>
            {verseNumbers
              .filter((number) => !startNumber || number >= startNumber)
              .map((number) => (
                <option key={number} value={number}>
                  {number}절
                </option>
              ))}
          </select>
        </label>
      </div>

      {startNumber && endNumber && endNumber >= startNumber && endNumber - startNumber + 1 > AUTO_PASSAGE_MAX && (
        <p className="muted small">
          {endNumber - startNumber + 1}절은 분량이 많아 목록에서는 [말씀 펼치기]를 눌러야 본문이 보여요.
        </p>
      )}

      {previewRange && book && chapter && (
        <MeditationPassage
          bookId={book.id}
          bookName={book.name_ko}
          chapterNumber={Number(chapter)}
          verseStart={previewRange.start}
          verseEnd={previewRange.end}
        />
      )}

      <label className="meditation-field">
        <span>제목</span>
        <input
          value={title}
          maxLength={MAX_TITLE}
          placeholder="예) 광야에서도 함께하시는 하나님"
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>

      <label className="meditation-field">
        <span>묵상</span>
        <textarea
          value={body}
          maxLength={MAX_BODY}
          rows={6}
          placeholder="말씀을 읽고 느낀 것, 기도 제목, 오늘의 결단을 적어 보세요."
          onChange={(event) => setBody(event.target.value)}
        />
      </label>

      <div className="meditation-compose-foot">
        <span className="gratitude-counter">
          {bi(
            `${title.length} / ${MAX_TITLE}자 · ${body.length} / ${MAX_BODY}자`,
            `${title.length}/${MAX_TITLE} title · ${body.length}/${MAX_BODY} body`,
          )}
        </span>
        <div className="gratitude-compose-actions">
          {onCancel && (
            <button type="button" className="text-btn" onClick={onCancel} disabled={saving}>
              취소
            </button>
          )}
          <button
            type="submit"
            className="primary-btn"
            disabled={saving || muted || !title.trim() || !body.trim()}
          >
            {saving ? "저장 중…" : (submitLabel ?? (initial ? "고치기" : "올리기"))}
          </button>
        </div>
      </div>
    </form>
  );
}

export function MeditationDetailPage() {
  const { postId = "" } = useParams();
  const { me } = useAuth();
  const { showToast } = useToast();
  const boards = useBoardSettings();
  const muted = Boolean(me?.user.is_muted);
  // 관리자는 남의 묵상도 지울 수 있다.
  const [staff, setStaff] = useState(false);
  const navigate = useNavigate();

  const [post, setPost] = useState<MeditationPostDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [commentDraft, setCommentDraft] = useState("");
  const [anonymousComment, setAnonymousComment] = useState(false);
  const [savingComment, setSavingComment] = useState(false);
  const [busyLike, setBusyLike] = useState(false);
  const [deletingComment, setDeletingComment] = useState<string | null>(null);
  const { adminMode } = useAdminMode();

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setPost(await api.getMeditation(postId));
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "묵상 글을 불러오지 못했어요.");
    } finally {
      setLoading(false);
    }
  }, [postId]);

  useEffect(() => {
    void load();
  }, [load]);

  // 내 역할만으로 알 수 없는 관리자(이메일 해시로 정한 계정)를 DB 에 한 번 물어본다.
  useEffect(() => {
    let cancelled = false;
    isAdmin()
      .then((value) => {
        if (!cancelled) setStaff(value);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const toggleLike = async () => {
    if (!post || busyLike) return;
    const before = post;
    setBusyLike(true);
    setPost({
      ...post,
      liked: !post.liked,
      like_count: post.like_count + (post.liked ? -1 : 1),
    });
    try {
      const result = await api.toggleMeditationLike(post.id);
      setPost((current) =>
        current ? { ...current, liked: result.liked, like_count: result.like_count } : current,
      );
    } catch (caught) {
      setPost(before);
      showToast(caught instanceof ApiError ? caught.message : "공감을 남기지 못했어요.", {
        tone: "error",
      });
    } finally {
      setBusyLike(false);
    }
  };

  /** 관리자 모드 — 이 글 숨기기/숨김 해제. */
  const togglePostHidden = async () => {
    if (!post) return;
    try {
      const next = await setPostHidden("meditation", post.id, !post.is_hidden);
      setPost({ ...post, is_hidden: next });
      showToast(
        next
          ? bi("이 묵상을 숨겼어요. 관리자 모드에서만 보여요.", "Devotion hidden. Only admin mode shows it now.")
          : bi("이 묵상을 다시 보이게 했어요.", "Devotion is visible again."),
      );
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : bi("글을 숨기지 못했어요.", "Couldn't hide the post."), {
        tone: "error",
      });
    }
  };

  /** 관리자 모드 — 댓글 숨기기/숨김 해제. */
  const toggleCommentHidden = async (comment: MeditationComment) => {
    if (!post) return;
    try {
      const next = await setPostHidden("meditation_comment", comment.id, !comment.is_hidden);
      setPost({
        ...post,
        comments: post.comments.map((row) => (row.id === comment.id ? { ...row, is_hidden: next } : row)),
      });
      showToast(
        next
          ? bi("댓글을 숨겼어요.", "Comment hidden.")
          : bi("댓글을 다시 보이게 했어요.", "Comment is visible again."),
      );
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : bi("댓글을 숨기지 못했어요.", "Couldn't hide the comment."), {
        tone: "error",
      });
    }
  };

  const remove = async () => {
    if (!post || deleting) return;
    setDeleting(true);
    try {
      await api.deleteMeditation(post.id);
      showToast("묵상을 지웠어요.");
      navigate(ROUTES.meditation);
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "묵상을 지우지 못했어요.", {
        tone: "error",
      });
    } finally {
      setDeleting(false);
    }
  };

  const addComment = async (event: FormEvent) => {
    event.preventDefault();
    if (!post || savingComment) return;
    const text = commentDraft.trim();
    if (!text) return;
    setSavingComment(true);
    try {
      const comment = await api.addMeditationComment(
        post.id,
        text,
        boards.allow_anonymous_meditation ? anonymousComment : false,
      );
      setPost({
        ...post,
        comments: [...post.comments, comment],
        comment_count: post.comment_count + 1,
      });
      setCommentDraft("");
      setAnonymousComment(false);
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "댓글을 남기지 못했어요.", {
        tone: "error",
      });
    } finally {
      setSavingComment(false);
    }
  };

  const removeComment = async (comment: MeditationComment) => {
    if (!post || deletingComment) return;
    setDeletingComment(comment.id);
    try {
      await api.deleteMeditationComment(comment.id);
      setPost({
        ...post,
        comments: post.comments.filter((row) => row.id !== comment.id),
        comment_count: Math.max(0, post.comment_count - 1),
      });
      showToast("댓글을 지웠어요.");
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "댓글을 지우지 못했어요.", {
        tone: "error",
      });
    } finally {
      setDeletingComment(null);
    }
  };

  return (
    <div className="page">
      <div className="page-head compact">
        <Link className="text-btn meditation-back" to={ROUTES.meditation}>
          ← 묵상 나눔
        </Link>
      </div>

      {loading && (
        <section className="card panel">
          <p className="muted">불러오는 중…</p>
        </section>
      )}

      {!loading && error && (
        <section className="card panel">
          <div className="alert alert-error" role="alert">
            <p>{error}</p>
          </div>
          <Link className="primary-btn" to={ROUTES.meditation}>
            목록으로
          </Link>
        </section>
      )}

      {!loading && post && (
        <>
          {editing ? (
            <MeditationComposer
              initial={post}
              allowAnonymous={boards.allow_anonymous_meditation}
              onCancel={() => setEditing(false)}
              onDone={(saved) => {
                setEditing(false);
                void load();
                showToast(tpl`${saved.title} — 고쳤어요.`);
              }}
            />
          ) : (
            <article className="card panel meditation-post">
              <header className="meditation-head">
                <MeditationAuthor post={post} detail adminMode={adminMode} />
                <div className="meditation-badges">
                  {post.is_private && <span className="chip meditation-private">🔒 나만 보기</span>}
                  {post.is_hidden && <span className="chip admin-hidden-chip">{hiddenLabel()}</span>}
                  {post.book_name && (
                    <span className="chip meditation-verse">{verseLabel(post)}</span>
                  )}
                  {adminMode && (
                    <AdminPostMenu
                      hidden={post.is_hidden}
                      label={post.title}
                      onToggleHidden={() => void togglePostHidden()}
                      onDelete={() => void remove()}
                    />
                  )}
                </div>
              </header>

              {/* 5절 이하는 바로, 6절 이상·장 전체는 [말씀 펼치기]로 — 글 목록과 같은 규칙.
                  성경 본문은 작성자 바로 아래, 글 제목보다 위에 둔다. */}
              <MeditationVerseSection post={post} />

              <h2 className="meditation-detail-title">{post.title}</h2>

              <p className="meditation-detail-body">{post.body}</p>

              <div className="meditation-detail-meta">
                {post.edited && <span className="gratitude-edited">수정함</span>}
                <button
                  type="button"
                  className={`meditation-like${post.liked ? " on" : ""}`}
                  aria-pressed={post.liked}
                  aria-label={tpl`공감 ${post.like_count}개`}
                  disabled={busyLike}
                  onClick={() => void toggleLike()}
                >
                  <span aria-hidden="true">{post.liked ? "♥" : "♡"}</span>{" "}
                  {bi(`공감 ${post.like_count}`, `${post.like_count} likes`)}
                </button>
                <span className="muted small">
                  {bi(`댓글 ${post.comments.length}`, `${post.comments.length} comments`)}
                </span>
                {(post.mine || ((me?.user.role === "admin" || staff) && adminMode)) && (
                  <div className="meditation-owner-actions">
                    {post.mine && (
                      <button type="button" className="text-btn" onClick={() => setEditing(true)}>
                        수정
                      </button>
                    )}
                    <button
                      type="button"
                      className="text-btn danger"
                      onClick={() => setConfirmDelete(true)}
                    >
                      삭제
                    </button>
                  </div>
                )}
              </div>

              {confirmDelete && (
                <div className="gratitude-confirm" role="alertdialog" aria-label="묵상 삭제 확인">
                  <span>이 묵상을 지울까요? 댓글과 공감도 함께 사라져요.</span>
                  <div className="gratitude-compose-actions">
                    <button type="button" className="text-btn" onClick={() => setConfirmDelete(false)}>
                      취소
                    </button>
                    <button
                      type="button"
                      className="danger-btn"
                      disabled={deleting}
                      onClick={() => void remove()}
                    >
                      {deleting ? "지우는 중…" : "지우기"}
                    </button>
                  </div>
                </div>
              )}
            </article>
          )}

          <section className="card panel" aria-label="댓글">
            <div className="panel-head">
              <h2>댓글</h2>
              <span className="chip subtle">{countText(post.comments.length, "comments")}</span>
            </div>

            {post.comments.filter((comment) => adminMode || !comment.is_hidden).length === 0 && (
              <p className="muted small">첫 번째 댓글을 남겨 보세요.</p>
            )}

            <ul className="meditation-comment-list">
              {post.comments
                .filter((comment) => adminMode || !comment.is_hidden)
                .map((comment) => {
                  // 익명 댓글은 이름·아바타를 가리고, 관리자 모드일 때만 실명을 보여 준다.
                  const commentName = displayAuthorName(
                    comment.author.display_name,
                    comment.is_anonymous,
                    adminMode,
                  );
                  return (
                <li key={comment.id} className="meditation-comment">
                  <div className="meditation-comment-head">
                    <Avatar
                      small
                      name={commentName}
                      url={comment.is_anonymous ? null : comment.author.avatar_url}
                    />
                    <strong>{commentName}</strong>
                    <span className="muted small">{formatRelativeTime(comment.created_at)}</span>
                    {comment.is_hidden && <span className="chip admin-hidden-chip">{hiddenLabel()}</span>}
                    {comment.mine && (
                      <button
                        type="button"
                        className="text-btn danger"
                        disabled={deletingComment === comment.id}
                        onClick={() => void removeComment(comment)}
                      >
                        {deletingComment === comment.id ? "지우는 중…" : "삭제"}
                      </button>
                    )}
                    {adminMode && (
                      <AdminPostMenu
                        hidden={comment.is_hidden}
                        label={bi("댓글", "Comment")}
                        disabled={deletingComment === comment.id}
                        onToggleHidden={() => void toggleCommentHidden(comment)}
                        onDelete={() => void removeComment(comment)}
                      />
                    )}
                  </div>
                  <p className="meditation-comment-body">{comment.body}</p>
                </li>
                  );
                })}
            </ul>

            <form className="meditation-comment-form" onSubmit={(event) => void addComment(event)}>
              {muted && <MutedNotice />}
              <label className="sr-only" htmlFor="meditation-comment-input">
                댓글 입력
              </label>
              <textarea
                id="meditation-comment-input"
                value={commentDraft}
                maxLength={MAX_COMMENT}
                rows={2}
                placeholder="은혜 나누기, 격려 한마디를 남겨 보세요."
                onChange={(event) => setCommentDraft(event.target.value)}
              />
              <div className="meditation-compose-foot">
                {boards.allow_anonymous_meditation && (
                  <label className="checkline">
                    <input
                      type="checkbox"
                      checked={anonymousComment}
                      onChange={(event) => setAnonymousComment(event.target.checked)}
                    />
                    <span>익명으로 남기기</span>
                  </label>
                )}
                <div className="gratitude-compose-actions">
                  <span className="gratitude-counter">
                    {commentDraft.length} / {MAX_COMMENT}
                  </span>
                  <button
                    type="submit"
                    className="primary-btn"
                    disabled={savingComment || muted || !commentDraft.trim()}
                  >
                    {savingComment ? "남기는 중…" : "댓글 남기기"}
                  </button>
                </div>
              </div>
            </form>
          </section>
        </>
      )}
    </div>
  );
}

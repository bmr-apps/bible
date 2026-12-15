import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
} from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import { BOOKS } from "../api/catalog";
import type {
  MeditationComment,
  MeditationInput,
  MeditationPost,
  MeditationPostDetail,
} from "../api/types";
import { useToast } from "../components/Toast";
import { chapterHref, formatKoDateWithDay, formatRelativeTime } from "../lib/format";
import { ROUTES, meditationPath } from "../lib/routes";

const MAX_TITLE = 80;
const MAX_BODY = 4000;
const MAX_COMMENT = 1000;

/** '창세기 1장' 처럼 말씀 위치를 짧게 적는다. */
function verseLabel(post: { book_name: string | null; chapter_number: number | null }): string {
  if (!post.book_name) return "";
  return post.chapter_number ? `${post.book_name} ${post.chapter_number}장` : post.book_name;
}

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

/** 목록에 보여 줄 본문 앞부분. */
function excerpt(body: string, limit = 170): string {
  const flat = body.replace(/\s+/g, " ").trim();
  return flat.length > limit ? `${flat.slice(0, limit)}…` : flat;
}

function initial(name: string): string {
  return name.slice(0, 1) || "별";
}

export function MeditationPage() {
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [posts, setPosts] = useState<MeditationPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [composerOpen, setComposerOpen] = useState(false);
  const [busyLike, setBusyLike] = useState<string | null>(null);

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

  return (
    <div className="page">
      <div className="page-head compact">
        <div>
          <p className="eyebrow">말씀 나눔</p>
          <h1>묵상 나눔</h1>
          <p className="page-copy">
            읽은 말씀에서 받은 은혜를 나눠 보세요. 별무리 학교 식구 모두가 함께 읽어요.
          </p>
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
          onDone={(created) => {
            setComposerOpen(false);
            navigate(meditationPath(created.id));
          }}
          onCancel={posts.length === 0 ? undefined : () => setComposerOpen(false)}
        />
      )}

      <section className="card panel" aria-label="묵상 나눔 글 목록">
        <div className="panel-head">
          <div>
            <h2>나눔 목록</h2>
            <p className="muted small">새 글부터 보여요. 이름을 누르면 그 사람의 읽기표로 가요.</p>
          </div>
          <span className="chip">{posts.length}편</span>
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

        <ul className="meditation-list">
          {posts.map((post) => (
            <li key={post.id}>
              <article className="meditation-card">
                <header className="meditation-head">
                  <Link className="meditation-author" to={`${ROUTES.people}/${post.author.id}`}>
                    <span className="avatar" aria-hidden="true">
                      {initial(post.author.display_name)}
                    </span>
                    <span className="meditation-author-text">
                      <strong>{post.author.display_name}</strong>
                      <small className="muted">{formatRelativeTime(post.created_at)}</small>
                    </span>
                  </Link>
                  {post.book_name && (
                    <span className="chip meditation-verse">{verseLabel(post)}</span>
                  )}
                </header>

                <Link className="meditation-title" to={meditationPath(post.id)}>
                  {post.title}
                </Link>
                <p className="meditation-excerpt">{excerpt(post.body)}</p>

                <footer className="meditation-foot">
                  <button
                    type="button"
                    className={`meditation-like${post.liked ? " on" : ""}`}
                    aria-pressed={post.liked}
                    aria-label={`공감 ${post.like_count}개`}
                    disabled={busyLike === post.id}
                    onClick={() => void toggleLike(post)}
                  >
                    <span aria-hidden="true">{post.liked ? "♥" : "♡"}</span>
                    {post.like_count}
                  </button>
                  <Link className="meditation-comment-link" to={meditationPath(post.id)}>
                    <span aria-hidden="true">💬</span> 댓글 {post.comment_count}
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
};

function MeditationComposer({ initial, onDone, onCancel, submitLabel }: ComposerProps) {
  const { showToast } = useToast();
  const [bookId, setBookId] = useState(initial?.book_id ?? "");
  const [chapter, setChapter] = useState<string>(
    initial?.chapter_number ? String(initial.chapter_number) : "",
  );
  const [title, setTitle] = useState(initial?.title ?? "");
  const [body, setBody] = useState(initial?.body ?? "");
  const [saving, setSaving] = useState(false);

  const book = BOOKS.find((item) => item.id === bookId) ?? null;
  const chapters = book ? Array.from({ length: book.chapter_count }, (_, i) => i + 1) : [];

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const input: MeditationInput = {
      title,
      body,
      book_id: bookId || null,
      chapter_number: chapter ? Number(chapter) : null,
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
        setTitle("");
        setBody("");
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
        <span className="muted small">별무리 학교 로그인한 모두에게 공개돼요</span>
      </div>

      <div className="meditation-verse-row">
        <label className="meditation-field">
          <span>읽은 말씀 (선택)</span>
          <select
            value={bookId}
            onChange={(event) => {
              setBookId(event.target.value);
              setChapter("");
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
            onChange={(event) => setChapter(event.target.value)}
            disabled={!book}
          >
            <option value="">{book ? "장 선택" : "권 먼저"}</option>
            {chapters.map((number) => (
              <option key={number} value={number}>
                {number}장
              </option>
            ))}
          </select>
        </label>
      </div>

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
          {title.length} / {MAX_TITLE}자 · {body.length} / {MAX_BODY}자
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
            disabled={saving || !title.trim() || !body.trim()}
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
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [post, setPost] = useState<MeditationPostDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [commentDraft, setCommentDraft] = useState("");
  const [savingComment, setSavingComment] = useState(false);
  const [busyLike, setBusyLike] = useState(false);
  const [deletingComment, setDeletingComment] = useState<string | null>(null);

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
      const comment = await api.addMeditationComment(post.id, text);
      setPost({
        ...post,
        comments: [...post.comments, comment],
        comment_count: post.comment_count + 1,
      });
      setCommentDraft("");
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
              onCancel={() => setEditing(false)}
              onDone={(saved) => {
                setEditing(false);
                void load();
                showToast(`${saved.title} — 고쳤어요.`);
              }}
            />
          ) : (
            <article className="card panel meditation-post">
              <header className="meditation-head">
                <Link className="meditation-author" to={`${ROUTES.people}/${post.author.id}`}>
                  <span className="avatar" aria-hidden="true">
                    {initial(post.author.display_name)}
                  </span>
                  <span className="meditation-author-text">
                    <strong>{post.author.display_name}</strong>
                    <small className="muted">
                      {kstStamp(post.created_at)} · {formatRelativeTime(post.created_at)}
                    </small>
                  </span>
                </Link>
                {post.book_name && (post.chapter_number ? (
                  <Link
                    className="chip meditation-verse"
                    to={chapterHref(post.book_id ?? "", post.chapter_number)}
                  >
                    {verseLabel(post)} 읽기
                  </Link>
                ) : (
                  <span className="chip meditation-verse">{verseLabel(post)}</span>
                ))}
              </header>

              <h2 className="meditation-detail-title">{post.title}</h2>
              <p className="meditation-detail-body">{post.body}</p>

              <div className="meditation-detail-meta">
                {post.edited && <span className="gratitude-edited">수정함</span>}
                <button
                  type="button"
                  className={`meditation-like${post.liked ? " on" : ""}`}
                  aria-pressed={post.liked}
                  aria-label={`공감 ${post.like_count}개`}
                  disabled={busyLike}
                  onClick={() => void toggleLike()}
                >
                  <span aria-hidden="true">{post.liked ? "♥" : "♡"}</span> 공감 {post.like_count}
                </button>
                <span className="muted small">댓글 {post.comments.length}</span>
                {post.mine && (
                  <div className="meditation-owner-actions">
                    <button type="button" className="text-btn" onClick={() => setEditing(true)}>
                      수정
                    </button>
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
              <span className="chip subtle">{post.comments.length}개</span>
            </div>

            {post.comments.length === 0 && (
              <p className="muted small">첫 번째 댓글을 남겨 보세요.</p>
            )}

            <ul className="meditation-comment-list">
              {post.comments.map((comment) => (
                <li key={comment.id} className="meditation-comment">
                  <div className="meditation-comment-head">
                    <span className="avatar small" aria-hidden="true">
                      {initial(comment.author.display_name)}
                    </span>
                    <strong>{comment.author.display_name}</strong>
                    <span className="muted small">{formatRelativeTime(comment.created_at)}</span>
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
                  </div>
                  <p className="meditation-comment-body">{comment.body}</p>
                </li>
              ))}
            </ul>

            <form className="meditation-comment-form" onSubmit={(event) => void addComment(event)}>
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
                <span className="gratitude-counter">
                  {commentDraft.length} / {MAX_COMMENT}
                </span>
                <button
                  type="submit"
                  className="primary-btn"
                  disabled={savingComment || !commentDraft.trim()}
                >
                  {savingComment ? "남기는 중…" : "댓글 남기기"}
                </button>
              </div>
            </form>
          </section>
        </>
      )}
    </div>
  );
}

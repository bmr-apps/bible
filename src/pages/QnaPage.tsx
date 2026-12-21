import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, ApiError, isAdmin, setPostHidden } from "../api/client";
import type { QnaAnswer, QnaQuestion, QnaQuestionInput } from "../api/types";
import { Avatar } from "../components/Avatar";
import { MutedNotice } from "../components/MutedNotice";
import { useToast } from "../components/Toast";
import { useAuth } from "../auth/AuthContext";
import { useAdminMode } from "../auth/AdminModeContext";
import { AdminPostMenu } from "../components/AdminPostMenu";
import { countText, formatKoDateWithDay, formatRelativeTime } from "../lib/format";
import { ROUTES, personPath, qnaPath } from "../lib/routes";
import { bi } from "../lib/i18n";
import { displayAuthorName, hiddenLabel } from "../lib/moderation";
import { useBoardSettings } from "../lib/boards";

const MAX_TITLE = 120;
const MAX_BODY = 3000;

/** ISO 시각을 한국 시간 날짜(YYYY-MM-DD)로 — 화면에 날짜만 보여 줄 때 쓴다. */
function kstDay(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(date);
}

/** 질문·답변의 글쓴이 줄 — 익명 글은 이름을 눌러 그 사람의 읽기표로 갈 수 없다. */
function QnaAuthor({
  author,
  isAnonymous,
  stamp,
  badge,
  adminMode,
}: {
  author: QnaQuestion["author"];
  isAnonymous: boolean;
  stamp: string;
  badge?: string;
  adminMode: boolean;
}) {
  const name = displayAuthorName(author.display_name, isAnonymous, adminMode);
  const inner = (
    <>
      <Avatar name={name} url={author.avatar_url} />
      <span className="meditation-author-text">
        <strong>
          {name}
          {badge && <span className="qna-teacher-badge">{badge}</span>}
        </strong>
        <small className="muted">{formatRelativeTime(stamp)}</small>
      </span>
    </>
  );
  if (isAnonymous || !author.id) {
    return <div className="meditation-author">{inner}</div>;
  }
  return (
    <Link className="meditation-author" to={personPath(author.id)}>
      {inner}
    </Link>
  );
}

export function QnaPage() {
  const { showToast } = useToast();
  const navigate = useNavigate();
  const boards = useBoardSettings();
  const { adminMode } = useAdminMode();
  const [items, setItems] = useState<QnaQuestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [composerOpen, setComposerOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.listQuestions();
      setItems(data.items);
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "성경 Q&A를 불러오지 못했어요.", {
        tone: "error",
      });
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void load();
  }, [load]);

  /** 관리자 모드 — 질문 숨기기/숨김 해제. */
  const toggleHidden = async (question: QnaQuestion) => {
    try {
      const next = await setPostHidden("qna_question", question.id, !question.is_hidden);
      setItems((current) =>
        current.map((row) => (row.id === question.id ? { ...row, is_hidden: next } : row)),
      );
      showToast(
        next
          ? bi("이 질문을 숨겼어요. 관리자 모드에서만 보여요.", "Question hidden. Only admin mode shows it now.")
          : bi("이 질문을 다시 보이게 했어요.", "Question is visible again."),
      );
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : bi("글을 숨기지 못했어요.", "Couldn't hide the post."), {
        tone: "error",
      });
    }
  };

  /** 관리자 모드 — 남의 질문도 지운다. */
  const removeQuestion = async (question: QnaQuestion) => {
    try {
      await api.deleteQuestion(question.id);
      setItems((current) => current.filter((row) => row.id !== question.id));
      showToast(bi("질문을 지웠어요.", "Question deleted."));
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : bi("질문을 지우지 못했어요.", "Couldn't delete the question."), {
        tone: "error",
      });
    }
  };

  const shownItems = items.filter((question) => adminMode || !question.is_hidden);

  return (
    <div className="page">
      <div className="page-head compact">
        <div>
          <p className="eyebrow">궁금한 것을 함께</p>
          <h1>성경 Q&amp;A</h1>
          <p className="page-copy">궁금한 성경·신앙 이야기를 자유롭게 묻고, 정답이 아니더라도 각자의 생각을 편하게 나눠 주세요.</p>
        </div>
        <button
          type="button"
          className={composerOpen ? "secondary-btn" : "primary-btn"}
          onClick={() => setComposerOpen((open) => !open)}
        >
          {composerOpen ? "닫기" : "✎ 질문하기"}
        </button>
      </div>

      {composerOpen && (
        <QuestionComposer
          allowAnonymous={boards.allow_anonymous_qna}
          onCancel={() => setComposerOpen(false)}
          onDone={(created) => {
            setComposerOpen(false);
            navigate(qnaPath(created.id));
          }}
        />
      )}

      <section className="card panel" aria-label="성경 Q&A 질문 목록">
        <div className="panel-head">
          <h2>질문 목록</h2>
          <div className="panel-head-actions">
            <span className="chip">{countText(shownItems.length, "questions")}</span>
          </div>
        </div>

        {loading && <p className="muted">불러오는 중…</p>}

        {!loading && shownItems.length === 0 && (
          <div className="empty">
            <div className="coming-mark" aria-hidden="true">
              ?
            </div>
            <h3>아직 올라온 질문이 없어요</h3>
            <p className="muted">성경을 읽다가 궁금했던 것을 첫 질문으로 남겨 보세요.</p>
          </div>
        )}

        <ul className="qna-list">
          {shownItems.map((question) => (
            <li key={question.id}>
              <article className={`qna-card${question.is_hidden ? " is-hidden-post" : ""}`}>
                <header className="meditation-head">
                  <QnaAuthor
                    author={question.author}
                    isAnonymous={question.is_anonymous}
                    stamp={question.created_at}
                    adminMode={adminMode}
                  />
                  <div className="meditation-badges">
                    {question.verse_ref && (
                      <span className="chip meditation-verse">{question.verse_ref}</span>
                    )}
                    {question.is_hidden && <span className="chip admin-hidden-chip">{hiddenLabel()}</span>}
                    {adminMode && (
                      <AdminPostMenu
                        hidden={question.is_hidden}
                        label={question.title}
                        onToggleHidden={() => void toggleHidden(question)}
                        onDelete={() => void removeQuestion(question)}
                      />
                    )}
                  </div>
                </header>

                <Link className="meditation-title" to={qnaPath(question.id)}>
                  {question.title}
                </Link>
                <p className="qna-body-preview">{question.body}</p>

                <footer className="qna-foot">
                  <Link className="meditation-comment-link" to={qnaPath(question.id)}>
                    <span aria-hidden="true">💬</span> 답변 {question.answer_count}
                  </Link>
                  {question.mine && <span className="meditation-mine">내 질문</span>}
                </footer>
              </article>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function QuestionComposer({
  initial,
  allowAnonymous,
  onDone,
  onCancel,
}: {
  initial?: QnaQuestion | null;
  /** 관리자가 성경 Q&A 의 익명 작성을 꺼 두었는지 — 끄면 익명 고르는 칸을 숨긴다. */
  allowAnonymous: boolean;
  onDone: (question: QnaQuestion) => void;
  onCancel?: () => void;
}) {
  const { showToast } = useToast();
  const { me } = useAuth();
  const muted = Boolean(me?.user.is_muted);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [body, setBody] = useState(initial?.body ?? "");
  const [verseRef, setVerseRef] = useState(initial?.verse_ref ?? "");
  // 질문은 익명이 기본 — 체크를 풀면 실명으로 올라간다(익명을 꺼 두었으면 실명이 기본).
  const [anonymous, setAnonymous] = useState(initial ? initial.is_anonymous : allowAnonymous);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!allowAnonymous && !initial) setAnonymous(false);
  }, [allowAnonymous, initial]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving || muted) return;
    const input: QnaQuestionInput = {
      title,
      body,
      verse_ref: verseRef,
      is_anonymous: allowAnonymous ? anonymous : Boolean(initial?.is_anonymous),
    };
    setSaving(true);
    try {
      const saved = initial
        ? await api.updateQuestion(initial.id, input)
        : await api.writeQuestion(input);
      showToast(initial ? "질문을 고쳤어요." : "질문을 올렸어요.");
      onDone(saved);
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "질문을 저장하지 못했어요.", {
        tone: "error",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="card meditation-composer" onSubmit={(event) => void submit(event)}>
      {muted && <MutedNotice />}

      <div className="meditation-composer-head">
        <strong>{initial ? "질문 고치기" : "새 질문"}</strong>
        <span className="muted small">
          {anonymous ? "익명으로 올라가요" : "내 이름으로 올라가요"} · 누구나 답변할 수 있어요
        </span>
      </div>

      <label className="meditation-field">
        <span>제목</span>
        <input
          value={title}
          maxLength={MAX_TITLE}
          placeholder="예) 예수님이 왜 세례를 받으셨나요?"
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>

      <label className="meditation-field">
        <span>질문 내용</span>
        <textarea
          value={body}
          maxLength={MAX_BODY}
          rows={5}
          placeholder="궁금한 점을 편하게 적어 주세요. 성경을 읽다가 생긴 질문도 좋아요."
          onChange={(event) => setBody(event.target.value)}
        />
      </label>

      <label className="meditation-field qna-verse-field">
        <span>관련 성경 장·절 (선택)</span>
        <input
          value={verseRef}
          maxLength={60}
          placeholder="예) 요한복음 3:16"
          onChange={(event) => setVerseRef(event.target.value)}
        />
      </label>

      {allowAnonymous && (
        <label className="checkline">
          <input
            type="checkbox"
            checked={anonymous}
            onChange={(event) => setAnonymous(event.target.checked)}
          />
          <span>익명으로 묻기</span>
        </label>
      )}

      <div className="gratitude-compose-foot">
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
            {saving ? "저장 중…" : initial ? "고치기" : "질문 올리기"}
          </button>
        </div>
      </div>
    </form>
  );
}

export function QnaDetailPage() {
  const { questionId = "" } = useParams();
  const { showToast } = useToast();
  const { me } = useAuth();
  const boards = useBoardSettings();
  const muted = Boolean(me?.user.is_muted);
  const navigate = useNavigate();
  const [question, setQuestion] = useState<QnaQuestion | null>(null);
  const [answers, setAnswers] = useState<QnaAnswer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [draft, setDraft] = useState("");
  const [anonymousAnswer, setAnonymousAnswer] = useState(false);
  const [savingAnswer, setSavingAnswer] = useState(false);
  const [deletingAnswer, setDeletingAnswer] = useState<string | null>(null);
  const [likingAnswer, setLikingAnswer] = useState<string | null>(null);
  // 관리자는 남의 질문도 지울 수 있다 — 역할과 관리자 여부를 함께 본다.
  const [staff, setStaff] = useState(false);
  const { adminMode } = useAdminMode();

  useEffect(() => {
    let cancelled = false;
    isAdmin()
      .then((value: boolean) => {
        if (!cancelled) setStaff(value);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const canModerate = me?.user.role === "admin" || staff;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getQuestion(questionId);
      setQuestion(data.question);
      setAnswers(data.answers);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "질문을 불러오지 못했어요.");
    } finally {
      setLoading(false);
    }
  }, [questionId]);

  useEffect(() => {
    void load();
  }, [load]);

  /** 관리자 모드 — 질문 숨기기/숨김 해제. */
  const toggleQuestionHidden = async () => {
    if (!question) return;
    try {
      const next = await setPostHidden("qna_question", question.id, !question.is_hidden);
      setQuestion({ ...question, is_hidden: next });
      showToast(
        next
          ? bi("이 질문을 숨겼어요. 관리자 모드에서만 보여요.", "Question hidden. Only admin mode shows it now.")
          : bi("이 질문을 다시 보이게 했어요.", "Question is visible again."),
      );
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : bi("글을 숨기지 못했어요.", "Couldn't hide the post."), {
        tone: "error",
      });
    }
  };

  /** 관리자 모드 — 답변 숨기기/숨김 해제. */
  const toggleAnswerHidden = async (answer: QnaAnswer) => {
    try {
      const next = await setPostHidden("qna_answer", answer.id, !answer.is_hidden);
      setAnswers((current) =>
        current.map((row) => (row.id === answer.id ? { ...row, is_hidden: next } : row)),
      );
      showToast(
        next ? bi("답변을 숨겼어요.", "Answer hidden.") : bi("답변을 다시 보이게 했어요.", "Answer is visible again."),
      );
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : bi("답변을 숨기지 못했어요.", "Couldn't hide the answer."), {
        tone: "error",
      });
    }
  };

  const remove = async () => {
    if (!question || deleting) return;
    setDeleting(true);
    try {
      await api.deleteQuestion(question.id);
      showToast("질문을 지웠어요.");
      navigate(ROUTES.qna);
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "질문을 지우지 못했어요.", {
        tone: "error",
      });
    } finally {
      setDeleting(false);
    }
  };

  const addAnswer = async (event: FormEvent) => {
    event.preventDefault();
    if (!question || savingAnswer || muted) return;
    const text = draft.trim();
    if (!text) return;
    setSavingAnswer(true);
    try {
      const answer = await api.writeAnswer(
        question.id,
        text,
        boards.allow_anonymous_qna ? anonymousAnswer : false,
      );
      setAnswers((current) => [...current, answer]);
      setQuestion({ ...question, answer_count: question.answer_count + 1 });
      setDraft("");
      setAnonymousAnswer(false);
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "답변을 남기지 못했어요.", {
        tone: "error",
      });
    } finally {
      setSavingAnswer(false);
    }
  };

  /** 답변 좋아요 — 누가 눌렀는지는 보여 주지 않고 수만 바뀐다. */
  const toggleAnswerLike = async (answer: QnaAnswer) => {
    if (likingAnswer) return;
    setLikingAnswer(answer.id);
    // 먼저 화면을 바꾸고 서버 응답으로 바로잡는다.
    setAnswers((current) =>
      current.map((row) =>
        row.id === answer.id
          ? {
              ...row,
              liked_by_me: !row.liked_by_me,
              like_count: Math.max(0, row.like_count + (row.liked_by_me ? -1 : 1)),
            }
          : row,
      ),
    );
    try {
      const result = await api.toggleAnswerLike(answer.id);
      setAnswers((current) =>
        current.map((row) =>
          row.id === answer.id
            ? { ...row, liked_by_me: result.liked, like_count: result.like_count }
            : row,
        ),
      );
    } catch (caught) {
      setAnswers((current) =>
        current.map((row) =>
          row.id === answer.id
            ? { ...row, liked_by_me: answer.liked_by_me, like_count: answer.like_count }
            : row,
        ),
      );
      showToast(caught instanceof ApiError ? caught.message : bi("좋아요를 남기지 못했어요.", "Couldn't save your like."), {
        tone: "error",
      });
    } finally {
      setLikingAnswer(null);
    }
  };

  const removeAnswer = async (answer: QnaAnswer) => {
    if (deletingAnswer) return;
    setDeletingAnswer(answer.id);
    try {
      await api.deleteAnswer(answer.id);
      setAnswers((current) => current.filter((row) => row.id !== answer.id));
      setQuestion((current) =>
        current ? { ...current, answer_count: Math.max(0, current.answer_count - 1) } : current,
      );
      showToast("답변을 지웠어요.");
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "답변을 지우지 못했어요.", {
        tone: "error",
      });
    } finally {
      setDeletingAnswer(null);
    }
  };

  return (
    <div className="page">
      <div className="page-head compact">
        <Link className="text-btn meditation-back" to={ROUTES.qna}>
          ← 성경 Q&amp;A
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
          <Link className="primary-btn" to={ROUTES.qna}>
            목록으로
          </Link>
        </section>
      )}

      {!loading && question && (
        <>
          {editing ? (
            <QuestionComposer
              initial={question}
              allowAnonymous={boards.allow_anonymous_qna}
              onCancel={() => setEditing(false)}
              onDone={(saved) => {
                setQuestion(saved);
                setEditing(false);
                showToast("질문을 고쳤어요.");
              }}
            />
          ) : (
            <article className="card panel qna-detail">
              <header className="meditation-head">
                <QnaAuthor
                  author={question.author}
                  isAnonymous={question.is_anonymous}
                  stamp={question.created_at}
                  adminMode={adminMode}
                />
                <div className="meditation-badges">
                  {question.verse_ref && (
                    <span className="chip meditation-verse">{question.verse_ref}</span>
                  )}
                  {question.is_hidden && <span className="chip admin-hidden-chip">{hiddenLabel()}</span>}
                  {adminMode && (
                    <AdminPostMenu
                      hidden={question.is_hidden}
                      label={question.title}
                      disabled={deleting}
                      onToggleHidden={() => void toggleQuestionHidden()}
                      onDelete={() => void remove()}
                    />
                  )}
                </div>
              </header>

              <h2 className="meditation-detail-title">{question.title}</h2>
              <p className="meditation-detail-body">{question.body}</p>

              <div className="meditation-detail-meta">
                {question.edited && <span className="gratitude-edited">수정함</span>}
                <span className="muted small">{formatKoDateWithDay(kstDay(question.created_at))}</span>
                <span className="muted small">답변 {answers.length}</span>
                {(question.mine || (canModerate && adminMode)) && (
                  <div className="meditation-owner-actions">
                    {question.mine && (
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
                <div className="gratitude-confirm" role="alertdialog" aria-label="질문 삭제 확인">
                  <span>이 질문을 지울까요? 달린 답변도 함께 사라져요.</span>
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

          <section className="card panel" aria-label="답변">
            <div className="panel-head">
              <h2>답변</h2>
              <span className="chip subtle">{countText(answers.length, "answers")}</span>
            </div>

            {answers.length === 0 && (
              <p className="muted small">아직 답변이 없어요. 알고 있는 것을 첫 번째로 나눠 주세요.</p>
            )}

            <ul className="qna-answer-list">
              {answers
                .filter((answer) => adminMode || !answer.is_hidden)
                .map((answer) => {
                  const answerName = displayAuthorName(
                    answer.author.display_name,
                    answer.is_anonymous,
                    adminMode,
                  );
                  return (
                <li key={answer.id} className="qna-answer">
                  <div className="meditation-comment-head">
                    <Avatar small name={answerName} url={answer.author.avatar_url} />
                    <strong>{answerName}</strong>
                    {!answer.is_anonymous && answer.is_teacher_answer && (
                      <span className="qna-teacher-badge">교사</span>
                    )}
                    <span className="muted small">{formatRelativeTime(answer.created_at)}</span>
                    {answer.is_hidden && <span className="chip admin-hidden-chip">{hiddenLabel()}</span>}
                    {(answer.mine || (canModerate && adminMode)) && (
                      <button
                        type="button"
                        className="text-btn danger"
                        disabled={deletingAnswer === answer.id}
                        onClick={() => void removeAnswer(answer)}
                      >
                        {deletingAnswer === answer.id ? "지우는 중…" : "삭제"}
                      </button>
                    )}
                    {adminMode && (
                      <AdminPostMenu
                        hidden={answer.is_hidden}
                        label={bi("답변", "Answer")}
                        disabled={deletingAnswer === answer.id}
                        onToggleHidden={() => void toggleAnswerHidden(answer)}
                        onDelete={() => void removeAnswer(answer)}
                      />
                    )}
                  </div>
                  <p className="meditation-comment-body">{answer.body}</p>
                  <div className="qna-answer-foot">
                    <button
                      type="button"
                      className={`meditation-like${answer.liked_by_me ? " on" : ""}`}
                      aria-pressed={answer.liked_by_me}
                      aria-label={bi(`좋아요 ${answer.like_count}개`, `${answer.like_count} likes`)}
                      disabled={likingAnswer === answer.id}
                      onClick={() => void toggleAnswerLike(answer)}
                    >
                      <span aria-hidden="true">{answer.liked_by_me ? "♥" : "♡"}</span>
                      {answer.like_count}
                    </button>
                  </div>
                </li>
                  );
                })}
            </ul>

            <form className="meditation-comment-form" onSubmit={(event) => void addAnswer(event)}>
              {muted && <MutedNotice />}
              <label className="sr-only" htmlFor="qna-answer-input">
                답변 입력
              </label>
              <textarea
                id="qna-answer-input"
                value={draft}
                maxLength={MAX_BODY}
                rows={3}
                placeholder="질문에 대한 답변을 남겨 주세요."
                onChange={(event) => setDraft(event.target.value)}
              />
              <div className="qna-answer-foot">
                {boards.allow_anonymous_qna && (
                  <label className="checkline">
                    <input
                      type="checkbox"
                      checked={anonymousAnswer}
                      onChange={(event) => setAnonymousAnswer(event.target.checked)}
                    />
                    <span>익명으로 남기기</span>
                  </label>
                )}
                <div className="gratitude-compose-actions">
                  <span className="gratitude-counter">
                    {draft.length} / {MAX_BODY}
                  </span>
                  <button
                    type="submit"
                    className="primary-btn"
                    disabled={savingAnswer || muted || !draft.trim()}
                  >
                    {savingAnswer ? "남기는 중…" : "답변 남기기"}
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

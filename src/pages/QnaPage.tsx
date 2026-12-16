import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, ApiError, isStaff } from "../api/client";
import type { QnaAnswer, QnaQuestion, QnaQuestionInput } from "../api/types";
import { Avatar } from "../components/Avatar";
import { useToast } from "../components/Toast";
import { useAuth } from "../auth/AuthContext";
import { countText, formatKoDateWithDay, formatRelativeTime } from "../lib/format";
import { ROUTES, personPath, qnaPath } from "../lib/routes";
import { bi } from "../lib/i18n";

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
}: {
  author: QnaQuestion["author"];
  isAnonymous: boolean;
  stamp: string;
  badge?: string;
}) {
  const inner = (
    <>
      <Avatar name={author.display_name} url={author.avatar_url} />
      <span className="meditation-author-text">
        <strong>
          {author.display_name}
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
  const [items, setItems] = useState<QnaQuestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [composerOpen, setComposerOpen] = useState(false);
  const [filter, setFilter] = useState<"all" | "open" | "resolved">("all");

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

  const visible =
    filter === "open"
      ? items.filter((item) => !item.is_resolved)
      : filter === "resolved"
        ? items.filter((item) => item.is_resolved)
        : items;

  return (
    <div className="page">
      <div className="page-head compact">
        <div>
          <p className="eyebrow">궁금한 것을 함께</p>
          <h1>성경 Q&amp;A</h1>
          <p className="page-copy">성경과 신앙에 대해 궁금한 점을 편하게 물어요.</p>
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
            <div className="seg" role="tablist" aria-label="질문 보기 범위">
              {(
                [
                  ["all", "전체"],
                  ["open", "답변 기다림"],
                  ["resolved", "해결됨"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={filter === value}
                  className={`seg-btn${filter === value ? " active" : ""}`}
                  onClick={() => setFilter(value)}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="chip">{countText(visible.length, "questions")}</span>
          </div>
        </div>

        {loading && <p className="muted">불러오는 중…</p>}

        {!loading && items.length === 0 && (
          <div className="empty">
            <div className="coming-mark" aria-hidden="true">
              ?
            </div>
            <h3>아직 올라온 질문이 없어요</h3>
            <p className="muted">성경을 읽다가 궁금했던 것을 첫 질문으로 남겨 보세요.</p>
          </div>
        )}

        {!loading && items.length > 0 && visible.length === 0 && (
          <div className="empty">
            <h3>이 묶음에는 질문이 없어요</h3>
            <p className="muted">다른 묶음을 눌러 보세요.</p>
          </div>
        )}

        <ul className="qna-list">
          {visible.map((question) => (
            <li key={question.id}>
              <article className={`qna-card${question.is_resolved ? " resolved" : ""}`}>
                <header className="meditation-head">
                  <QnaAuthor
                    author={question.author}
                    isAnonymous={question.is_anonymous}
                    stamp={question.created_at}
                  />
                  <div className="meditation-badges">
                    {question.is_resolved && <span className="chip qna-resolved">✓ 해결됨</span>}
                    {question.verse_ref && (
                      <span className="chip meditation-verse">{question.verse_ref}</span>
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
  onDone,
  onCancel,
}: {
  initial?: QnaQuestion | null;
  onDone: (question: QnaQuestion) => void;
  onCancel?: () => void;
}) {
  const { showToast } = useToast();
  const [title, setTitle] = useState(initial?.title ?? "");
  const [body, setBody] = useState(initial?.body ?? "");
  const [verseRef, setVerseRef] = useState(initial?.verse_ref ?? "");
  // 질문은 익명이 기본 — 체크를 풀면 실명으로 올라간다.
  const [anonymous, setAnonymous] = useState(initial ? initial.is_anonymous : true);
  const [saving, setSaving] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const input: QnaQuestionInput = {
      title,
      body,
      verse_ref: verseRef,
      is_anonymous: anonymous,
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

      <label className="checkline">
        <input
          type="checkbox"
          checked={anonymous}
          onChange={(event) => setAnonymous(event.target.checked)}
        />
        <span>익명으로 묻기</span>
      </label>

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
            disabled={saving || !title.trim() || !body.trim()}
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
  const [resolving, setResolving] = useState(false);
  // 관리자(허브 staff 포함)는 남의 질문도 지우거나 해결 표시할 수 있다 — 역할과 staff 여부를 함께 본다.
  const [staff, setStaff] = useState(false);

  useEffect(() => {
    let cancelled = false;
    isStaff()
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

  const toggleResolved = async () => {
    if (!question || resolving) return;
    setResolving(true);
    try {
      const saved = await api.setQuestionResolved(question.id, !question.is_resolved);
      setQuestion(saved);
      showToast(saved.is_resolved ? "해결된 질문으로 표시했어요." : "표시를 풀었어요.");
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "표시를 바꾸지 못했어요.", {
        tone: "error",
      });
    } finally {
      setResolving(false);
    }
  };

  const addAnswer = async (event: FormEvent) => {
    event.preventDefault();
    if (!question || savingAnswer) return;
    const text = draft.trim();
    if (!text) return;
    setSavingAnswer(true);
    try {
      const answer = await api.writeAnswer(question.id, text, anonymousAnswer);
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
                />
                <div className="meditation-badges">
                  {question.is_resolved && <span className="chip qna-resolved">✓ 해결됨</span>}
                  {question.verse_ref && (
                    <span className="chip meditation-verse">{question.verse_ref}</span>
                  )}
                </div>
              </header>

              <h2 className="meditation-detail-title">{question.title}</h2>
              <p className="meditation-detail-body">{question.body}</p>

              <div className="meditation-detail-meta">
                {question.edited && <span className="gratitude-edited">수정함</span>}
                <span className="muted small">{formatKoDateWithDay(kstDay(question.created_at))}</span>
                <span className="muted small">답변 {answers.length}</span>
                {(question.mine || canModerate) && (
                  <div className="meditation-owner-actions">
                    <button
                      type="button"
                      className="text-btn"
                      disabled={resolving}
                      onClick={() => void toggleResolved()}
                    >
                      {question.is_resolved ? "해결 표시 풀기" : "해결됨 표시"}
                    </button>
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
              {answers.map((answer) => (
                <li key={answer.id} className="qna-answer">
                  <div className="meditation-comment-head">
                    <Avatar small name={answer.author.display_name} url={answer.author.avatar_url} />
                    <strong>{answer.author.display_name}</strong>
                    {answer.is_teacher_answer && <span className="qna-teacher-badge">교사</span>}
                    <span className="muted small">{formatRelativeTime(answer.created_at)}</span>
                    {(answer.mine || canModerate) && (
                      <button
                        type="button"
                        className="text-btn danger"
                        disabled={deletingAnswer === answer.id}
                        onClick={() => void removeAnswer(answer)}
                      >
                        {deletingAnswer === answer.id ? "지우는 중…" : "삭제"}
                      </button>
                    )}
                  </div>
                  <p className="meditation-comment-body">{answer.body}</p>
                </li>
              ))}
            </ul>

            <form className="meditation-comment-form" onSubmit={(event) => void addAnswer(event)}>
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
                <label className="checkline">
                  <input
                    type="checkbox"
                    checked={anonymousAnswer}
                    onChange={(event) => setAnonymousAnswer(event.target.checked)}
                  />
                  <span>익명으로 답하기</span>
                </label>
                <div className="gratitude-compose-actions">
                  <span className="gratitude-counter">
                    {draft.length} / {MAX_BODY}
                  </span>
                  <button
                    type="submit"
                    className="primary-btn"
                    disabled={savingAnswer || !draft.trim()}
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

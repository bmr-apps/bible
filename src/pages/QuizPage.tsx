import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, ApiError, isStaff } from "../api/client";
import type {
  QuizQuestionInput,
  QuizStats,
  QuizSubmitResult,
  QuizTeacherQuestion,
  QuizToday,
} from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { useToast } from "../components/Toast";
import { countText, formatKoDateWithDay } from "../lib/format";
import { tpl, bi } from "../lib/i18n";

const CHOICE_MARKS = ["①", "②", "③", "④"];

export function QuizPage() {
  const { showToast } = useToast();
  const { me } = useAuth();
  // 교사·관리자, 그리고 관리자 권한(staff)이 있는 사람에게 출제 화면을 보여 준다.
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
  const isTeacher = me?.user.role === "teacher" || me?.user.role === "admin" || staff;

  const [today, setToday] = useState<QuizToday | null>(null);
  const [stats, setStats] = useState<QuizStats | null>(null);
  const [results, setResults] = useState<Record<number, QuizSubmitResult>>({});
  // 내가 고른 보기 — 방금 푼 문제도 틀린 보기를 바로 표시하려고 따로 들고 있는다.
  const [picked, setPicked] = useState<Record<number, number>>({});
  const [busy, setBusy] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [manageOpen, setManageOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [quiz, myStats] = await Promise.all([api.getQuizToday(), api.getQuizStats()]);
      setToday(quiz);
      setStats(myStats);
      // 이미 푼 문제는 정답·해설이 함께 오므로 그대로 결과 칸에 채운다.
      const filled: Record<number, QuizSubmitResult> = {};
      for (const item of quiz.items) {
        if (item.answered_index !== null && item.answer_index !== null) {
          filled[item.id] = {
            is_correct: item.answered_index === item.answer_index,
            answer_index: item.answer_index,
            explanation: item.explanation,
            reference: item.reference,
            already: true,
          };
        }
      }
      setResults(filled);
      const chosen: Record<number, number> = {};
      for (const item of quiz.items) {
        if (item.answered_index !== null) chosen[item.id] = item.answered_index;
      }
      setPicked(chosen);
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "오늘의 퀴즈를 불러오지 못했어요.", {
        tone: "error",
      });
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const answer = async (questionId: number, index: number) => {
    if (busy || results[questionId]) return;
    setBusy(questionId);
    try {
      setPicked((current) => ({ ...current, [questionId]: index }));
      const result = await api.submitQuiz(questionId, index);
      setResults((current) => ({ ...current, [questionId]: result }));
      setStats(await api.getQuizStats());
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "답을 보내지 못했어요.", {
        tone: "error",
      });
    } finally {
      setBusy(null);
    }
  };

  const items = today?.items ?? [];
  const answeredCount = items.filter((item) => results[item.id]).length;
  const allAnswered = items.length > 0 && answeredCount === items.length;

  return (
    <div className="page">
      <div className="page-head compact">
        <div>
          <p className="eyebrow">말씀 퀴즈</p>
          <h1>1분 성경 퀴즈</h1>
          <p className="page-copy">하루 2문제, 말씀 퀴즈로 실력을 다져요.</p>
        </div>
        {isTeacher && (
          <button
            type="button"
            className="secondary-btn"
            onClick={() => setManageOpen((open) => !open)}
          >
            {manageOpen ? "관리 닫기" : "🛠 문제 출제 / 관리"}
          </button>
        )}
      </div>

      {stats && (
        <section className="quiz-stats" aria-label="내 퀴즈 기록">
          <div className="quiz-stat">
            <span className="quiz-stat-label">연속 참여</span>
            <strong>
              {stats.streak}
              <small>{bi("일", " days")}</small>
            </strong>
            <span className="quiz-stat-sub">
              {stats.best_streak > 0 ? tpl`최고 ${stats.best_streak}일` : "오늘부터 시작!"}
            </span>
          </div>
          <div className="quiz-stat">
            <span className="quiz-stat-label">누적 정답률</span>
            <strong>
              {stats.accuracy}
              <small>%</small>
            </strong>
            <span className="quiz-stat-sub">
              {stats.total_answered > 0
                ? tpl`${stats.total_answered}문제 중 ${stats.total_correct}문제 정답`
                : "아직 기록이 없어요"}
            </span>
          </div>
          <div className="quiz-stat">
            <span className="quiz-stat-label">오늘 푼 문제</span>
            <strong>
              {stats.today_answered}
              <small>/{items.length || 2}</small>
            </strong>
            <span className="quiz-stat-sub">
              {stats.today_answered > 0 ? tpl`${stats.today_correct}문제 맞혔어요` : "두 문제가 기다려요"}
            </span>
          </div>
        </section>
      )}

      {loading && (
        <section className="card panel">
          <p className="muted">오늘의 퀴즈를 준비하고 있어요…</p>
        </section>
      )}

      {!loading && items.length === 0 && (
        <section className="card panel">
          <div className="empty">
            <h3>오늘은 낼 문제가 없어요</h3>
            <p className="muted">문제 은행이 비어 있어요. 잠시 뒤 다시 열어 주세요.</p>
          </div>
        </section>
      )}

      {!loading && items.length > 0 && (
        <section className="card panel" aria-label="오늘의 퀴즈">
          <div className="panel-head">
            <h2>
              {bi("오늘의 퀴즈 ", "Today's quiz · ")}
              {countText(items.length, "questions")}
            </h2>
            <span className="chip subtle">
              {today ? formatKoDateWithDay(today.date) : ""}
            </span>
          </div>

          <ul className="quiz-list">
            {items.map((item) => {
              const result = results[item.id];
              const selected = picked[item.id] ?? null;
              return (
                <li key={item.id} className="quiz-card">
                  <div className="quiz-question">
                    <span className="quiz-number">Q{item.position}</span>
                    <p>{item.question}</p>
                  </div>
                  <div className="quiz-choices">
                    {item.choices.map((choice, index) => {
                      const isAnswer = result ? result.answer_index === index : false;
                      const isPicked = result ? selected === index : false;
                      const className = [
                        "quiz-choice",
                        result && isAnswer ? "correct" : "",
                        result && !isAnswer && isPicked ? "wrong" : "",
                      ]
                        .filter(Boolean)
                        .join(" ");
                      return (
                        <button
                          key={`${item.id}-${index}`}
                          type="button"
                          className={className}
                          disabled={Boolean(result) || busy === item.id}
                          aria-pressed={selected === index}
                          onClick={() => void answer(item.id, index)}
                        >
                          <span className="quiz-choice-mark" aria-hidden="true">
                            {result && isAnswer ? "✓" : CHOICE_MARKS[index]}
                          </span>
                          <span className="quiz-choice-text">{choice}</span>
                        </button>
                      );
                    })}
                  </div>

                  {result && (
                    <div className={`quiz-explain${result.is_correct ? " good" : ""}`}>
                      <p className="quiz-explain-head">
                        {result.is_correct ? "정답이에요! 🎉" : "아쉬워요, 정답을 확인해요"}
                        <span className="muted small">
                          {bi(
                            `정답 ${result.answer_index + 1}번 · ${item.choices[result.answer_index]}`,
                            `Answer ${result.answer_index + 1} · ${item.choices[result.answer_index]}`,
                          )}
                        </span>
                      </p>
                      {result.explanation && <p className="quiz-explain-body">{result.explanation}</p>}
                      {result.reference && (
                        <p className="quiz-reference">{result.reference}</p>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>

          {allAnswered ? (
            <p className="quiz-done">
              오늘의 퀴즈를 모두 풀었어요. {stats ? tpl`${stats.streak}일 연속 참여 중!` : ""} 내일 또 두 문제가
              기다려요.
            </p>
          ) : (
            <p className="muted small">보기를 누르면 바로 정답과 해설을 볼 수 있어요.</p>
          )}
        </section>
      )}

      {isTeacher && manageOpen && <QuizManager />}
    </div>
  );
}

function QuizManager() {
  const { showToast } = useToast();
  const [rows, setRows] = useState<QuizTeacherQuestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);

  const [question, setQuestion] = useState("");
  const [choices, setChoices] = useState<string[]>(["", "", "", ""]);
  const [answerIndex, setAnswerIndex] = useState<number | null>(null);
  const [explanation, setExplanation] = useState("");
  const [reference, setReference] = useState("");
  const [testament, setTestament] = useState<"" | "old" | "new">("");
  const [scheduledDate, setScheduledDate] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await api.listQuizQuestions());
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "문제 목록을 불러오지 못했어요.", {
        tone: "error",
      });
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    if (answerIndex === null) {
      showToast("정답 보기를 골라 주세요.", { tone: "error" });
      return;
    }
    const input: QuizQuestionInput = {
      question,
      choices,
      answer_index: answerIndex,
      explanation,
      reference,
      testament: testament || null,
      scheduled_date: scheduledDate || null,
    };
    setSaving(true);
    try {
      await api.createQuizQuestion(input);
      showToast("문제를 넣었어요.");
      setQuestion("");
      setChoices(["", "", "", ""]);
      setAnswerIndex(null);
      setExplanation("");
      setReference("");
      setTestament("");
      setScheduledDate("");
      await load();
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "문제를 넣지 못했어요.", {
        tone: "error",
      });
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (row: QuizTeacherQuestion) => {
    try {
      await api.setQuizQuestionActive(row.id, !row.is_active);
      setRows((current) =>
        current.map((item) => (item.id === row.id ? { ...item, is_active: !item.is_active } : item)),
      );
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "문제를 고치지 못했어요.", {
        tone: "error",
      });
    }
  };

  const remove = async (id: number) => {
    if (deleting) return;
    setDeleting(id);
    try {
      await api.deleteQuizQuestion(id);
      setRows((current) => current.filter((item) => item.id !== id));
      showToast("문제를 지웠어요.");
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "문제를 지우지 못했어요.", {
        tone: "error",
      });
    } finally {
      setDeleting(null);
      setConfirmDelete(null);
    }
  };

  return (
    <section className="card panel quiz-manager" aria-label="문제 출제 / 관리">
      <div className="panel-head">
        <h2>문제 출제 / 관리</h2>
        <span className="chip subtle">교사용</span>
      </div>

      <form className="quiz-form" noValidate onSubmit={(event) => void submit(event)}>
        <label className="meditation-field">
          <span>문제</span>
          <input
            value={question}
            maxLength={300}
            placeholder="예) 예수님이 태어나신 곳은 어디인가요?"
            onChange={(event) => setQuestion(event.target.value)}
          />
        </label>

        <div className="quiz-form-choices">
          {choices.map((choice, index) => (
            <div className="quiz-form-choice" key={index}>
              <label className="checkline">
                <input
                  type="radio"
                  name="quiz-answer"
                  checked={answerIndex === index}
                  onChange={() => setAnswerIndex(index)}
                />
                <span>정답</span>
              </label>
              <label className="meditation-field quiz-choice-field">
                <span>보기 {index + 1}</span>
                <input
                  value={choice}
                  maxLength={120}
                  onChange={(event) =>
                    setChoices((current) =>
                      current.map((item, i) => (i === index ? event.target.value : item)),
                    )
                  }
                />
              </label>
            </div>
          ))}
        </div>

        <div className="meditation-verse-row">
          <label className="meditation-field quiz-wide-field">
            <span>해설 (선택)</span>
            <input
              value={explanation}
              maxLength={300}
              placeholder="정답인 이유를 짧게 적어 주세요."
              onChange={(event) => setExplanation(event.target.value)}
            />
          </label>
          <label className="meditation-field quiz-wide-field">
            <span>근거 성경 (선택)</span>
            <input
              value={reference}
              maxLength={60}
              placeholder="예) 마태복음 2:1"
              onChange={(event) => setReference(event.target.value)}
            />
          </label>
        </div>

        <div className="meditation-verse-row">
          <label className="meditation-field">
            <span>구분</span>
            <select
              value={testament}
              onChange={(event) => setTestament(event.target.value as "" | "old" | "new")}
            >
              <option value="">구분 없음</option>
              <option value="old">구약</option>
              <option value="new">신약</option>
            </select>
          </label>
          <label className="meditation-field">
            <span>노출 날짜 (비우면 무작위 풀)</span>
            <input
              type="date"
              value={scheduledDate}
              onChange={(event) => setScheduledDate(event.target.value)}
            />
          </label>
        </div>

        <div className="gratitude-compose-foot">
          <span className="muted small">
            노출 날짜를 정하면 그날 두 문제 중 먼저 나가요. 비워 두면 날짜별 무작위 풀에서 나가요.
          </span>
          <button type="submit" className="primary-btn" disabled={saving}>
            {saving ? "넣는 중…" : "문제 넣기"}
          </button>
        </div>
      </form>

      <div className="panel-head sub-head">
        <h3>등록된 문제</h3>
        <span className="chip">{countText(rows.length, "questions")}</span>
      </div>

      {loading && <p className="muted small">불러오는 중…</p>}
      {!loading && rows.length === 0 && <p className="muted small">아직 문제가 없어요.</p>}

      <ul className="quiz-manage-list">
        {rows.map((row) => (
          <li key={row.id} className={`quiz-manage-row${row.is_active ? "" : " off"}`}>
            <div className="quiz-manage-main">
              <div className="quiz-manage-title">
                <span className="quiz-manage-no">#{row.id}</span>
                <span>{row.question}</span>
              </div>
              <p className="muted small">
                정답 {row.answer_index + 1}. {row.choices[row.answer_index]}
                {row.scheduled_date ? tpl` · ${row.scheduled_date} 노출` : " · 무작위 풀"}
                {row.testament === "old" ? " · 구약" : row.testament === "new" ? " · 신약" : ""}
              </p>
            </div>
            <div className="quiz-manage-actions">
              <button type="button" className="text-btn" onClick={() => void toggleActive(row)}>
                {row.is_active ? "쉬게 하기" : "다시 쓰기"}
              </button>
              <button
                type="button"
                className="text-btn danger"
                onClick={() => setConfirmDelete(row.id)}
              >
                삭제
              </button>
            </div>
            {confirmDelete === row.id && (
              <div className="gratitude-confirm" role="alertdialog" aria-label="문제 삭제 확인">
                <span>이 문제를 지울까요? 지난 답안도 함께 사라져요.</span>
                <div className="gratitude-compose-actions">
                  <button type="button" className="text-btn" onClick={() => setConfirmDelete(null)}>
                    취소
                  </button>
                  <button
                    type="button"
                    className="danger-btn"
                    disabled={deleting === row.id}
                    onClick={() => void remove(row.id)}
                  >
                    {deleting === row.id ? "지우는 중…" : "지우기"}
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

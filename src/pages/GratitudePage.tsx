import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { api, ApiError, setPostHidden } from "../api/client";
import type {
  GratitudeChallenge,
  GratitudeDay,
  GratitudeEntry,
  GratitudeFeed,
  GratitudeHistoryDay,
  GratitudeRankItem,
} from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { useAdminMode } from "../auth/AdminModeContext";
import { AdminPostMenu } from "../components/AdminPostMenu";
import { useToast } from "../components/Toast";
import { Avatar } from "../components/Avatar";
import { MutedNotice } from "../components/MutedNotice";
import { countText, formatKoDateWithDay } from "../lib/format";
import { tpl, bi } from "../lib/i18n";
import { hiddenLabel } from "../lib/moderation";

// 오늘의 말씀 — 정확히 두 줄로 끊어 보여 준다.
const VERSE_LINES = [
  "범사에 감사하라 이것이 그리스도 예수 안에서",
  "너희를 향하신 하나님의 뜻이니라.",
];
const VERSE_REF = "데살로니가전서 5:18";
const INPUT_PLACEHOLDER = "여호와께 감사하라 그는 선하시며 그 인자하심이 영원함이로다";
const MAX_LENGTH = 50;

/** 작성 시각 — 1분 안이면 '방금 전', 그 밖에는 한국 시간 HH:MM. */
function clockText(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  if (Date.now() - date.getTime() < 60_000) return "방금 전";
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

type RankDialog = {
  userId: string;
  name: string;
  count: number;
  date: string;
  items: GratitudeEntry[];
  loading: boolean;
  error: string | null;
};

export function GratitudePage() {
  const { me } = useAuth();
  const { showToast } = useToast();
  const { adminMode } = useAdminMode();
  const muted = Boolean(me?.user.is_muted);
  const location = useLocation();
  const navigate = useNavigate();
  const challengeView = location.pathname.replace(/\/+$/, "").endsWith("/challenge");

  const [day, setDay] = useState<GratitudeDay | null>(null);
  const [loadingDay, setLoadingDay] = useState(true);
  const [scope, setScope] = useState<"all" | "following">("all");
  const [feed, setFeed] = useState<GratitudeFeed | null>(null);
  const [loadingFeed, setLoadingFeed] = useState(true);
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  const [draft, setDraft] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [challenge, setChallenge] = useState<GratitudeChallenge | null>(null);
  const [loadingChallenge, setLoadingChallenge] = useState(false);
  const [challengeError, setChallengeError] = useState<string | null>(null);

  const [dialog, setDialog] = useState<RankDialog | null>(null);
  const dialogCloseRef = useRef<HTMLButtonElement | null>(null);

  const [history, setHistory] = useState<GratitudeHistoryDay[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [historyLimit, setHistoryLimit] = useState(14);
  // 내 감사 기록 — 날짜별로 따로 접고 펼친다(펼쳐 둔 날짜는 다른 날짜를 눌러도 그대로).
  const [expandedDates, setExpandedDates] = useState<Set<string>>(new Set());

  const loadDay = useCallback(async () => {
    setLoadingDay(true);
    try {
      setDay(await api.getMyGratitude());
    } catch (caught) {
      showToast(
        caught instanceof ApiError ? caught.message : "한줄감사를 불러오지 못했어요.",
        { tone: "error" },
      );
    } finally {
      setLoadingDay(false);
    }
  }, [showToast]);

  const loadChallenge = useCallback(async () => {
    setLoadingChallenge(true);
    setChallengeError(null);
    try {
      setChallenge(await api.getGratitudeChallenge());
    } catch (caught) {
      setChallengeError(
        caught instanceof ApiError ? caught.message : "오늘의 감사 TOP 순위를 불러오지 못했어요.",
      );
    } finally {
      setLoadingChallenge(false);
    }
  }, []);

  useEffect(() => {
    if (!challengeView) void loadDay();
  }, [challengeView, loadDay]);

  useEffect(() => {
    if (challengeView) void loadChallenge();
  }, [challengeView, loadChallenge]);

  // 내가 지난 날 남긴 감사 — 본인 기록만 불러온다.
  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      setHistory(await api.getGratitudeHistory());
    } catch (caught) {
      showToast(
        caught instanceof ApiError ? caught.message : "지난 감사를 불러오지 못했어요.",
        { tone: "error" },
      );
    } finally {
      setLoadingHistory(false);
    }
  }, [showToast]);

  useEffect(() => {
    if (!challengeView) void loadHistory();
  }, [challengeView, loadHistory]);

  // 오늘 함께 나눈 감사 + 팔로잉 목록(전체/팔로잉 필터용).
  const loadFeed = useCallback(async () => {
    setLoadingFeed(true);
    try {
      setFeed(await api.getGratitudeFeed());
    } catch {
      setFeed(null);
    } finally {
      setLoadingFeed(false);
    }
  }, []);

  useEffect(() => {
    if (challengeView) return;
    void loadFeed();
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
  }, [challengeView, loadFeed]);

  // 오늘 학교 식구들이 남긴 감사 전부 — 30개 제한 없이 다 보여 주고, 팔로잉은 화면에서만 거른다.
  // 내 감사도 같은 목록에 넣고 (나) 표시로 구분한다.
  // 관리자 모드가 꺼져 있으면 숨긴 감사는 감춘다(관리자에게만 내려오는 글).
  const feedItems = (feed?.items ?? []).filter(
    (item) =>
      (adminMode || !item.is_hidden) &&
      (scope === "all" || item.mine || followingIds.has(item.user.id)),
  );
  const rankItems = (challenge?.items ?? []).filter(
    (row) => scope === "all" || followingIds.has(row.user.id) || row.user.id === me?.user.id,
  );

  // 메뉴는 한 번에 하나만 열고, 바깥을 누르면 닫는다.
  useEffect(() => {
    if (!openMenuId) return;
    const handle = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("[data-gratitude-menu]")) return;
      setOpenMenuId(null);
    };
    document.addEventListener("mousedown", handle);
    return () => document.removeEventListener("mousedown", handle);
  }, [openMenuId]);

  // 열람 창은 Escape로 닫는다.
  useEffect(() => {
    if (!dialog) return;
    dialogCloseRef.current?.focus();
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setDialog(null);
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [dialog]);

  const items = day?.items ?? [];
  const nextIndex = items.length + 1;
  // 지금 쓰면 오늘 별무리 전체에서 몇 번째 감사글이 되는지 — 오늘 전체 감사 개수 + 1.
  const nextOrder = (feed?.total ?? 0) + 1;

  /** 내 감사 기록의 한 날짜만 접거나 편다 — 여러 날짜를 한꺼번에 펼쳐 둘 수 있다. */
  const toggleHistoryDate = (date: string) => {
    setExpandedDates((current) => {
      const next = new Set(current);
      if (next.has(date)) next.delete(date);
      else next.add(date);
      return next;
    });
  };

  const submit = async () => {
    const body = draft.trim();
    if (!body || submitting || muted) return;
    setSubmitting(true);
    try {
      setDay(await api.writeGratitude(body));
      setDraft("");
      // 새 감사를 올린 직후 바로 다음 순번(‘오늘의 별무리 N+1번째…’)이 보이도록 피드를 다시 읽는다.
      // 다시 읽기가 실패해도 감사는 이미 올라갔으니 알림은 그대로 띄운다.
      try {
        setFeed(await api.getGratitudeFeed());
      } catch {
        void loadFeed();
      }
      showToast(tpl`${body.length > 12 ? `${body.slice(0, 12)}…` : body} 감사를 올렸어요.`);
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "감사를 올리지 못했어요.", {
        tone: "error",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const startEdit = (entry: GratitudeEntry) => {
    setOpenMenuId(null);
    setConfirmingId(null);
    setEditingId(entry.id);
    setEditDraft(entry.body);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditDraft("");
  };

  const saveEdit = async (entry: GratitudeEntry) => {
    const body = editDraft.trim();
    if (!body || savingEdit) return;
    setSavingEdit(true);
    try {
      setDay(await api.updateGratitude(entry.id, body));
      cancelEdit();
      void loadFeed();
      showToast("감사를 고쳤어요.");
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "감사를 고치지 못했어요.", {
        tone: "error",
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const remove = async (entry: GratitudeEntry) => {
    if (deletingId) return;
    setDeletingId(entry.id);
    try {
      await api.deleteGratitude(entry.id);
      setConfirmingId(null);
      setDay(await api.getMyGratitude());
      void loadFeed();
      showToast("감사를 지웠어요.");
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "감사를 지우지 못했어요.", {
        tone: "error",
      });
    } finally {
      setDeletingId(null);
    }
  };

  /** 관리자가 남의 감사를 지운다 — 지운 뒤 오늘 목록을 다시 읽는다. */
  const removeFeedItem = async (entryId: string) => {
    if (deletingId) return;
    setDeletingId(entryId);
    try {
      await api.deleteGratitude(entryId);
      void loadFeed();
      void loadDay();
      showToast("감사를 지웠어요.");
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "감사를 지우지 못했어요.", {
        tone: "error",
      });
    } finally {
      setDeletingId(null);
    }
  };

  /** 관리자 모드 — 감사 한 줄 숨기기/숨김 해제. */
  const toggleHidden = async (entryId: string, hidden: boolean) => {
    try {
      const next = await setPostHidden("gratitude", entryId, !hidden);
      setFeed((current) =>
        current
          ? {
              ...current,
              items: current.items.map((item) => (item.id === entryId ? { ...item, is_hidden: next } : item)),
            }
          : current,
      );
      showToast(
        next
          ? bi("이 감사를 숨겼어요. 관리자 모드에서만 보여요.", "Gratitude hidden. Only admin mode shows it now.")
          : bi("이 감사를 다시 보이게 했어요.", "Gratitude is visible again."),
      );
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : bi("글을 숨기지 못했어요.", "Couldn't hide the post."), {
        tone: "error",
      });
    }
  };

  const openPerson = async (row: GratitudeRankItem) => {
    const date = challenge?.date ?? "";
    setDialog({
      userId: row.user.id,
      name: row.user.display_name,
      count: row.count,
      date,
      items: [],
      loading: true,
      error: null,
    });
    try {
      const result = await api.getUserGratitude(row.user.id, date || undefined);
      setDialog((current) =>
        current && current.userId === row.user.id
          ? { ...current, items: result.items, count: result.total, loading: false }
          : current,
      );
    } catch (caught) {
      setDialog((current) =>
        current
          ? {
              ...current,
              loading: false,
              error: caught instanceof ApiError ? caught.message : "감사를 불러오지 못했어요.",
            }
          : current,
      );
    }
  };

  /**
   * 작성 입력창 키보드 — Enter 로 바로 올리고, Shift/Ctrl/Cmd+Enter 는 줄바꿈.
   * 한글 조합 중(IME)의 Enter 는 조합을 끝내는 키라 그대로 둔다.
   */
  const onComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter") return;
    // event.nativeEvent.isComposing 은 조합 중, keyCode 229 는 사파리·구형 브라우저의 조합 중 표시.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;

    if (event.shiftKey || event.ctrlKey || event.metaKey) {
      // 줄바꿈 — Ctrl/Cmd+Enter 는 브라우저가 줄바꿈을 넣지 않는 경우가 있어 직접 넣는다.
      event.preventDefault();
      if (draft.length >= MAX_LENGTH) return;
      const target = event.currentTarget;
      const start = target.selectionStart ?? draft.length;
      const end = target.selectionEnd ?? start;
      const next = `${draft.slice(0, start)}\n${draft.slice(end)}`.slice(0, MAX_LENGTH);
      setDraft(next);
      const caret = Math.min(start + 1, next.length);
      requestAnimationFrame(() => {
        target.selectionStart = caret;
        target.selectionEnd = caret;
      });
      return;
    }

    // 그냥 Enter — 줄바꿈 대신 올린다.
    event.preventDefault();
    void submit();
  };

  const onEditKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>, entry: GratitudeEntry) => {
    if (event.key === "Escape") {
      event.preventDefault();
      cancelEdit();
    }
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void saveEdit(entry);
    }
  };

  return (
    <div className="page">
      <div className="page-head compact">
        <div>
          <p className="eyebrow">하루 한 줄</p>
          <h1>오늘의 한줄감사</h1>
          <p className="page-copy">오늘의 감사를 한 줄로 나눠요.</p>
        </div>
        <div className="seg" role="tablist" aria-label="오늘의 한줄감사 보기">
          <button
            type="button"
            role="tab"
            aria-selected={!challengeView}
            className={`seg-btn${!challengeView ? " active" : ""}`}
            onClick={() => navigate("/gratitude")}
          >
            한줄감사
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={challengeView}
            className={`seg-btn${challengeView ? " active" : ""}`}
            onClick={() => navigate("/gratitude/challenge")}
          >
            오늘의 감사 TOP
          </button>
        </div>
      </div>

      {challengeView ? (
        <section className="card panel gratitude-challenge" aria-label="오늘의 감사 TOP">
          <div className="panel-head">
            <div>
              <h2>
                {challenge ? tpl`${formatKoDateWithDay(challenge.date)} 오늘의 감사 TOP` : "오늘의 감사 TOP"}
              </h2>
              <p className="muted small">
                오늘 감사를 많이 남긴 순서예요. 이름(또는 [오늘 감사 보기])을 누르면 그 사람의 오늘 감사를 한 번에 볼 수 있어요.
              </p>
            </div>
            <button type="button" className="secondary-btn" onClick={() => void loadChallenge()}>
              새로고침
            </button>
          </div>

          {challengeError && (
            <div className="alert alert-error" role="alert">
              <p>{challengeError}</p>
            </div>
          )}

          {challenge && (
            <div className="gratitude-challenge-summary">
              <span className="chip">{bi(`참여 ${challenge.participant_count}명`, `${challenge.participant_count} joined`)}</span>
              <span className="chip subtle">{bi(`감사 ${challenge.entry_count}개`, `${challenge.entry_count} thanks`)}</span>
            </div>
          )}

          {loadingChallenge && <p className="muted">순위를 불러오는 중…</p>}

          {!loadingChallenge && challenge && challenge.items.length === 0 && (
            <div className="empty">
              <div className="coming-mark" aria-hidden="true">
                🙏
              </div>
              <h3>오늘 감사를 남긴 사람이 아직 없어요</h3>
              <p className="muted">첫 번째 감사를 남기면 순위표 맨 위에 올라가요.</p>
              <button type="button" className="primary-btn" onClick={() => navigate("/gratitude")}>
                한줄감사 쓰기
              </button>
            </div>
          )}

          <div className="gratitude-scope" role="tablist" aria-label="오늘의 감사 TOP 보기 범위">
            <div className="seg">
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
          </div>

          {challenge && challenge.items.length > 0 && rankItems.length === 0 && (
            <p className="muted small">팔로우한 친구가 오늘 남긴 감사가 아직 없어요.</p>
          )}

          {challenge && challenge.items.length > 0 && (
            <ol className="gratitude-rank">
              {rankItems.map((row) => (
                <li
                  key={row.user.id}
                  className={`gratitude-rank-row${row.rank <= 3 ? " top" : ""}${
                    row.user.id === me?.user.id ? " mine" : ""
                  }`}
                >
                  <span className="rank-no" aria-label={tpl`${row.rank}위`}>
                    {row.rank}
                  </span>
                  <button
                    type="button"
                    className="rank-person"
                    onClick={() => void openPerson(row)}
                    title={tpl`${row.user.display_name}님이 오늘 남긴 감사 보기`}
                    aria-label={tpl`${row.user.display_name}님이 오늘 남긴 감사 보기`}
                  >
                    <Avatar name={row.user.display_name} url={row.user.avatar_url} />
                    <span className="rank-name">
                      {row.user.display_name}
                      {row.user.id === me?.user.id && <span className="rank-me">나</span>}
                    </span>
                    <span className="rank-open" aria-hidden="true">
                      오늘 감사 보기 ›
                    </span>
                  </button>
                  <span className="rank-count">
                    <b>{row.count}</b>
                    {bi("개", " notes")}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>
      ) : (
        <>
          <section className="card gratitude-verse" aria-label="오늘의 말씀">
            <p className="gratitude-verse-text">
              {VERSE_LINES.map((line, index) => (
                <span key={line}>
                  {line}
                  {index < VERSE_LINES.length - 1 && <br />}
                </span>
              ))}
            </p>
            <p className="gratitude-verse-ref">{VERSE_REF}</p>
          </section>

          <form
            className="card gratitude-composer"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <div className="gratitude-composer-head">
              <div className="gratitude-composer-title">
                <strong className="gratitude-prompt" aria-live="polite">
                  {bi(
                    `오늘의 별무리 ${nextOrder}번째 감사글을 작성해 주세요.`,
                    `Write today's BMR gratitude #${nextOrder}.`,
                  )}
                </strong>
                <span className="gratitude-next">
                  {bi(`오늘 나의 ${nextIndex}번째 감사`, `My gratitude #${nextIndex} today`)}
                </span>
              </div>
              <span className="muted small">모두에게 공개돼요</span>
            </div>
            {muted && <MutedNotice />}
            <label className="sr-only" htmlFor="gratitude-input">
              한줄감사 입력
            </label>
            <textarea
              id="gratitude-input"
              value={draft}
              maxLength={MAX_LENGTH}
              rows={3}
              placeholder={INPUT_PLACEHOLDER}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={onComposerKeyDown}
            />
            <p className="gratitude-hint">Enter 올림 · Shift/Ctrl+Enter 줄바꿈</p>
            <div className="gratitude-compose-foot">
              <span className="gratitude-counter">
                {draft.length} / {MAX_LENGTH}
              </span>
              <div className="gratitude-compose-actions">
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => setDraft("")}
                  disabled={submitting || !draft}
                >
                  취소
                </button>
                <button type="submit" className="primary-btn" disabled={submitting || muted || !draft.trim()}>
                  {submitting ? "올리는 중…" : "올림"}
                </button>
              </div>
            </div>
          </form>

          <section className="card panel" aria-label="오늘 함께 나눈 한줄감사">
            <div className="panel-head">
              <h2>오늘 함께 나눈 감사</h2>
              <div className="panel-head-actions">
                <div className="seg" role="tablist" aria-label="한줄감사 보기 범위">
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
                <span className="chip subtle">
                  {bi(`오늘 ${feed?.total ?? 0}개`, `${feed?.total ?? 0} today`)}
                </span>
              </div>
            </div>

            {loadingFeed && <p className="muted">불러오는 중…</p>}

            {!loadingFeed && feedItems.length === 0 && (
              <p className="muted small">
                {scope === "following"
                  ? "팔로우한 사람이 오늘 남긴 감사가 아직 없어요. 멤버 화면에서 팔로우를 늘려 보세요."
                  : "오늘 남겨진 감사가 아직 없어요. 위 입력칸에서 첫 감사를 남겨 보세요."}
              </p>
            )}

            <div className="gratitude-feed">
              {feedItems.map((item) => (
                <article key={item.id} className={`gratitude-feed-item${item.mine ? " mine" : ""}`}>
                  <div className="gratitude-feed-head">
                    <Avatar small name={item.user.display_name} url={item.user.avatar_url} />
                    <strong>{item.user.display_name}</strong>
                    {item.mine && <span className="gratitude-feed-me">(나)</span>}
                    <time dateTime={item.created_at}>{clockText(item.created_at)}</time>
                  </div>
                  <p className="gratitude-feed-body">{item.body}</p>
                  {adminMode && !item.mine && (
                    <div className="gratitude-feed-admin">
                      {item.is_hidden && <span className="chip admin-hidden-chip">{hiddenLabel()}</span>}
                      <AdminPostMenu
                        hidden={item.is_hidden}
                        label={bi("한줄감사", "Gratitude")}
                        disabled={deletingId === item.id}
                        onToggleHidden={() => void toggleHidden(item.id, item.is_hidden)}
                        onDelete={() => void removeFeedItem(item.id)}
                      />
                    </div>
                  )}
                </article>
              ))}
            </div>
          </section>

          <section className="card panel" aria-label="오늘 내가 쓴 한줄감사">
            <div className="panel-head">
              <div>
                <h2>오늘 내 감사</h2>
                <p className="muted small">
                  {bi(
                    `내가 오늘 남긴 감사예요. 다음에 쓰면 나의 ${nextIndex}번째 감사가 돼요.`,
                    `Your gratitude for today. Write again and it becomes #${nextIndex}.`,
                  )}
                </p>
              </div>
              <span className="chip">
                {bi(`오늘 나의 ${items.length}개`, `${items.length} today`)}
              </span>
            </div>

            {loadingDay && <p className="muted">불러오는 중…</p>}

            {!loadingDay && items.length === 0 && (
              <div className="empty">
                <div className="coming-mark" aria-hidden="true">
                  ✧
                </div>
                <h3>오늘의 첫 감사를 기다리고 있어요</h3>
                <p className="muted">위 입력칸에 한 줄만 적어도 충분해요.</p>
              </div>
            )}

            <ul className="gratitude-list">
              {items.map((entry) => (
                <li key={entry.id} className="gratitude-item">
                  <div className="gratitude-item-head">
                    <span className="gratitude-index">
                      <b>{bi(String(entry.index), `#${entry.index}`)}</b>
                      {bi("번째 감사", " gratitude")}
                    </span>
                    {entry.mine && (
                      <div className="gratitude-actions" data-gratitude-menu>
                        <button
                          type="button"
                          className="icon-btn"
                          aria-label={tpl`${entry.index}번째 감사 메뉴`}
                          aria-expanded={openMenuId === entry.id}
                          aria-haspopup="menu"
                          onClick={() =>
                            setOpenMenuId((current) => (current === entry.id ? null : entry.id))
                          }
                        >
                          ⋮
                        </button>
                        {openMenuId === entry.id && (
                          <div className="gratitude-menu" role="menu">
                            <button type="button" role="menuitem" onClick={() => startEdit(entry)}>
                              수정
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOpenMenuId(null);
                                setConfirmingId(entry.id);
                              }}
                            >
                              삭제
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {editingId === entry.id ? (
                    <div className="gratitude-edit">
                      <label className="sr-only" htmlFor={`gratitude-edit-${entry.id}`}>
                        {bi(`${entry.index}번째 감사 고치기`, `Edit gratitude #${entry.index}`)}
                      </label>
                      <textarea
                        id={`gratitude-edit-${entry.id}`}
                        value={editDraft}
                        maxLength={MAX_LENGTH}
                        rows={3}
                        onChange={(event) => setEditDraft(event.target.value)}
                        onKeyDown={(event) => onEditKeyDown(event, entry)}
                      />
                      <div className="gratitude-compose-foot">
                        <span className="gratitude-counter">
                          {editDraft.length} / {MAX_LENGTH}
                        </span>
                        <div className="gratitude-compose-actions">
                          <button type="button" className="text-btn" onClick={cancelEdit}>
                            취소
                          </button>
                          <button
                            type="button"
                            className="primary-btn"
                            disabled={savingEdit || !editDraft.trim()}
                            onClick={() => void saveEdit(entry)}
                          >
                            {savingEdit ? "저장 중…" : "저장"}
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <p className="gratitude-body">{entry.body}</p>
                  )}

                  <div className="gratitude-meta">
                    {entry.edited && <span className="gratitude-edited">수정함</span>}
                    <time dateTime={entry.created_at}>{clockText(entry.created_at)}</time>
                  </div>

                  {confirmingId === entry.id && (
                    <div className="gratitude-confirm" role="alertdialog" aria-label="감사 삭제 확인">
                      <span>이 감사를 지울까요?</span>
                      <div className="gratitude-compose-actions">
                        <button
                          type="button"
                          className="text-btn"
                          onClick={() => setConfirmingId(null)}
                        >
                          취소
                        </button>
                        <button
                          type="button"
                          className="danger-btn"
                          disabled={deletingId === entry.id}
                          onClick={() => void remove(entry)}
                        >
                          {deletingId === entry.id ? "지우는 중…" : "지우기"}
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>

          <section className="card panel gratitude-history" aria-label="내 감사 기록">
            <div className="panel-head">
              <div>
                <h2>내 감사 기록</h2>
                <p className="muted small">
                  화면은 매일 오늘 것으로 새로 시작하고, 지난 날 남긴 감사는 여기에 모여 나만 볼 수 있어요.
                </p>
                <p className="muted small">날짜를 누르면 그날 감사가 펼쳐져요. 여러 날짜를 한꺼번에 펼쳐 둘 수 있어요.</p>
              </div>
              <span className="chip subtle">
                {bi(`${history.length}일`, `${history.length} days`)}
              </span>
            </div>

            {loadingHistory && <p className="muted">불러오는 중…</p>}

            {!loadingHistory && history.length === 0 && (
              <p className="muted small">아직 지난 감사 기록이 없어요. 오늘이 첫날이에요.</p>
            )}

            {history.slice(0, historyLimit).map((past) => {
              const open = expandedDates.has(past.date);
              return (
                <div key={past.date} className={`gratitude-history-day${open ? " open" : ""}`}>
                  <button
                    type="button"
                    className="gratitude-history-toggle"
                    aria-expanded={open}
                    aria-controls={`gratitude-history-${past.date}`}
                    onClick={() => toggleHistoryDate(past.date)}
                  >
                    <span className="gratitude-history-date">{formatKoDateWithDay(past.date)}</span>
                    <span className="chip subtle">{countText(past.total, "entries")}</span>
                    <span className="gratitude-history-caret" aria-hidden="true">
                      ▾
                    </span>
                  </button>
                  <ul
                    className="gratitude-list"
                    id={`gratitude-history-${past.date}`}
                    hidden={!open}
                  >
                    {past.items.map((entry) => (
                      <li key={entry.id} className="gratitude-item">
                        <div className="gratitude-item-head">
                          <span className="gratitude-index">
                            <b>{bi(String(entry.index), `#${entry.index}`)}</b>
                            {bi("번째 감사", " gratitude")}
                          </span>
                        </div>
                        <p className="gratitude-body">{entry.body}</p>
                        <div className="gratitude-meta">
                          {entry.edited && <span className="gratitude-edited">수정함</span>}
                          <time dateTime={entry.created_at}>{clockText(entry.created_at)}</time>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}

            {history.length > historyLimit && (
              <button
                type="button"
                className="secondary-btn gratitude-more"
                onClick={() => setHistoryLimit((count) => count + 21)}
              >
                {bi(
                  `더 보기 (${history.length - historyLimit}일 남음)`,
                  `Show more (${history.length - historyLimit} days left)`,
                )}
              </button>
            )}
          </section>
        </>
      )}

      {dialog && (
        <div className="modal-backdrop" onClick={() => setDialog(null)}>
          <div
            className="card modal gratitude-modal"
            role="dialog"
            aria-modal="true"
            aria-label={tpl`${dialog.name}님의 오늘 한줄감사`}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal-head">
              <div>
                <p className="eyebrow">
                  {dialog.date ? formatKoDateWithDay(dialog.date) : bi("오늘", "Today")}
                  {bi(` · ${dialog.count}개`, ` · ${dialog.count} thanks`)}
                </p>
                <h2>{bi(`${dialog.name}님의 한줄감사`, `${dialog.name}'s gratitude`)}</h2>
              </div>
              <button
                ref={dialogCloseRef}
                type="button"
                className="icon-btn"
                onClick={() => setDialog(null)}
                aria-label="닫기"
              >
                ✕
              </button>
            </div>

            {dialog.loading && <p className="muted">불러오는 중…</p>}

            {dialog.error && (
              <div className="alert alert-error" role="alert">
                <p>{dialog.error}</p>
              </div>
            )}

            {!dialog.loading && !dialog.error && dialog.items.length === 0 && (
              <p className="muted">아직 남긴 감사가 없어요.</p>
            )}

            <ul className="gratitude-list">
              {dialog.items.map((entry) => (
                <li key={entry.id} className="gratitude-item">
                  <div className="gratitude-item-head">
                    <span className="gratitude-index">
                      <b>{bi(String(entry.index), `#${entry.index}`)}</b>
                      {bi("번째 감사", " gratitude")}
                    </span>
                  </div>
                  <p className="gratitude-body">{entry.body}</p>
                  <div className="gratitude-meta">
                    <time dateTime={entry.created_at}>{clockText(entry.created_at)}</time>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

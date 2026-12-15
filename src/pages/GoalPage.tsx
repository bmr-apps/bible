import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError } from "../api/client";
import type {
  Book,
  Goal,
  GoalChat,
  GoalMessage,
  GoalParticipants,
  GoalScopeInput,
  Invitation,
  JoinedGoal,
  UserCard,
} from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { ProgressRing } from "../components/ProgressRing";
import { useToast } from "../components/Toast";
import { isLegacyDefaultGoal } from "../lib/goals";
import {
  addYearsIso,
  daysLeftText,
  formatCount,
  formatKoDate,
  formatPercent,
  formatRelativeTime,
  parseDate,
  roleLabel,
  todayIso,
} from "../lib/format";

const STATUS_LABEL: Record<string, string> = {
  owner: "목표 만든 사람",
  pending: "응답 기다리는 중",
  accepted: "함께 읽는 중",
  declined: "거절함",
  cancelled: "취소됨",
};

type Preset = "all" | "old" | "new" | "custom";
const PRESET_LABEL: Record<Preset, string> = {
  all: "전체",
  old: "구약",
  new: "신약",
  custom: "직접 선택",
};
/** 화면에 보이는 순서 — '직접 선택'이 맨 앞, '전체'가 맨 뒤. */
const PRESET_ORDER: Preset[] = ["custom", "old", "new", "all"];
const TESTAMENT_LABEL: Record<string, string> = { old: "구약", new: "신약" };

/** 목표 참여자·대화를 새로 읽는 간격(5~10초). */
const POLL_MS = 7000;

/** 목표 이름을 비우면 붙는 기본 이름. */
const DEFAULT_NEW_TITLE = "";

type RangePoint = { book_id: string; chapter: number };
type Range = { start: RangePoint; end: RangePoint } | null;

/**
 * 서버와 같은 규칙으로 범위의 장 수를 미리 계산한다.
 * (저장하면 서버가 만든 정확한 라벨을 그대로 쓴다.)
 */
function previewScope(
  books: Book[],
  preset: Preset,
  selected: Set<string>,
  range: Range,
): { chapters: number; bookCount: number; label: string } {
  const ranges = new Map<string, [number, number]>();
  if (preset !== "custom") {
    books
      .filter((book) => preset === "all" || book.testament === preset)
      .forEach((book) => ranges.set(book.id, [1, book.chapter_count]));
  } else {
    books
      .filter((book) => selected.has(book.id))
      .forEach((book) => ranges.set(book.id, [1, book.chapter_count]));
    if (range) {
      const offsets = new Map<string, number>();
      let position = 0;
      for (const book of books) {
        offsets.set(book.id, position);
        position += book.chapter_count;
      }
      const startOffset = offsets.get(range.start.book_id);
      const endOffset = offsets.get(range.end.book_id);
      const startBook = books.find((book) => book.id === range.start.book_id);
      const endBook = books.find((book) => book.id === range.end.book_id);
      if (
        startOffset !== undefined &&
        endOffset !== undefined &&
        startBook &&
        endBook
      ) {
        const startIndex = startOffset + range.start.chapter - 1;
        const endIndex = endOffset + range.end.chapter - 1;
        for (const book of books) {
          const base = offsets.get(book.id) ?? 0;
          const low = Math.max(1, startIndex - base + 1);
          const high = Math.min(book.chapter_count, endIndex - base + 1);
          if (low > high) continue;
          const previous = ranges.get(book.id);
          ranges.set(
            book.id,
            previous ? [Math.min(low, previous[0]), Math.max(high, previous[1])] : [low, high],
          );
        }
      }
    }
  }
  const chapters = [...ranges.values()].reduce((sum, [low, high]) => sum + high - low + 1, 0);
  const bookCount = ranges.size;
  let summary = "";
  if (preset === "all" || preset === "old" || preset === "new") {
    summary = preset === "all" ? "성경 전체" : TESTAMENT_LABEL[preset];
  } else if (range) {
    const startName = books.find((book) => book.id === range.start.book_id)?.name_ko ?? "";
    const endName = books.find((book) => book.id === range.end.book_id)?.name_ko ?? "";
    summary = `${startName} ${range.start.chapter}장 ~ ${endName} ${range.end.chapter}장`;
  } else if (bookCount > 0) {
    // 고른 권을 "외 N권"으로 줄이지 않고 이름을 모두 적는다(정경 순서).
    summary = books.filter((book) => ranges.has(book.id)).map((book) => book.name_ko).join(" · ");
  }
  return {
    chapters,
    bookCount,
    label: summary ? `${summary} · ${bookCount}권 ${chapters.toLocaleString("ko-KR")}장` : "범위를 골라 주세요",
  };
}

function daysLeftFrom(endDate: string): number {
  const end = parseDate(endDate).getTime();
  const today = parseDate(todayIso()).getTime();
  return Math.round((end - today) / 86_400_000);
}

/** 목표 카드 한 장에 담는 값 — 내 목표와 함께 읽는 목표를 같은 모양으로 보여 준다. */
type GoalCardModel = {
  id: string;
  title: string;
  scopeLabel: string;
  percent: number;
  completed: number;
  total: number;
  daysLeft: number;
  startDate: string;
  endDate: string;
  mine: boolean;
  ownerName: string;
};

export function GoalPage() {
  const { me, refreshMe } = useAuth();
  const { showToast } = useToast();
  const [goals, setGoals] = useState<Goal[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // 목표 여러 개 — 어떤 목표의 상세를 보고 있는지(selectedId), 폼이 고치는 목표(editingId).
  // editingId === null 이면 새 목표를 만드는 중이다.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null | undefined>(undefined);
  const formRef = useRef<HTMLElement | null>(null);

  // 폼 값
  const [title, setTitle] = useState(DEFAULT_NEW_TITLE);
  const [startDate, setStartDate] = useState(todayIso());
  const [endDate, setEndDate] = useState(addYearsIso(1));

  // 목표 범위 — 새 목표는 '직접 선택'만 쓰고, 기존 목표를 고칠 때만 프리셋을 쓴다.
  const [books, setBooks] = useState<Book[]>([]);
  const [preset, setPreset] = useState<Preset>("custom");
  const [selectedBooks, setSelectedBooks] = useState<Set<string>>(new Set());
  const [useRange, setUseRange] = useState(false);
  const [rangeStart, setRangeStart] = useState<RangePoint>({ book_id: "gen", chapter: 1 });
  const [rangeEnd, setRangeEnd] = useState<RangePoint>({ book_id: "gen", chapter: 1 });

  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [followers, setFollowers] = useState<UserCard[]>([]);
  const [following, setFollowing] = useState<UserCard[]>([]);
  const [joinedGoals, setJoinedGoals] = useState<JoinedGoal[]>([]);
  const [selectedInvitees, setSelectedInvitees] = useState<Set<string>>(new Set());
  const [inviteMessage, setInviteMessage] = useState("");
  const [inviteBusy, setInviteBusy] = useState<string | null>(null);
  const [inviteGoalId, setInviteGoalId] = useState<string | null>(null);

  const [participants, setParticipants] = useState<GoalParticipants | null>(null);
  const [chat, setChat] = useState<GoalChat | null>(null);
  const [chatBody, setChatBody] = useState("");
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [own, received, follows, joined] = await Promise.all([
        api.getGoals(),
        api.getGoalInvitations(),
        api.getFollows(),
        api.getJoinedGoals(),
      ]);
      // 예전 기본값(3년 성경 한 바퀴) 목표는 목록에서 숨긴다 — 내 목표·함께 읽기 모두.
      setGoals(own.items.filter((goal) => !isLegacyDefaultGoal(goal)));
      setInvitations(received.items);
      setFollowers(follows.followers);
      setFollowing(follows.following);
      setJoinedGoals(joined.items.filter((item) => !isLegacyDefaultGoal(item.goal)));
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "목표를 불러오지 못했어요.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    api
      .getBooks()
      .then((data) => setBooks(data.items))
      .catch(() => {
        /* 범위 고르기 목록은 실패해도 화면을 막지 않는다 */
      });
  }, []);

  // 첫 로드 뒤에는 가장 최근 목표를 골라 두고, 목표가 없으면 새 목표 만들기로 시작한다.
  useEffect(() => {
    if (editingId !== undefined || loading) return;
    if (goals.length > 0) {
      setEditingId(goals[0].id);
      setSelectedId((current) => current ?? goals[0].id);
    } else {
      setEditingId(null);
      setSelectedId((current) => current ?? joinedGoals[0]?.goal.id ?? null);
    }
  }, [editingId, goals, joinedGoals, loading]);

  // 목록에서 사라진 목표를 가리키고 있으면 첫 목표로 옮긴다.
  useEffect(() => {
    if (!selectedId) return;
    const exists =
      goals.some((goal) => goal.id === selectedId) ||
      joinedGoals.some((joined) => joined.goal.id === selectedId);
    if (!exists) {
      setSelectedId(goals[0]?.id ?? joinedGoals[0]?.goal.id ?? null);
    }
  }, [goals, joinedGoals, selectedId]);

  // 고른 목표의 범위·기간을 폼에 채운다.
  useEffect(() => {
    if (!editingId) return;
    const goal = goals.find((item) => item.id === editingId);
    if (!goal) return;
    const scope = goal.scope;
    setTitle(goal.title);
    setStartDate(goal.start_date);
    setEndDate(goal.end_date);
    setPreset((scope?.preset ?? "all") as Preset);
    setSelectedBooks(new Set(scope?.book_ids ?? []));
    if (scope?.start && scope?.end) {
      setUseRange(true);
      setRangeStart({ book_id: scope.start.book_id, chapter: scope.start.chapter });
      setRangeEnd({ book_id: scope.end.book_id, chapter: scope.end.chapter });
    } else {
      setUseRange(false);
    }
  }, [editingId, goals]);

  // 새 목표는 프리셋 선택지 없이 항상 '직접 선택'으로 시작한다.
  useEffect(() => {
    if (!editingId) setPreset("custom");
  }, [editingId]);

  const cards = useMemo<GoalCardModel[]>(() => {
    const mine = goals.map((goal) => ({
      id: goal.id,
      title: goal.title,
      scopeLabel: goal.scope_label,
      percent: goal.percent,
      completed: goal.completed_chapters,
      total: goal.chapters_total,
      daysLeft: goal.days_left,
      startDate: goal.start_date,
      endDate: goal.end_date,
      mine: true,
      ownerName: me?.user.display_name ?? "나",
    }));
    const theirs = joinedGoals.map((joined) => ({
      id: joined.goal.id,
      title: joined.goal.title,
      scopeLabel: joined.scope_label,
      percent: joined.percent,
      completed: joined.completed_chapters,
      total: joined.chapters_total,
      daysLeft: daysLeftFrom(joined.goal.end_date),
      startDate: joined.goal.start_date,
      endDate: joined.goal.end_date,
      mine: false,
      ownerName: joined.owner.display_name,
    }));
    return [...mine, ...theirs];
  }, [goals, joinedGoals, me]);

  const selectedCard = cards.find((card) => card.id === selectedId) ?? null;
  const inviteGoal = goals.find((goal) => goal.id === inviteGoalId) ?? goals[0] ?? null;

  // 초대할 수 있는 사람 — 내가 팔로우한 사람 + 나를 팔로우한 사람(겹치면 한 번만).
  const inviteCandidates = (() => {
    const seen = new Set<string>();
    const rows: { user: UserCard; relation: string }[] = [];
    for (const user of following) {
      if (seen.has(user.id) || user.id === me?.user.id) continue;
      seen.add(user.id);
      rows.push({ user, relation: "내가 팔로우" });
    }
    for (const user of followers) {
      if (seen.has(user.id) || user.id === me?.user.id) continue;
      seen.add(user.id);
      rows.push({ user, relation: "나를 팔로우" });
    }
    return rows;
  })();

  // 고른 목표의 참여자 진행 현황 + 목표 대화를 7초마다 새로 읽는다.
  useEffect(() => {
    if (!selectedId) {
      setParticipants(null);
      setChat(null);
      return;
    }
    let cancelled = false;
    // 목표를 바꾸면 이전 목표의 참여자·대화가 잠깐이라도 보이지 않게 비운다.
    setParticipants(null);
    setChat(null);
    const loadTogether = async () => {
      try {
        const [progress, messages] = await Promise.all([
          api.getGoalParticipants(selectedId),
          api.getGoalChat(selectedId),
        ]);
        if (cancelled) return;
        setParticipants(progress);
        setChat(messages);
      } catch {
        /* 폴링 실패는 조용히 넘기고 다음 차례에 다시 시도한다 */
      }
    };
    void loadTogether();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadTogether();
    }, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [selectedId]);

  const range: Range = useRange ? { start: rangeStart, end: rangeEnd } : null;
  const preview = useMemo(
    () => previewScope(books, preset, selectedBooks, range),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [books, preset, selectedBooks, useRange, rangeStart.book_id, rangeStart.chapter, rangeEnd.book_id, rangeEnd.chapter],
  );

  const resetForm = () => {
    setTitle(DEFAULT_NEW_TITLE);
    setStartDate(todayIso());
    setEndDate(addYearsIso(1));
    setPreset("custom");
    setSelectedBooks(new Set());
    setUseRange(false);
    setRangeStart({ book_id: "gen", chapter: 1 });
    setRangeEnd({ book_id: "gen", chapter: 1 });
    setConfirmDelete(false);
    setFormError(null);
  };

  /** 새 목표 만들기로 전환 — 지금 고른 목표를 덮어쓰지 않는다. */
  const startNewGoal = () => {
    setEditingId(null);
    resetForm();
    if (typeof formRef.current?.scrollIntoView === "function") {
      formRef.current.scrollIntoView({ block: "start", behavior: "smooth" });
    }
  };

  const selectCard = (card: GoalCardModel) => {
    setSelectedId(card.id);
    if (card.mine) {
      setEditingId(card.id);
      setConfirmDelete(false);
      setInviteGoalId(card.id);
    }
  };

  const toggleBook = (bookId: string) => {
    setSelectedBooks((current) => {
      const next = new Set(current);
      if (next.has(bookId)) next.delete(bookId);
      else next.add(bookId);
      return next;
    });
  };

  /** 구약(39권)·신약(27권) 한 묶음의 권 id. */
  const testamentBookIds = (testament: "old" | "new") =>
    books.filter((book) => book.testament === testament).map((book) => book.id);

  /** 그 묶음이 전부 선택된 상태인가. */
  const isTestamentAllSelected = (testament: "old" | "new") => {
    const ids = testamentBookIds(testament);
    return ids.length > 0 && ids.every((id) => selectedBooks.has(id));
  };

  /** 구약/신약 전체 선택 — 전부 선택된 상태에서 한 번 더 누르면 그 묶음만 모두 해제한다. */
  const toggleTestament = (testament: "old" | "new") => {
    const ids = testamentBookIds(testament);
    const allOn = ids.length > 0 && ids.every((id) => selectedBooks.has(id));
    setSelectedBooks((current) => {
      const next = new Set(current);
      if (allOn) ids.forEach((id) => next.delete(id));
      else ids.forEach((id) => next.add(id));
      return next;
    });
  };

  const scopePayload = (): GoalScopeInput => {
    if (preset !== "custom") return { preset };
    return {
      preset: "custom",
      book_ids: [...selectedBooks],
      start: useRange ? rangeStart : null,
      end: useRange ? rangeEnd : null,
    };
  };

  const save = async () => {
    setSaving(true);
    setFormError(null);
    try {
      if (endDate < startDate) {
        setFormError("종료일은 시작일보다 빠를 수 없어요.");
        return;
      }
      if (preset === "custom" && selectedBooks.size === 0 && !useRange) {
        setFormError("직접 선택에서는 읽을 권이나 장 범위를 하나 이상 골라 주세요.");
        return;
      }
      const payload = {
        title: title.trim() || undefined,
        start_date: startDate,
        end_date: endDate,
        scope: scopePayload(),
      };
      if (editingId) {
        const updated = await api.updateGoal(editingId, payload);
        setGoals((current) => current.map((goal) => (goal.id === updated.id ? updated : goal)));
        showToast("목표를 저장했어요.");
      } else {
        const created = await api.createGoal(payload);
        setGoals((current) => [created, ...current]);
        setEditingId(created.id);
        setSelectedId(created.id);
        setInviteGoalId(created.id);
        showToast("새 목표를 만들었어요. 기존 목표는 그대로 남아 있어요.");
      }
      await refreshMe(); // 상단 진행률/홈 카드 갱신
    } catch (caught) {
      setFormError(caught instanceof ApiError ? caught.message : "목표를 저장하지 못했어요.");
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!editingId) return;
    setSaving(true);
    try {
      await api.deleteGoal(editingId);
      const remaining = goals.filter((goal) => goal.id !== editingId);
      const next = remaining[0] ?? null;
      setGoals(remaining);
      setConfirmDelete(false);
      setEditingId(next ? next.id : null);
      setSelectedId(next ? next.id : joinedGoals[0]?.goal.id ?? null);
      if (next) setInviteGoalId(next.id);
      else resetForm();
      await refreshMe();
      showToast("목표를 삭제했어요.");
    } catch (caught) {
      setFormError(caught instanceof ApiError ? caught.message : "목표를 삭제하지 못했어요.");
    } finally {
      setSaving(false);
    }
  };

  const respond = async (invitation: Invitation, action: "accept" | "decline") => {
    setInviteBusy(invitation.id);
    try {
      await api.respondInvitation(invitation.id, action);
      setInvitations((current) =>
        current.map((item) =>
          item.id === invitation.id
            ? { ...item, status: action === "accept" ? "accepted" : "declined" }
            : item,
        ),
      );
      if (action === "accept") {
        const joined = await api.getJoinedGoals();
        setJoinedGoals(joined.items.filter((item) => !isLegacyDefaultGoal(item.goal)));
        setSelectedId(invitation.goal.id);
      }
      showToast(
        action === "accept"
          ? `${invitation.inviter.display_name}님의 제안을 수락했어요. 함께 읽어요!`
          : "제안을 거절했어요.",
      );
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "응답하지 못했어요.", {
        tone: "error",
      });
    } finally {
      setInviteBusy(null);
    }
  };

  const sendInvites = async () => {
    if (!inviteGoal || selectedInvitees.size === 0) return;
    setInviteBusy("send");
    try {
      await api.inviteToGoal(inviteGoal.id, [...selectedInvitees], inviteMessage.trim() || undefined);
      setSelectedInvitees(new Set());
      setInviteMessage("");
      if (selectedId === inviteGoal.id) {
        setParticipants(await api.getGoalParticipants(inviteGoal.id));
      }
      showToast("함께 읽기 제안을 보냈어요.");
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "제안을 보내지 못했어요.", {
        tone: "error",
      });
    } finally {
      setInviteBusy(null);
    }
  };

  const toggleInvitee = (userId: string) => {
    setSelectedInvitees((current) => {
      const next = new Set(current);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  };

  const sendChat = async () => {
    const body = chatBody.trim();
    if (!selectedId || !body || sending) return;
    setSending(true);
    try {
      const message: GoalMessage = await api.sendGoalMessage(selectedId, body);
      setChat((current) =>
        current
          ? { ...current, items: [...current.items, message] }
          : {
              goal_id: selectedId,
              items: [message],
              members: [],
              server_time: message.created_at,
            },
      );
      setChatBody("");
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "메시지를 보내지 못했어요.", {
        tone: "error",
      });
    } finally {
      setSending(false);
    }
  };

  const pendingInvitations = invitations.filter((item) => item.status === "pending");
  const answeredInvitations = invitations.filter((item) => item.status !== "pending");

  const chapterOptions = (bookId: string) => {
    const book = books.find((item) => item.id === bookId);
    const count = book?.chapter_count ?? 1;
    return Array.from({ length: count }, (_, index) => index + 1);
  };

  return (
    <div className="page">
      <div className="page-head compact">
        <div>
          <p className="eyebrow">나의 목표</p>
          <h1>성경 읽기 목표</h1>
          <p className="page-copy">
            읽을 범위와 기간을 목표로 세우고, 함께 읽는 사람과 진행률을 나눠 봐요. 목표는 여러 개를
            동시에 둘 수 있어요.
          </p>
        </div>
        <button type="button" className="primary-btn" onClick={startNewGoal}>
          ＋ 새 목표
        </button>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          <p>{error}</p>
          <button type="button" className="secondary-btn" onClick={() => void load()}>
            다시 시도
          </button>
        </div>
      )}

      <section className="card panel" aria-labelledby="goal-list">
        <div className="panel-head">
          <h2 id="goal-list">모든 목표</h2>
          <span className="chip subtle">
            내 목표 {goals.length} · 함께 읽기 {joinedGoals.length}
          </span>
        </div>

        {loading ? (
          <p className="muted">목표를 불러오는 중…</p>
        ) : cards.length === 0 ? (
          <div className="empty">
            <p>아직 목표가 없어요. 오른쪽 폼에서 첫 목표를 만들어 보세요.</p>
          </div>
        ) : (
          <div className="goal-cards">
            {cards.map((card) => {
              const on = card.id === selectedCard?.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  className={`goal-card${on ? " on" : ""}`}
                  aria-pressed={on}
                  aria-label={`${card.title} 목표 카드 — ${card.mine ? "내 목표" : `${card.ownerName}님 목표`}, ${formatPercent(card.percent)}`}
                  onClick={() => selectCard(card)}
                >
                  <div className="goal-card-head">
                    <span className="chip subtle">
                      {card.mine ? "내 목표" : `${card.ownerName}님 목표`}
                    </span>
                  </div>
                  <span className="goal-card-title">{card.title}</span>
                  <span className="goal-card-scope">{card.scopeLabel}</span>
                  <div className="mini-track" aria-hidden="true">
                    <i style={{ width: `${Math.min(100, card.percent)}%` }} />
                  </div>
                  <div className="goal-card-figures">
                    <span>
                      {formatCount(card.completed)}/{formatCount(card.total)}장
                    </span>
                    <strong>{formatPercent(card.percent)}</strong>
                  </div>
                  <p className="goal-card-days muted small">{daysLeftText(card.daysLeft)}</p>
                </button>
              );
            })}
            <button
              type="button"
              className="goal-card add"
              onClick={startNewGoal}
              aria-label="새 목표 만들기"
            >
              <span aria-hidden="true">＋</span>
              <span>새 목표 만들기</span>
            </button>
          </div>
        )}
      </section>

      <div className="goal-layout">
        <section className="card panel goal-summary" aria-labelledby="goal-current">
          <div className="panel-head">
            <h2 id="goal-current">선택한 목표</h2>
            {selectedCard && (
              <span className="chip">
                {selectedCard.mine ? "내 목표" : `${selectedCard.ownerName}님 목표`}
              </span>
            )}
          </div>

          {selectedCard ? (
            <>
              <div className="goal-line">
                <ProgressRing
                  percent={selectedCard.percent}
                  size={112}
                  label={formatPercent(selectedCard.percent)}
                />
                <div className="goal-meta">
                  <b>{selectedCard.title}</b>
                  <p>
                    {formatKoDate(selectedCard.startDate)} — {formatKoDate(selectedCard.endDate)}
                  </p>
                  <p className="muted">{daysLeftText(selectedCard.daysLeft)}</p>
                </div>
              </div>
              <p className="goal-scope">
                <span className="chip subtle">읽을 범위</span> {selectedCard.scopeLabel}
              </p>
              <dl className="goal-figures">
                <div>
                  <dt>범위 내 완독</dt>
                  <dd>{formatCount(selectedCard.completed)}장</dd>
                </div>
                <div>
                  <dt>범위 전체</dt>
                  <dd>{formatCount(selectedCard.total)}장</dd>
                </div>
                <div>
                  <dt>남은 장</dt>
                  <dd>{formatCount(Math.max(0, selectedCard.total - selectedCard.completed))}장</dd>
                </div>
              </dl>
              {selectedCard.mine ? (
                <div className="action-row">
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => setEditingId(selectedCard.id)}
                  >
                    이 목표 수정
                  </button>
                </div>
              ) : (
                <p className="muted small">
                  {selectedCard.ownerName}님이 만든 목표예요. 함께 읽는 사람은 진행률과 목표 대화를 볼
                  수 있어요.
                </p>
              )}
              <p className="muted small">
                목표 진행률은 읽기표의 완료 장 중 목표 범위에 들어가는 장으로 계산해요. 목표를 바꿔도
                읽기 기록은 그대로예요.
              </p>
            </>
          ) : (
            <div className="empty">
              <p>목표 카드를 고르면 그 목표의 진행률과 범위가 여기에 보여요.</p>
            </div>
          )}
        </section>

        <section className="card panel" aria-labelledby="goal-form" ref={formRef}>
          <div className="panel-head">
            <h2 id="goal-form">{editingId ? "목표 수정" : "새 목표 만들기"}</h2>
            {editingId && (
              <button type="button" className="text-btn" onClick={startNewGoal}>
                새 목표로 바꾸기
              </button>
            )}
          </div>
          <div className="goal-fields">
            <label className="field">
              <span>목표 이름 (선택)</span>
              <input
                type="text"
                maxLength={60}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="이번 달 사복음서 읽기"
              />
            </label>
            <label className="field">
              <span>시작일</span>
              <input
                type="date"
                value={startDate}
                onChange={(event) => setStartDate(event.target.value)}
              />
            </label>
            <label className="field">
              <span>종료일</span>
              <input
                type="date"
                value={endDate}
                onChange={(event) => setEndDate(event.target.value)}
              />
            </label>
          </div>

          <div className="scope-editor" aria-label="읽을 범위 정하기">
            <p className="scope-title">읽을 범위</p>
            {/* 새 목표는 '직접 선택'만 — 기존 목표를 고칠 때만 프리셋을 보여 준다. */}
            {editingId && (
              <div className="seg" role="group" aria-label="읽을 범위 프리셋">
                {PRESET_ORDER.map((key) => (
                  <button
                    key={key}
                    type="button"
                    className={`seg-btn${preset === key ? " active" : ""}`}
                    aria-pressed={preset === key}
                    onClick={() => setPreset(key)}
                  >
                    {PRESET_LABEL[key]}
                  </button>
                ))}
              </div>
            )}

            {preset === "custom" && (
              <div className="scope-custom">
                <div className="scope-select-row" role="group" aria-label="성서 전체 선택">
                  {(["old", "new"] as const).map((testament) => {
                    const allOn = isTestamentAllSelected(testament);
                    return (
                      <button
                        key={testament}
                        type="button"
                        className={`book-check scope-all${allOn ? " on" : ""}`}
                        aria-pressed={allOn}
                        aria-label={`${TESTAMENT_LABEL[testament]} 전체 ${allOn ? "해제" : "선택"}`}
                        onClick={() => toggleTestament(testament)}
                      >
                        {TESTAMENT_LABEL[testament]} 전체 {allOn ? "해제" : "선택"}
                      </button>
                    );
                  })}
                </div>
                <div className="scope-books">
                  {books.length === 0 && (
                    <p className="muted small">성경 목록을 불러오는 중…</p>
                  )}
                  {(["old", "new"] as const).map((testament) => (
                    <div key={testament} className="scope-group">
                      <p className="scope-group-head">{TESTAMENT_LABEL[testament]}</p>
                      <div className="book-check-grid">
                        {books
                          .filter((book) => book.testament === testament)
                          .map((book) => (
                            <button
                              key={book.id}
                              type="button"
                              className={`book-check${selectedBooks.has(book.id) ? " on" : ""}`}
                              aria-pressed={selectedBooks.has(book.id)}
                              aria-label={`${book.name_ko} 선택`}
                              onClick={() => toggleBook(book.id)}
                            >
                              {book.name_ko}
                            </button>
                          ))}
                      </div>
                    </div>
                  ))}
                </div>

                <label className="checkline scope-range-toggle">
                  <input
                    type="checkbox"
                    checked={useRange}
                    onChange={(event) => setUseRange(event.target.checked)}
                  />
                  <span>시작 장 ~ 끝 장 범위로 정하기</span>
                </label>

                {useRange && (
                  <div className="scope-range">
                    <label className="field">
                      <span>시작</span>
                      <select
                        value={rangeStart.book_id}
                        onChange={(event) => {
                          const bookId = event.target.value;
                          setRangeStart({ book_id: bookId, chapter: 1 });
                          setRangeEnd({ book_id: bookId, chapter: 1 });
                        }}
                        aria-label="시작 권"
                      >
                        {books.map((book) => (
                          <option key={book.id} value={book.id}>
                            {book.name_ko}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span>장</span>
                      <select
                        value={rangeStart.chapter}
                        onChange={(event) =>
                          setRangeStart((current) => ({
                            ...current,
                            chapter: Number(event.target.value),
                          }))
                        }
                        aria-label="시작 장"
                      >
                        {chapterOptions(rangeStart.book_id).map((number) => (
                          <option key={number} value={number}>
                            {number}장
                          </option>
                        ))}
                      </select>
                    </label>
                    <span className="scope-range-tilde" aria-hidden="true">
                      ~
                    </span>
                    <label className="field">
                      <span>끝</span>
                      <select
                        value={rangeEnd.book_id}
                        onChange={(event) =>
                          setRangeEnd((current) => ({
                            ...current,
                            book_id: event.target.value,
                          }))
                        }
                        aria-label="끝 권"
                      >
                        {books.map((book) => (
                          <option key={book.id} value={book.id}>
                            {book.name_ko}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span>장</span>
                      <select
                        value={rangeEnd.chapter}
                        onChange={(event) =>
                          setRangeEnd((current) => ({
                            ...current,
                            chapter: Number(event.target.value),
                          }))
                        }
                        aria-label="끝 장"
                      >
                        {chapterOptions(rangeEnd.book_id).map((number) => (
                          <option key={number} value={number}>
                            {number}장
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}
              </div>
            )}

            <p className="scope-preview" aria-live="polite">
              {books.length === 0
                ? "성경 목록을 불러오는 중…"
                : `${preview.label} · 진행률은 이 범위를 기준으로 계산해요.`}
            </p>
          </div>

          {formError && (
            <p className="form-error" role="alert">
              {formError}
            </p>
          )}

          <div className="action-row">
            <button type="button" className="primary-btn" onClick={() => void save()} disabled={saving}>
              {saving ? "저장 중…" : editingId ? "목표 저장" : "새 목표 저장"}
            </button>
            {editingId &&
              (confirmDelete ? (
                <span className="confirm-inline">
                  <button type="button" className="danger-btn" onClick={() => void remove()} disabled={saving}>
                    정말 삭제
                  </button>
                  <button type="button" className="text-btn" onClick={() => setConfirmDelete(false)}>
                    취소
                  </button>
                </span>
              ) : (
                <button type="button" className="text-btn" onClick={() => setConfirmDelete(true)}>
                  목표 삭제
                </button>
              ))}
          </div>
        </section>
      </div>

      <section className="card panel" aria-labelledby="goal-invitations">
        <div className="panel-head">
          <h2 id="goal-invitations">받은 함께 읽기 제안</h2>
          {pendingInvitations.length > 0 && <span className="chip">{pendingInvitations.length}개 기다림</span>}
        </div>

        {invitations.length === 0 ? (
          <p className="muted">
            아직 받은 제안이 없어요. 친구가 함께 읽기를 제안하면 이곳에 나타납니다.
          </p>
        ) : (
          <ul className="invite-list">
            {[...pendingInvitations, ...answeredInvitations].map((invitation) => (
              <li key={invitation.id} className={`invite-row status-${invitation.status}`}>
                <div className="invite-main">
                  <p>
                    <b>{invitation.inviter.display_name}</b>
                    <span className="muted small"> · {formatRelativeTime(invitation.created_at)}</span>
                  </p>
                  <p className="invite-goal">
                    {invitation.goal.title} · {formatKoDate(invitation.goal.start_date)} —{" "}
                    {formatKoDate(invitation.goal.end_date)}
                  </p>
                  {invitation.message && <p className="invite-note">“{invitation.message}”</p>}
                </div>
                {invitation.status === "pending" ? (
                  <div className="invite-actions">
                    <button
                      type="button"
                      className="primary-btn small-btn"
                      onClick={() => void respond(invitation, "accept")}
                      disabled={inviteBusy === invitation.id}
                    >
                      수락
                    </button>
                    <button
                      type="button"
                      className="secondary-btn small-btn"
                      onClick={() => void respond(invitation, "decline")}
                      disabled={inviteBusy === invitation.id}
                    >
                      거절
                    </button>
                  </div>
                ) : (
                  <span className="chip subtle">{STATUS_LABEL[invitation.status] ?? invitation.status}</span>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="muted small">
          제안을 수락해도 서로의 읽기 기록은 바뀌지 않아요. 각자 자기 읽기표로 진행합니다.
        </p>
      </section>

      <section className="card panel" aria-labelledby="goal-together">
        <div className="panel-head">
          <h2 id="goal-together">함께 읽기</h2>
          {participants && (
            <span className="chip subtle">함께 {participants.participants.length + 1}명</span>
          )}
        </div>

        {goals.length === 0 && joinedGoals.length === 0 ? (
          <p className="muted">목표를 먼저 만들면 팔로우로 이어진 친구를 초대할 수 있어요.</p>
        ) : (
          <div className="together-layout">
            <div className="invite-send">
              <h3>친구 초대</h3>
              {!inviteGoal ? (
                <p className="muted small">내 목표를 만들면 함께 읽을 친구를 초대할 수 있어요.</p>
              ) : (
                <>
                  {goals.length > 1 && (
                    <label className="field">
                      <span>초대할 내 목표</span>
                      <select
                        value={inviteGoal.id}
                        onChange={(event) => setInviteGoalId(event.target.value)}
                        aria-label="초대할 내 목표"
                      >
                        {goals.map((goal) => (
                          <option key={goal.id} value={goal.id}>
                            {goal.title}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {inviteCandidates.length === 0 ? (
                    <p className="muted small">
                      아직 함께 읽을 친구가 없어요. 친구들 화면에서 서로 팔로우하면(내가 팔로우한
                      사람도, 나를 팔로우한 사람도) 초대할 수 있어요.
                    </p>
                  ) : (
                    <>
                      <ul className="invitee-list">
                        {inviteCandidates.map(({ user: candidate, relation }) => (
                          <li key={candidate.id}>
                            <label className="checkline">
                              <input
                                type="checkbox"
                                checked={selectedInvitees.has(candidate.id)}
                                onChange={() => toggleInvitee(candidate.id)}
                              />
                              <span>{candidate.display_name}</span>
                              <span className="muted small">
                                {relation} · {roleLabel(candidate.role)}
                              </span>
                            </label>
                          </li>
                        ))}
                      </ul>
                      <label className="field">
                        <span>함께 보낼 한 마디 (선택)</span>
                        <input
                          type="text"
                          maxLength={200}
                          value={inviteMessage}
                          onChange={(event) => setInviteMessage(event.target.value)}
                          placeholder="같이 읽어 볼래?"
                        />
                      </label>
                      <button
                        type="button"
                        className="primary-btn"
                        onClick={() => void sendInvites()}
                        disabled={selectedInvitees.size === 0 || inviteBusy === "send"}
                      >
                        {inviteBusy === "send" ? "보내는 중…" : `제안 보내기 (${selectedInvitees.size}명)`}
                      </button>
                    </>
                  )}
                </>
              )}
            </div>

            <div className="participant-panel">
              <h3>
                참여자 진행 현황 <span className="muted small">7초마다 새로 고침</span>
              </h3>
              {!selectedCard ? (
                <p className="muted small">위에서 목표를 고르면 참여자 현황이 보여요.</p>
              ) : !participants ? (
                <p className="muted small">참여자 정보를 불러오는 중…</p>
              ) : (
                <ul className="participant-list">
                  <li>
                    <div className="participant-name">
                      <b>{participants.owner.display_name}</b>
                      <span className="chip subtle">목표 만든 사람</span>
                    </div>
                    <div className="mini-track wide" aria-hidden="true">
                      <i style={{ width: `${participants.goal.percent}%` }} />
                    </div>
                    <span className="participant-progress">
                      {formatCount(participants.goal.completed_chapters)}/
                      {formatCount(participants.goal.chapters_total)}장 ·{" "}
                      {formatPercent(participants.goal.percent)}
                    </span>
                  </li>
                  {participants.participants.length === 0 ? (
                    <li className="muted small">아직 초대한 사람이 없어요.</li>
                  ) : (
                    participants.participants.map((participant) => (
                      <li key={participant.user.id}>
                        <div className="participant-name">
                          <b>{participant.user.display_name}</b>
                          <span className="chip subtle">
                            {STATUS_LABEL[participant.status] ?? participant.status}
                          </span>
                        </div>
                        <div className="mini-track wide" aria-hidden="true">
                          <i style={{ width: `${participant.percent}%` }} />
                        </div>
                        <span className="participant-progress">
                          {formatCount(participant.completed_chapters)}/
                          {formatCount(participant.chapters_total)}장 ·{" "}
                          {formatPercent(participant.percent)}
                        </span>
                      </li>
                    ))
                  )}
                </ul>
              )}
              <p className="muted small">
                진행률은 목표 범위 안에서 각자 읽은 장으로 계산해요. 남의 기록을 대신 체크할 수는
                없어요.
              </p>
            </div>
          </div>
        )}
      </section>

      <section className="card panel goal-chat" aria-labelledby="goal-chat">
        <div className="panel-head">
          <h2 id="goal-chat">목표 대화</h2>
          {selectedCard && (
            <span className="chip subtle">
              {selectedCard.mine
                ? selectedCard.title
                : `${selectedCard.ownerName}님 · ${selectedCard.title}`}
            </span>
          )}
        </div>

        {!selectedCard ? (
          <p className="muted">목표를 고르면 함께 읽는 사람들과 이곳에서 이야기할 수 있어요.</p>
        ) : (
          <>
            <ul className="goal-chat-body" aria-label="목표 대화 내용">
              {!chat || chat.items.length === 0 ? (
                <li className="muted small">
                  아직 대화가 없어요. 함께 읽는 사람에게 첫 인사를 건네 보세요.
                </li>
              ) : (
                chat.items.map((message) => (
                  <li key={message.id} className={`bubble-row${message.mine ? " mine" : ""}`}>
                    <div className={`bubble${message.mine ? " mine" : ""}`}>
                      {!message.mine && <p className="bubble-author">{message.sender_name}</p>}
                      <p>{message.body}</p>
                    </div>
                    <span className="bubble-time">{formatRelativeTime(message.created_at)}</span>
                  </li>
                ))
              )}
            </ul>
            <form
              className="goal-chat-form"
              onSubmit={(event) => {
                event.preventDefault();
                void sendChat();
              }}
            >
              <input
                type="text"
                value={chatBody}
                maxLength={2000}
                onChange={(event) => setChatBody(event.target.value)}
                placeholder="함께 읽는 사람에게 한마디"
                aria-label="목표 대화 입력"
              />
              <button type="submit" className="primary-btn small-btn" disabled={!chatBody.trim() || sending}>
                {sending ? "보내는 중…" : "보내기"}
              </button>
            </form>
            {chat && chat.members.length > 0 && (
              <p className="muted small">
                참여자 {chat.members.map((member) => member.display_name).join(", ")}
              </p>
            )}
          </>
        )}
      </section>
    </div>
  );
}

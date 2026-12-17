import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";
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
import { useToast } from "../components/Toast";
import { isLegacyDefaultGoal } from "../lib/goals";
import {
  addYearsIso,
  chapterLabel,
  daysLeftText,
  formatCount,
  formatKoDate,
  formatPercent,
  formatRelativeTime,
  parseDate,
  roleLabel,
  todayIso,
} from "../lib/format";
import { tpl, bi } from "../lib/i18n";

/** 참여자 배지 — 2안: 목표를 만든 사람은 '리더', 수락한 참여자는 '멤버'. */
function participantStatusLabel(status: string): string {
  if (status === "owner") return bi("리더", "Leader");
  if (status === "pending") return bi("응답 기다리는 중", "Waiting");
  if (status === "accepted") return bi("멤버", "Member");
  if (status === "declined") return bi("거절함", "Declined");
  if (status === "cancelled") return bi("취소됨", "Canceled");
  return status;
}

/** 받은 제안 카드의 상태 — 초대 쪽에서는 '수락함'으로 적는다(참여자 배지의 '멤버'와 구분). */
function inviteStatusLabel(status: string): string {
  if (status === "pending") return bi("응답 기다리는 중", "Waiting");
  if (status === "accepted") return bi("수락함", "Accepted");
  if (status === "declined") return bi("거절함", "Declined");
  if (status === "cancelled") return bi("취소됨", "Canceled");
  return status;
}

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

/** 목표 카드의 참여자 현황·목표 대화를 새로 읽는 간격(5~10초). */
const POLL_MS = 8000;

/** 카드 안 대화에 보여 줄 최근 메시지 수 — 카드가 길어지지 않게 최근 것만 보여 준다. */
const CHAT_TAIL = 30;

/** 목표 이름을 비우면 붙는 기본 이름. */
const DEFAULT_NEW_TITLE = "";

/** 브라우저가 완성된 날짜로 읽어 주는 값의 모양(YYYY-MM-DD). */
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * 날짜 입력칸 — React 의 value 로 묶지 않는 비제어 입력으로 둔다.
 *
 * 크롬에서 <input type="date"> 에 키보드로 연·월·일을 칠 때는 날짜가 다 채워지기 전까지
 * input.value 가 "" 로 비어 있다. 그때마다 제어 입력(value + onChange)이 다시 그려지면
 * 입력 중이던 칸이 이전 값으로 되돌아가 연도 자리에 숫자가 몰린다(202612-12-16 처럼).
 * 그래서 타이핑 중에는 DOM 이 입력칸을 그대로 들고 있게 두고(완성된 날짜일 때만 state 에 알린다),
 * 저장할 때는 ref 로 실제 값을 읽는다. 날짜를 밖에서 새로 채울 때는 부모가 key 로 입력칸을 새로 만든다.
 */
function DateField({
  label,
  inputRef,
  defaultValue,
  onValidChange,
}: {
  label: string;
  inputRef: RefObject<HTMLInputElement>;
  defaultValue: string;
  onValidChange: (value: string) => void;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="date"
        ref={inputRef}
        defaultValue={defaultValue}
        onChange={(event) => {
          const value = event.currentTarget.value;
          // 아직 덜 친 날짜("")로 다시 그리지 않는다 — 완성된 날짜만 state 에 반영한다.
          if (ISO_DATE_RE.test(value)) onValidChange(value);
        }}
      />
    </label>
  );
}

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
    summary =
      preset === "all"
        ? bi("성경 전체", "Whole Bible")
        : preset === "old"
          ? bi("구약", "Old Testament")
          : bi("신약", "New Testament");
  } else if (range) {
    const startBook = books.find((book) => book.id === range.start.book_id);
    const endBook = books.find((book) => book.id === range.end.book_id);
    const startName = startBook ? bi(startBook.name_ko, startBook.name_en) : "";
    const endName = endBook ? bi(endBook.name_ko, endBook.name_en) : "";
    summary = tpl`${startName} ${range.start.chapter}장 ~ ${endName} ${range.end.chapter}장`;
  } else if (bookCount > 0) {
    // 고른 권을 "외 N권"으로 줄이지 않고 이름을 모두 적는다(정경 순서).
    summary = books
      .filter((book) => ranges.has(book.id))
      .map((book) => bi(book.name_ko, book.name_en))
      .join(" · ");
  }
  return {
    chapters,
    bookCount,
    label: summary ? tpl`${summary} · ${bookCount}권 ${chapters.toLocaleString("ko-KR")}장` : "범위를 골라 주세요",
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
  /** 참 — 내 목표이거나, 이 목표가 참여자 초대를 허용해 내가(멤버) 초대할 수 있다. */
  allowMemberInvite: boolean;
  /** 거짓 — 카드에서 목표 전용 채팅방을 숨긴다. */
  enableChat: boolean;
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
  // 목표 폼은 화면 가운데 팝업(모달)으로 뜨고, 닫기 버튼에 초점을 둔다 — ESC 로도 닫힌다.
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  // 폼 값
  const [title, setTitle] = useState(DEFAULT_NEW_TITLE);
  const [startDate, setStartDate] = useState(todayIso());
  const [endDate, setEndDate] = useState(addYearsIso(1));
  // 날짜 입력칸은 비제어 — 실제 값은 저장할 때 ref 에서 읽고, 밖에서 날짜를 새로 채울 때만 key 로 새로 만든다.
  const startDateRef = useRef<HTMLInputElement>(null);
  const endDateRef = useRef<HTMLInputElement>(null);
  const [dateRev, setDateRev] = useState(0);

  // 목표 범위 — 새 목표는 '직접 선택'만 쓰고, 기존 목표를 고칠 때만 프리셋을 쓴다.
  const [books, setBooks] = useState<Book[]>([]);
  const [preset, setPreset] = useState<Preset>("custom");
  const [selectedBooks, setSelectedBooks] = useState<Set<string>>(new Set());
  const [useRange, setUseRange] = useState(false);
  const [rangeStart, setRangeStart] = useState<RangePoint>({ book_id: "gen", chapter: 1 });
  const [rangeEnd, setRangeEnd] = useState<RangePoint>({ book_id: "gen", chapter: 1 });

  // 목표 설정 — 수락한 참여자(멤버)도 친구를 초대할 수 있는지, 이 목표 전용 채팅방을 열지.
  const [allowMemberInvite, setAllowMemberInvite] = useState(false);
  const [enableChat, setEnableChat] = useState(true);

  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [followers, setFollowers] = useState<UserCard[]>([]);
  const [following, setFollowing] = useState<UserCard[]>([]);
  const [joinedGoals, setJoinedGoals] = useState<JoinedGoal[]>([]);
  const [inviteBusy, setInviteBusy] = useState<string | null>(null);

  // 목표 카드마다 따로 여는 '함께 읽기 제안' 상자 — 어떤 목표의 상자를 열었는지, 고른 사람·한 마디.
  const [inviteOpenFor, setInviteOpenFor] = useState<string | null>(null);
  const [invitePick, setInvitePick] = useState<Record<string, Set<string>>>({});
  const [inviteNote, setInviteNote] = useState<Record<string, string>>({});

  // 목표 카드 안에서 보여 줄 참여자 현황·목표 대화 — 목표별로 따로 담는다(카드마다 자기 것).
  const [board, setBoard] = useState<
    Record<string, { participants: GoalParticipants | null; chat: GoalChat | null }>
  >({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [sendingFor, setSendingFor] = useState<string | null>(null);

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

  // 첫 로드 뒤에는 가장 최근 목표를 골라 둔다.
  // 목표 수정 폼은 카드 안 [목표 수정]이나 위 [＋ 새 목표]를 눌렀을 때만 연다 —
  // 화면 아래에 늘 떠 있던 '목표 수정' 카드는 2026-12-16 요청으로 없앴다.
  useEffect(() => {
    if (loading) return;
    setSelectedId((current) => current ?? goals[0]?.id ?? joinedGoals[0]?.goal.id ?? null);
  }, [goals, joinedGoals, loading]);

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
    setDateRev((rev) => rev + 1);
    setPreset((scope?.preset ?? "all") as Preset);
    setSelectedBooks(new Set(scope?.book_ids ?? []));
    setAllowMemberInvite(goal.allow_member_invite ?? false);
    setEnableChat(goal.enable_chat ?? true);
    if (scope?.start && scope?.end) {
      setUseRange(true);
      setRangeStart({ book_id: scope.start.book_id, chapter: scope.start.chapter });
      setRangeEnd({ book_id: scope.end.book_id, chapter: scope.end.chapter });
    } else {
      setUseRange(false);
    }
  }, [editingId, goals]);

  // 팝업(모달)이 열려 있는 동안 — ESC 로 닫고, 열자마자 닫기 버튼에 초점을 둔다.
  useEffect(() => {
    if (editingId === undefined) return;
    closeButtonRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setEditingId(undefined);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [editingId]);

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
      allowMemberInvite: true,
      enableChat: goal.enable_chat,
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
      allowMemberInvite: Boolean(joined.goal.allow_member_invite),
      enableChat: joined.goal.enable_chat !== false,
    }));
    return [...mine, ...theirs];
  }, [goals, joinedGoals, me]);

  const selectedCard = cards.find((card) => card.id === selectedId) ?? null;

  // 화면에 뜬 목표 카드들 — 참여자 현황과 목표 대화를 카드마다 새로 읽는다.
  const cardKey = cards.map((card) => card.id).join(",");
  // 채팅방이 꺼진 목표는 대화를 읽지 않는다(카드에서도 숨김).
  const chatEnabled = useRef<Record<string, boolean>>({});
  chatEnabled.current = Object.fromEntries(cards.map((card) => [card.id, card.enableChat]));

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

  // 목표 카드마다 참여자 진행 현황 + 목표 대화를 8초마다 새로 읽는다(카드 안에서 바로 보이게).
  useEffect(() => {
    const ids = cardKey ? cardKey.split(",") : [];
    if (ids.length === 0) {
      setBoard({});
      return;
    }
    let cancelled = false;
    const loadBoard = async () => {
      const rows = await Promise.all(
        ids.map(async (id) => {
          try {
            const [progress, messages] = await Promise.all([
              api.getGoalParticipants(id),
              chatEnabled.current[id] === false
                ? Promise.resolve(null)
                : api.getGoalChat(id),
            ]);
            return [id, { participants: progress, chat: messages }] as const;
          } catch {
            /* 폴링 실패는 조용히 넘기고 다음 차례에 다시 시도한다 */
            return null;
          }
        }),
      );
      if (cancelled) return;
      setBoard((current) => {
        const next: typeof current = { ...current };
        for (const row of rows) {
          if (row) next[row[0]] = row[1];
        }
        return next;
      });
    };
    void loadBoard();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadBoard();
    }, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [cardKey]);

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
    setDateRev((rev) => rev + 1);
    setPreset("custom");
    setSelectedBooks(new Set());
    setUseRange(false);
    setRangeStart({ book_id: "gen", chapter: 1 });
    setRangeEnd({ book_id: "gen", chapter: 1 });
    setAllowMemberInvite(false);
    setEnableChat(true);
    setConfirmDelete(false);
    setFormError(null);
  };

  /** 새 목표 만들기로 전환 — 지금 고른 목표를 덮어쓰지 않는다. */
  const startNewGoal = () => {
    resetForm();
    setEditingId(null);
  };

  /** 폼(팝업) 닫기 — 저장하지 않은 입력은 버린다. */
  const closeForm = () => {
    setEditingId(undefined);
    setConfirmDelete(false);
    setFormError(null);
  };

  /** 목표 수정 팝업 열기 — 카드의 [목표 수정] 버튼. */
  const openEdit = (goalId: string) => {
    setSelectedId(goalId);
    setConfirmDelete(false);
    setFormError(null);
    setEditingId(goalId);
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
      // 날짜 입력칸은 비제어라 화면(DOM)에 실제로 들어 있는 값을 읽는다 — 아직 덜 쳤으면 "" 이다.
      const startValue = startDateRef.current?.value ?? startDate;
      const endValue = endDateRef.current?.value ?? endDate;
      if (!startValue || !endValue) {
        setFormError("시작일과 종료일을 모두 입력해 주세요.");
        return;
      }
      if (endValue < startValue) {
        setFormError("종료일은 시작일보다 빠를 수 없어요.");
        return;
      }
      if (preset === "custom" && selectedBooks.size === 0 && !useRange) {
        setFormError("직접 선택에서는 읽을 권이나 장 범위를 하나 이상 골라 주세요.");
        return;
      }
      const payload = {
        title: title.trim() || undefined,
        start_date: startValue,
        end_date: endValue,
        scope: scopePayload(),
        allow_member_invite: allowMemberInvite,
        enable_chat: enableChat,
      };
      if (editingId) {
        const updated = await api.updateGoal(editingId, payload);
        setGoals((current) => current.map((goal) => (goal.id === updated.id ? updated : goal)));
        showToast("목표를 저장했어요.");
      } else {
        const created = await api.createGoal(payload);
        setGoals((current) => [created, ...current]);
        setSelectedId(created.id);
        showToast("새 목표를 만들었어요. 기존 목표는 그대로 남아 있어요.");
      }
      closeForm();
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
      closeForm();
      setSelectedId(next ? next.id : joinedGoals[0]?.goal.id ?? null);
      if (next) setInviteOpenFor(null);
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
          ? tpl`${invitation.inviter.display_name}님의 제안을 수락했어요. 함께 읽어요!`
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

  /** 목표 카드 하나의 참여자 현황만 다시 읽는다(초대·취소 직후). */
  const refreshCard = async (goalId: string) => {
    try {
      const progress = await api.getGoalParticipants(goalId);
      setBoard((current) => ({
        ...current,
        [goalId]: { participants: progress, chat: current[goalId]?.chat ?? null },
      }));
    } catch {
      /* 다음 폴링에서 다시 읽는다 */
    }
  };

  const sendInvites = async (goalId: string) => {
    const picked = [...(invitePick[goalId] ?? [])];
    if (picked.length === 0) return;
    setInviteBusy(goalId);
    try {
      await api.inviteToGoal(goalId, picked, (inviteNote[goalId] ?? "").trim() || undefined);
      setInvitePick((current) => ({ ...current, [goalId]: new Set() }));
      setInviteNote((current) => ({ ...current, [goalId]: "" }));
      setInviteOpenFor(null);
      await refreshCard(goalId);
      setInvitations((await api.getGoalInvitations()).items);
      showToast("함께 읽기 제안을 보냈어요.");
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "제안을 보내지 못했어요.", {
        tone: "error",
      });
    } finally {
      setInviteBusy(null);
    }
  };

  /** 아직 응답하지 않은 제안을 거둔다 — 초대한 사람만 취소할 수 있다. */
  const cancelInvite = async (goalId: string, inviteeId: string, name: string) => {
    setInviteBusy(`cancel:${goalId}:${inviteeId}`);
    try {
      await api.cancelGoalInvitation(goalId, inviteeId);
      await refreshCard(goalId);
      showToast(tpl`${name}님께 보낸 제안을 취소했어요.`);
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "제안을 취소하지 못했어요.", {
        tone: "error",
      });
    } finally {
      setInviteBusy(null);
    }
  };

  const toggleInvitee = (goalId: string, userId: string) => {
    setInvitePick((current) => {
      const set = new Set(current[goalId] ?? []);
      if (set.has(userId)) set.delete(userId);
      else set.add(userId);
      return { ...current, [goalId]: set };
    });
  };

  const sendChat = async (goalId: string) => {
    const body = (drafts[goalId] ?? "").trim();
    if (!body || sendingFor) return;
    setSendingFor(goalId);
    try {
      const message: GoalMessage = await api.sendGoalMessage(goalId, body);
      setDrafts((current) => ({ ...current, [goalId]: "" }));
      setBoard((current) => {
        const previous = current[goalId];
        const items = previous?.chat?.items ?? [];
        return {
          ...current,
          [goalId]: {
            participants: previous?.participants ?? null,
            chat: {
              goal_id: goalId,
              items: [...items, message],
              members: previous?.chat?.members ?? [],
              server_time: message.created_at,
            },
          },
        };
      });
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "메시지를 보내지 못했어요.", {
        tone: "error",
      });
    } finally {
      setSendingFor(null);
    }
  };

  const pendingInvitations = invitations.filter((item) => item.status === "pending");
  const answeredInvitations = invitations.filter((item) => item.status !== "pending");

  const chapterOptions = (bookId: string) => {
    const book = books.find((item) => item.id === bookId);
    const count = book?.chapter_count ?? 1;
    return Array.from({ length: count }, (_, index) => index + 1);
  };

  /**
   * 목표 카드 한 장 — 제목·진행률과 함께 그 목표만의 참여자별 달성률, 목표 전용 채팅방,
   * 친구 초대(함께 읽기 제안)를 카드 안에 모두 담는다. [메시지] 탭의 1:1 대화와는 섞이지 않는다.
   */
  const renderGoalCard = (card: GoalCardModel) => {
    const data = board[card.id];
    const progress = data?.participants ?? null;
    const chat = data?.chat ?? null;
    const picked = invitePick[card.id] ?? new Set<string>();
    const inviteOpen = inviteOpenFor === card.id;
    const messages = chat ? chat.items.slice(-CHAT_TAIL) : [];
    const on = card.id === selectedCard?.id;
    const draft = drafts[card.id] ?? "";
    // 카드 맨 위 퍼센트는 팀 전체(리더 + 수락한 멤버) 달성률의 평균이다.
    const teamPercents = progress
      ? [progress.owner_progress, ...progress.participants.filter((row) => row.status === "accepted")]
      : [];
    const teamPercent = teamPercents.length
      ? Math.round(teamPercents.reduce((sum, row) => sum + row.percent, 0) / teamPercents.length)
      : card.percent;
    // 초대는 목표를 만든 사람과, 초대 권한을 열어 둔 목표의 멤버가 보낼 수 있다.
    const canInvite = card.mine || card.allowMemberInvite;

    return (
      <article
        key={card.id}
        className={`goal-board-card${on ? " on" : ""}`}
        aria-label={tpl`${card.title} 목표`}
      >
        <header className="goal-board-head">
          <div className="goal-board-titlerow">
            <div>
              <span className="chip subtle">
                {card.mine ? "내 목표" : tpl`${card.ownerName}님 목표`}
              </span>
              <h3 className="goal-board-title">{card.title}</h3>
            </div>
            {card.mine && (
              <button type="button" className="text-btn" onClick={() => openEdit(card.id)}>
                목표 수정
              </button>
            )}
          </div>
          <p className="goal-card-scope">{card.scopeLabel}</p>
          <p className="muted small">
            {formatKoDate(card.startDate)} — {formatKoDate(card.endDate)} ·{" "}
            {daysLeftText(card.daysLeft)}
          </p>
          <div className="mini-track" aria-hidden="true">
            <i style={{ width: `${Math.min(100, teamPercent)}%` }} />
          </div>
          <div className="goal-card-figures">
            <span>
              {formatCount(card.completed)}/{formatCount(card.total)}
              {bi("장", " chapters")}
            </span>
            <span className="goal-average">
              <span className="muted small">{bi("팀 평균", "Team avg")}</span>
              <strong>{formatPercent(teamPercent)}</strong>
            </span>
          </div>
        </header>

        <section className="goal-inline" aria-label={tpl`${card.title} 참여자`}>
          <div className="goal-inline-head">
            <h4>함께 읽는 사람</h4>
            <span className="muted small">8초마다 새로 고침</span>
          </div>
          {!progress ? (
            <p className="muted small">참여자 정보를 불러오는 중…</p>
          ) : (
            <ul className="participant-list">
              <li>
                <div className="participant-name">
                  <b>{progress.owner.display_name}</b>
                  <span className="chip subtle">{participantStatusLabel("owner")}</span>
                </div>
                <div className="mini-track wide" aria-hidden="true">
                  <i style={{ width: `${progress.owner_progress.percent}%` }} />
                </div>
                <span className="participant-progress">
                  {formatCount(progress.owner_progress.completed_chapters)}/
                  {formatCount(progress.owner_progress.chapters_total)}
                  {bi("장", " chapters")} · {formatPercent(progress.owner_progress.percent)}
                </span>
              </li>
              {progress.participants.length === 0 ? (
                <li className="muted small">아직 초대한 사람이 없어요.</li>
              ) : (
                progress.participants.map((participant) => (
                  <li key={participant.user.id}>
                    <div className="participant-name">
                      <b>{participant.user.display_name}</b>
                      <span className="chip subtle">
                        {participantStatusLabel(participant.status)}
                      </span>
                    </div>
                    <div className="mini-track wide" aria-hidden="true">
                      <i style={{ width: `${participant.percent}%` }} />
                    </div>
                    <span className="participant-progress">
                      {formatCount(participant.completed_chapters)}/
                      {formatCount(participant.chapters_total)}
                      {bi("장", " chapters")} · {formatPercent(participant.percent)}
                    </span>
                    {participant.status === "pending" &&
                      (card.mine || participant.inviter_id === me?.user.id) && (
                      <button
                        type="button"
                        className="text-btn"
                        onClick={() =>
                          void cancelInvite(
                            card.id,
                            participant.user.id,
                            participant.user.display_name,
                          )
                        }
                        disabled={inviteBusy === `cancel:${card.id}:${participant.user.id}`}
                      >
                        제안 취소
                      </button>
                    )}
                  </li>
                ))
              )}
            </ul>
          )}
        </section>

        {card.enableChat && (
          <section className="goal-inline" aria-label={tpl`${card.title} 목표 대화`}>
          <div className="goal-inline-head">
            <h4>목표 대화</h4>
            {chat && chat.members.length > 0 && (
              <span className="muted small">
                {chat.members.map((member) => member.display_name).join(", ")}
              </span>
            )}
          </div>
          <ul className="goal-chat-body inline" aria-label={tpl`${card.title} 대화 내용`}>
            {messages.length === 0 ? (
              <li className="muted small">
                아직 대화가 없어요. 함께 읽는 사람에게 첫 인사를 건네 보세요.
              </li>
            ) : (
              messages.map((message) => (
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
              void sendChat(card.id);
            }}
          >
            <input
              type="text"
              value={draft}
              maxLength={2000}
              onChange={(event) =>
                setDrafts((current) => ({ ...current, [card.id]: event.target.value }))
              }
              placeholder="함께 읽는 사람에게 한마디"
              aria-label={tpl`${card.title} 대화 입력`}
            />
            <button
              type="submit"
              className="primary-btn small-btn"
              disabled={!draft.trim() || sendingFor === card.id}
            >
              {sendingFor === card.id ? "보내는 중…" : "보내기"}
            </button>
          </form>
        </section>
        )}

        {canInvite && (
          <section className="goal-inline" aria-label={tpl`${card.title} 친구 초대`}>
            <div className="goal-inline-head">
              <h4>함께 읽기 제안</h4>
              <span className="muted small">팔로우로 이어진 친구만</span>
            </div>
            {!inviteOpen ? (
              <button
                type="button"
                className="secondary-btn small-btn"
                onClick={() => setInviteOpenFor(card.id)}
              >
                ＋ 친구 초대
              </button>
            ) : (
              <div className="goal-invite-box">
                {inviteCandidates.length === 0 ? (
                  <p className="muted small">
                    아직 함께 읽을 친구가 없어요. [멤버] 화면에서 서로 팔로우하면(내가 팔로우한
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
                              checked={picked.has(candidate.id)}
                              onChange={() => toggleInvitee(card.id, candidate.id)}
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
                        value={inviteNote[card.id] ?? ""}
                        onChange={(event) =>
                          setInviteNote((current) => ({ ...current, [card.id]: event.target.value }))
                        }
                        placeholder="같이 읽어 볼래?"
                      />
                    </label>
                  </>
                )}
                <div className="action-row">
                  <button
                    type="button"
                    className="primary-btn small-btn"
                    onClick={() => void sendInvites(card.id)}
                    disabled={picked.size === 0 || inviteBusy === card.id}
                  >
                    {inviteBusy === card.id ? "보내는 중…" : tpl`제안 보내기 (${picked.size}명)`}
                  </button>
                  <button type="button" className="text-btn" onClick={() => setInviteOpenFor(null)}>
                    닫기
                  </button>
                </div>
              </div>
            )}
          </section>
        )}
      </article>
    );
  };

  return (
    <div className="page">
      <div className="page-head compact">
        <div>
          <p className="eyebrow">함께 읽기</p>
          <h1>함께 읽기</h1>
          <p className="page-copy">함께 목표를 세우고 성경을 읽어요.</p>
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

      {/* 받은 함께 읽기 제안 — 1건이라도 있으면 맨 위에 두고, 없으면 아예 보이지 않는다. */}
      {invitations.length > 0 && (
        <section className="card panel" aria-labelledby="goal-invitations">
          <div className="panel-head">
            <h2 id="goal-invitations">받은 함께 읽기 제안</h2>
            {pendingInvitations.length > 0 && (
              <span className="chip">{bi(`${pendingInvitations.length}개 기다림`, `${pendingInvitations.length} pending`)}</span>
            )}
          </div>

          <ul className="invite-list">
            {[...pendingInvitations, ...answeredInvitations].map((invitation) => (
              <li key={invitation.id} className={`invite-row status-${invitation.status}`}>
                <div className="invite-main">
                  <p>
                    <b>{invitation.inviter.display_name}</b>
                    <span className="muted small"> · {formatRelativeTime(invitation.created_at)}</span>
                  </p>
                  <p className="invite-goal">
                    <b>{invitation.goal.title}</b>
                    {invitation.goal.scope_label && (
                      <span className="muted"> · {invitation.goal.scope_label}</span>
                    )}
                  </p>
                  <p className="invite-goal muted">
                    {formatKoDate(invitation.goal.start_date)} —{" "}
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
                  <span className="chip subtle">{inviteStatusLabel(invitation.status)}</span>
                )}
              </li>
            ))}
          </ul>
          <p className="muted small">
            제안을 수락해도 서로의 읽기 기록은 바뀌지 않아요. 각자 자기 읽기표로 진행합니다.
          </p>
        </section>
      )}

      <section className="card panel" aria-labelledby="goal-list">
        <div className="panel-head">
          <h2 id="goal-list">함께 읽기</h2>
          <span className="chip subtle">
            내 목표 {goals.length} · 함께 읽는 목표 {joinedGoals.length}
          </span>
        </div>
        <p className="muted small">
          목표 카드마다 참여자별 달성률·목표 대화·친구 초대가 따로 들어 있어요. 목표는 여러 개를
          동시에 둘 수 있고, 각 목표의 대화는 [메시지] 탭의 1:1 대화와 섞이지 않아요.
        </p>

        {loading ? (
          <p className="muted">목표를 불러오는 중…</p>
        ) : cards.length === 0 ? (
          <div className="empty">
            <p>아직 목표가 없어요. [＋ 새 목표]를 눌러 첫 목표를 만들어 보세요.</p>
          </div>
        ) : (
          <div className="goal-board">{cards.map(renderGoalCard)}</div>
        )}
      </section>

      {/* 목표 폼 — [＋ 새 목표]·[목표 수정]을 누르면 화면 가운데 팝업(모달)으로 뜬다. */}
      {editingId !== undefined && (
        <div className="modal-backdrop" onClick={closeForm}>
          <div
            className="card modal goal-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="goal-form"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal-head">
              <div>
                <p className="eyebrow">{bi("함께 읽기", "Reading together")}</p>
                <h2 id="goal-form">{editingId ? "목표 수정" : "새 목표 만들기"}</h2>
              </div>
              <div className="panel-head-actions">
                {editingId && (
                  <button type="button" className="text-btn" onClick={startNewGoal}>
                    새 목표로 바꾸기
                  </button>
                )}
                <button
                  ref={closeButtonRef}
                  type="button"
                  className="icon-btn"
                  onClick={closeForm}
                  aria-label="닫기"
                >
                  ✕
                </button>
              </div>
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
            <DateField
              key={`start-${dateRev}`}
              label="시작일"
              inputRef={startDateRef}
              defaultValue={startDate}
              onValidChange={setStartDate}
            />
            <DateField
              key={`end-${dateRev}`}
              label="종료일"
              inputRef={endDateRef}
              defaultValue={endDate}
              onValidChange={setEndDate}
            />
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
                    const allLabel = bi(
                      `${TESTAMENT_LABEL[testament]} 전체 ${allOn ? "해제" : "선택"}`,
                      `${testament === "old" ? "Old Testament" : "New Testament"} · ${
                        allOn ? "Clear" : "Select"
                      }`,
                    );
                    return (
                      <button
                        key={testament}
                        type="button"
                        className={`book-check scope-all${allOn ? " on" : ""}`}
                        aria-pressed={allOn}
                        aria-label={allLabel}
                        onClick={() => toggleTestament(testament)}
                      >
                        {allLabel}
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
                              aria-label={tpl`${bi(book.name_ko, book.name_en)} 선택`}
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
                            {chapterLabel(number)}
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
                            {chapterLabel(number)}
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
                : tpl`${preview.label} · 진행률은 이 범위를 기준으로 계산해요.`}
            </p>
          </div>

          {/* 목표 설정 — 참여자 초대 권한과 이 목표 전용 채팅방 유무. */}
          <div className="goal-options">
            <p className="scope-title">{bi("목표 설정", "Goal settings")}</p>
            <label className="checkline">
              <input
                type="checkbox"
                checked={allowMemberInvite}
                onChange={(event) => setAllowMemberInvite(event.target.checked)}
              />
              <span>{bi("참여자도 친구를 초대할 수 있게 하기", "Let members invite their friends")}</span>
            </label>
            <p className="muted small">
              {allowMemberInvite
                ? bi(
                    "수락한 참여자(멤버)가 자기 친구를 이 목표에 초대할 수 있어요.",
                    "Accepted members can invite their own friends to this goal.",
                  )
                : bi(
                    "끄면 목표를 만든 사람(리더)만 초대할 수 있어요.",
                    "Off means only the leader can invite people.",
                  )}
            </p>
            <label className="checkline">
              <input
                type="checkbox"
                checked={enableChat}
                onChange={(event) => setEnableChat(event.target.checked)}
              />
              <span>{bi("이 목표 전용 채팅방 열기", "Open a chat room for this goal")}</span>
            </label>
            <p className="muted small">
              {enableChat
                ? bi(
                    "목표 카드에 대화 영역이 함께 보여요.",
                    "The goal card shows a chat area for the team.",
                  )
                : bi(
                    "끄면 목표 카드에서 대화 영역이 보이지 않아요.",
                    "Off hides the chat area on the goal card.",
                  )}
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
          </div>
        </div>
      )}

    </div>
  );
}

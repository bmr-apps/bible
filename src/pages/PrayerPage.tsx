import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, ApiError, isAdmin, setPostHidden } from "../api/client";
import type { PrayerInput, PrayerRequest } from "../api/types";
import { Avatar } from "../components/Avatar";
import { MutedNotice } from "../components/MutedNotice";
import { useAuth } from "../auth/AuthContext";
import { useAdminMode } from "../auth/AdminModeContext";
import { AdminPostMenu } from "../components/AdminPostMenu";
import { useToast } from "../components/Toast";
import { countText, formatRelativeTime } from "../lib/format";
import { personPath } from "../lib/routes";
import { tpl, bi } from "../lib/i18n";
import { displayAuthorName, hiddenLabel } from "../lib/moderation";
import { useBoardSettings } from "../lib/boards";

const MAX_BODY = 1500;
/** 카드에서 접어 보여 주는 길이 — 이보다 길면 '더보기'가 붙는다. */
const PREVIEW_LENGTH = 200;

/**
 * 카드에 보여 줄 글 한 덩어리.
 * 2026-12-17 전에 쓴 글은 제목(title)과 내용(body)이 따로 있어, 제목을 앞줄로 붙여 한 글로 읽히게 한다.
 */
function prayerText(prayer: PrayerRequest): string {
  const title = (prayer.title ?? "").trim();
  const body = (prayer.body ?? "").trim();
  if (!title) return body;
  if (!body) return title;
  if (body.startsWith(title)) return body;
  return `${title}\n${body}`;
}

/** 기도제목 카드의 글 — 200자를 넘는 글만 접어 두고 '더보기 / 접기'를 붙인다. */
function PrayerBody({ text, open, onToggle }: { text: string; open: boolean; onToggle: () => void }) {
  const long = text.length > PREVIEW_LENGTH;
  const shown = long && !open ? `${text.slice(0, PREVIEW_LENGTH).trimEnd()}…` : text;
  return (
    <>
      <p className="meditation-body-full prayer-text">{shown}</p>
      {long && (
        <button type="button" className="text-btn prayer-more" onClick={onToggle}>
          {open ? bi("접기", "Collapse") : bi("더보기", "Read more")}
        </button>
      )}
    </>
  );
}

/** 기도제목 카드의 글쓴이 줄 — 익명 글은 이름을 눌러 그 사람의 읽기표로 갈 수 없다. */
function PrayerAuthor({ prayer, adminMode }: { prayer: PrayerRequest; adminMode: boolean }) {
  const name = displayAuthorName(prayer.author.display_name, prayer.is_anonymous, adminMode);
  const inner = (
    <>
      <Avatar name={name} url={prayer.author.avatar_url} />
      <span className="meditation-author-text">
        <strong>{name}</strong>
        <small className="muted">{formatRelativeTime(prayer.created_at)}</small>
      </span>
    </>
  );
  if (prayer.is_anonymous || !prayer.author.id) {
    return <div className="meditation-author">{inner}</div>;
  }
  return (
    <Link className="meditation-author" to={personPath(prayer.author.id)}>
      {inner}
    </Link>
  );
}

export function PrayerPage() {
  const { me } = useAuth();
  const { showToast } = useToast();
  const boards = useBoardSettings();
  const [items, setItems] = useState<PrayerRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [composerOpen, setComposerOpen] = useState(false);
  const [editing, setEditing] = useState<PrayerRequest | null>(null);
  const [busySupport, setBusySupport] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [busyAnswer, setBusyAnswer] = useState<string | null>(null);
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const [scope, setScope] = useState<"all" | "following">("all");
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  // 관리자는 남의 기도 제목도 지울 수 있다(익명 글의 실제 작성자도 보인다).
  const [admin, setAdmin] = useState(false);
  const { adminMode } = useAdminMode();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.listPrayers();
      setItems(data.items);
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "기도 나눔을 불러오지 못했어요.", {
        tone: "error",
      });
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    let cancelled = false;
    isAdmin()
      .then((value) => {
        if (!cancelled) setAdmin(value);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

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

  const canModerate = me?.user.role === "admin" || admin;

  const toggleOpen = (prayerId: string) => {
    setOpened((current) => {
      const next = new Set(current);
      if (next.has(prayerId)) next.delete(prayerId);
      else next.add(prayerId);
      return next;
    });
  };

  const toggleSupport = async (prayer: PrayerRequest) => {
    if (busySupport) return;
    setBusySupport(prayer.id);
    // 먼저 화면을 바꾸고 서버 응답으로 바로잡는다.
    setItems((current) =>
      current.map((row) =>
        row.id === prayer.id
          ? {
              ...row,
              supported: !row.supported,
              support_count: Math.max(0, row.support_count + (row.supported ? -1 : 1)),
            }
          : row,
      ),
    );
    try {
      const result = await api.togglePrayerSupport(prayer.id);
      setItems((current) =>
        current.map((row) =>
          row.id === prayer.id
            ? { ...row, supported: result.supported, support_count: result.support_count }
            : row,
        ),
      );
    } catch (caught) {
      setItems((current) =>
        current.map((row) =>
          row.id === prayer.id
            ? { ...row, supported: prayer.supported, support_count: prayer.support_count }
            : row,
        ),
      );
      showToast(caught instanceof ApiError ? caught.message : "함께 기도함을 남기지 못했어요.", {
        tone: "error",
      });
    } finally {
      setBusySupport(null);
    }
  };

  const toggleAnswered = async (prayer: PrayerRequest) => {
    if (busyAnswer) return;
    setBusyAnswer(prayer.id);
    try {
      const saved = await api.setPrayerAnswered(prayer.id, !prayer.is_answered);
      setItems((current) => current.map((row) => (row.id === saved.id ? saved : row)));
      showToast(saved.is_answered ? "응답받은 기도로 표시했어요." : "표시를 풀었어요.");
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "표시를 바꾸지 못했어요.", {
        tone: "error",
      });
    } finally {
      setBusyAnswer(null);
    }
  };

  const remove = async (prayerId: string) => {
    if (deleting) return;
    setDeleting(prayerId);
    try {
      await api.deletePrayer(prayerId);
      setItems((current) => current.filter((row) => row.id !== prayerId));
      showToast("기도 제목을 지웠어요.");
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "기도 제목을 지우지 못했어요.", {
        tone: "error",
      });
    } finally {
      setDeleting(null);
      setConfirmDelete(null);
    }
  };

  /** 관리자 모드 — 기도제목 숨기기/숨김 해제. */
  const toggleHidden = async (prayer: PrayerRequest) => {
    try {
      const next = await setPostHidden("prayer", prayer.id, !prayer.is_hidden);
      setItems((current) => current.map((row) => (row.id === prayer.id ? { ...row, is_hidden: next } : row)));
      showToast(
        next
          ? bi("이 기도제목을 숨겼어요. 관리자 모드에서만 보여요.", "Prayer request hidden. Only admin mode shows it now.")
          : bi("이 기도제목을 다시 보이게 했어요.", "Prayer request is visible again."),
      );
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : bi("글을 숨기지 못했어요.", "Couldn't hide the post."), {
        tone: "error",
      });
    }
  };

  const visibleItems = items.filter(
    (prayer) =>
      (adminMode || !prayer.is_hidden) &&
      (scope !== "following" ||
        prayer.mine ||
        (!prayer.is_anonymous && followingIds.has(prayer.author.id))),
  );

  const formOpen = composerOpen || Boolean(editing);

  return (
    <div className="page">
      <div className="page-head compact">
        <div>
          <p className="eyebrow">함께 기도</p>
          <h1>기도 나눔</h1>
          <p className="page-copy">함께 기도할 제목을 나누고 마음으로 동참해요.</p>
        </div>
        <button
          type="button"
          className={formOpen ? "secondary-btn" : "primary-btn"}
          onClick={() => {
            if (formOpen) {
              setComposerOpen(false);
              setEditing(null);
            } else {
              setComposerOpen(true);
            }
          }}
        >
          {formOpen ? "닫기" : "🙏 기도 제목 나누기"}
        </button>
      </div>

      {editing && (
        <PrayerComposer
          initial={editing}
          allowAnonymous={boards.allow_anonymous_prayer}
          onCancel={() => setEditing(null)}
          onDone={(saved) => {
            setItems((current) => current.map((row) => (row.id === saved.id ? saved : row)));
            setEditing(null);
          }}
        />
      )}

      {!editing && composerOpen && (
        <PrayerComposer
          allowAnonymous={boards.allow_anonymous_prayer}
          onDone={(created) => {
            setItems((current) => [created, ...current]);
            setComposerOpen(false);
          }}
          onCancel={() => setComposerOpen(false)}
        />
      )}

      <section className="card panel" aria-label="기도 제목 목록">
        <div className="panel-head">
          <h2>기도 제목</h2>
          <div className="panel-head-actions">
            <div className="seg" role="tablist" aria-label="기도 나눔 보기 범위">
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
            <span className="chip">{countText(visibleItems.length, "requests")}</span>
          </div>
        </div>

        {loading && <p className="muted">불러오는 중…</p>}

        {!loading && items.length === 0 && (
          <div className="empty">
            <div className="coming-mark" aria-hidden="true">
              🙏
            </div>
            <h3>아직 나눈 기도 제목이 없어요</h3>
            <p className="muted">함께 기도하고 싶은 제목을 첫 번째로 남겨 보세요.</p>
          </div>
        )}

        {!loading && items.length > 0 && scope === "following" && visibleItems.length === 0 && (
          <div className="empty">
            <div className="coming-mark" aria-hidden="true">
              ♧
            </div>
            <h3>팔로우한 친구의 기도 제목이 아직 없어요</h3>
            <p className="muted">멤버 화면에서 팔로우하면 그 사람의 기도 제목을 여기 모아 볼 수 있어요.</p>
          </div>
        )}

        <ul className="meditation-list">
          {visibleItems.map((prayer) => (
            <li key={prayer.id}>
              <article className={`prayer-card${prayer.is_answered ? " answered" : ""}`}>
                <header className="meditation-head">
                  <PrayerAuthor prayer={prayer} adminMode={adminMode} />
                  <div className="meditation-badges">
                    {prayer.is_answered && <span className="chip prayer-answered">🌱 응답받음</span>}
                    {prayer.is_anonymous && <span className="chip meditation-private">익명</span>}
                    {prayer.is_hidden && <span className="chip admin-hidden-chip">{hiddenLabel()}</span>}
                    {adminMode && (
                      <AdminPostMenu
                        hidden={prayer.is_hidden}
                        label={bi("기도제목", "Prayer request")}
                        disabled={deleting === prayer.id}
                        onToggleHidden={() => void toggleHidden(prayer)}
                        onDelete={() => void remove(prayer.id)}
                      />
                    )}
                  </div>
                </header>

                <PrayerBody
                  text={prayerText(prayer)}
                  open={opened.has(prayer.id)}
                  onToggle={() => toggleOpen(prayer.id)}
                />

                {prayer.edited && <span className="gratitude-edited">수정함</span>}

                <div className="prayer-foot">
                  <button
                    type="button"
                    className={`prayer-support${prayer.supported ? " on" : ""}`}
                    aria-pressed={prayer.supported}
                    aria-label={tpl`함께 기도했어요 ${prayer.support_count}명`}
                    disabled={busySupport === prayer.id}
                    onClick={() => void toggleSupport(prayer)}
                  >
                    <span aria-hidden="true">🙏</span>
                    함께 기도했어요
                    <b>{prayer.support_count}</b>
                  </button>

                  {(prayer.mine || (canModerate && adminMode)) && (
                    <div className="prayer-actions">
                      {prayer.mine && (
                        <button
                          type="button"
                          className="text-btn"
                          disabled={busyAnswer === prayer.id}
                          onClick={() => void toggleAnswered(prayer)}
                        >
                          {prayer.is_answered ? "응답 표시 풀기" : "응답받음 표시"}
                        </button>
                      )}
                      {prayer.mine && (
                        <button type="button" className="text-btn" onClick={() => setEditing(prayer)}>
                          수정
                        </button>
                      )}
                      <button
                        type="button"
                        className="text-btn danger"
                        onClick={() => setConfirmDelete(prayer.id)}
                      >
                        삭제
                      </button>
                    </div>
                  )}
                </div>

                {confirmDelete === prayer.id && (
                  <div className="gratitude-confirm" role="alertdialog" aria-label="기도 제목 삭제 확인">
                    <span>이 기도 제목을 지울까요?</span>
                    <div className="gratitude-compose-actions">
                      <button type="button" className="text-btn" onClick={() => setConfirmDelete(null)}>
                        취소
                      </button>
                      <button
                        type="button"
                        className="danger-btn"
                        disabled={deleting === prayer.id}
                        onClick={() => void remove(prayer.id)}
                      >
                        {deleting === prayer.id ? "지우는 중…" : "지우기"}
                      </button>
                    </div>
                  </div>
                )}
              </article>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/** 새 기도제목 쓰기 · 고치기 — 제목과 내용을 나누지 않고 한 칸에 적는다. */
function PrayerComposer({
  initial,
  allowAnonymous,
  onDone,
  onCancel,
}: {
  initial?: PrayerRequest | null;
  /** 관리자가 기도 나눔의 익명 작성을 꺼 두었는지 — 끄면 익명 고르는 칸을 숨긴다. */
  allowAnonymous: boolean;
  onDone: (prayer: PrayerRequest) => void;
  onCancel?: () => void;
}) {
  const { showToast } = useToast();
  const { me } = useAuth();
  const muted = Boolean(me?.user.is_muted);
  const [text, setText] = useState(initial ? prayerText(initial) : "");
  const [anonymous, setAnonymous] = useState(initial?.is_anonymous ?? false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!allowAnonymous && !initial) setAnonymous(false);
  }, [allowAnonymous, initial]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving || muted) return;
    const input: PrayerInput = {
      body: text,
      is_anonymous: allowAnonymous ? anonymous : Boolean(initial?.is_anonymous),
    };
    setSaving(true);
    try {
      const saved = initial
        ? await api.updatePrayer(initial.id, input)
        : await api.writePrayer(input);
      showToast(initial ? "기도 제목을 고쳤어요." : "기도 제목을 나눴어요.");
      onDone(saved);
      if (!initial) {
        setText("");
        setAnonymous(false);
      }
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "기도 제목을 저장하지 못했어요.", {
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
        <strong>{initial ? "기도제목 고치기" : "새 기도제목"}</strong>
        <span className="muted small">
          {anonymous
            ? "익명으로 올라가요 — 다른 사람에게 내 이름이 보이지 않아요"
            : allowAnonymous
              ? "별무리 학교 식구 모두에게 보여요"
              : bi("지금은 익명으로 올릴 수 없어 내 이름으로 올라가요", "Anonymous posts are off right now — this shows your name")}
        </span>
      </div>

      <label className="meditation-field">
        <span>기도제목</span>
        <textarea
          value={text}
          maxLength={MAX_BODY}
          rows={6}
          placeholder="함께 기도해 주기를 바라는 마음을 적어 보세요."
          onChange={(event) => setText(event.target.value)}
        />
      </label>

      {allowAnonymous && (
        <label className="checkline">
          <input
            type="checkbox"
            checked={anonymous}
            onChange={(event) => setAnonymous(event.target.checked)}
          />
          <span>익명으로 올리기</span>
        </label>
      )}

      <div className="gratitude-compose-foot">
        <span className="gratitude-counter">
          {bi(`${text.length} / ${MAX_BODY}자`, `${text.length} / ${MAX_BODY} characters`)}
        </span>
        <div className="gratitude-compose-actions">
          {onCancel && (
            <button type="button" className="text-btn" onClick={onCancel} disabled={saving}>
              취소
            </button>
          )}
          <button type="submit" className="primary-btn" disabled={saving || muted || !text.trim()}>
            {saving ? "저장 중…" : initial ? "고치기" : "나누기"}
          </button>
        </div>
      </div>
    </form>
  );
}

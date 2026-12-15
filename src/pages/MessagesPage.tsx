import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type { Conversation, MessageList } from "../api/types";
import { useToast } from "../components/Toast";
import { formatRelativeTime } from "../lib/format";
import { ROUTES } from "../lib/routes";
import { messagePath, personPath } from "../lib/routes";

export function MessagesPage() {
  const { conversationId } = useParams();
  const { showToast } = useToast();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [thread, setThread] = useState<MessageList | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingThread, setLoadingThread] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  const loadConversations = useCallback(async () => {
    setLoadingList(true);
    try {
      const data = await api.getConversations();
      setConversations(data.items);
      setError(null);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "대화 목록을 불러오지 못했어요.");
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    if (!conversationId) {
      setThread(null);
      return;
    }
    let cancelled = false;
    setLoadingThread(true);
    setError(null);
    api
      .getMessages(conversationId)
      .then(async (data) => {
        if (cancelled) return;
        setThread(data);
        try {
          await api.markConversationRead(conversationId);
          window.dispatchEvent(new Event("bmr:unread"));
          await loadConversations();
        } catch {
          /* 읽음 처리 실패는 다음 열람에서 다시 시도한다 */
        }
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setThread(null);
          setError(caught instanceof ApiError ? caught.message : "대화를 불러오지 못했어요.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingThread(false);
      });
    return () => {
      cancelled = true;
    };
  }, [conversationId, loadConversations]);

  useEffect(() => {
    const node = endRef.current;
    // jsdom 등 scrollIntoView가 없는 환경에서는 조용히 넘어간다.
    if (node && typeof node.scrollIntoView === "function") {
      node.scrollIntoView({ block: "end" });
    }
  }, [thread]);

  const send = async (event: FormEvent) => {
    event.preventDefault();
    const body = draft.trim();
    if (!body || !conversationId) return;
    setSending(true);
    try {
      const message = await api.sendMessage(conversationId, body);
      setDraft("");
      setThread((current) =>
        current ? { ...current, items: [...current.items, message] } : current,
      );
      await loadConversations();
      window.dispatchEvent(new Event("bmr:unread"));
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "메시지를 보내지 못했어요.", {
        tone: "error",
      });
    } finally {
      setSending(false);
    }
  };

  const active = conversations.find((item) => item.id === conversationId) ?? null;

  return (
    <div className="page">
      <div className="page-head compact">
        <div>
          <p className="eyebrow">한 줄 응원</p>
          <h1>메시지</h1>
          <p className="page-copy">함께 읽는 친구와 짧은 응원을 나눠 보세요.</p>
        </div>
        <Link className="secondary-btn" to={ROUTES.people}>
          친구 찾기
        </Link>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          <p>{error}</p>
          <button type="button" className="secondary-btn" onClick={() => void loadConversations()}>
            다시 시도
          </button>
        </div>
      )}

      <div className={`messages-layout${conversationId ? " has-thread" : ""}`}>
        <section className="card panel conv-panel" aria-label="대화 목록">
          <div className="panel-head">
            <h2>대화</h2>
            {conversations.some((item) => item.unread_count > 0) && (
              <span className="chip">
                안 읽음{" "}
                {conversations.reduce((sum, item) => sum + item.unread_count, 0)}
              </span>
            )}
          </div>

          {loadingList && <p className="muted">불러오는 중…</p>}

          {!loadingList && conversations.length === 0 && (
            <div className="empty">
              <p>아직 대화가 없어요.</p>
              <p className="muted small">
                친구들 화면에서 마음이 맞는 친구에게 첫 응원을 보내 보세요.
              </p>
              <Link className="primary-btn" to={ROUTES.people}>
                친구 찾기
              </Link>
            </div>
          )}

          <ul className="conv-list">
            {conversations.map((item) => (
              <li key={item.id}>
                <Link
                  to={messagePath(item.id)}
                  className={`conv-item${item.id === conversationId ? " active" : ""}`}
                  aria-current={item.id === conversationId ? "page" : undefined}
                >
                  <span className="avatar" aria-hidden="true">
                    {item.partner.display_name.slice(0, 1) || "별"}
                  </span>
                  <span className="conv-main">
                    <span className="conv-name">
                      {item.partner.display_name}
                      {item.unread_count > 0 && (
                        <span
                          className="badge-unread"
                          aria-label={`읽지 않은 메시지 ${item.unread_count}개`}
                        >
                          {item.unread_count}
                        </span>
                      )}
                    </span>
                    <span className="conv-preview">
                      {item.last_message
                        ? `${item.last_message.mine ? "나: " : ""}${item.last_message.body}`
                        : "아직 메시지가 없어요."}
                    </span>
                  </span>
                  {item.last_message && (
                    <span className="conv-time">{formatRelativeTime(item.last_message.created_at)}</span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section className="card panel thread-panel" aria-label="대화 내용">
          {!conversationId && (
            <div className="empty">
              <div className="coming-mark" aria-hidden="true">
                ✉
              </div>
              <h2>대화를 골라 주세요</h2>
              <p className="muted">왼쪽 목록에서 친구를 누르면 대화가 열려요.</p>
            </div>
          )}

          {conversationId && (
            <>
              <div className="thread-head">
                <Link className="icon-btn" to={ROUTES.messages} aria-label="대화 목록으로">
                  ←
                </Link>
                <div>
                  <strong>{thread?.partner.display_name ?? active?.partner.display_name ?? "대화"}</strong>
                  {active && <p className="muted small">읽지 않은 메시지 {active.unread_count}개</p>}
                </div>
                <Link
                  className="text-link"
                  to={personPath(thread?.partner.id ?? active?.partner.id ?? "")}
                >
                  읽기표
                </Link>
              </div>

              <div className="thread-body" aria-live="polite">
                {loadingThread && <p className="muted">대화를 불러오는 중…</p>}
                {!loadingThread && thread && thread.items.length === 0 && (
                  <p className="muted">첫 메시지를 보내 보세요. 한 줄이면 충분해요.</p>
                )}
                {(thread?.items ?? []).map((message) => (
                  <div key={message.id} className={`bubble-row${message.mine ? " mine" : ""}`}>
                    <div className={`bubble${message.mine ? " mine" : ""}`}>
                      <p>{message.body}</p>
                      <span className="bubble-time">{formatRelativeTime(message.created_at)}</span>
                    </div>
                  </div>
                ))}
                <div ref={endRef} />
              </div>

              <form className="composer" onSubmit={(event) => void send(event)}>
                <label className="sr-only" htmlFor="message-input">
                  메시지 입력
                </label>
                <input
                  id="message-input"
                  type="text"
                  value={draft}
                  maxLength={2000}
                  onChange={(event) => setDraft(event.target.value)}
                  placeholder="짧은 응원을 남겨 보세요"
                  autoComplete="off"
                />
                <button type="submit" className="primary-btn" disabled={sending || !draft.trim()}>
                  {sending ? "보내는 중…" : "보내기"}
                </button>
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

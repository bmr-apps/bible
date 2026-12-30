import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  acknowledgeSafetyAlert,
  acknowledgeSafetyAlerts,
  ApiError,
  clearSafetyLogs,
  deleteSafetyLog,
  getSafetyConfig,
  getSafetyLogs,
  getSafetyServerStatus,
  saveSafetyConfig,
} from "../api/client";
import type { SafetyConfig, SafetyLog, SafetyServerStatus } from "../api/types";
import { bi } from "../lib/i18n";
import { navLabelPair, type NavConfig, type NavKey } from "../lib/nav";
import { ROUTES } from "../lib/routes";
import { useSettings } from "../settings/SettingsContext";
import { useToast } from "./Toast";

/**
 * 관리자 화면(/admin)의 [금칙어 · 안전 필터] 카드.
 *  · 1차 금칙어·우회 패턴 필터 ON/OFF 와 금칙어 목록 직접 추가·삭제(기본 목록으로 되돌리기).
 *  · 2차 AI 문맥 검사 ON/OFF, AI 판정 프롬프트 편집, 서버의 AI 연결 상태.
 *    학교 공용 AI(BMR APPS hub-ai) 토큰이 우선이고, 없으면 OpenAI·Gemini 키를 쓴다.
 *    연결이 없으면 BMR APPS 허브 → 개발자 셀프서비스에서 공용 AI 토큰이나 키를
 *    등록하라고 안내한다(연결이 없어도 1차 필터만으로 동작).
 *  · 차단 로그 — 누가, 어느 게시판에서, 어떤 사유/표현으로 막혔는지 · 지우기.
 */

const CATEGORY_LABELS: Record<string, { ko: string; en: string }> = {
  clean: { ko: "이상 없음", en: "Clean" },
  profanity: { ko: "비속어", en: "Profanity" },
  sexual: { ko: "성적 표현", en: "Sexual" },
  harassment: { ko: "괴롭힘·모욕", en: "Harassment" },
  hate: { ko: "혐오·차별", en: "Hate" },
  spam: { ko: "도배·장난", en: "Spam" },
};

/** 서버(bible.safety_normalize)와 같은 규칙 — 어절별로 한글·영문만 남기고,
 *  연속된 1글자 한글/자모 어절만 이어 붙인다(2글자 이상 어절 사이 공백은 유지). */
function normalizeWord(value: string): string {
  const parts: string[] = [];
  let pending = "";
  for (const raw of value.toLowerCase().split(/\s+/)) {
    const tok = raw.replace(/[^가-힣ㄱ-ㅎㅏ-ㅣa-z]/g, "");
    if (!tok) continue;
    if (tok.length === 1 && /^[가-힣ㄱ-ㅎㅏ-ㅣ]$/.test(tok)) {
      pending += tok;
    } else {
      if (pending) {
        parts.push(pending);
        pending = "";
      }
      parts.push(tok);
    }
  }
  if (pending) parts.push(pending);
  return parts.join(" ");
}

function formatLogTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 자동 숨김된 글을 볼 수 있는 게시판 화면 주소(관리자에게는 숨긴 글도 보인다). */
function boardPath(board: string): string {
  switch (board) {
    case "meditation":
    case "meditation_comment":
      return ROUTES.meditation;
    case "prayer":
      return ROUTES.prayer;
    case "qna_question":
    case "qna_answer":
      return ROUTES.qna;
    case "gratitude":
      return ROUTES.gratitude;
    default:
      return ROUTES.admin;
  }
}

function categoryLabel(category: string): string {
  const label = CATEGORY_LABELS[category];
  return label ? bi(label.ko, label.en) : category;
}

/** 차단 로그의 게시판 이름 — 메뉴 이름(nav_config.labels 우선)을 그대로 따라간다.
 *  예: 기도 나눔 → 함께기도 로 바뀌면 여기에도 함께기도 로 보인다. */
function boardLabel(board: string, nav: NavConfig): string {
  const pair = (key: NavKey) => navLabelPair(nav, key);
  switch (board) {
    case "meditation": {
      const p = pair("meditation");
      return bi(p.ko, p.en);
    }
    case "meditation_comment": {
      const p = pair("meditation");
      return bi(`${p.ko} 댓글`, "Devotion comment");
    }
    case "prayer": {
      const p = pair("prayer");
      return bi(p.ko, p.en);
    }
    case "gratitude": {
      const p = pair("gratitude");
      return bi(p.ko, p.en);
    }
    case "qna_question": {
      const p = pair("qna");
      return bi(`${p.ko} 질문`, `${p.en} question`);
    }
    case "qna_answer": {
      const p = pair("qna");
      return bi(`${p.ko} 답변`, `${p.en} answer`);
    }
    case "goal_message": {
      const p = pair("goal");
      return bi(`${p.ko} 채팅`, "Goal chat");
    }
    case "message": {
      const p = pair("messages");
      return bi(`1:1 ${p.ko}`, "Direct message");
    }
    case "goal": {
      const p = pair("goal");
      return bi(`${p.ko} 제목`, "Goal title");
    }
    case "goal_invitation": {
      const p = pair("goal");
      return bi(`${p.ko} 초대`, "Goal invitation");
    }
    case "profile":
      return bi("닉네임", "Nickname");
    default:
      return board;
  }
}

export function AdminSafetyPanel() {
  const { showToast } = useToast();
  const { navConfig } = useSettings();

  const [saved, setSaved] = useState<SafetyConfig | null>(null);
  const [primary, setPrimary] = useState(true);
  const [aiEnabled, setAiEnabled] = useState(true);
  const [words, setWords] = useState<string[]>([]);
  const [prompt, setPrompt] = useState("");
  const [wordInput, setWordInput] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [status, setStatus] = useState<SafetyServerStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);

  const [logs, setLogs] = useState<SafetyLog[]>([]);
  const [logsLoading, setLogsLoading] = useState(true);
  const [logBusyId, setLogBusyId] = useState<number | null>(null);
  const [clearBusy, setClearBusy] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [ackBusy, setAckBusy] = useState(false);
  const unackAutoHidden = useMemo(
    () => logs.filter((log) => log.auto_hidden && !log.acknowledged).length,
    [logs],
  );

  const applyConfig = (config: SafetyConfig) => {
    setSaved(config);
    setPrimary(config.primary_enabled);
    setAiEnabled(config.ai_enabled);
    setWords(config.banned_words);
    setPrompt(config.ai_prompt);
  };

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      applyConfig(await getSafetyConfig());
    } catch (caught) {
      showToast(
        caught instanceof ApiError
          ? caught.message
          : bi("안전 필터 설정을 불러오지 못했어요.", "Couldn't load the safety filter settings."),
        { tone: "error" },
      );
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  const loadStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      setStatus(await getSafetyServerStatus());
    } finally {
      setStatusLoading(false);
    }
  }, []);

  const loadLogs = useCallback(async () => {
    setLogsLoading(true);
    try {
      setLogs(await getSafetyLogs(100));
    } catch (caught) {
      showToast(
        caught instanceof ApiError
          ? caught.message
          : bi("차단 기록을 불러오지 못했어요.", "Couldn't load the block log."),
        { tone: "error" },
      );
    } finally {
      setLogsLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadConfig();
    void loadStatus();
    void loadLogs();
  }, [loadConfig, loadStatus, loadLogs]);

  const dirty = useMemo(() => {
    if (!saved) return false;
    if (primary !== saved.primary_enabled || aiEnabled !== saved.ai_enabled) return true;
    if (prompt !== saved.ai_prompt) return true;
    if (words.length !== saved.banned_words.length) return true;
    return words.some((word, index) => word !== saved.banned_words[index]);
  }, [saved, primary, aiEnabled, prompt, words]);

  const usingDefaultWords = useMemo(() => {
    if (!saved) return true;
    if (words.length !== saved.default_banned_words.length) return false;
    return words.every((word, index) => word === saved.default_banned_words[index]);
  }, [saved, words]);

  const addWord = () => {
    const raw = wordInput.trim();
    if (!raw) return;
    const norm = normalizeWord(raw).slice(0, 30);
    if (!norm) {
      showToast(
        bi("금칙어는 한글·영문으로 적어 주세요.", "Use Korean or English letters for a banned word."),
        { tone: "error" },
      );
      return;
    }
    if (words.includes(norm)) {
      setWordInput("");
      showToast(bi(`'${norm}'은(는) 이미 목록에 있어요.`, `'${norm}' is already in the list.`));
      return;
    }
    setWords((current) => [...current, norm]);
    setWordInput("");
  };

  const removeWord = (word: string) => {
    setWords((current) => current.filter((item) => item !== word));
  };

  const resetWords = () => {
    if (!saved) return;
    setWords([...saved.default_banned_words]);
  };

  const resetPrompt = () => {
    if (!saved) return;
    setPrompt(saved.default_ai_prompt);
  };

  const save = async () => {
    if (!saved || busy) return;
    setBusy(true);
    try {
      const next = await saveSafetyConfig({
        primary_enabled: primary,
        ai_enabled: aiEnabled,
        banned_words: words,
        ai_prompt: prompt,
      });
      applyConfig(next);
      showToast(bi("금칙어·안전 필터 설정을 저장했어요.", "Safety filter settings saved."));
    } catch (caught) {
      showToast(
        caught instanceof ApiError
          ? caught.message
          : bi("안전 필터 설정을 저장하지 못했어요.", "Couldn't save the safety filter settings."),
        { tone: "error" },
      );
    } finally {
      setBusy(false);
    }
  };

  const removeLog = async (id: number) => {
    if (logBusyId !== null) return;
    setLogBusyId(id);
    try {
      const deleted = await deleteSafetyLog(id);
      if (!deleted) {
        // 지울 기록을 찾지 못했다(이미 지워졌거나 지울 수 없음) — 목록을 다시 읽어 실제 상태를 보여 준다.
        showToast(bi("이미 지워졌거나 찾을 수 없는 기록이에요.", "That entry was already gone."));
        await loadLogs();
        return;
      }
      setLogs((current) => current.filter((item) => item.id !== id));
      window.dispatchEvent(new CustomEvent("bmr:safety-alerts"));
    } catch (caught) {
      showToast(
        caught instanceof ApiError
          ? caught.message
          : bi("차단 기록을 지우지 못했어요.", "Couldn't delete the log entry."),
        { tone: "error" },
      );
    } finally {
      setLogBusyId(null);
    }
  };

  const ackLog = async (id: number) => {
    if (logBusyId !== null) return;
    setLogBusyId(id);
    try {
      await acknowledgeSafetyAlert(id);
      setLogs((current) => current.map((item) => (item.id === id ? { ...item, acknowledged: true } : item)));
      window.dispatchEvent(new CustomEvent("bmr:safety-alerts"));
    } catch (caught) {
      showToast(
        caught instanceof ApiError
          ? caught.message
          : bi("자동 숨김 알림을 확인 처리하지 못했어요.", "Couldn't mark the auto-hide alert as reviewed."),
        { tone: "error" },
      );
    } finally {
      setLogBusyId(null);
    }
  };

  const ackAllLogs = async () => {
    if (ackBusy) return;
    setAckBusy(true);
    try {
      const count = await acknowledgeSafetyAlerts();
      setLogs((current) => current.map((item) => (item.auto_hidden ? { ...item, acknowledged: true } : item)));
      window.dispatchEvent(new CustomEvent("bmr:safety-alerts"));
      showToast(
        count > 0
          ? bi(`자동 숨김 알림 ${count}건을 확인 처리했어요.`, `Marked ${count} auto-hide alerts as reviewed.`)
          : bi("확인할 자동 숨김 알림이 없었어요.", "There were no auto-hide alerts to review."),
      );
    } catch (caught) {
      showToast(
        caught instanceof ApiError
          ? caught.message
          : bi("자동 숨김 알림을 확인 처리하지 못했어요.", "Couldn't mark the auto-hide alerts as reviewed."),
        { tone: "error" },
      );
    } finally {
      setAckBusy(false);
    }
  };

  const clearLogs = async () => {
    if (clearBusy) return;
    setClearBusy(true);
    try {
      const count = await clearSafetyLogs();
      setLogs([]);
      setConfirmClear(false);
      window.dispatchEvent(new CustomEvent("bmr:safety-alerts"));
      showToast(
        count > 0
          ? bi(`차단 기록 ${count}건을 모두 지웠어요.`, `Deleted all ${count} block log entries.`)
          : bi("지울 차단 기록이 없었어요.", "There was no block log to clear."),
      );
    } catch (caught) {
      showToast(
        caught instanceof ApiError
          ? caught.message
          : bi("차단 기록을 모두 지우지 못했어요.", "Couldn't clear the block log."),
        { tone: "error" },
      );
    } finally {
      setClearBusy(false);
    }
  };

  const providerText = statusLoading
    ? bi("확인 중…", "Checking…")
    : !status || !status.ok
      ? bi("서버 함수에 연결하지 못했어요", "Couldn't reach the server function")
      : status.provider === "hub-ai"
        ? bi("학교 공용 AI (BMR APPS hub-ai) 연결됨", "Connected · School shared AI (BMR APPS hub-ai)")
        : status.provider === "openai"
          ? bi("연결됨 · OpenAI (gpt-4o-mini)", "Connected · OpenAI (gpt-4o-mini)")
          : status.provider === "gemini"
            ? bi("연결됨 · Gemini (Gemini Flash)", "Connected · Gemini (Gemini Flash)")
            : bi("API 키 미연결 — 1차 금칙어만 동작", "No API key — rule filter only");

  const providerConnected = Boolean(status?.ok && status.provider);

  return (
    <section className="card panel" aria-label={bi("금칙어 · 안전 필터", "Profanity & AI safety filter")}>
      <div className="panel-head">
        <div>
          <h2>{bi("금칙어 · 안전 필터", "Profanity & AI safety filter")}</h2>
          <p className="muted small">
            {bi(
              "글이 저장되기 전에 1차 금칙어·우회 패턴을 걸러 내고, AI가 연결되어 있으면(학교 공용 AI hub-ai 또는 OpenAI·Gemini 키) 2차 문맥 검사까지 해요. 게시판 글·댓글 6종은 1차만 저장 전에 보고 저장 뒤 AI가 이어서 검사하며, 부적절하면 자동으로 숨기고 관리자에게 알려요(채팅·쪽지·닉네임·목표 제목·초대는 저장 전에 함께 검사).",
              "Filters profanity and disguised patterns before saving, then runs an AI context check when AI is connected (school shared AI hub-ai, or an OpenAI/Gemini key). Posts and comments on the six boards are saved after the rule check only; AI then checks them in the background, hides inappropriate ones automatically, and alerts the admin (chat, messages, nicknames, goal titles and invitations are still checked fully before saving).",
            )}
          </p>
        </div>
        {dirty && <span className="chip subtle">{bi("저장 전", "Unsaved")}</span>}
      </div>

      {loading ? (
        <p className="muted">{bi("불러오는 중…", "Loading…")}</p>
      ) : (
        <div className="admin-form">
          {/* ── 1차 금칙어 필터 ── */}
          <div className="admin-switch-row">
            <label
              className="admin-hide"
              title={bi("1차 금칙어 필터를 켜거나 꺼요.", "Turn the rule-based filter on or off.")}
            >
              <input type="checkbox" checked={primary} onChange={(event) => setPrimary(event.target.checked)} />
              <span className="switch" aria-hidden="true" />
              <span className="admin-hide-label">
                {primary ? bi("1차 금칙어 필터 켜짐", "Rule filter on") : bi("1차 금칙어 필터 꺼짐", "Rule filter off")}
              </span>
            </label>
            <span className="muted small">
              {primary
                ? bi(
                    "비속어·초성 욕설·공백/숫자/특수문자 우회 표현을 저장 직전에 서버에서 막아요.",
                    "Blocks profanity, initial-consonant slang, and disguised spellings on the server before saving.",
                  )
                : bi(
                    "꺼져 있으면 1차 금칙어는 검사하지 않아요(DB 트리거 포함).",
                    "Off, the rule filter (including the database trigger) does not check posts.",
                  )}
            </span>
          </div>

          <div className="settings-field">
            <div className="settings-slider-head">
              <span className="settings-field-label">
                {bi("금칙어 목록", "Banned words")}{" "}
                <span className="muted small">
                  {bi(`${words.length}개`, `${words.length} words`)}
                </span>
              </span>
              <button
                type="button"
                className="text-btn"
                onClick={resetWords}
                disabled={!saved || usingDefaultWords}
              >
                {bi("기본 목록으로 되돌리기", "Restore default list")}
              </button>
            </div>

            <div className="safety-word-form">
              <input
                value={wordInput}
                maxLength={30}
                placeholder={bi("막을 단어를 적고 Enter (예: 씨발)", "Type a word to block and press Enter")}
                aria-label={bi("금칙어 추가", "Add banned word")}
                onChange={(event) => setWordInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    addWord();
                  }
                }}
              />
              <button type="button" className="secondary-btn" onClick={addWord} disabled={!wordInput.trim()}>
                {bi("추가", "Add")}
              </button>
            </div>

            {words.length > 0 ? (
              <ul className="safety-word-list" aria-label={bi("금칙어 목록", "Banned words")}>
                {words.map((word) => (
                  <li key={word} className="safety-word-chip">
                    <span>{word}</span>
                    <button
                      type="button"
                      onClick={() => removeWord(word)}
                      aria-label={bi(`'${word}' 삭제`, `Remove '${word}'`)}
                      title={bi("삭제", "Remove")}
                    >
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted small">
                {bi("목록이 비어 있어요. 단어를 추가하지 않으면 1차 금칙어로 막히는 표현이 없어요.", "The list is empty. With no words, the rule filter blocks nothing.")}
              </p>
            )}
            <p className="settings-note">
              {bi(
                "공백·숫자·특수문자를 끼워 넣은 우회(시1발, 시 발, 씨*발, ㅅ.ㅂ)는 자동으로 펴서 검사해요. 정상 단어 사이의 띄어쓰기(다시 발견)는 그대로 둬서 오탐을 막고, 정상 단어(시발점, 십팔 등)는 예외로 지켜요.",
                "Spaces, digits and symbols inserted to dodge the filter (시1발, 시 발, 씨*발, ㅅ.ㅂ) are normalized before checking, while normal word breaks (다시 발견) are kept to avoid false positives. Normal words such as 시발점 and 십팔 are protected.",
              )}
            </p>
          </div>

          {/* ── 2차 AI 문맥 검사 ── */}
          <div className="admin-switch-row safety-ai-row">
            <label
              className="admin-hide"
              title={bi("2차 AI 문맥 검사를 켜거나 꺼요.", "Turn the AI context check on or off.")}
            >
              <input type="checkbox" checked={aiEnabled} onChange={(event) => setAiEnabled(event.target.checked)} />
              <span className="switch" aria-hidden="true" />
              <span className="admin-hide-label">
                {aiEnabled ? bi("2차 AI 문맥 검사 켜짐", "AI check on") : bi("2차 AI 문맥 검사 꺼짐", "AI check off")}
              </span>
            </label>
            <span className={`chip${providerConnected ? "" : " subtle"}`}>{providerText}</span>
            <button type="button" className="text-btn" onClick={() => void loadStatus()} disabled={statusLoading}>
              {bi("연결 상태 다시 보기", "Check again")}
            </button>
          </div>

          {status?.ok && !status.provider && (
            <p className="settings-note safety-key-note">
              {bi(
                "2차 AI 문맥 검사를 쓰려면 BMR APPS 허브 → 내 서비스 → 이 앱 → 앱 정보 → 개발자 셀프서비스에서 공용 AI(🤖 앱 AI) 토큰 BIBLE_AI_TOKEN 을 발급(또는 BIBLE_MAIL_TOKEN 사용)하거나 함수 비밀값 BIBLE_OPENAI_API_KEY · BIBLE_GEMINI_API_KEY 를 등록해 주세요. 연결이 없어도 글 등록은 막지 않고 1차 금칙어 필터만 동작해요.",
                "To use the AI context check, issue the shared AI token BIBLE_AI_TOKEN (or use BIBLE_MAIL_TOKEN) or register the function secrets BIBLE_OPENAI_API_KEY / BIBLE_GEMINI_API_KEY in BMR APPS hub → My services → this app → App info → developer self-service. Without a connection, posting still works and only the rule filter runs.",
              )}
            </p>
          )}

          <label className="meditation-field">
            <span>{bi("AI 판정 프롬프트", "AI moderation prompt")}</span>
            <textarea
              value={prompt}
              maxLength={6000}
              rows={9}
              onChange={(event) => setPrompt(event.target.value)}
              aria-label={bi("AI 판정 프롬프트", "AI moderation prompt")}
            />
          </label>
          <div className="admin-actions">
            <button
              type="button"
              className="text-btn"
              onClick={resetPrompt}
              disabled={!saved || prompt === saved.default_ai_prompt}
            >
              {bi("기본 프롬프트로 되돌리기", "Restore default prompt")}
            </button>
            <span className="muted small">
              {bi(
                "차단 기준(비속어·성적 표현·괴롭힘·혐오·자해·도배)과 허용 기준(신앙 고민·성경 질문·솔직한 고백)을 적어 두면 그대로 AI에 전달돼요.",
                "The blocking and allowing criteria written here are sent to the AI as-is.",
              )}
            </span>
          </div>

          <div className="admin-actions">
            <button type="button" className="primary-btn" onClick={() => void save()} disabled={!dirty || busy}>
              {busy ? bi("저장하는 중…", "Saving…") : bi("저장", "Save")}
            </button>
            {dirty && (
              <span className="muted small">
                {bi("저장을 눌러야 모든 사용자에게 반영돼요.", "Press Save to apply it for everyone.")}
              </span>
            )}
          </div>

          {/* ── 차단 로그 ── */}
          <div className="safety-log-head">
            <div className="settings-slider-head">
              <span className="settings-field-label">
                {bi("차단 로그", "Block log")}{" "}
                <span className="muted small">{bi(`${logs.length}건`, `${logs.length} entries`)}</span>
              </span>
              <div className="admin-actions safety-log-actions">
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => {
                    void loadLogs();
                    void loadStatus();
                  }}
                  disabled={logsLoading}
                >
                  {bi("새로고침", "Refresh")}
                </button>
                {confirmClear ? (
                  <>
                    <button type="button" className="text-btn" onClick={() => setConfirmClear(false)} disabled={clearBusy}>
                      {bi("취소", "Cancel")}
                    </button>
                    <button
                      type="button"
                      className="danger-btn"
                      onClick={() => void clearLogs()}
                      disabled={clearBusy}
                    >
                      {clearBusy ? bi("지우는 중…", "Clearing…") : bi("정말 모두 지우기", "Yes, clear all")}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="text-btn"
                    onClick={() => setConfirmClear(true)}
                    disabled={logs.length === 0 || logsLoading}
                  >
                    {bi("모두 지우기", "Clear all")}
                  </button>
                )}
              </div>
            </div>
          </div>

          {unackAutoHidden > 0 && (
            <div className="safety-alert-banner" role="status">
              <div>
                <strong>
                  {bi(`🤖 AI 자동 숨김 미확인 ${unackAutoHidden}건`, `🤖 ${unackAutoHidden} unreviewed AI auto-hides`)}
                </strong>
                <p className="muted small">
                  {bi(
                    "AI가 부적절하다고 판정해 자동으로 숨긴 글·댓글이 있어요. 아래 기록에서 해당 게시판으로 가 숨김을 풀거나 삭제할 수 있어요.",
                    "AI judged these posts or comments inappropriate and hid them automatically. Open the board from the log below to restore or delete them.",
                  )}
                </p>
              </div>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => void ackAllLogs()}
                disabled={ackBusy}
              >
                {ackBusy
                  ? bi("처리하는 중…", "Marking…")
                  : bi("모두 확인 처리", "Mark all reviewed")}
              </button>
            </div>
          )}

          {logsLoading ? (
            <p className="muted">{bi("차단 기록을 불러오는 중…", "Loading the block log…")}</p>
          ) : logs.length === 0 ? (
            <p className="muted small">{bi("차단 기록이 없어요.", "No blocked attempts yet.")}</p>
          ) : (
            <ul className="safety-log-list">
              {logs.map((log) => (
                <li key={log.id} className="safety-log-row">
                  <div className="safety-log-top">
                    <strong>{log.user_name || bi("알 수 없음", "Unknown")}</strong>
                    <span className="chip subtle">{boardLabel(log.board, navConfig)}</span>
                    <span className="chip subtle">{log.source === "ai" ? "AI" : bi("금칙어", "Rule")}</span>
                    {log.auto_hidden && (
                      <span className="chip safety-auto-chip">
                        {log.acknowledged
                          ? bi("자동 숨김", "Auto-hidden")
                          : bi("자동 숨김 · 미확인", "Auto-hidden · New")}
                      </span>
                    )}
                    <span className="chip subtle">{categoryLabel(log.category)}</span>
                    <time className="muted small safety-log-time" dateTime={log.created_at}>
                      {formatLogTime(log.created_at)}
                    </time>
                    {log.auto_hidden && !log.acknowledged && (
                      <button
                        type="button"
                        className="text-btn safety-log-ack"
                        onClick={() => void ackLog(log.id)}
                        disabled={logBusyId === log.id}
                      >
                        {bi("확인", "Mark reviewed")}
                      </button>
                    )}
                    <button
                      type="button"
                      className="icon-btn safety-log-delete"
                      onClick={() => void removeLog(log.id)}
                      disabled={logBusyId === log.id}
                      aria-label={bi("이 차단 기록 지우기", "Delete this log entry")}
                      title={bi("지우기", "Delete")}
                    >
                      ✕
                    </button>
                  </div>
                  <p className="safety-log-reason">
                    {log.matched ? `${bi("표현", "Match")}: ${log.matched}` : ""}
                    {log.matched && log.reason ? " · " : ""}
                    {log.reason || ""}
                    {log.field ? ` (${log.field})` : ""}
                  </p>
                  {log.excerpt && <p className="safety-log-excerpt">“{log.excerpt}”</p>}
                  {log.auto_hidden && log.target_id && (
                    <p className="safety-log-target">
                      <Link className="text-btn" to={boardPath(log.board)}>
                        {bi("게시판에서 이 글 보기 · 숨김 풀기 / 삭제", "View this post on the board · restore or delete")}
                      </Link>
                      <span className="muted small"> · {bi("관리자 모드에서 숨김 배지가 보여요", "Shown with a hidden badge in admin mode")}</span>
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

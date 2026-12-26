import { useState } from "react";
import { ApiError, exportAdminDbBackup } from "../api/client";
import { bi, tpl } from "../lib/i18n";
import { useToast } from "./Toast";

/**
 * 관리자 화면(/admin)의 [데이터 · 전체 DB 백업] 카드.
 *  · 관리자만 bible 스키마의 모든 표를 JSON 파일 하나로 내려받는다(서버 함수 bible-fn GET /admin/export).
 *  · 설정의 '내 기록 내려받기 (JSON)'은 내 reading_completions·gratitude_entries 만 담지만,
 *    이 백업은 전체 사용자의 기록·게시글·설정·안전 필터 로그까지 담는다.
 *  · 서버 함수도 같은 관리자 기준(bible.is_admin)으로 다시 확인한다 — 비로그인 401 · 비관리자 403.
 */
const BACKUP_TABLES = [
  "profiles",
  "books",
  "reading_completions",
  "goals",
  "goal_invitations",
  "goal_messages",
  "follows",
  "conversations",
  "conversation_members",
  "messages",
  "gratitude_entries",
  "legacy_imports",
  "meditation_posts",
  "meditation_comments",
  "meditation_likes",
  "cheers",
  "prayer_requests",
  "prayer_supports",
  "qna_questions",
  "qna_answers",
  "qna_answer_likes",
  "app_config",
  "admin_members",
  "safety_logs",
  "documents",
];

export function AdminBackupPanel() {
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const download = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setSummary(null);
    try {
      const data = await exportAdminDbBackup();
      const tableNames = Object.keys(data.counts ?? {});
      const totalRows = tableNames.reduce((sum, name) => sum + (Number(data.counts[name]) || 0), 0);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = tpl`별무리성경읽기-전체DB백업-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      const message = tpl`총 ${tableNames.length}개 테이블 · ${totalRows.toLocaleString("ko-KR")}행 저장 완료`;
      setSummary(message);
      showToast(message);
    } catch (caught) {
      const message =
        caught instanceof ApiError
          ? caught.message
          : bi("전체 DB 백업을 만들지 못했어요.", "Couldn't create the full DB backup.");
      setError(message);
      showToast(message, { tone: "error" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card panel admin-backup-panel" aria-label={bi("데이터 · 전체 DB 백업", "Data · Full DB backup")}>
      <div className="panel-head">
        <div>
          <h2>{bi("데이터 · 전체 DB 백업", "Data · Full DB backup")}</h2>
          <p className="muted small">
            {bi(
              "관리자만 — 이 앱(bible 스키마)의 모든 표를 JSON 파일 하나로 내려받아요. 설정의 '내 기록 내려받기'와 달리 전체 사용자의 기록이 들어 있어요.",
              "Admins only — download every table in this app's bible schema as one JSON file. Unlike the personal export in Settings, it includes everyone's records.",
            )}
          </p>
        </div>
        {busy && <span className="chip subtle">{bi("만드는 중…", "Preparing…")}</span>}
      </div>

      <details>
        <summary className="muted small">
          {tpl`포함 표 ${BACKUP_TABLES.length}개 보기`}
        </summary>
        <p className="muted small admin-backup-table-names">{BACKUP_TABLES.join(" · ")}</p>
      </details>

      <p className="settings-note">
        {bi(
          "개인 묵상·기도·쪽지·익명 글과 작성자 정보가 모두 들어 있어요. 내려받은 파일은 안전한 곳에 보관하고 공유하지 마세요.",
          "Contains private devotions, prayers, messages, anonymous posts, and author details. Keep the file safe and don't share it.",
        )}
      </p>

      <div className="admin-actions">
        <button type="button" className="primary-btn" onClick={() => void download()} disabled={busy}>
          {busy
            ? bi("전체 DB 백업 만드는 중…", "Preparing the full backup…")
            : bi("전체 DB 내려받기 (JSON)", "Download full DB (JSON)")}
        </button>
        {busy && (
          <span className="muted small">
            {bi("표를 모두 읽는 동안 조금 걸려요. 이 창을 닫지 마세요.", "Reading every table takes a moment. Keep this window open.")}
          </span>
        )}
      </div>

      {summary && (
        <p className="muted small admin-backup-result" role="status">
          {summary}
        </p>
      )}
      {error && (
        <div className="alert alert-error" role="alert">
          <p>{error}</p>
        </div>
      )}
    </section>
  );
}

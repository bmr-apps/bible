import { useEffect, useRef, useState, type CSSProperties } from "react";
import { api, ApiError } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { READER_FONTS, READER_SIZES, readerPx } from "../lib/settings";
import { useDialogDrag } from "../lib/useDialogDrag";
import { useSettings } from "../settings/SettingsContext";
import { tpl } from "../lib/i18n";

/** 미리보기에 보여 줄 짧은 구절 — 개역개정 시편 23:1 */
const PREVIEW = {
  label: "시편 23:1",
  number: "1",
  text: "여호와는 나의 목자시니 내게 부족함이 없으리로다",
};

/**
 * 첫 로그인 웰컴 설정 — 테마·본문 글씨체·글자 크기를 그 자리에서 골라 보고 시작한다.
 * 고른 값은 설정 화면과 같은 저장소(이 브라우저)에 바로 저장되고, 미리보기 박스가 즉시 따라온다.
 * 다 고르면 Layout 이 `bible:onboarded` 를 남겨 다시 뜨지 않는다.
 */
export function WelcomeDialog({ open, onDone }: { open: boolean; onDone: () => void }) {
  const { settings, themes, setTheme, setReader, resetSettings, siteDisplay } = useSettings();
  const { me, refreshMe } = useAuth();
  const primaryRef = useRef<HTMLButtonElement | null>(null);
  // 위쪽 인사말(제목 줄)을 끌어 창을 옮긴다 — 테마를 고르며 배경까지 함께 보려고.
  const drag = useDialogDrag(open);
  // 닉네임은 선택 — 적고 시작하면 그 이름으로, 비워 두면 성명 그대로 시작한다.
  const [nickname, setNickname] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Esc 로 닫을 때도 방금 적은 닉네임을 저장하려고 최신 start 함수를 담아 둔다.
  const startRef = useRef<(withDefaults: boolean) => void>(() => {});

  useEffect(() => {
    if (!open) return;
    primaryRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      // Esc 로도 닫는다. 이때는 지금 고른 설정 그대로 시작한다(다음 로그인에 또 뜨지 않게).
      if (event.key === "Escape") startRef.current(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;

  /** 시작하기 — 적어 둔 닉네임이 있으면 먼저 DB에 저장하고 창을 닫는다. */
  const start = async (withDefaults: boolean) => {
    if (saving) return;
    const next = nickname.trim().slice(0, 20);
    if (withDefaults) resetSettings();
    // 비워 두었을 때는 기존 닉네임을 지우지 않고 그대로 시작한다(처음 로그인이면 원래 null).
    if (next && next !== (me?.user.nickname ?? "")) {
      setSaving(true);
      setError(null);
      try {
        await api.patchMe({ nickname: next });
        await refreshMe();
      } catch (caught) {
        // 저장이 안 되면 알려 주고 이 화면에 머문다 — 비워 두고 다시 시작해도 된다.
        setSaving(false);
        setError(
          caught instanceof ApiError
            ? caught.message
            : "닉네임을 저장하지 못했어요. 비워 두고 시작한 뒤 설정에서 다시 정할 수 있어요.",
        );
        return;
      }
      setSaving(false);
    }
    onDone();
  };
  startRef.current = (withDefaults: boolean) => void start(withDefaults);

  const themeName = themes.find((item) => item.id === settings.theme)?.name ?? "Sage";
  const fontName = READER_FONTS.find((item) => item.id === settings.reader.font)?.name ?? "기본 명조";
  const sizeName = READER_SIZES.find((item) => item.id === settings.reader.size)?.name ?? "보통";

  return (
    <div className="modal-backdrop welcome-backdrop">
      <div
        ref={drag.dialogRef}
        className={`card modal welcome-modal draggable${drag.dragging ? " is-dragging" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="welcome-title"
        aria-describedby="welcome-copy"
      >
        <div className="welcome-hero modal-drag-handle" ref={drag.handleRef} {...drag.handleProps}>
          <div className="welcome-mark" aria-hidden="true">
            ✧
          </div>
          <p className="eyebrow">처음 오셨네요</p>
          <h2 id="welcome-title">별무리 성경읽기에 오신 것을 환영해요 ✨</h2>
          <p className="welcome-copy" id="welcome-copy">
            나만의 스타일로 먼저 꾸며 볼까요? 고르는 대로 아래 미리보기가 바로 바뀌어요.
          </p>
          <p className="welcome-drag-hint">
            <span aria-hidden="true">⠿</span> 이 창을 끌어 옮겨 볼 수 있어요
          </p>
        </div>

        <section className="welcome-section" aria-labelledby="welcome-theme">
          <h3 id="welcome-theme">테마</h3>
          <div className="welcome-theme-grid" role="radiogroup" aria-label="테마 선택">
            {themes.map((theme) => {
              const selected = settings.theme === theme.id;
              return (
                <button
                  key={theme.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`welcome-theme${selected ? " selected" : ""}`}
                  title={theme.desc}
                  onClick={() => setTheme(theme.id)}
                >
                  <span className={`theme-preview ${theme.id}`} aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                  <strong>{theme.name}</strong>
                </button>
              );
            })}
          </div>
        </section>

        <section className="welcome-section" aria-labelledby="welcome-font">
          <h3 id="welcome-font">본문 글씨체</h3>
          <div className="welcome-font-grid" role="radiogroup" aria-label="본문 글씨체">
            {READER_FONTS.map((font) => {
              const selected = settings.reader.font === font.id;
              return (
                <button
                  key={font.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`welcome-font${selected ? " selected" : ""}`}
                  onClick={() => setReader({ font: font.id })}
                >
                  <span className={`welcome-font-sample font-${font.id}`} aria-hidden="true">
                    {font.sample}
                  </span>
                  <strong>{font.name}</strong>
                </button>
              );
            })}
          </div>
        </section>

        <section className="welcome-section" aria-labelledby="welcome-size">
          <h3 id="welcome-size">본문 글자 크기</h3>
          <div className="seg welcome-seg" role="radiogroup" aria-label="본문 글자 크기">
            {READER_SIZES.map((size) => (
              <button
                key={size.id}
                type="button"
                role="radio"
                aria-checked={settings.reader.size === size.id}
                className={`seg-btn${settings.reader.size === size.id ? " active" : ""}`}
                onClick={() => setReader({ size: size.id })}
              >
                {size.name}
              </button>
            ))}
          </div>
        </section>

        <section className="welcome-section" aria-labelledby="welcome-nickname">
          <h3 id="welcome-nickname">닉네임 (선택)</h3>
          {siteDisplay.allowNickname ? (
            <>
              <p className="welcome-nick-copy">
                닉네임을 설정하시겠습니까? 설정하면 홈 화면에서 닉네임으로 불러 드리고, 멤버 목록엔
                '닉네임(성명)'으로 보여요. 비워 두면 성명 그대로 표시됩니다.
              </p>
              <input
                type="text"
                className="welcome-nick-input"
                value={nickname}
                maxLength={20}
                placeholder={me?.user.display_name ? tpl`예: ${me.user.display_name}` : "예: 바로"}
                aria-label="닉네임 (선택)"
                onChange={(event) => setNickname(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void start(false);
                }}
              />
            </>
          ) : (
            <p className="welcome-nick-copy">
              관리자가 닉네임 사용을 꺼 두어 본명으로 표시돼요.
            </p>
          )}
          {error && (
            <p className="welcome-nick-copy" role="alert">
              {error}
            </p>
          )}
        </section>

        <section className="welcome-preview" aria-label="고른 설정 미리보기">
          <p className="welcome-preview-label">{PREVIEW.label} · 미리보기</p>
          <div className="welcome-preview-card">
            <p
              className="welcome-preview-verse"
              style={{ "--welcome-preview-size": `${readerPx(settings.reader.size)}px` } as CSSProperties}
            >
              <span className="welcome-preview-num" aria-hidden="true">
                {PREVIEW.number}
              </span>
              <span className="welcome-preview-text">{PREVIEW.text}</span>
            </p>
          </div>
          <p className="welcome-preview-meta">
            {themeName} · {fontName} · {sizeName}
          </p>
        </section>

        <div className="welcome-actions">
          <button
            type="button"
            className="secondary-btn"
            onClick={() => void start(true)}
            disabled={saving}
          >
            기본값으로 시작
          </button>
          <button
            ref={primaryRef}
            type="button"
            className="primary-btn"
            onClick={() => void start(false)}
            disabled={saving}
          >
            {saving ? "저장 중…" : "이 설정으로 시작하기"}
          </button>
        </div>
        <p className="welcome-note muted small">
          고른 설정은 이 브라우저에 저장돼요. 나중에 설정에서 언제든 바꿀 수 있어요.
        </p>
      </div>
    </div>
  );
}

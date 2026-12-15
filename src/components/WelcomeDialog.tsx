import { useEffect, useRef, type CSSProperties } from "react";
import { READER_FONTS, READER_SIZES, THEMES, readerPx } from "../lib/settings";
import { useSettings } from "../settings/SettingsContext";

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
  const { settings, setTheme, setReader, resetSettings } = useSettings();
  const primaryRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    primaryRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      // Esc 로도 닫는다. 이때는 지금 고른 설정 그대로 시작한다(다음 로그인에 또 뜨지 않게).
      if (event.key === "Escape") onDone();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onDone]);

  if (!open) return null;

  const themeName = THEMES.find((item) => item.id === settings.theme)?.name ?? "Sage Green";
  const fontName = READER_FONTS.find((item) => item.id === settings.reader.font)?.name ?? "기본 명조";
  const sizeName = READER_SIZES.find((item) => item.id === settings.reader.size)?.name ?? "보통";

  return (
    <div className="modal-backdrop welcome-backdrop">
      <div
        className="card modal welcome-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="welcome-title"
        aria-describedby="welcome-copy"
      >
        <div className="welcome-hero">
          <div className="welcome-mark" aria-hidden="true">
            ✧
          </div>
          <p className="eyebrow">처음 오셨네요</p>
          <h2 id="welcome-title">별무리 성경읽기에 오신 것을 환영해요 ✨</h2>
          <p className="welcome-copy" id="welcome-copy">
            나만의 스타일로 먼저 꾸며 볼까요? 고르는 대로 아래 미리보기가 바로 바뀌어요.
          </p>
        </div>

        <section className="welcome-section" aria-labelledby="welcome-theme">
          <h3 id="welcome-theme">테마</h3>
          <div className="welcome-theme-grid" role="radiogroup" aria-label="테마 선택">
            {THEMES.map((theme) => {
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
              {PREVIEW.text}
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
            onClick={() => {
              resetSettings();
              onDone();
            }}
          >
            기본값으로 시작
          </button>
          <button ref={primaryRef} type="button" className="primary-btn" onClick={onDone}>
            이 설정으로 시작하기
          </button>
        </div>
        <p className="welcome-note muted small">
          고른 설정은 이 브라우저에 저장돼요. 나중에 설정에서 언제든 바꿀 수 있어요.
        </p>
      </div>
    </div>
  );
}

import { useCallback, useEffect, useState } from "react";
import { ApiError, getSiteDisplayConfig, saveSiteDisplayConfig } from "../api/client";
import { bi } from "../lib/i18n";
import {
  CARD_OPACITY,
  DEFAULT_SITE_DISPLAY,
  applyCardOpacity,
  clampCardOpacity,
  normalizeSiteDisplay,
  setSiteDisplay,
  siteDisplay,
  type SiteDisplayConfig,
} from "../lib/site-display";
import { useToast } from "./Toast";

/**
 * 관리자 화면(/admin)의 [사이트 표시 설정] 카드.
 *  · 닉네임 사용 — 끄면 앱 전체가 닉네임 대신 본명(성명)으로 보여 준다.
 *    저장해 둔 닉네임 값은 지우지 않아 다시 켜면 그대로 돌아온다.
 *  · 테마 카드 배경 불투명도(50~100%) — 슬라이더를 움직이면 이 화면에 바로 미리 보이고,
 *    저장하면 모든 테마·모든 사용자의 카드에 함께 적용된다. '테마 기본값'은 테마마다
 *    정한 기본 알파(tokens.css 의 --card-alpha)를 쓰는 상태다.
 */
export function AdminSiteDisplayPanel() {
  const { showToast } = useToast();

  const [saved, setSaved] = useState<SiteDisplayConfig>(DEFAULT_SITE_DISPLAY);
  const [allow, setAllow] = useState(true);
  const [opacity, setOpacity] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const loaded = await getSiteDisplayConfig();
      const norm = normalizeSiteDisplay(loaded);
      setSaved(norm);
      setAllow(norm.allowNickname);
      setOpacity(norm.cardOpacity);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // 저장하지 않고 화면을 떠나면, 미리 보기로 바꿔 둔 불투명도를 저장된 값으로 되돌린다.
  useEffect(() => {
    return () => applyCardOpacity(siteDisplay().cardOpacity);
  }, []);

  const dirty = allow !== saved.allowNickname || opacity !== saved.cardOpacity;

  /** 슬라이더·기본값 단추 — 이 화면에만 먼저 입혀 본다(저장 전). */
  const previewOpacity = (next: number | null) => {
    const value = clampCardOpacity(next);
    setOpacity(value);
    applyCardOpacity(value);
  };

  const resetDraft = () => {
    setAllow(saved.allowNickname);
    setOpacity(saved.cardOpacity);
    applyCardOpacity(saved.cardOpacity);
  };

  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const next = await saveSiteDisplayConfig(allow, opacity);
      const norm = normalizeSiteDisplay(next);
      setSaved(norm);
      setAllow(norm.allowNickname);
      setOpacity(norm.cardOpacity);
      setSiteDisplay(norm);
      // 열려 있는 다른 화면(설정 창·홈 인사·멤버 목록)도 바로 다시 읽게 한다.
      window.dispatchEvent(new Event("bmr:site-display"));
      showToast(
        bi("사이트 표시 설정을 저장했어요. 모든 사용자 화면에 반영돼요.", "Saved for everyone."),
      );
    } catch (caught) {
      showToast(
        caught instanceof ApiError
          ? caught.message
          : bi("사이트 표시 설정을 저장하지 못했어요.", "Couldn't save the setting."),
        { tone: "error" },
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card panel" aria-label={bi("사이트 표시 설정", "Site display")}>
      <div className="panel-head">
        <div>
          <h2>{bi("사이트 표시 설정", "Site display")}</h2>
          <p className="muted small">
            {bi(
              "닉네임 사용 여부와 테마 카드의 배경 불투명도를 모든 사용자에게 함께 적용해요.",
              "Nickname use and theme card opacity, applied for everyone.",
            )}
          </p>
        </div>
        {dirty && <span className="chip subtle">{bi("저장 전", "Unsaved")}</span>}
      </div>

      {loading ? (
        <p className="muted">{bi("불러오는 중…", "Loading…")}</p>
      ) : (
        <>
          <ul className="admin-board-list">
            <li className="admin-board-row">
              <span className="admin-board-name">{bi("닉네임 사용", "Nicknames")}</span>
              <label
                className="admin-hide"
                title={bi(
                  "끄면 모든 화면이 닉네임 대신 본명으로 보여요.",
                  "When off, every screen shows real names instead.",
                )}
              >
                <input
                  type="checkbox"
                  checked={allow}
                  onChange={(event) => setAllow(event.target.checked)}
                />
                <span className="switch" aria-hidden="true" />
                <span className="admin-hide-label">
                  {allow ? bi("닉네임 사용", "Nicknames on") : bi("본명만", "Real names")}
                </span>
              </label>
            </li>
          </ul>
          <p className="settings-note">
            {allow
              ? bi(
                  "켜면 홈 인사와 멤버 목록에 닉네임(성명)으로 보여요.",
                  "On, the home greeting and member list use nicknames.",
                )
              : bi(
                  "관리자가 닉네임 사용을 꺼 두어 본명으로 표시돼요. 저장해 둔 닉네임은 지우지 않아 다시 켜면 그대로 돌아와요.",
                  "Nicknames are off, so real names show everywhere. Saved nicknames are kept and come back when you turn it on.",
                )}
          </p>

          <div className="settings-field">
            <div className="settings-slider-head">
              <span className="settings-field-label">
                {bi("테마 카드 배경 불투명도", "Theme card opacity")}
              </span>
              <span className="settings-slider-value">
                {opacity === null ? bi("테마 기본값", "Theme default") : `${opacity}%`}
              </span>
            </div>
            <input
              type="range"
              className="settings-range"
              min={CARD_OPACITY.min}
              max={CARD_OPACITY.max}
              step={CARD_OPACITY.step}
              value={opacity ?? CARD_OPACITY.def}
              aria-label={bi("테마 카드 배경 불투명도", "Theme card opacity")}
              aria-valuetext={
                opacity === null ? bi("테마 기본값", "Theme default") : `${opacity}%`
              }
              onChange={(event) => previewOpacity(Number(event.target.value))}
            />
            <div className="settings-range-scale" aria-hidden="true">
              <span>{CARD_OPACITY.min}% {bi("많이 비침", "more see-through")}</span>
              <span>{CARD_OPACITY.max}% {bi("불투명", "solid")}</span>
            </div>
            <p className="settings-note">
              {bi(
                "낮출수록 테마 배경 그림이 카드 뒤로 더 비쳐 보여요. 설정·안내 창처럼 가려야 하는 창은 그대로 불투명해요.",
                "Lower values let the theme artwork show through the cards. Dialogs stay solid.",
              )}
            </p>
          </div>

          <div className="admin-actions">
            <button type="button" className="primary-btn" onClick={() => void save()} disabled={!dirty || busy}>
              {busy ? bi("저장하는 중…", "Saving…") : bi("저장", "Save")}
            </button>
            <button type="button" className="secondary-btn" onClick={resetDraft} disabled={busy || !dirty}>
              {bi("되돌리기", "Revert")}
            </button>
            <button
              type="button"
              className="secondary-btn"
              onClick={() => previewOpacity(null)}
              disabled={busy || opacity === null}
            >
              {bi("테마 기본값", "Theme default")}
            </button>
            {dirty && (
              <span className="muted small">
                {bi(
                  "지금 화면에는 미리 보기로 바로 적용돼요. 저장을 눌러야 모든 사용자에게 반영돼요.",
                  "Previewed here now. Press Save to apply it for everyone.",
                )}
              </span>
            )}
          </div>
        </>
      )}
    </section>
  );
}

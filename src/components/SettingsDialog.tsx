import { Fragment, useEffect, useRef, useState } from "react";
import { api, ApiError } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { useToast } from "../components/Toast";
import { Avatar } from "./Avatar";
import {
  APP_VERSION,
  NOTIFY_ITEMS,
  READER_FONTS,
  READER_LINE,
  READER_SIZES,
  type NotifyId,
} from "../lib/settings";
import { useDialogDrag } from "../lib/useDialogDrag";
import { useSettings } from "../settings/SettingsContext";
import { navLabel } from "../lib/nav";
import { tpl } from "../lib/i18n";

type Permission = "granted" | "denied" | "default" | "unsupported";

function currentPermission(): Permission {
  if (typeof Notification === "undefined") return "unsupported";
  return Notification.permission as Permission;
}

function permissionText(permission: Permission): string {
  if (permission === "granted") return "브라우저 알림이 켜져 있어요";
  if (permission === "denied") return "브라우저에서 이 사이트 알림을 막고 있어요";
  if (permission === "default") return "아직 브라우저 알림을 허용하지 않았어요";
  return "이 브라우저는 알림을 지원하지 않아요";
}

type ToggleProps = {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  desc?: string;
};

function Toggle({ checked, onChange, label, desc }: ToggleProps) {
  return (
    <label className="settings-toggle">
      <span className="settings-toggle-text">
        <strong>{label}</strong>
        {desc && <small>{desc}</small>}
      </span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="switch" aria-hidden="true" />
    </label>
  );
}

export function SettingsDialog({
  open,
  onClose,
  onEditAvatar,
}: {
  open: boolean;
  onClose: () => void;
  /** 설정 창에서 프로필 사진 고르기 창을 연다. */
  onEditAvatar?: () => void;
}) {
  const { settings, themes, setTheme, setLanguage, setReader, setNotify, setReminderTime, setShowSidebarGoal, resetSettings, siteDisplay, navConfig } =
    useSettings();
  const { me, refreshMe, logout } = useAuth();
  const { showToast } = useToast();
  const closeRef = useRef<HTMLButtonElement | null>(null);
  // 제목 줄을 끌어 창을 옮긴다 — 뒤에 비치는 테마를 가리지 않고 옆으로 치워 볼 수 있게.
  const drag = useDialogDrag(open);
  const [permission, setPermission] = useState<Permission>(currentPermission);
  const [exporting, setExporting] = useState(false);
  const [savingHide, setSavingHide] = useState(false);
  const [savingShowBooks, setSavingShowBooks] = useState(false);
  const [nickname, setNickname] = useState("");
  const [savingNickname, setSavingNickname] = useState(false);
  // 부모가 매번 새 함수를 넘겨도 창이 다시 그려질 때마다 초점이 튀지 않게 ref 로 본다.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  // 설정 창을 열 때마다 지금 저장된 닉네임으로 입력칸을 맞춘다.
  useEffect(() => {
    if (!open) return;
    setNickname(me?.user.nickname ?? "");
  }, [open, me?.user.nickname]);

  if (!open) return null;

  const askPermission = async () => {
    if (typeof Notification === "undefined") {
      showToast("이 브라우저는 알림을 지원하지 않아요.", { tone: "error" });
      return;
    }
    try {
      const result = (await Notification.requestPermission()) as Permission;
      setPermission(result);
      showToast(
        result === "granted"
          ? "브라우저 알림을 켰어요. 앱을 열어 둔 동안 새 소식을 알려 드려요."
          : "브라우저 알림을 쓰지 않아요. 앱 안의 알림 표시는 그대로 쓸 수 있어요.",
      );
    } catch {
      showToast("브라우저 알림을 켜지 못했어요.", { tone: "error" });
    }
  };

  const exportData = async () => {    if (exporting) return;
    setExporting(true);
    try {
      const data = await api.exportMyData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = tpl`별무리성경읽기-백업-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      showToast(
        tpl`읽은 장 ${data.completions.length.toLocaleString("ko-KR")}개 · 감사 ${data.gratitude.length.toLocaleString("ko-KR")}개를 내보냈어요.`,
      );
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "기록을 내보내지 못했어요.", {
        tone: "error",
      });
    } finally {
      setExporting(false);
    }
  };

  /** 팔로우·팔로잉 수 감추기 — 바로 DB 에 저장하고 내 정보를 다시 읽어 화면에 맞춘다. */
  const toggleHideFollowCounts = async (next: boolean) => {
    if (savingHide) return;
    setSavingHide(true);
    try {
      await api.patchMe({ hide_follow_counts: next });
      await refreshMe();
      showToast(
        next
          ? "팔로우·팔로잉 수를 비공개로 바꿨어요. 다른 사람에게는 숫자 대신 '비공개'로 보여요."
          : "팔로우·팔로잉 수를 다시 보여 줘요.",
      );
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "설정을 저장하지 못했어요.", {
        tone: "error",
      });
    } finally {
      setSavingHide(false);
    }
  };

  /** 66권 완독 표시 — 읽기표 위 카드에 66권 현황을 보일지. 내 프로필에 저장한다. */
  const toggleShowCompletedBooks = async (next: boolean) => {
    if (savingShowBooks) return;
    setSavingShowBooks(true);
    try {
      await api.patchMe({ show_completed_books: next });
      await refreshMe();
      showToast(
        next
          ? `66권 완독 현황을 ${navLabel(navConfig, "checklist")} 위에 표시해요. 다른 사람이 내 ${navLabel(navConfig, "checklist")}를 볼 때도 함께 보여요.`
          : "66권 완독 현황을 숨겼어요.",
      );
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "설정을 저장하지 못했어요.", {
        tone: "error",
      });
    } finally {
      setSavingShowBooks(false);
    }
  };

  /** 닉네임 저장 — 비우면 null 로 되돌려 홈·멤버 목록에 성명으로 보인다. */
  const saveNickname = async () => {
    if (savingNickname) return;
    const next = nickname.trim().slice(0, 20);
    if (next === (me?.user.nickname ?? "")) {
      showToast(next ? "닉네임이 이미 저장되어 있어요." : "닉네임을 아직 정하지 않았어요. 성명으로 보여요.");
      return;
    }
    setSavingNickname(true);
    try {
      await api.patchMe({ nickname: next || null });
      await refreshMe();
      showToast(
        next
          ? tpl`닉네임을 '${next}'(으)로 저장했어요. 홈에서는 '${next}님'으로 불러 드려요.`
          : "닉네임을 비웠어요. 홈 화면과 멤버 목록에 성명으로 보여요.",
      );
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "닉네임을 저장하지 못했어요.", {
        tone: "error",
      });
    } finally {
      setSavingNickname(false);
    }
  };

  return (
    <div className="modal-backdrop settings-backdrop" onClick={onClose}>
      <div
        ref={drag.dialogRef}
        className={`card modal settings-modal draggable${drag.dragging ? " is-dragging" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label="앱 설정"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-head modal-drag-handle" ref={drag.handleRef} {...drag.handleProps}>
          <div>
            <p className="eyebrow">
              앱 설정
              <span className="modal-drag-hint" aria-hidden="true">
                ⠿ 끌어서 옮기기
              </span>
            </p>
            <h2>설정</h2>
          </div>
          <button ref={closeRef} type="button" className="icon-btn" onClick={onClose} aria-label="닫기">
            ✕
          </button>
        </div>

        <div className="settings-body">
          <section className="settings-section" aria-labelledby="settings-theme">
            <div className="settings-head">
              <h3 id="settings-theme">테마</h3>
              <span className="muted small">이 브라우저에 저장돼요</span>
            </div>
            <div className="theme-grid" role="radiogroup" aria-label="테마 선택">
              {themes.map((theme) => {
                const selected = settings.theme === theme.id;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={`theme-card${selected ? " selected" : ""}`}
                    onClick={() => setTheme(theme.id)}
                  >
                    <span className={`theme-preview ${theme.id}`} aria-hidden="true">
                      <i />
                      <i />
                      <i />
                    </span>
                    <span className="theme-text">
                      <strong>{theme.name}</strong>
                      <small>{theme.desc}</small>
                    </span>
                    {selected && (
                      <span className="theme-check" aria-hidden="true">
                        ✓
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          <section className="settings-section" aria-labelledby="settings-sidebar">
            <div className="settings-head">
              <h3 id="settings-sidebar">사이드바</h3>
              <span className="muted small">이 브라우저에 저장돼요</span>
            </div>
            <Toggle
              checked={settings.showSidebarGoal}
              onChange={setShowSidebarGoal}
              label={`진행 중인 ${navLabel(navConfig, "goal")} 표시`}
              desc="끄면 왼쪽 사이드바 아래 목표·진행률 카드가 숨겨져요"
            />
          </section>

          <section className="settings-section" aria-labelledby="settings-language">
            <div className="settings-head">
              <h3 id="settings-language">언어</h3>
              <span className="muted small">언어를 바꾸면 화면을 새로 고쳐요</span>
            </div>
            <div className="seg settings-seg" role="radiogroup" aria-label="화면 언어">
              <button
                type="button"
                role="radio"
                aria-checked={settings.language === "ko"}
                className={`seg-btn${settings.language === "ko" ? " active" : ""}`}
                onClick={() => setLanguage("ko")}
              >
                한국어
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={settings.language === "en"}
                className={`seg-btn${settings.language === "en" ? " active" : ""}`}
                onClick={() => setLanguage("en")}
              >
                English
              </button>
            </div>
          </section>

          <section className="settings-section" aria-labelledby="settings-reader">
            <div className="settings-head">
              <h3 id="settings-reader">{`${navLabel(navConfig, "read")} 화면`}</h3>
            </div>
            <div className="settings-field">
              <span className="settings-field-label">기본 글자 크기</span>
              <div className="seg settings-seg" role="radiogroup" aria-label="기본 글자 크기">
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
            </div>
            <div className="settings-field">
              <span className="settings-field-label">본문 글씨체</span>
              <div className="font-grid" role="radiogroup" aria-label="본문 글씨체">
                {READER_FONTS.map((font) => {
                  const selected = settings.reader.font === font.id;
                  return (
                    <button
                      key={font.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={`font-card${selected ? " selected" : ""}`}
                      onClick={() => setReader({ font: font.id })}
                    >
                      <span className={`font-sample font-${font.id}`} aria-hidden="true">
                        {font.sample}
                      </span>
                      <span className="font-text">
                        <strong>{font.name}</strong>
                        <small>{font.desc}</small>
                      </span>
                      {selected && (
                        <span className="font-check" aria-hidden="true">
                          ✓
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="settings-field">
              <div className="settings-slider-head">
                <span className="settings-field-label">본문 줄간격</span>
                <span className="settings-slider-value">
                  {settings.reader.lineHeight.toFixed(2)}x
                </span>
              </div>
              <input
                type="range"
                className="settings-range"
                min={READER_LINE.min}
                max={READER_LINE.max}
                step={READER_LINE.step}
                value={settings.reader.lineHeight}
                aria-label="본문 줄간격"
                aria-valuetext={tpl`${settings.reader.lineHeight.toFixed(2)}배`}
                onChange={(event) => setReader({ lineHeight: Number(event.target.value) })}
              />
              <div className="settings-range-scale" aria-hidden="true">
                <span>{READER_LINE.min.toFixed(1)}x 촘촘하게</span>
                <span>{READER_LINE.max.toFixed(1)}x 넉넉하게</span>
              </div>
            </div>
          </section>

          <section className="settings-section" aria-labelledby="settings-notify">
            <div className="settings-head">
              <h3 id="settings-notify">알림</h3>
              <span className="muted small">카테고리별로 켜고 꺼요</span>
            </div>
            {NOTIFY_ITEMS.map((item) => {
              // 알림 카테고리 이름도 사이드바 메뉴 이름을 그대로 따라간다(관리자가 바꾼 이름 포함).
              const notifyName =
                item.id === "reminder"
                  ? `오늘의 ${navLabel(navConfig, "read")} 리마인더`
                  : item.id === "gratitude"
                    ? navLabel(navConfig, "gratitude")
                    : item.id === "meditation"
                      ? navLabel(navConfig, "meditation")
                      : item.id === "prayer"
                        ? navLabel(navConfig, "prayer")
                        : item.id === "qna"
                          ? navLabel(navConfig, "qna")
                          : item.id === "goal"
                            ? `${navLabel(navConfig, "goal")} 초대`
                            : item.id === "message"
                              ? `1:1 ${navLabel(navConfig, "messages")}`
                              : item.name;
              return (
              <Fragment key={item.id}>
                <Toggle
                  checked={settings.notify[item.id as NotifyId]}
                  onChange={(next) => setNotify(item.id as NotifyId, next)}
                  label={notifyName}
                  desc={item.desc}
                />
                {/* 리마인더 시각은 그 항목 바로 아래에 둔다 — 목록 끝으로 내려가면 찾기 어렵다. */}
                {item.id === "reminder" && (
                  <div className="settings-row">
                    <div className="settings-toggle-text">
                      <strong>리마인더 시각</strong>
                      <small>이 시각이 지나면 하루 한 번 알려 드려요</small>
                    </div>
                    <input
                      type="time"
                      className="settings-time"
                      aria-label="리마인더 시각"
                      value={settings.reminderTime}
                      disabled={!settings.notify.reminder}
                      onChange={(event) => setReminderTime(event.target.value || "20:00")}
                    />
                  </div>
                )}
              </Fragment>
              );
            })}

            <div className="settings-row">
              <div className="settings-toggle-text">
                <strong>브라우저 알림</strong>
                <small>{permissionText(permission)}</small>
              </div>
              {permission === "granted" ? (
                <span className="chip">허용됨</span>
              ) : (
                <button type="button" className="secondary-btn" onClick={() => void askPermission()}>
                  알림 허용
                </button>
              )}
            </div>
            <p className="settings-note">
              이 앱은 켜 둔 동안에만 소식을 알려 드려요(백그라운드 푸시 서버가 없어요). 위에서 끈
              카테고리는 앱 안의 알림 표시와 브라우저 알림 모두에서 함께 빠져요.
            </p>
          </section>

          <section className="settings-section" aria-labelledby="settings-data">
            <div className="settings-head">
              <h3 id="settings-data">데이터 · 백업</h3>
            </div>
            <p className="muted small">
              {`내 읽기 기록과 ${navLabel(navConfig, "gratitude")} 기록을 JSON 파일로 내려받아 둘 수 있어요. 서버 기록은 그대로 남아요.`}
            </p>
            <button
              type="button"
              className="secondary-btn settings-action"
              onClick={() => void exportData()}
              disabled={exporting}
            >
              {exporting ? "내보내는 중…" : "내 기록 내려받기 (JSON)"}
            </button>
          </section>

          <section className="settings-section" aria-labelledby="settings-profile">
            <div className="settings-head">
              <h3 id="settings-profile">내 프로필</h3>
            </div>
            {siteDisplay.allowNickname ? (
              <div className="settings-field settings-nickname">
                <div className="settings-slider-head">
                  <span className="settings-field-label">닉네임</span>
                  <span className="muted small">{nickname.trim().length}/20자</span>
                </div>
                <div className="settings-nick-row">
                  <input
                    type="text"
                    className="settings-nick-input"
                    value={nickname}
                    maxLength={20}
                    placeholder={me?.user.display_name ?? "예: 바로"}
                    aria-label="닉네임"
                    onChange={(event) => setNickname(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") void saveNickname();
                    }}
                  />
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => void saveNickname()}
                    disabled={savingNickname}
                  >
                    {savingNickname ? "저장 중…" : "저장"}
                  </button>
                </div>
                <p className="settings-note">
                  설정하면 홈 화면에서 닉네임으로 불러 드리고, 멤버 목록엔 '닉네임(성명)'으로
                  보여요. 비워 두면 성명 그대로 표시됩니다.
                </p>
              </div>
            ) : (
              <div className="settings-field settings-nickname">
                <div className="settings-slider-head">
                  <span className="settings-field-label">닉네임</span>
                </div>
                <p className="settings-note">
                  관리자가 닉네임 사용을 꺼 두어 본명으로 표시돼요.
                </p>
              </div>
            )}
            <div className="settings-row">
              <div className="settings-avatar-row">
                <Avatar name={me?.user.display_name ?? "별"} url={me?.user.avatar_url ?? null} />
                <div className="settings-toggle-text">
                  <strong>프로필 사진</strong>
                  <small>{`사이드바·회원 목록·${navLabel(navConfig, "meditation")}에 함께 보여요`}</small>
                </div>
              </div>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => onEditAvatar?.()}
                disabled={!onEditAvatar}
              >
                사진 바꾸기
              </button>
            </div>
            <Toggle
              checked={Boolean(me?.user.hide_follow_counts)}
              onChange={(next) => void toggleHideFollowCounts(next)}
              label="팔로우·팔로잉 수 숨기기"
              desc="켜면 다른 사람에게 숫자 대신 '비공개'로 보여요 (내 화면은 그대로)"
            />
            <Toggle
              checked={Boolean(me?.user.show_completed_books)}
              onChange={(next) => void toggleShowCompletedBooks(next)}
              label="66권 완독 표시"
              desc={`켜면 ${navLabel(navConfig, "checklist")} 위 카드에 N / 66권 완독 현황과 66권 칩을 보여요 (다른 사람이 볼 때도 같아요)`}
            />
          </section>

          <section className="settings-section" aria-labelledby="settings-about">
            <div className="settings-head">
              <h3 id="settings-about">계정 · 앱 정보</h3>
            </div>
            <dl className="settings-about">
              <div>
                <dt>로그인 계정</dt>
                <dd>{me?.user.email ?? "-"}</dd>
              </div>
              <div>
                <dt>이름</dt>
                <dd>{me?.user.display_name ?? "-"}</dd>
              </div>
              {siteDisplay.allowNickname && (
                <div>
                  <dt>닉네임</dt>
                  <dd>{me?.user.nickname ?? "설정 안 함(성명으로 표시)"}</dd>
                </div>
              )}
              <div>
                <dt>앱 버전</dt>
                <dd>{APP_VERSION}</dd>
              </div>
            </dl>
            <p className="settings-note">
              성경 본문: 성경전서 개역개정 ⓒ (재)대한성서공회, 성경전서 새번역 ⓒ
              (재)대한성서공회. 별무리학교 안에서만 쓰는 앱이에요.
            </p>
            <div className="settings-row">
              <button type="button" className="text-btn" onClick={resetSettings}>
                설정 기본값으로
              </button>
              <button type="button" className="secondary-btn" onClick={() => void logout()}>
                로그아웃
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

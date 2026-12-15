import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { AVATAR_PRESETS, Avatar, presetValue } from "./Avatar";
import { useToast } from "./Toast";
import { fileToAvatarDataUrl } from "../lib/image";

/**
 * 프로필 사진 바꾸기 — 올린 사진(160×160 정사각으로 잘라 압축)·기본 프리셋 그림·이니셜 되돌리기.
 * 고른 값은 저장할 때 profiles.avatar_url 에 들어가고, 앱의 모든 아바타가 그 값을 함께 본다.
 */
export function AvatarDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { me, refreshMe } = useAuth();
  const { showToast } = useToast();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const [value, setValue] = useState<string | null>(me?.user.avatar_url ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 로그인한 구글 계정의 사진 — 있으면 '구글 사진으로' 되돌리기를 함께 보여 준다.
  const [googleUrl, setGoogleUrl] = useState<string | null>(null);

  const saved = me?.user.avatar_url ?? null;
  // 부모가 매번 새 함수를 넘겨도 고른 사진이 되돌아가지 않도록, 닫기 함수는 ref 로만 본다.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // 창을 열 때만 저장된 사진으로 맞춘다(고르는 도중에는 건드리지 않는다).
  useEffect(() => {
    if (!open) return;
    setValue(me?.user.avatar_url ?? null);
    setError(null);
    void api
      .myGoogleAvatar()
      .then((url) => setGoogleUrl(url))
      .catch(() => setGoogleUrl(null));
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open || !me) return null;

  const name = me.user.display_name;

  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      setValue(await fileToAvatarDataUrl(file));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "사진을 읽지 못했어요.");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.patchMe({ avatar_url: value });
      await refreshMe();
      showToast(value ? "프로필 사진을 바꿨어요." : "프로필 사진을 기본 이니셜로 되돌렸어요.");
      onClose();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "프로필 사진을 저장하지 못했어요.");
    } finally {
      setBusy(false);
    }
  };

  const changed = value !== saved;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="card modal avatar-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="avatar-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-head">
          <div>
            <p className="eyebrow">내 프로필</p>
            <h2 id="avatar-title">프로필 사진</h2>
          </div>
          <button ref={closeRef} type="button" className="icon-btn" onClick={onClose} aria-label="닫기">
            ✕
          </button>
        </div>

        <div className="avatar-preview">
          <Avatar name={name} url={value} large />
          <div className="avatar-preview-text">
            <strong>{name}</strong>
            <small>{me.user.email}</small>
          </div>
        </div>

        <div className="avatar-pick-actions">
          <button
            type="button"
            className="secondary-btn"
            onClick={() => fileRef.current?.click()}
            disabled={busy}
          >
            사진 올리기
          </button>
          <button
            type="button"
            className="text-btn"
            onClick={() => setValue(null)}
            disabled={busy || value === null}
          >
            기본 이니셜로
          </button>
          {googleUrl && (
            <button
              type="button"
              className="text-btn"
              onClick={() => setValue(googleUrl)}
              disabled={busy || value === googleUrl}
            >
              구글 사진으로
            </button>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="avatar-file"
            aria-label="프로필 사진 파일 고르기"
            onChange={(event) => void pickFile(event.target.files?.[0])}
          />
        </div>

        <p className="muted small avatar-hint">
          휴대폰 사진도 괜찮아요. 가운데를 정사각으로 잘라 작게 줄여서 저장해요.
        </p>

        <div className="avatar-preset-grid" role="radiogroup" aria-label="기본 아바타 고르기">
          {AVATAR_PRESETS.map((preset) => {
            const presetUrl = presetValue(preset.id);
            const selected = value === presetUrl;
            return (
              <button
                key={preset.id}
                type="button"
                role="radio"
                aria-checked={selected}
                className={`avatar-preset${selected ? " selected" : ""}`}
                onClick={() => setValue(presetUrl)}
              >
                <Avatar name={preset.label} url={presetUrl} />
                <span>{preset.label}</span>
              </button>
            );
          })}
        </div>

        {error && (
          <div className="alert alert-error" role="alert">
            <p>{error}</p>
          </div>
        )}

        <div className="avatar-actions">
          <button type="button" className="secondary-btn" onClick={onClose} disabled={busy}>
            취소
          </button>
          <button type="button" className="primary-btn" onClick={() => void save()} disabled={busy || !changed}>
            {busy ? "저장 중…" : "이 사진으로 저장"}
          </button>
        </div>
      </div>
    </div>
  );
}

import type { ReactNode } from "react";

/** 기본 아바타 프리셋 — 그림은 앱 안에서 그리는 SVG 라 외부 이미지를 쓰지 않는다. */
export type AvatarPresetId = "lamb" | "star" | "book" | "sprout" | "moon" | "cloud";

export const AVATAR_PRESETS: { id: AvatarPresetId; label: string; art: ReactNode }[] = [
  {
    id: "lamb",
    label: "아기 양",
    art: (
      <svg viewBox="0 0 40 40" role="presentation" focusable="false">
        <circle cx="20" cy="20" r="20" fill="#f8edd7" />
        <g fill="#fffdf7" stroke="#e0cfa8" strokeWidth="1.1">
          <circle cx="13.6" cy="14.4" r="4.4" />
          <circle cx="20.4" cy="11.8" r="4.7" />
          <circle cx="26.8" cy="15" r="4.1" />
        </g>
        <ellipse cx="9.6" cy="22" rx="3.1" ry="2.1" fill="#f6e3c2" transform="rotate(-18 9.6 22)" />
        <ellipse cx="30.4" cy="22" rx="3.1" ry="2.1" fill="#f6e3c2" transform="rotate(18 30.4 22)" />
        <ellipse cx="20" cy="23.6" rx="9.2" ry="7.8" fill="#fff9ec" stroke="#e0cfa8" strokeWidth="1.1" />
        <circle cx="16.6" cy="22.6" r="1.3" fill="#5b4a2e" />
        <circle cx="23.4" cy="22.6" r="1.3" fill="#5b4a2e" />
        <ellipse cx="14.2" cy="25.8" rx="2" ry="1.4" fill="#f3c9c0" opacity="0.85" />
        <ellipse cx="25.8" cy="25.8" rx="2" ry="1.4" fill="#f3c9c0" opacity="0.85" />
        <path d="M18.5 26.6q1.5 1.3 3 0" fill="none" stroke="#8c7a56" strokeWidth="1.1" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: "star",
    label: "별",
    art: (
      <svg viewBox="0 0 40 40" role="presentation" focusable="false">
        <circle cx="20" cy="20" r="20" fill="#232d52" />
        <path
          d="M20 8.5l3.2 7.1 7.8.9-5.8 5.3 1.6 7.7-6.8-3.9-6.8 3.9 1.6-7.7-5.8-5.3 7.8-.9z"
          fill="#f5d98a"
          stroke="#e2b85f"
          strokeWidth="1"
        />
        <circle cx="10.4" cy="11.4" r="1.1" fill="#dfe6ff" />
        <circle cx="31" cy="29.6" r="1.3" fill="#dfe6ff" />
      </svg>
    ),
  },
  {
    id: "book",
    label: "펼친 책",
    art: (
      <svg viewBox="0 0 40 40" role="presentation" focusable="false">
        <circle cx="20" cy="20" r="20" fill="#fdf1cf" />
        <path
          d="M20 13.6c-2.6-1.7-6-2.5-9-2.5v13.8c3 0 6.4.8 9 2.5 2.6-1.7 6-2.5 9-2.5V11.1c-3 0-6.4.8-9 2.5z"
          fill="#fffdf7"
          stroke="#c9a86b"
          strokeWidth="1.2"
        />
        <path d="M20 13.9v13.4" stroke="#c9a86b" strokeWidth="1.2" />
        <path
          d="M14 15.2c1.5.1 3 .5 4.2 1.1M14 18.6c1.5.1 3 .5 4.2 1.1M26 15.2c-1.5.1-3 .5-4.2 1.1M26 18.6c-1.5.1-3 .5-4.2 1.1"
          stroke="#e0cfa8"
          strokeWidth="1"
          strokeLinecap="round"
        />
      </svg>
    ),
  },
  {
    id: "sprout",
    label: "새싹",
    art: (
      <svg viewBox="0 0 40 40" role="presentation" focusable="false">
        <circle cx="20" cy="20" r="20" fill="#e8f3dd" />
        <path d="M20 30.2V19.4" stroke="#6f9a58" strokeWidth="1.9" strokeLinecap="round" />
        <path
          d="M20 21.6c-4.4.2-7.4-2-7.8-6 4.6-.4 7.6 1.8 7.8 6z"
          fill="#8fc374"
          stroke="#6f9a58"
          strokeWidth="1"
        />
        <path
          d="M20 24.2c4.4.2 7.4-2 7.8-6-4.6-.4-7.6 1.8-7.8 6z"
          fill="#a6d489"
          stroke="#6f9a58"
          strokeWidth="1"
        />
        <path d="M13.6 30.6h12.8" stroke="#c8b28a" strokeWidth="1.7" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: "moon",
    label: "달",
    art: (
      <svg viewBox="0 0 40 40" role="presentation" focusable="false">
        <circle cx="20" cy="20" r="20" fill="#e2e8fb" />
        <circle cx="20" cy="20" r="10.4" fill="#f7e6a6" stroke="#e3cb7d" strokeWidth="1.2" />
        <ellipse cx="16.4" cy="16.8" rx="2.4" ry="2.1" fill="#eed992" />
        <ellipse cx="23.4" cy="23.2" rx="2.7" ry="2.3" fill="#eed992" />
        <circle cx="23" cy="15" r="1.2" fill="#eed992" />
        <circle cx="31" cy="11.4" r="1.2" fill="#dfe6ff" />
        <circle cx="9.6" cy="28.2" r="1" fill="#dfe6ff" />
      </svg>
    ),
  },
  {
    id: "cloud",
    label: "구름",
    art: (
      <svg viewBox="0 0 40 40" role="presentation" focusable="false">
        <circle cx="20" cy="20" r="20" fill="#e6f2fb" />
        <path
          d="M11.8 26.2h16.6c2.5 0 4.2-1.7 4.2-3.9 0-2.3-1.8-4-4.2-4-.5 0-.9.1-1.3.2-.6-3-3.2-5.1-6.3-5.1-2.9 0-5.4 1.8-6.1 4.4-2.6.2-4.5 1.9-4.5 4.3 0 2.4 1.9 4.1 4.5 4.1z"
          fill="#ffffff"
          stroke="#b9d4e8"
          strokeWidth="1.2"
        />
      </svg>
    ),
  },
];

const PRESET_PREFIX = "preset:";

export function presetArt(id: string): ReactNode | null {
  return AVATAR_PRESETS.find((preset) => preset.id === id)?.art ?? null;
}

export function presetValue(id: AvatarPresetId): string {
  return `${PRESET_PREFIX}${id}`;
}

export function initialOf(name: string): string {
  return name.trim().slice(0, 1) || "별";
}

type AvatarProps = {
  name: string;
  url?: string | null;
  /** 작은 목록용(26px) */
  small?: boolean;
  /** 프로필 사진 고르기 화면의 큰 미리보기(76px) */
  large?: boolean;
  className?: string;
};

/**
 * 공용 아바타 — 프로필 사진(올린 사진·프리셋 그림·Google 사진)이 있으면 그림을,
 * 없으면 이름 첫 글자를 보여 준다. 사이드바·상단 바·회원 목록·묵상·한줄감사가 함께 쓴다.
 */
export function Avatar({ name, url, small = false, large = false, className = "" }: AvatarProps) {
  const classes = ["avatar", small ? "small" : "", large ? "large" : "", className]
    .filter(Boolean)
    .join(" ");

  if (url && url.startsWith(PRESET_PREFIX)) {
    const art = presetArt(url.slice(PRESET_PREFIX.length));
    if (art) {
      return (
        <span className={`${classes} avatar-preset-art`} aria-hidden="true">
          {art}
        </span>
      );
    }
  }

  if (url) {
    return <img className={`${classes} avatar-photo`} src={url} alt="" referrerPolicy="no-referrer" />;
  }

  return (
    <span className={classes} aria-hidden="true">
      {initialOf(name)}
    </span>
  );
}

// 작은 SVG 아이콘 모음 — Lucide 스타일 라인 아이콘. currentColor 를 따라가 테마 색에 맞는다.
import type { ReactElement, ReactNode } from "react";

type IconProps = {
  size?: number;
  className?: string;
};

/** 아이콘 하나의 모양 — 메뉴 열쇠별로 아이콘을 골라 그릴 때 쓴다. */
export type IconComponent = (props: IconProps) => ReactElement;

const STROKE = 1.8;

function Svg({ size = 18, className, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={STROKE}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

/** 홈 — 집 */
export function HomeIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M3.2 10.4 12 3.4l8.8 7" />
      <path d="M5.6 9v10.2a1 1 0 0 0 1 1h10.8a1 1 0 0 0 1-1V9" />
      <path d="M9.6 20.2v-5.1a1 1 0 0 1 1-1h2.8a1 1 0 0 1 1 1v5.1" />
    </Svg>
  );
}

/** 성경 읽기 — 펼친 책 */
export function BookIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 6.3C10.5 5 8.6 4.4 6.4 4.4H3.6a.9.9 0 0 0-.9.9v11.6a.9.9 0 0 0 .9.9h2.8c2.2 0 4.1.6 5.6 1.9 1.5-1.3 3.4-1.9 5.6-1.9h2.8a.9.9 0 0 0 .9-.9V5.3a.9.9 0 0 0-.9-.9h-2.8c-2.2 0-4.1.6-5.6 1.9Z" />
      <path d="M12 6.3v13.4" />
    </Svg>
  );
}

/** 읽기표 — 격자 + 체크 */
export function GridCheckIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3.4" y="3.4" width="7.4" height="7.4" rx="1.6" />
      <rect x="3.4" y="13.2" width="7.4" height="7.4" rx="1.6" />
      <rect x="13.2" y="3.4" width="7.4" height="7.4" rx="1.6" />
      <path d="m13.6 16.9 1.9 1.9 3.6-3.9" />
    </Svg>
  );
}

/** 함께 읽기 — 펼친 책 + 작은 하트 */
export function TogetherIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M11 11.6C9.9 10.7 8.5 10.2 6.8 10.2H4.7a.9.9 0 0 0-.9.9v7.9a.9.9 0 0 0 .9.9h2.1c1.7 0 3.1.5 4.2 1.4 1.1-.9 2.5-1.4 4.2-1.4h2.1a.9.9 0 0 0 .9-.9v-7.9a.9.9 0 0 0-.9-.9h-2.1c-1.7 0-3.1.5-4.2 1.4Z" />
      <path d="M11 11.6v9.4" />
      <path d="M18.8 9.4c-1.6-1.2-2.4-2-2.4-2.9a1.65 1.65 0 0 1 2.4-1.4 1.65 1.65 0 0 1 2.4 1.4c0 .9-.8 1.7-2.4 2.9Z" />
    </Svg>
  );
}

/** 나의 목표 — 과녁 */
export function TargetIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="8.6" />
      <circle cx="12" cy="12" r="4.8" />
      <circle cx="12" cy="12" r="1.2" />
    </Svg>
  );
}

/** 한줄감사 — 연필 */
export function PencilIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M16.4 3.9a2.1 2.1 0 0 1 3 3L8.2 18.1l-4 1 1-4Z" />
      <path d="m14.6 5.7 3 3" />
    </Svg>
  );
}

/** 묵상 나눔 — 말풍선 + 하트 */
export function MeditateIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M20.4 12.1c0 3.7-3.4 6.7-7.6 6.7-.9 0-1.8-.1-2.6-.4l-4.3 1.8 1.2-3.5a6.2 6.2 0 0 1-1.9-4.6C5.2 8.4 8.6 5.4 12.8 5.4s7.6 3 7.6 6.7Z" />
      <path d="M12.8 14.3c-1.1-.8-1.7-1.4-1.7-2.1a1.2 1.2 0 0 1 1.7-1 1.2 1.2 0 0 1 1.7 1c0 .7-.6 1.3-1.7 2.1Z" />
    </Svg>
  );
}

/** 친구들 — 두 사람 */
export function UsersIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="9.4" cy="8.3" r="3.3" />
      <path d="M3.3 19.6a6.1 6.1 0 0 1 12.2 0" />
      <path d="M16.2 5.6a3.2 3.2 0 0 1 0 6" />
      <path d="M17.6 14.1a5.6 5.6 0 0 1 3.4 5.1" />
    </Svg>
  );
}

/** 메시지 — 편지 봉투 */
export function MailIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3.2" y="5.4" width="17.6" height="13.2" rx="2.2" />
      <path d="m4.2 7.2 6.5 5a2 2 0 0 0 2.6 0l6.5-5" />
    </Svg>
  );
}

/** 톱니바퀴(설정) */
export function GearIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="3.1" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.56V21a2 2 0 1 1-4 0v-.11a1.7 1.7 0 0 0-1.11-1.56 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1H3a2 2 0 1 1 0-4h.11a1.7 1.7 0 0 0 1.56-1.11 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34H9a1.7 1.7 0 0 0 1-1.56V3a2 2 0 1 1 4 0v.11a1.7 1.7 0 0 0 1 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9a1.7 1.7 0 0 0 1.56 1H21a2 2 0 1 1 0 4h-.11a1.7 1.7 0 0 0-1.49 1z" />
    </Svg>
  );
}

/** 나가기 — 전원 */
export function PowerIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 3.6v7.8" />
      <path d="M7.4 6.3a7.2 7.2 0 1 0 9.2 0" />
    </Svg>
  );
}

/**
 * 기도 나눔 — 두 손을 맞대고 기도하는 모습.
 * Phosphor Icons 의 hands-praying(MIT License, © Helena Zhang·Toby Fried) 실루엣을 그대로 쓴다.
 * 256 칸 도형이지만 18px 에서 선 두께(약 1.2px)가 다른 사이드바 아이콘(1.8/24 ≈ 1.3px)과 비슷하다.
 */
export function PrayIcon({ size = 18, className }: IconProps) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 256 256"
      fill="currentColor"
      stroke="none"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M235.32 180l-36.24-36.25L162.62 23.46A21.76 21.76 0 0 0 128 12.93a21.76 21.76 0 0 0-34.62 10.53L56.92 143.76 20.68 180a16 16 0 0 0 0 22.62l32.69 32.69a16 16 0 0 0 22.63 0L124.28 187a40.68 40.68 0 0 0 3.72-4.29 40.68 40.68 0 0 0 3.72 4.29L180 235.32a16 16 0 0 0 22.63 0l32.69-32.69A16 16 0 0 0 235.32 180ZM64.68 224 32 191.32l12.69-12.69 32.69 32.69ZM120 158.75a23.85 23.85 0 0 1-7 17L88.68 200 56 167.32l13.65-13.66a8 8 0 0 0 2-3.34l37-122.22A5.78 5.78 0 0 1 120 29.78Zm23 17a23.85 23.85 0 0 1-7-17v-129a5.78 5.78 0 0 1 11.31-1.68l37 122.22a8 8 0 0 0 2 3.34l14.49 14.49-33.4 32ZM191.32 224l-12.56-12.57 33.39-32L224 191.32Z" />
    </svg>
  );
}

/** 성경 Q&A — 물음표 말풍선 */
export function QnaIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M20.2 11.4c0 3.6-3.4 6.5-7.5 6.5-.9 0-1.8-.1-2.6-.4L5.8 19.2l1.1-3.3a6 6 0 0 1-1.7-4.5c0-3.6 3.4-6.5 7.5-6.5s7.5 2.9 7.5 6.5Z" />
      <path d="M10.4 9.9a1.8 1.8 0 1 1 2.6 1.6c-.5.3-.8.7-.8 1.2v.4" />
      <circle cx="12.2" cy="15.1" r=".7" fill="currentColor" stroke="none" />
    </Svg>
  );
}

/** 관리자 — 방패 + 체크 */
export function ShieldIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 3.2 19 6v5.4c0 4.3-2.9 7.5-7 9.4-4.1-1.9-7-5.1-7-9.4V6l7-2.8Z" />
      <path d="m9.2 11.8 2 2 3.6-3.9" />
    </Svg>
  );
}

/** 메뉴 열쇠 → 아이콘. 순서·숨김은 lib/nav.ts 와 DB(bible.app_config)가 정한다. */
export const NAV_ICONS: Record<import("../lib/nav").NavKey, IconComponent> = {
  home: HomeIcon,
  read: BookIcon,
  checklist: GridCheckIcon,
  goal: TogetherIcon,
  gratitude: PencilIcon,
  meditation: MeditateIcon,
  prayer: PrayIcon,
  qna: QnaIcon,
  people: UsersIcon,
  messages: MailIcon,
  admin: ShieldIcon,
};

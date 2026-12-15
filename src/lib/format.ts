/** 화면 표시용 작은 도구들. */
import { ROUTES } from "./routes";

const DAY_KO = ["일", "월", "화", "수", "목", "금", "토"];

export function formatPercent(value: number): string {
  return `${Number.isInteger(value) ? value : value.toFixed(1)}%`;
}

export function formatCount(value: number): string {
  return value.toLocaleString("ko-KR");
}

export function parseDate(value: string): Date {
  // 'YYYY-MM-DD' 또는 ISO 문자열
  return new Date(value.length === 10 ? `${value}T00:00:00` : value);
}

export function formatKoDate(value: string | null): string {
  if (!value) return "-";
  const date = parseDate(value);
  if (Number.isNaN(date.getTime())) return "-";
  return `${date.getFullYear()}. ${date.getMonth() + 1}. ${date.getDate()}.`;
}

export function formatKoDateWithDay(value: string): string {
  const date = parseDate(value);
  return `${date.getMonth() + 1}월 ${date.getDate()}일 (${DAY_KO[date.getDay()]})`;
}

export function formatRelativeTime(value: string): string {
  const date = new Date(value);
  const diffMs = Date.now() - date.getTime();
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return "방금";
  if (minutes < 60) return `${minutes}분 전`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}시간 전`;
  const days = Math.floor(hours / 24);
  if (days === 0) return "오늘";
  if (days === 1) return "어제";
  if (days < 7) return `${days}일 전`;
  return formatKoDate(value);
}

export function todayIso(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function addYearsIso(years: number): string {
  const now = new Date();
  now.setFullYear(now.getFullYear() + years);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 6) return "늦은 밤에도 반가워요";
  if (hour < 12) return "좋은 아침이에요";
  if (hour < 18) return "오늘도 반가워요";
  return "저녁에도 반가워요";
}

export function roleLabel(role: string): string {
  if (role === "teacher") return "선생님";
  if (role === "admin") return "운영자";
  return "학생";
}

export function chapterHref(bookId: string, chapter: number): string {
  return `${ROUTES.read}/${bookId}/${chapter}`;
}

export function daysLeftText(days: number): string {
  if (days > 0) return `${formatCount(days)}일 남았어요`;
  if (days === 0) return "오늘이 목표 마지막 날이에요";
  return `${formatCount(Math.abs(days))}일 지났어요`;
}

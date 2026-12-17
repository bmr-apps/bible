/** 화면 표시용 작은 도구들. */
import { ROUTES } from "./routes";
import { bi, isEnglish } from "./i18n";
import { nicknameAllowed } from "./site-display";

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
  if (isEnglish()) {
    return date.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
  }
  return `${date.getFullYear()}. ${date.getMonth() + 1}. ${date.getDate()}.`;
}

export function formatKoDateWithDay(value: string): string {
  const date = parseDate(value);
  if (isEnglish()) {
    return date.toLocaleDateString("en-US", { month: "short", day: "numeric", weekday: "short" });
  }
  return `${date.getMonth() + 1}월 ${date.getDate()}일 (${DAY_KO[date.getDay()]})`;
}

export function formatRelativeTime(value: string): string {
  const date = new Date(value);
  const diffMs = Date.now() - date.getTime();
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return bi("방금", "Just now");
  if (minutes < 60) return bi(`${minutes}분 전`, `${minutes} min ago`);
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return bi(`${hours}시간 전`, `${hours} hr ago`);
  const days = Math.floor(hours / 24);
  if (days === 0) return bi("오늘", "Today");
  if (days === 1) return bi("어제", "Yesterday");
  if (days < 7) return bi(`${days}일 전`, `${days} days ago`);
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

/** 홈 인사말 — 한국 시간 기준 시간대별 문구와 공통 문구를 합친 풀에서 접속할 때마다 하나가 무작위로 나온다. */
type Greeting = { ko: string; en: string };

const GREETING_MORNING: Greeting[] = [
  { ko: "좋은 아침이에요", en: "Good morning!" },
  { ko: "말씀으로 시작해요", en: "Start with the word." },
  { ko: "상쾌한 하루예요", en: "Have a fresh day." },
];

const GREETING_DAY: Greeting[] = [
  { ko: "잠깐 말씀 한 장 어때요?", en: "Care for one chapter?" },
  { ko: "오늘도 힘내세요", en: "Keep going today." },
];

const GREETING_EVENING: Greeting[] = [
  { ko: "오늘 하루도 수고했어요", en: "Well done today." },
  { ko: "평안한 밤 되세요", en: "Have a peaceful night." },
  { ko: "하루를 닫는 한 장", en: "One chapter before rest." },
];

/** 모든 시간대 풀에 함께 들어가는 공통 문구. */
const GREETING_COMMON: Greeting[] = [
  { ko: "반가워요", en: "Nice to see you." },
  { ko: "오늘도 한 장!", en: "One chapter today!" },
  { ko: "잘 오셨어요", en: "Welcome back." },
];

/** 한국(Asia/Seoul) 기준 0~23시. */
function seoulHour(now = new Date()): number {
  const part = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Seoul", hour: "numeric", hourCycle: "h23" })
    .formatToParts(now)
    .find((p) => p.type === "hour")?.value;
  const hour = Number(part);
  return Number.isFinite(hour) ? hour % 24 : now.getHours();
}

export function greeting(): string {
  const hour = seoulHour();
  const timed = hour >= 5 && hour < 12 ? GREETING_MORNING : hour >= 12 && hour < 18 ? GREETING_DAY : GREETING_EVENING;
  const pool = [...timed, ...GREETING_COMMON];
  const pick = pool[Math.floor(Math.random() * pool.length)];
  return bi(pick.ko, pick.en);
}

export function roleLabel(role: string): string {
  if (role === "teacher") return "선생님";
  if (role === "admin") return "운영자";
  return "학생";
}

export function chapterHref(bookId: string, chapter: number): string {
  return `${ROUTES.read}/${bookId}/${chapter}`;
}

/** '3장' / 'Chapter 3' */
export function chapterLabel(chapter: number): string {
  return bi(`${chapter}장`, `Chapter ${chapter}`);
}

/** '89장' / '89 chapters' */
export function chapterCountText(count: number): string {
  return bi(`${count}장`, `${count} ${count === 1 ? "chapter" : "chapters"}`);
}

/** '3개' / '3 posts' — 영어에서는 어떤 것을 세는지 함께 적는다. */
export function countText(count: number, englishUnit: string): string {
  return bi(`${count}개`, `${count} ${englishUnit}`);
}

export function daysLeftText(days: number): string {
  if (days > 0) return bi(`${formatCount(days)}일 남았어요`, `${formatCount(days)} days left`);
  if (days === 0) return bi("오늘이 목표 마지막 날이에요", "Today is the last day of the goal");
  return bi(`${formatCount(Math.abs(days))}일 지났어요`, `${formatCount(Math.abs(days))} days past`);
}

/** 홈 인사에 부를 이름 — 닉네임을 쓰는 중이면 닉네임, 아니면 성명. */
export function callName(
  user: { display_name: string; nickname?: string | null },
  allowNickname: boolean = nicknameAllowed(),
): string {
  const nick = allowNickname ? (user.nickname ?? "").trim() : "";
  return nick || user.display_name || "친구";
}

/** 친구 목록에 보여 줄 이름 — 닉네임을 쓰는 중이면 '닉네임(성명)', 아니면 성명 그대로. */
export function nameWithNickname(
  user: { display_name: string; nickname?: string | null },
  allowNickname: boolean = nicknameAllowed(),
): string {
  const nick = allowNickname ? (user.nickname ?? "").trim() : "";
  if (!nick || nick === user.display_name) return user.display_name;
  return `${nick}(${user.display_name})`;
}

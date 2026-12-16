/** 화면 표시용 작은 도구들. */
import { ROUTES } from "./routes";
import { bi, isEnglish } from "./i18n";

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

/** 홈 인사말 — 시간대와 상관없이 접속할 때마다 이 중 하나가 무작위로 나온다. */
const GREETINGS = [
  "오늘 하루도 말씀 한 장으로 가볍게 시작해 볼까요?",
  "잠깐 숨 고르고, 오늘의 말씀 한 모금 어떠세요?",
  "바쁜 하루 속에서도 여기 들러 주셔서 반가워요!",
  "잘 안 읽히는 날도 그냥 한 절이면 충분해요.",
  "오늘도 주님 안에서 평안한 하루 보내세요.",
  "지친 마음 내려놓고 편하게 말씀 읽어 보세요.",
  "오늘의 작은 묵상이 내일의 힘이 되어 줄 거예요.",
  "오늘 성경책 펼치신 것만으로도 이미 절반은 성공이에요!",
  "스마트폰 켠 김에 한 장만 슬쩍 읽고 가실래요?",
  "오늘의 출석 도장, 말씀 한 장으로 꾹 찍어 볼까요?",
  "하루 3분 투자로 마음 배터리 100% 충전해요!",
  "어제 읽은 장 다음이 기다리고 있어요, 얼른 오세요!",
  "커피 한 잔처럼 오늘도 말씀 한 잔 딱 좋네요.",
  "밀린 게 좀 있어도 괜찮아요, 오늘 한 장부터 다시!",
  "잠깐 딴짓 멈추고 말씀 한 장 읽으면 딱 개운할걸요?",
  "오늘도 주의 말씀이 발에 등이 되고 길에 빛이 되길 바라요.",
  "오늘 나에게 들려주실 하나님의 이야기가 기다리고 있어요.",
  "오늘 하루도 감사와 기쁨으로 가득 채워 보아요.",
  "한 줄의 말씀이 오늘 하루를 지켜 줄 거예요.",
  "주님과 함께 걷는 오늘, 첫걸음을 응원할게요!",
  "오늘 읽은 한 절이 하루 종일 맴돌며 힘이 될 거예요.",
  "세상이 시끄러울수록 말씀 속에서 고요함을 만나 보세요.",
];

export function greeting(): string {
  return GREETINGS[Math.floor(Math.random() * GREETINGS.length)];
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
  if (days > 0) return bi(`${formatCount(days)}일 남았어요`, `${formatCount(days)} days left`);
  if (days === 0) return bi("오늘이 목표 마지막 날이에요", "Today is the last day of the goal");
  return bi(`${formatCount(Math.abs(days))}일 지났어요`, `${formatCount(Math.abs(days))} days past`);
}

/** 홈 인사에 부를 이름 — 닉네임이 있으면 닉네임, 없으면 성명. */
export function callName(user: { display_name: string; nickname?: string | null }): string {
  const nick = (user.nickname ?? "").trim();
  return nick || user.display_name || "친구";
}

/** 친구 목록에 보여 줄 이름 — 닉네임이 있으면 '닉네임(성명)', 없으면 성명 그대로. */
export function nameWithNickname(user: { display_name: string; nickname?: string | null }): string {
  const nick = (user.nickname ?? "").trim();
  if (!nick || nick === user.display_name) return user.display_name;
  return `${nick}(${user.display_name})`;
}

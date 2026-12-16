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
const GREETINGS: { ko: string; en: string }[] = [
  { ko: "오늘 하루도 말씀 한 장으로 가볍게 시작해 볼까요?", en: "Shall we start today lightly with one chapter?" },
  { ko: "잠깐 숨 고르고, 오늘의 말씀 한 모금 어떠세요?", en: "Take a breath — how about a sip of today's word?" },
  { ko: "바쁜 하루 속에서도 여기 들러 주셔서 반가워요!", en: "Glad you stopped by in a busy day!" },
  { ko: "잘 안 읽히는 날도 그냥 한 절이면 충분해요.", en: "On days when it won't soak in, one verse is enough." },
  { ko: "오늘도 주님 안에서 평안한 하루 보내세요.", en: "Have a peaceful day in the Lord today." },
  { ko: "지친 마음 내려놓고 편하게 말씀 읽어 보세요.", en: "Set your tired heart down and read at ease." },
  { ko: "오늘의 작은 묵상이 내일의 힘이 되어 줄 거예요.", en: "A small meditation today will be tomorrow's strength." },
  { ko: "오늘 성경책 펼치신 것만으로도 이미 절반은 성공이에요!", en: "Just opening the Bible today is already half the way there!" },
  { ko: "스마트폰 켠 김에 한 장만 슬쩍 읽고 가실래요?", en: "While your phone is open, care to read one chapter?" },
  { ko: "오늘의 출석 도장, 말씀 한 장으로 꾹 찍어 볼까요?", en: "Let's stamp today's attendance with one chapter." },
  { ko: "하루 3분 투자로 마음 배터리 100% 충전해요!", en: "Three minutes a day charges your heart to 100%!" },
  { ko: "어제 읽은 장 다음이 기다리고 있어요, 얼른 오세요!", en: "The chapter after yesterday's is waiting — come on in!" },
  { ko: "커피 한 잔처럼 오늘도 말씀 한 잔 딱 좋네요.", en: "Like a cup of coffee, a cup of the word fits today." },
  { ko: "밀린 게 좀 있어도 괜찮아요, 오늘 한 장부터 다시!", en: "Behind a little? That's fine — start again with one chapter today!" },
  { ko: "잠깐 딴짓 멈추고 말씀 한 장 읽으면 딱 개운할걸요?", en: "Pause the distractions and read one chapter — you'll feel refreshed." },
  { ko: "오늘도 주의 말씀이 발에 등이 되고 길에 빛이 되길 바라요.", en: "May the Lord's word be a lamp to your feet and a light to your path today." },
  { ko: "오늘 나에게 들려주실 하나님의 이야기가 기다리고 있어요.", en: "God's story for you today is waiting." },
  { ko: "오늘 하루도 감사와 기쁨으로 가득 채워 보아요.", en: "Let's fill today with thanks and joy." },
  { ko: "한 줄의 말씀이 오늘 하루를 지켜 줄 거예요.", en: "One line of the word will guard your day." },
  { ko: "주님과 함께 걷는 오늘, 첫걸음을 응원할게요!", en: "Walking with the Lord today — cheering your first step!" },
  { ko: "오늘 읽은 한 절이 하루 종일 맴돌며 힘이 될 거예요.", en: "One verse you read today will stay with you all day." },
  { ko: "세상이 시끄러울수록 말씀 속에서 고요함을 만나 보세요.", en: "The noisier the world, the more quiet you'll find in the word." },
];

export function greeting(): string {
  const pick = GREETINGS[Math.floor(Math.random() * GREETINGS.length)];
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

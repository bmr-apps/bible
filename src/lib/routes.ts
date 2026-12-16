// 앱 안에서 쓰는 화면 주소. 한 주소(apps.bmrschool.net)를 여러 앱이 함께 쓰므로
// 사이트 맨 앞('/goal')이 아니라 이 앱 기준 경로로만 이동한다.
// react-router 의 basename 이 '/bible' 이라 이 값들은 '/bible/goal' 로 이어진다.
export const ROUTES = {
  home: '/',
  read: '/read',
  checklist: '/checklist',
  goal: '/goal',
  gratitude: '/gratitude',
  gratitudeChallenge: '/gratitude/challenge',
  meditation: '/meditation',
  prayer: '/prayers',
  verseDraw: '/verse-draw',
  qna: '/qna',
  quiz: '/quiz',
  people: '/people',
  messages: '/messages',
  import: '/admin/import',
} as const;

/** 화면 안에서 쓰는 하위 주소 — react-router basename 이 앞에 붙는다. */
export function personPath(userId: string): string {
  return `${ROUTES.people}/${userId}`;
}

export function messagePath(conversationId: string): string {
  return `${ROUTES.messages}/${conversationId}`;
}

export function meditationPath(postId: string): string {
  return `${ROUTES.meditation}/${postId}`;
}

export function qnaPath(questionId: string): string {
  return `${ROUTES.qna}/${questionId}`;
}

export function readPath(bookId: string, chapter: number): string {
  return `${ROUTES.read}/${bookId}/${chapter}`;
}

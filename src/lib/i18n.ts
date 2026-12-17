// 화면 언어(한국어/영어) — 설정에서 고른 값을 읽어 화면 글자를 바꾼다.
// 글자는 두 갈래로 바뀐다.
//  ① 화면에 그대로 있는 글(버튼·제목·안내문)  → i18n-dict.ts 의 사전으로 바꾼다(startAutoTranslate).
//  ② 값이 섞여 만들어진 글(토스트·절 이름 등)  → tpl`…` 태그나 bi(한국어, 영어)로 바꾼다.
// 사용자가 쓴 글(묵상·기도·감사·질문·메시지)은 사전에 없으므로 그대로 남는다.
import { DICT, TEMPLATES } from "./i18n-dict";

export type Lang = "ko" | "en";

/** 지금 화면 언어. 설정을 바꾸면 화면을 새로 고치므로 실행 중에 바뀌지 않는다. */
let current: Lang = "ko";

export function currentLang(): Lang {
  return current;
}

export function isEnglish(): boolean {
  return current === "en";
}

/** 앱을 그리기 전에 부른다(첫 화면부터 고른 언어로). */
export function applyLanguage(lang: Lang): void {
  current = lang === "en" ? "en" : "ko";
  if (typeof document !== "undefined") {
    document.documentElement.lang = current;
    document.documentElement.dataset.lang = current;
  }
}

/** 두 벌 중 지금 언어의 글을 고른다. 한국어를 먼저 적는다. */
export function bi(korean: string, english: string): string {
  return current === "en" ? english : korean;
}

/** 값이 섞인 글 — tpl`${book.name_ko} ${chapter}장을 읽음으로 표시했어요.` 처럼 쓴다.
 *  영어 문장은 사전(i18n-dict.ts 의 TEMPLATES)에 두고, 값이 들어갈 자리를 {} 로 적는다.
 *  사전에 없으면 한국어 그대로 보여 준다(화면이 비지 않게). */
export function tpl(strings: TemplateStringsArray, ...values: unknown[]): string {
  if (current !== "en") return fill(strings, values);
  const english = TEMPLATES[strings.join("{}")];
  if (!english) return fill(strings, values);
  return fill(english.split("{}"), values);
}

function fill(parts: readonly string[], values: unknown[]): string {
  if (parts.length === 1) return parts[0];
  let out = parts[0];
  for (let index = 0; index < values.length; index += 1) {
    out += String(values[index] ?? "") + (parts[index + 1] ?? "");
  }
  return out;
}

/** 글 안의 공백을 하나로 줄인다 — JSX 줄바꿈·들여쓰기가 사전 열쇠와 달라지지 않게. */
export function normalizeText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

const LOOKUP: Map<string, string> = new Map(
  Object.entries(DICT).map(([korean, english]) => [normalizeText(korean), english]),
);

/** 화면에 보이는 한 덩어리의 한국어를 영어로. 사전에 없으면 null. */
export function translateText(value: string): string | null {
  return LOOKUP.get(normalizeText(value)) ?? null;
}

/** 값이 붙어 있는 글(예: '창세기 3장')까지 사전의 정규식 규칙으로 바꾼다. */
const RULES: [RegExp, (match: RegExpMatchArray) => string][] = [
  [/^(\d+)장$/, (m) => `Chapter ${m[1]}`],
  [/^(\d+)권$/, (m) => `${m[1]} ${m[1] === "1" ? "book" : "books"}`],
  [/^(\d+)절$/, (m) => `Verse ${m[1]}`],
];

function translateByRule(value: string): string | null {
  const text = normalizeText(value);
  for (const [pattern, build] of RULES) {
    const match = text.match(pattern);
    if (match) return build(match);
  }
  return null;
}

const ATTRIBUTES = ["placeholder", "title", "aria-label", "alt", "aria-valuetext"];
const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA"]);
/** 사용자가 쓴 글(묵상·기도·감사·질문·댓글·목표 이름)과 이름 첫 글자는 그대로 둔다. */
const SKIP_CLASS = new RegExp(
  "(^|\\s)(gratitude-body|gratitude-feed-body|meditation-body-full|meditation-detail-body|meditation-detail-title|meditation-title|qna-body-preview|meditation-comment-body|goal-board-title|meditation-passage-list|meditation-passage-copy|site-banner-text|avatar)(\\s|$)",
);

function skipElement(element: Element): boolean {
  if (SKIP_TAGS.has(element.tagName)) return true;
  // data-no-i18n 은 그 요소와 그 안쪽 모두에 적용한다 — 나중에 새로 그려진 자식(성경 목록의
  // <option> 처럼)도 부모의 표시를 따라 번역에서 빠져야 하기 때문이다.
  if (element.closest("[data-no-i18n]")) return true;
  const className = typeof element.className === "string" ? element.className : "";
  return Boolean(className) && SKIP_CLASS.test(className);
}

function translateAttributes(element: Element): void {
  if (element.closest("[data-no-i18n]")) return;
  for (const name of ATTRIBUTES) {
    const value = element.getAttribute(name);
    if (!value) continue;
    const english = translateText(value);
    if (english && english !== value) element.setAttribute(name, english);
  }
}

function translateTextNode(node: Text): void {
  const raw = node.nodeValue;
  if (!raw || !/[\uac00-\ud7a3]/.test(raw)) return;
  // data-no-i18n 안쪽 글자는 그대로 둔다 — React 가 값을 바꿔 다시 그린 글(characterData)도 마찬가지.
  if (node.parentElement?.closest("[data-no-i18n]")) return;
  const trimmed = raw.trim();
  if (!trimmed) return;
  const english = translateText(trimmed) ?? translateByRule(trimmed);
  if (!english || english === trimmed) return;
  const start = raw.indexOf(trimmed);
  node.nodeValue = raw.slice(0, start) + english + raw.slice(start + trimmed.length);
}

function walk(node: Node): void {
  if (node.nodeType === Node.TEXT_NODE) {
    translateTextNode(node as Text);
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const element = node as Element;
  if (skipElement(element)) return;
  translateAttributes(element);
  for (const child of Array.from(element.childNodes)) walk(child);
}

let observer: MutationObserver | null = null;

/** 영어 화면일 때 화면 글자를 영어로 바꾸고, 새로 그려지는 글도 계속 바꾼다. */
export function startAutoTranslate(): void {
  if (current !== "en" || observer || typeof document === "undefined") return;
  const root = document.body;
  if (!root) return;
  walk(root);
  const title = translateText(document.title);
  if (title) document.title = title;
  observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "characterData") {
        if (record.target.nodeType === Node.TEXT_NODE) translateTextNode(record.target as Text);
        continue;
      }
      if (record.type === "attributes") {
        if (record.target.nodeType === Node.ELEMENT_NODE) translateAttributes(record.target as Element);
        continue;
      }
      for (const added of Array.from(record.addedNodes)) walk(added);
    }
  });
  observer.observe(root, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ATTRIBUTES,
  });
}

// 2차 AI 문맥 검사 — 학교 공용 AI(BMR APPS hub-ai) 우선, 없으면 OpenAI(gpt-4o-mini) 또는 Gemini Flash.
// 허브 토큰(BIBLE_AI_TOKEN · BIBLE_MAIL_TOKEN)이나 키(BIBLE_OPENAI_API_KEY · BIBLE_GEMINI_API_KEY)가
// 없으면 부르지 않는다(1차 금칙어만 동작).
// 판정 프롬프트는 관리자 설정(bible.app_config.safety_filter.ai_prompt)에서 읽어 넘긴다.

import { askHubAi, hubAiReady } from "./hub.ts";

export type SafetyVerdict = { allow: boolean; category: string; reason: string };
export type AiProvider = "hub-ai" | "openai" | "gemini";

const CATEGORIES = new Set(["clean", "profanity", "sexual", "harassment", "hate", "spam"]);
const JSON_HINT =
  '반드시 JSON 객체 하나만 답하세요. 형식: {"allow": true 또는 false, "category": "clean|profanity|sexual|harassment|hate|spam", "reason": "짧은 사유"}';

const envTrim = (name: string): string => (Deno.env.get(name) ?? "").trim();

/** 쓸 수 있는 AI 제공자를 우선순위대로 — 공용 AI(hub-ai) 토큰이 있으면 hub-ai, 그다음 OpenAI, Gemini. */
export function aiProviders(): AiProvider[] {
  const list: AiProvider[] = [];
  if (hubAiReady()) list.push("hub-ai");
  if (envTrim("BIBLE_OPENAI_API_KEY")) list.push("openai");
  if (envTrim("BIBLE_GEMINI_API_KEY")) list.push("gemini");
  return list;
}

/** 지금 기본으로 쓸 AI 제공자 — 없으면 null. */
export function aiProvider(): AiProvider | null {
  return aiProviders()[0] ?? null;
}

/** 키·토큰 값은 돌려주지 않고 연결 여부만 — 관리자 화면의 연결 상태 표시에 쓴다. */
export function aiKeyStatus(): { openai: boolean; gemini: boolean; hub_ai: boolean; provider: AiProvider | null } {
  const openai = Boolean(envTrim("BIBLE_OPENAI_API_KEY"));
  const gemini = Boolean(envTrim("BIBLE_GEMINI_API_KEY"));
  const hub_ai = hubAiReady();
  return { openai, gemini, hub_ai, provider: hub_ai ? "hub-ai" : openai ? "openai" : gemini ? "gemini" : null };
}

function parseVerdict(raw: string): SafetyVerdict | null {
  let text = raw.trim();
  text = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start >= 0 && end > start) text = text.slice(start, end + 1);
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!obj || typeof obj !== "object") return null;
  const rawAllow = obj.allow;
  if (typeof rawAllow !== "boolean" && rawAllow !== "true" && rawAllow !== "false") return null;
  const allow = rawAllow === true || rawAllow === "true";
  const rawCategory = typeof obj.category === "string" ? obj.category.trim().toLowerCase() : "";
  const category = CATEGORIES.has(rawCategory) ? rawCategory : allow ? "clean" : "profanity";
  const rawReason = typeof obj.reason === "string" ? obj.reason.trim() : "";
  return { allow, category, reason: rawReason.slice(0, 200) };
}

function systemPrompt(prompt: string): string {
  const base = (prompt ?? "").trim();
  if (base.includes('"allow"') && base.includes('"category"')) return base;
  return `${base}\n\n${JSON_HINT}`;
}

/** 학교 공용 AI(hub-ai)로 2차 문맥 검사 — 판정은 OpenAI·Gemini 와 같은 JSON 형식으로 받는다. */
export async function moderateWithHubAi(prompt: string, text: string): Promise<SafetyVerdict> {
  if (!hubAiReady()) throw new Error("허브 AI 토큰(BIBLE_AI_TOKEN · BIBLE_MAIL_TOKEN) 없음");
  const res = await askHubAi({
    system: systemPrompt(prompt),
    prompt: `검사할 글:\n${text}`,
    response_mime_type: "application/json",
  });
  const verdict = parseVerdict(res.text);
  if (!verdict) throw new Error("hub-ai 판정 형식을 읽지 못했습니다.");
  return verdict;
}

export async function moderateWithOpenAi(prompt: string, text: string): Promise<SafetyVerdict> {
  const key = envTrim("BIBLE_OPENAI_API_KEY");
  if (!key) throw new Error("BIBLE_OPENAI_API_KEY 없음");
  const r = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: systemPrompt(prompt) },
        { role: "user", content: `검사할 글:\n${text}` },
      ],
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) {
    const body = await r.text().catch(() => "");
    throw new Error(`openai ${r.status} ${body.slice(0, 200)}`);
  }
  const j = (await r.json()) as { choices?: { message?: { content?: string } }[] };
  const raw = String(j?.choices?.[0]?.message?.content ?? "");
  const verdict = parseVerdict(raw);
  if (!verdict) throw new Error("openai 판정 형식을 읽지 못했습니다.");
  return verdict;
}

export async function moderateWithGemini(prompt: string, text: string): Promise<SafetyVerdict> {
  const key = envTrim("BIBLE_GEMINI_API_KEY");
  if (!key) throw new Error("BIBLE_GEMINI_API_KEY 없음");
  const r = await fetch(
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
    {
      method: "POST",
      headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt(prompt) }] },
        contents: [{ role: "user", parts: [{ text: `검사할 글:\n${text}` }] }],
        generationConfig: { temperature: 0, responseMimeType: "application/json", maxOutputTokens: 300 },
      }),
      signal: AbortSignal.timeout(15_000),
    },
  );
  if (!r.ok) {
    const body = await r.text().catch(() => "");
    throw new Error(`gemini ${r.status} ${body.slice(0, 200)}`);
  }
  const j = (await r.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  const raw = (j?.candidates?.[0]?.content?.parts ?? []).map((part) => String(part?.text ?? "")).join("");
  const verdict = parseVerdict(raw);
  if (!verdict) throw new Error("gemini 판정 형식을 읽지 못했습니다.");
  return verdict;
}

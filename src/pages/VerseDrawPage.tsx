import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "../api/client";
import { VERSE_DECK } from "../api/verse-deck";
import type { VerseDraw } from "../api/types";
import { useToast } from "../components/Toast";
import { formatKoDateWithDay } from "../lib/format";

/** 카드 배경 5종 — 화면(CSS)과 저장 이미지(Canvas)가 같은 색을 쓴다. */
const THEMES: Record<number, { from: string; mid: string; to: string; ink: string; soft: string }> = {
  1: { from: "#f6e7f3", mid: "#e9e6fb", to: "#dfeafb", ink: "#4b3f63", soft: "#b9a7d6" },
  2: { from: "#fde6e0", mid: "#fbe7ee", to: "#f8ecd9", ink: "#6b3f45", soft: "#e2a8a8" },
  3: { from: "#dcefFB", mid: "#e5f6ef", to: "#f6f8e6", ink: "#2f4d59", soft: "#9fc7d6" },
  4: { from: "#e3f0e2", mid: "#f1f1e2", to: "#f9ecdd", ink: "#3d4f3c", soft: "#a8c6a0" },
  5: { from: "#37335c", mid: "#57487a", to: "#7a5c8d", ink: "#fdf8ef", soft: "#d8c8ea" },
};

const THEME_NAME: Record<number, string> = {
  1: "새벽 라벤더",
  2: "노을 복숭아",
  3: "맑은 하늘",
  4: "초록 들판",
  5: "별빛 밤",
};

function lengthClass(text: string): string {
  if (text.length <= 34) return "len-short";
  if (text.length <= 70) return "len-mid";
  if (text.length <= 110) return "len-long";
  return "len-xlong";
}

/** 글자 단위로 줄을 나눈다 — 한글은 띄어쓰기만으로 자르면 카드 밖으로 넘칠 수 있다. */
function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  const pushChar = (word: string) => {
    for (const ch of word) {
      const next = line + ch;
      if (ctx.measureText(next).width > maxWidth && line) {
        lines.push(line);
        line = ch;
      } else {
        line = next;
      }
    }
  };
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= maxWidth) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    if (ctx.measureText(word).width > maxWidth) {
      pushChar(word);
    } else {
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** 뽑은 말씀을 1080×1350(4:5) PNG 카드로 그린다 — 인스타 스토리·카톡 공유용. */
async function drawVerseCard(draw: VerseDraw, day: string): Promise<HTMLCanvasElement> {
  const theme = THEMES[draw.theme] ?? THEMES[1];
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("이미지를 그릴 수 없어요.");

  // 글씨체를 먼저 불러온다 — 늦게 오면 기본 글씨체로 그려진다.
  try {
    await Promise.all([
      document.fonts.load('700 80px "나눔명조"'),
      document.fonts.load('400 44px "나눔명조"'),
      document.fonts.load('700 34px "Pretendard"'),
      document.fonts.load('400 28px "Pretendard"'),
    ]);
    await document.fonts.ready;
  } catch {
    /* 글씨체를 못 불러오면 기본 글씨체로 그린다 */
  }

  const gradient = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  gradient.addColorStop(0, theme.from);
  gradient.addColorStop(0.55, theme.mid);
  gradient.addColorStop(1, theme.to);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // 부드러운 원 두 개 — 종이 위에 빛이 번진 느낌(어두운 테마는 더 옅게)
  const glow = draw.theme === 5 ? 0.16 : 0.3;
  ctx.save();
  ctx.fillStyle = "#ffffff";
  ctx.globalAlpha = glow;
  ctx.beginPath();
  ctx.arc(950, 140, 260, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = glow * 0.7;
  ctx.beginPath();
  ctx.arc(110, 1230, 210, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 작은 반짝임 — 화면 카드의 ✧ 자리와 같게
  ctx.save();
  ctx.fillStyle = theme.ink;
  ctx.globalAlpha = 0.5;
  ctx.textAlign = "center";
  ctx.font = '400 44px "나눔명조", serif';
  ctx.fillText("✧", 928, 142);
  ctx.font = '400 30px "나눔명조", serif';
  ctx.fillText("✧", 152, 1224);
  ctx.restore();

  // 작은 점 몇 개
  ctx.save();
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = theme.soft;
  for (const [x, y, r] of [
    [150, 250, 6],
    [905, 360, 5],
    [200, 1050, 5],
    [880, 1150, 6],
  ] as const) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";

  // 머리글
  ctx.fillStyle = theme.ink;
  ctx.globalAlpha = 0.72;
  ctx.font = '700 32px "Pretendard", "Apple SD Gothic Neo", sans-serif';
  ctx.fillText("오늘의 말씀", 540, 190);
  ctx.font = '400 26px "Pretendard", "Apple SD Gothic Neo", sans-serif';
  ctx.fillText(formatKoDateWithDay(day), 540, 234);
  ctx.globalAlpha = 1;

  // 본문 — 길이에 따라 글씨 크기를 줄이고, 본문·구절을 한 덩어리로 가운데에 둔다.
  const size = draw.verse_text.length <= 34 ? 78 : draw.verse_text.length <= 70 ? 62 : draw.verse_text.length <= 110 ? 52 : 44;
  ctx.font = `700 ${size}px "나눔명조", "Nanum Myeongjo", serif`;
  const lines = wrapLines(ctx, draw.verse_text, 800);
  const lineHeight = Math.round(size * 1.62);
  const blockHeight = lines.length * lineHeight;
  const refGap = 66;
  const total = blockHeight + refGap;
  let y = 660 - total / 2 + size;
  for (const line of lines) {
    ctx.fillText(line, 540, y);
    y += lineHeight;
  }

  // 구절 표기 — 본문 바로 아래
  ctx.font = '400 40px "나눔명조", "Nanum Myeongjo", serif';
  ctx.globalAlpha = 0.9;
  ctx.fillText(draw.verse_ref, 540, 660 + total / 2 - 6);
  ctx.globalAlpha = 1;

  // 아래 표기
  ctx.globalAlpha = 0.6;
  ctx.font = '700 26px "Pretendard", "Apple SD Gothic Neo", sans-serif';
  ctx.fillText("별무리 성경읽기", 540, 1220);
  ctx.font = '400 22px "Pretendard", "Apple SD Gothic Neo", sans-serif';
  ctx.fillText("성경전서 개역개정 · 저작권 (재)대한성서공회", 540, 1258);
  ctx.globalAlpha = 1;

  return canvas;
}

export function VerseDrawPage() {
  const { showToast } = useToast();
  const [state, setState] = useState<{ loading: boolean; date: string; draw: VerseDraw | null }>({
    loading: true,
    date: "",
    draw: null,
  });
  const [drawing, setDrawing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [justDrawn, setJustDrawn] = useState(false);

  const load = useCallback(async () => {
    setState({ loading: true, date: "", draw: null });
    try {
      const result = await api.getTodayVerse();
      setState({ loading: false, date: result.date, draw: result.draw });
    } catch (caught) {
      setState({ loading: false, date: "", draw: null });
      showToast(caught instanceof ApiError ? caught.message : "오늘의 말씀을 불러오지 못했어요.", {
        tone: "error",
      });
    }
  }, [showToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const pick = async () => {
    if (drawing) return;
    setDrawing(true);
    try {
      // 카드가 뒤집히는 느낌을 주려고 아주 짧게 기다린다.
      const [draw] = await Promise.all([
        api.drawTodayVerse(),
        new Promise((resolve) => window.setTimeout(resolve, 420)),
      ]);
      setState((current) => ({ ...current, draw, date: draw.draw_date }));
      setJustDrawn(true);
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "오늘의 말씀을 뽑지 못했어요.", {
        tone: "error",
      });
    } finally {
      setDrawing(false);
    }
  };

  const saveImage = async () => {
    // TEMP(확인용): ?preview=1&theme=N&verse=psa-23-1 로 카드 디자인을 미리 본다. 확인 뒤 지운다.
  const previewParams = new URLSearchParams(window.location.search);
  const previewKey = previewParams.get("verse") ?? "psa-23-1";
  const previewTheme = Number(previewParams.get("theme") ?? "1");
  const previewVerse = VERSE_DECK.find((item) => item.key === previewKey) ?? VERSE_DECK[0];
  const previewDraw: VerseDraw | null =
    previewParams.get("preview") === "1"
      ? {
          draw_date: "2026-12-17",
          verse_key: previewVerse.key,
          book_id: previewVerse.book_id,
          chapter_number: previewVerse.chapter,
          verse_start: previewVerse.start,
          verse_end: previewVerse.end,
          verse_ref: previewVerse.ref,
          verse_text: previewVerse.text,
          theme: previewTheme,
          created_at: new Date().toISOString(),
        }
      : null;

  const draw = previewDraw ?? state.draw;
    if (!draw || saving) return;
    setSaving(true);
    try {
      const canvas = await drawVerseCard(draw, draw.draw_date);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((value) => resolve(value), "image/png"),
      );
      if (!blob) throw new Error("이미지를 만들지 못했어요.");
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `오늘의말씀-${draw.draw_date}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
      showToast("카드 이미지를 저장했어요.");
    } catch (caught) {
      showToast(caught instanceof Error ? caught.message : "이미지를 저장하지 못했어요.", {
        tone: "error",
      });
    } finally {
      setSaving(false);
    }
  };

  // TEMP(확인용): ?preview=1&theme=N&verse=psa-23-1 로 카드 디자인을 미리 본다. 확인 뒤 지운다.
  const previewParams = new URLSearchParams(window.location.search);
  const previewKey = previewParams.get("verse") ?? "psa-23-1";
  const previewTheme = Number(previewParams.get("theme") ?? "1");
  const previewVerse = VERSE_DECK.find((item) => item.key === previewKey) ?? VERSE_DECK[0];
  const previewDraw: VerseDraw | null =
    previewParams.get("preview") === "1"
      ? {
          draw_date: "2026-12-17",
          verse_key: previewVerse.key,
          book_id: previewVerse.book_id,
          chapter_number: previewVerse.chapter,
          verse_start: previewVerse.start,
          verse_end: previewVerse.end,
          verse_ref: previewVerse.ref,
          verse_text: previewVerse.text,
          theme: previewTheme,
          created_at: new Date().toISOString(),
        }
      : null;

  const draw = previewDraw ?? state.draw;

  return (
    <div className="page">
      <div className="page-head compact">
        <div>
          <p className="eyebrow">말씀 한 구절</p>
          <h1>오늘의 말씀</h1>
          <p className="page-copy">오늘 내게 주신 말씀을 뽑아 보세요.</p>
        </div>
      </div>

      {state.loading && (
        <section className="card panel">
          <p className="muted">오늘의 말씀을 준비하고 있어요…</p>
        </section>
      )}

      {!state.loading && (
        <>
          <div className="verse-draw-stage">
            {draw ? (
              <div className={`verse-card theme-${draw.theme} ${lengthClass(draw.verse_text)}${justDrawn ? " just-drawn" : ""}`}>
                <span className="verse-deco star-a" aria-hidden="true">
                  ✧
                </span>
                <span className="verse-deco star-b" aria-hidden="true">
                  ✧
                </span>
                <div className="verse-card-inner">
                  <div className="verse-card-head">
                    <p className="verse-card-kicker">오늘의 말씀</p>
                    <p className="verse-card-date">{formatKoDateWithDay(draw.draw_date)}</p>
                  </div>
                  <div className="verse-card-center">
                    <blockquote className="verse-card-text">{draw.verse_text}</blockquote>
                    <p className="verse-card-ref">{draw.verse_ref}</p>
                  </div>
                  <p className="verse-card-mark">별무리 성경읽기</p>
                </div>
              </div>
            ) : (
              <div className={`verse-card verse-card-back${drawing ? " drawing" : ""}`}>
                <span className="verse-deco star-a" aria-hidden="true">
                  ✦
                </span>
                <span className="verse-deco star-b" aria-hidden="true">
                  ✧
                </span>
                <div className="verse-card-inner">
                  <p className="verse-card-kicker">오늘의 말씀</p>
                  <p className="verse-back-star" aria-hidden="true">
                    ✧
                  </p>
                  <div className="verse-back-center">
                    <p className="verse-back-title">말씀 뽑기</p>
                    <p className="verse-back-copy">
                      {drawing ? "말씀을 고르는 중…" : "카드를 눌러 오늘의 말씀을 받아 보세요"}
                    </p>
                  </div>
                  <p className="verse-card-mark">하루 한 번 · 다시 뽑기 없음</p>
                </div>
                {!drawing && (
                  <button type="button" className="verse-draw-btn" onClick={() => void pick()}>
                    ✨ 오늘의 말씀 뽑기
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="verse-actions">
            {draw ? (
              <>
                <button type="button" className="primary-btn" disabled={saving} onClick={() => void saveImage()}>
                  {saving ? "이미지 만드는 중…" : "🖼 이미지로 저장"}
                </button>
                <span className="muted small">
                  {THEME_NAME[draw.theme] ?? "말씀 카드"} · 오늘의 말씀은 하루 한 번이에요. 내일 또 뽑을 수 있어요.
                </span>
              </>
            ) : (
              <span className="muted small">
                오늘의 말씀은 하루에 한 번만 뽑을 수 있어요. 뽑은 말씀은 내일이 되기 전까지 그대로 남아요.
              </span>
            )}
          </div>

          {draw && (
            <section className="card panel verse-saved-note" aria-label="오늘 뽑은 말씀">
              <div className="panel-head">
                <h2>오늘 뽑은 말씀</h2>
                <span className="chip subtle">{draw.verse_ref}</span>
              </div>
              <p className="muted small">
                카드를 이미지로 저장해 친구에게 나눠 보세요. 인스타그램 스토리(9:16)·카톡 프로필에
                잘 어울리는 4:5 비율이에요.
              </p>
              <p className="verse-copyright">성경전서 개역개정 · 저작권 (재)대한성서공회</p>
            </section>
          )}
        </>
      )}
    </div>
  );
}

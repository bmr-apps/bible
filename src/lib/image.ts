// 프로필 사진 다루기 — 고른 사진을 정사각 160×160 으로 잘라 가벼운 data URL 로 만든다.
// 서버에는 이 문자열 하나만 저장하므로(profiles.avatar_url) 파일 저장소가 필요 없다.

const MAX_FILE_BYTES = 8 * 1024 * 1024;
/** 서버·목록 응답이 무거워지지 않도록 이 길이를 넘으면 더 줄여 다시 만든다. */
const MAX_DATA_URL = 60_000;

type Bitmap = { width: number; height: number; source: CanvasImageSource; close?: () => void };

async function loadBitmap(file: File): Promise<Bitmap> {
  if (typeof createImageBitmap === "function") {
    try {
      // 휴대폰 사진은 회전 정보(EXIF)가 붙어 있어 화면에 보이던 방향 그대로 그린다.
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { width: bitmap.width, height: bitmap.height, source: bitmap, close: () => bitmap.close() };
    } catch {
      /* 사파리 구버전 등 — 아래 이미지 방식으로 넘어간다. */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("사진을 읽지 못했어요. 다른 사진으로 시도해 주세요."));
      element.src = url;
    });
    return {
      width: image.naturalWidth,
      height: image.naturalHeight,
      source: image,
      close: () => URL.revokeObjectURL(url),
    };
  } catch (caught) {
    URL.revokeObjectURL(url);
    throw caught;
  }
}

function drawSquare(bitmap: Bitmap, size: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("이 브라우저에서는 사진을 다룰 수 없어요.");
  context.imageSmoothingQuality = "high";
  // 가운데를 정사각으로 잘라 꽉 채운다(얼굴이 보통 가운데에 있다).
  const scale = Math.max(size / bitmap.width, size / bitmap.height);
  const width = bitmap.width * scale;
  const height = bitmap.height * scale;
  context.drawImage(bitmap.source, (size - width) / 2, (size - height) / 2, width, height);
  return canvas;
}

function encode(canvas: HTMLCanvasElement, quality: number): string {
  const webp = canvas.toDataURL("image/webp", quality);
  if (webp.startsWith("data:image/webp")) return webp;
  return canvas.toDataURL("image/jpeg", quality);
}

/** 고른 사진 → 160×160 정사각 아바타 data URL(WebP, 안 되면 JPEG). */
export async function fileToAvatarDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("사진 파일(png·jpg·webp)만 올릴 수 있어요.");
  }
  if (file.size > MAX_FILE_BYTES) {
    throw new Error("8MB 이하 사진을 골라 주세요.");
  }

  const bitmap = await loadBitmap(file);
  try {
    let dataUrl = encode(drawSquare(bitmap, 160), 0.82);
    if (dataUrl.length > MAX_DATA_URL) dataUrl = encode(drawSquare(bitmap, 160), 0.66);
    if (dataUrl.length > MAX_DATA_URL) dataUrl = encode(drawSquare(bitmap, 128), 0.6);
    if (dataUrl.length > MAX_DATA_URL) {
      throw new Error("사진이 너무 복잡해요. 다른 사진으로 시도해 주세요.");
    }
    return dataUrl;
  } finally {
    bitmap.close?.();
  }
}

// 친구들 명단의 기수(10기·11기·12기)와 교사 구분.
//
// 저장소가 공개라 학생 이름·학번·이메일 원문은 코드에 두지 않는다.
// 대신 [2026학생정보] 시트(2026학년도 기준 10학년=12기, 11학년=11기, 12학년=10기)에서
// 학년별 학번을 읽어 만든 '이메일 SHA-256 → 기수' 표만 둔다(원문 복원 불가).
// 표에 없는 사람(새로 들어온 학생)은 학번 이메일의 앞자리 규칙으로 기수를 짐작한다.
//
// 표를 다시 만들 때: 시트의 10·11·12학년 탭에서 학번을 읽고
//   sha256('bmr-bible-cohort-v1|' + '<학번>@bmrschool.org')  →  '<기수>'
// 로 cohort-hashes.json 을 새로 만든다(스크립트: work/build-cohort-map.py).
import hashes from "./cohort-hashes.json";

export type Cohort = "10기" | "11기" | "12기" | "교사";

/** 기수 필터에 쓰는 그룹 순서 — 화면 칩 순서와 같다. */
export const COHORT_ORDER: Cohort[] = ["10기", "11기", "12기", "교사"];

export function isTeacherRole(role: string | null | undefined): boolean {
  return role === "teacher" || role === "admin";
}

const SALT = "bmr-bible-cohort-v1|";
const TABLE = hashes as Record<string, string>;

function toHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let out = "";
  for (const byte of bytes) out += byte.toString(16).padStart(2, "0");
  return out;
}

/** 학번 이메일(<학번>@bmrschool.org)의 앞자리 규칙 — 해시 표에 없는 사람을 위한 보완. */
export function cohortFromEmailLocal(email: string): Cohort | null {
  const local = email.split("@")[0]?.trim() ?? "";
  if (!/^\d{4,6}$/.test(local)) return null;
  if (local.length === 4) {
    const head = local.slice(0, 2);
    if (head === "10") return "10기";
    if (head === "11") return "11기";
    if (head === "12") return "12기";
    return null;
  }
  // 6자리 학번은 예외 번호 — 2026학년도 명단 기준으로 확인한 앞 네 자리만 안다.
  const head = local.slice(0, 4);
  if (head === "2006") return "10기";
  if (head === "2107") return "10기";
  if (head === "2106") return "11기";
  return null;
}

/**
 * 이 사람의 그룹 — 교사면 '교사', 학생이면 기수. 알 수 없으면 null.
 * 이메일은 해시해서 표와 비교하므로 원문을 어디에도 남기지 않는다.
 */
export async function cohortOf(
  email: string | null | undefined,
  role: string | null | undefined,
): Promise<Cohort | null> {
  if (isTeacherRole(role)) return "교사";
  if (!email) return null;
  const value = email.trim().toLowerCase();
  if (globalThis.crypto?.subtle) {
    try {
      const digest = await globalThis.crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(SALT + value),
      );
      const hit = TABLE[toHex(digest)];
      if (hit === "10기" || hit === "11기" || hit === "12기") return hit;
    } catch {
      /* 해시를 못 만들면 아래 규칙으로 넘어간다 */
    }
  }
  return cohortFromEmailLocal(value);
}

/** 여러 사람의 그룹을 한 번에 — 같은 이메일 해시를 두 번 계산하지 않는다. */
export async function cohortsOf(
  people: { email: string | null | undefined; role: string | null | undefined }[],
): Promise<(Cohort | null)[]> {
  const cache = new Map<string, Cohort | null>();
  const out: (Cohort | null)[] = [];
  for (const person of people) {
    const key = `${person.email ?? ""}|${person.role ?? ""}`;
    if (!cache.has(key)) cache.set(key, await cohortOf(person.email, person.role));
    out.push(cache.get(key) ?? null);
  }
  return out;
}

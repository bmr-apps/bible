// 친구들 명단의 기수(11기·12기·13기)와 교사 구분.
//
// 저장소가 공개라 학생 이름·학번·이메일 원문은 코드에 두지 않는다.
// 두 가지 길로 기수를 안다.
//   ① 관리자가 /admin 에서 직접 정한 값(bible.profiles.cohort) — 이 값이 늘 먼저다.
//   ② [2026학생정보] 시트(2026학년도 기준 10학년=12기, 11학년=11기, 12학년=10기)에서
//      학년별 학번을 읽어 만든 '이메일 SHA-256 → 기수' 표(원문 복원 불가).
//      10기는 2026학년도에 졸업하므로 2026-12-17 개편에서 목록에서 뺐다.
// 표에 없는 사람(새로 들어온 학생)은 학번 이메일의 앞자리 규칙으로 기수를 짐작한다.
import hashes from "./cohort-hashes.json";

export type Cohort = "11기" | "12기" | "13기" | "교사";

/** 기수 필터에 쓰는 그룹 순서 — 화면 칩 순서와 같다(전체는 화면이 앞에 붙인다). */
export const COHORT_ORDER: Cohort[] = ["11기", "12기", "13기", "교사"];

export function isTeacherRole(role: string | null | undefined): boolean {
  return role === "teacher" || role === "admin";
}

/** 관리자가 정하는 값 — 교사 / 11기 / 12기 / 13기. */
export type MemberRoleChoice = "교사" | "11기" | "12기" | "13기";

export const MEMBER_ROLE_CHOICES: MemberRoleChoice[] = ["교사", "11기", "12기", "13기"];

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
    if (head === "11") return "11기";
    if (head === "12") return "12기";
    if (head === "13") return "13기";
    return null;
  }
  // 6자리 학번은 예외 번호 — 2026학년도 명단 기준으로 확인한 앞 네 자리만 안다.
  const head = local.slice(0, 4);
  if (head === "2106") return "11기";
  return null;
}

/**
 * 이 사람의 그룹 — 교사면 '교사', 학생이면 기수. 알 수 없으면 null.
 * 관리자가 정한 기수(manual)가 있으면 그것을 먼저 쓰고, 없으면 이메일 해시 표로 판단한다.
 * 이메일은 해시해서 표와 비교하므로 원문을 어디에도 남기지 않는다.
 */
export async function cohortOf(
  email: string | null | undefined,
  role: string | null | undefined,
  manual?: string | null,
): Promise<Cohort | null> {
  if (isTeacherRole(role)) return "교사";
  if (manual === "11기" || manual === "12기" || manual === "13기") return manual;
  if (manual === "교사") return "교사";
  if (!email) return null;
  const value = email.trim().toLowerCase();
  if (globalThis.crypto?.subtle) {
    try {
      const digest = await globalThis.crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(SALT + value),
      );
      const hit = TABLE[toHex(digest)];
      if (hit === "11기" || hit === "12기" || hit === "13기") return hit;
    } catch {
      /* 해시를 못 만들면 아래 규칙으로 넘어간다 */
    }
  }
  return cohortFromEmailLocal(value);
}

/** 여러 사람의 그룹을 한 번에 — 같은 이메일 해시를 두 번 계산하지 않는다. */
export async function cohortsOf(
  people: {
    email: string | null | undefined;
    role: string | null | undefined;
    cohort?: string | null;
  }[],
): Promise<(Cohort | null)[]> {
  const cache = new Map<string, Cohort | null>();
  const out: (Cohort | null)[] = [];
  for (const person of people) {
    const key = `${person.email ?? ""}|${person.role ?? ""}|${person.cohort ?? ""}`;
    if (!cache.has(key)) cache.set(key, await cohortOf(person.email, person.role, person.cohort));
    out.push(cache.get(key) ?? null);
  }
  return out;
}

/** 화면에 보여 줄 그룹 이름. */
export function cohortLabel(cohort: Cohort): string {
  return cohort;
}

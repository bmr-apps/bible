import { useCallback, useEffect, useState } from 'react';
import type { ChangeEvent } from 'react';
import { api, claimLegacyRecords, isAdmin } from '../api/client';
import { supabase } from '../supabase.js';
import { useToast } from '../components/Toast';
import { tpl, bi } from "../lib/i18n";

/**
 * 예전 앱(Render + 별도 Supabase)에서 내려받은 자료를 `bible.legacy_imports` 에 올리는 화면.
 *
 * 예전 앱은 로그인 아이디(UUID)가 지금과 달라서 이메일로 맞춘다. 올려 두면 각자 그 앱에
 * 처음 로그인할 때 자기 이메일 줄을 자기 계정으로 옮긴다(`claimLegacyRecords`).
 * 주소: /bible/admin/import — 승인된 개발자만 쓸 수 있다(RLS 로도 막힌다).
 */

type LegacyUser = { id: string; email: string; display_name: string; role: string; checklist_visibility: string };
type LegacyCompletion = { user_id: string; book_id: string; chapter_number: number; completed_at: string };
type LegacyGoal = {
  id: string;
  user_id: string;
  title: string;
  start_date: string;
  end_date: string;
  status: string;
  scope_preset: string;
  scope_spec: unknown;
  created_at: string;
};
type LegacyFollow = { follower_id: string; followed_id: string };
type LegacyGratitude = { user_id: string; body: string; edit_count: number; created_at: string; updated_at: string };
type LegacyConversation = { id: string };
type LegacyMember = { conversation_id: string; user_id: string; last_read_at: string | null };
type LegacyMessage = { conversation_id: string; sender_id: string; body: string; created_at: string };
type LegacyDump = {
  users: LegacyUser[];
  completions: LegacyCompletion[];
  goals: LegacyGoal[];
  follows: LegacyFollow[];
  gratitude: LegacyGratitude[];
  conversations: LegacyConversation[];
  conversation_members: LegacyMember[];
  messages: LegacyMessage[];
};

type Staged = {
  email: string;
  display_name: string;
  chapters: number;
  goals: number;
  gratitude: number;
  following: number;
  followers: number;
  conversations: number;
};

function group<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row);
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(row);
  }
  return map;
}

/** 내려받은 자료를 이메일별 묶음으로 바꾼다. */
function buildStaging(dump: LegacyDump): { email: string; payload: Record<string, unknown>; summary: Staged }[] {
  const users = dump.users ?? [];
  const byId = new Map(users.map((user) => [user.id, user]));
  const emailOf = (id: string) => byId.get(id)?.email?.toLowerCase() ?? '';

  const completions = group(dump.completions ?? [], (row) => row.user_id);
  const goals = group(dump.goals ?? [], (row) => row.user_id);
  const gratitude = group(dump.gratitude ?? [], (row) => row.user_id);
  const members = group(dump.conversation_members ?? [], (row) => row.conversation_id);
  const messages = group(dump.messages ?? [], (row) => row.conversation_id);

  return users
    .filter((user) => user.email)
    .map((user) => {
      const email = user.email.toLowerCase();
      const following = (dump.follows ?? [])
        .filter((row) => row.follower_id === user.id)
        .map((row) => emailOf(row.followed_id))
        .filter(Boolean);
      const followers = (dump.follows ?? [])
        .filter((row) => row.followed_id === user.id)
        .map((row) => emailOf(row.follower_id))
        .filter(Boolean);

      const conversations = (dump.conversations ?? [])
        .map((conversation) => {
          const people = members.get(conversation.id) ?? [];
          if (!people.some((row) => row.user_id === user.id)) return null;
          const partner = people.find((row) => row.user_id !== user.id);
          if (!partner) return null;
          const mine = people.find((row) => row.user_id === user.id);
          return {
            partner_email: emailOf(partner.user_id),
            my_last_read_at: mine?.last_read_at ?? null,
            messages: (messages.get(conversation.id) ?? []).map((message) => ({
              sender: message.sender_id === user.id ? 'me' : 'partner',
              body: message.body,
              created_at: message.created_at,
            })),
          };
        })
        .filter((row): row is NonNullable<typeof row> => Boolean(row?.partner_email));

      const mineCompletions = (completions.get(user.id) ?? []).map((row) => ({
        book_id: row.book_id,
        chapter_number: row.chapter_number,
        completed_at: row.completed_at,
      }));
      const mineGoals = (goals.get(user.id) ?? []).map((row) => ({
        title: row.title,
        start_date: row.start_date,
        end_date: row.end_date,
        status: row.status,
        scope_preset: row.scope_preset,
        scope_spec: row.scope_spec,
        created_at: row.created_at,
      }));
      const mineGratitude = (gratitude.get(user.id) ?? []).map((row) => ({
        body: row.body,
        edit_count: row.edit_count,
        created_at: row.created_at,
        updated_at: row.updated_at,
      }));

      const payload = {
        display_name: user.display_name,
        role: user.role,
        checklist_visibility: user.checklist_visibility,
        completions: mineCompletions,
        goals: mineGoals,
        gratitude: mineGratitude,
        following,
        followers,
        conversations,
      };

      return {
        email,
        payload,
        summary: {
          email,
          display_name: user.display_name,
          chapters: mineCompletions.length,
          goals: mineGoals.length,
          gratitude: mineGratitude.length,
          following: following.length,
          followers: followers.length,
          conversations: conversations.length,
        },
      };
    });
}

export function ImportPage() {
  const { showToast } = useToast();
  const [staff, setStaff] = useState<boolean | null>(null);
  const [staged, setStaged] = useState<Staged[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const loadStaged = useCallback(async () => {
    const { data } = await supabase.from('legacy_imports').select('email, payload, claimed_at').order('email');
    const rows = (data ?? []) as { email: string; payload: Record<string, unknown>; claimed_at: string | null }[];
    setStaged(
      rows.map((row) => {
        const payload = row.payload as {
          display_name?: string;
          completions?: unknown[];
          goals?: unknown[];
          gratitude?: unknown[];
          following?: unknown[];
          followers?: unknown[];
          conversations?: unknown[];
        };
        return {
          email: row.email,
          display_name: payload.display_name ?? '',
          chapters: payload.completions?.length ?? 0,
          goals: payload.goals?.length ?? 0,
          gratitude: payload.gratitude?.length ?? 0,
          following: payload.following?.length ?? 0,
          followers: payload.followers?.length ?? 0,
          conversations: payload.conversations?.length ?? 0,
        };
      }),
    );
  }, []);

  useEffect(() => {
    void isAdmin().then(setStaff);
  }, []);

  useEffect(() => {
    if (staff) void loadStaged();
  }, [staff, loadStaged]);

  const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    setMessage(null);
    try {
      const text = await file.text();
      const dump = JSON.parse(text) as LegacyDump;
      if (!Array.isArray(dump.users)) throw new Error('자료 모양이 다릅니다(users 가 없습니다).');
      const rows = buildStaging(dump);
      for (const row of rows) {
        const { error } = await supabase.from('legacy_imports').upsert(
          { email: row.email, payload: row.payload, claimed_at: null, imported_at: new Date().toISOString() },
          { onConflict: 'email' },
        );
        if (error) throw new Error(tpl`${row.email} 자료를 저장하지 못했습니다: ${error.message}`);
      }
      setMessage(tpl`${rows.length}명 분의 이전 자료를 올렸습니다.`);
      await loadStaged();
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : '자료를 올리지 못했습니다.');
    } finally {
      setBusy(false);
    }
  };

  const claimMine = async () => {
    setBusy(true);
    try {
      const result = await claimLegacyRecords(true);
      showToast(result ?? '내 이메일로 남은 이전 자료가 없습니다.');
      await api.getMe();
      await loadStaged();
    } catch (caught) {
      showToast(caught instanceof Error ? caught.message : '가져오지 못했습니다.', { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  if (staff === null) return <div className="page">권한을 확인하는 중…</div>;
  if (!staff) {
    return (
      <div className="page">
        <section className="card panel empty">
          <h2>이전 자료 가져오기</h2>
          <p className="muted">이 화면은 앱 승인 개발자만 쓸 수 있습니다.</p>
        </section>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">관리자</p>
          <h1>이전 자료 가져오기</h1>
          <p className="page-copy">
            예전 앱에서 내려받은 JSON(users · completions · goals · gratitude · follows · messages)을 올리면
            이메일별로 나눠 두고, 각자 처음 로그인할 때 자기 계정으로 옮깁니다.
          </p>
        </div>
      </div>

      <section className="card panel">
        <label className="field">
          <span>이전 자료 JSON</span>
          <input type="file" accept="application/json,.json" onChange={(event) => void onFile(event)} disabled={busy} />
        </label>
        <p className="muted small">{busy ? '올리는 중…' : '파일을 고르면 바로 이 앱 데이터베이스에 저장됩니다.'}</p>
        {message && <p className="muted small">{message}</p>}
        <button type="button" className="secondary-btn" onClick={() => void claimMine()} disabled={busy}>
          내 계정으로 지금 가져오기
        </button>
      </section>

      <section className="card panel">
        <h2>올라온 자료</h2>
        {staged.length === 0 ? (
          <p className="muted">아직 없습니다.</p>
        ) : (
          <ul className="recent-list">
            {staged.map((row) => (
              <li key={row.email}>
                <span className="recent-name">
                  {row.display_name} <b>{row.email}</b>
                </span>
                <span className="recent-time">
                  {bi(
                    `읽기 ${row.chapters}장 · 목표 ${row.goals} · 감사 ${row.gratitude} · 팔로우 ${row.following}/${row.followers} · 대화 ${row.conversations}`,
                    `Reading ${row.chapters} · Goals ${row.goals} · Gratitude ${row.gratitude} · Follows ${row.following}/${row.followers} · Messages ${row.conversations}`,
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

-- 별무리 성경읽기 — 표·정책·시드 (BMR APPS 공용 Supabase, bible 스키마)
-- 예전 Render + 별도 Supabase 앱의 데이터 구조를 그대로 옮기고, 로그인 아이디가 달라진 만큼
-- 이메일 기준 이전 자료표(legacy_imports)를 함께 둔다.

-- ── 프로필 ────────────────────────────────────────────────────────────────
create table if not exists bible.profiles (
  user_id uuid primary key,
  email text not null,
  display_name text not null,
  avatar_url text,
  role text not null default 'student' check (role in ('student', 'teacher', 'admin')),
  checklist_visibility text not null default 'school' check (checklist_visibility in ('school', 'private')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_login_at timestamptz
);
create unique index if not exists profiles_email_key on bible.profiles (lower(email));

-- ── 성경 66권 카탈로그 ────────────────────────────────────────────────────
create table if not exists bible.books (
  id text primary key,
  canonical_code text not null unique,
  name_ko text not null unique,
  testament text not null check (testament in ('old', 'new')),
  canonical_order integer not null unique,
  chapter_count integer not null check (chapter_count > 0)
);

-- ── 읽기 기록 ─────────────────────────────────────────────────────────────
create table if not exists bible.reading_completions (
  user_id uuid not null references bible.profiles(user_id) on delete cascade,
  book_id text not null references bible.books(id),
  chapter_number integer not null check (chapter_number > 0),
  completed_at timestamptz not null default now(),
  primary key (user_id, book_id, chapter_number)
);
create index if not exists reading_completions_user_book on bible.reading_completions (user_id, book_id);

-- ── 목표 ──────────────────────────────────────────────────────────────────
create table if not exists bible.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references bible.profiles(user_id) on delete cascade,
  title text not null default '나의 읽기 목표',
  goal_type text not null default 'whole_bible_once',
  start_date date not null,
  end_date date not null,
  status text not null default 'active' check (status in ('active', 'completed', 'archived')),
  scope_preset text not null default 'all' check (scope_preset in ('all', 'old', 'new', 'custom')),
  scope_spec jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date >= start_date)
);
create index if not exists goals_user_status on bible.goals (user_id, status);

create table if not exists bible.goal_invitations (
  id uuid primary key default gen_random_uuid(),
  goal_id uuid not null references bible.goals(id) on delete cascade,
  inviter_id uuid not null references bible.profiles(user_id) on delete cascade,
  invitee_id uuid not null references bible.profiles(user_id) on delete cascade,
  message text,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  unique (goal_id, invitee_id),
  check (inviter_id <> invitee_id)
);
create index if not exists goal_invitations_invitee on bible.goal_invitations (invitee_id, status);

create table if not exists bible.goal_messages (
  id uuid primary key default gen_random_uuid(),
  goal_id uuid not null references bible.goals(id) on delete cascade,
  sender_id uuid not null references bible.profiles(user_id) on delete cascade,
  body text not null check (length(btrim(body)) > 0),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists goal_messages_goal on bible.goal_messages (goal_id, created_at);

-- ── 팔로우 ────────────────────────────────────────────────────────────────
create table if not exists bible.follows (
  follower_id uuid not null references bible.profiles(user_id) on delete cascade,
  followed_id uuid not null references bible.profiles(user_id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, followed_id),
  check (follower_id <> followed_id)
);
create index if not exists follows_followed on bible.follows (followed_id);

-- ── 1:1 대화 ──────────────────────────────────────────────────────────────
create table if not exists bible.conversations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists bible.conversation_members (
  conversation_id uuid not null references bible.conversations(id) on delete cascade,
  user_id uuid not null references bible.profiles(user_id) on delete cascade,
  joined_at timestamptz not null default now(),
  last_read_at timestamptz,
  primary key (conversation_id, user_id)
);
create index if not exists conversation_members_user on bible.conversation_members (user_id);

create table if not exists bible.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references bible.conversations(id) on delete cascade,
  sender_id uuid not null references bible.profiles(user_id) on delete cascade,
  body text not null check (length(btrim(body)) > 0),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists messages_conversation on bible.messages (conversation_id, created_at);

-- ── 한줄감사 ──────────────────────────────────────────────────────────────
create table if not exists bible.gratitude_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references bible.profiles(user_id) on delete cascade,
  body text not null check (length(btrim(body)) > 0),
  edit_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists gratitude_user_created on bible.gratitude_entries (user_id, created_at);
create index if not exists gratitude_created on bible.gratitude_entries (created_at);

-- ── 이전 앱 자료(이메일 기준) ─────────────────────────────────────────────
create table if not exists bible.legacy_imports (
  id bigint generated always as identity primary key,
  email text not null,
  payload jsonb not null,
  imported_at timestamptz not null default now(),
  claimed_at timestamptz
);
create unique index if not exists legacy_imports_email_key on bible.legacy_imports (email);

-- ── 도우미 함수(참/거짓만 돌려준다) ───────────────────────────────────────
create or replace function bible.is_school_user() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select bmr.email()) ilike '%@bmrschool.org', false)
$$;

-- bmr.is_staff() 가 없는 환경에서도 마이그레이션이 멈추지 않도록 본문은 실행할 때 푼다.
create or replace function bible.is_staff() returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v boolean;
begin
  execute 'select coalesce((select bmr.is_staff()), false)' into v;
  return coalesce(v, false);
exception when others then
  return false;
end $$;

create or replace function bible.is_conversation_member(p_conversation uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from bible.conversation_members m
    where m.conversation_id = p_conversation and m.user_id = (select bmr.uid())
  )
$$;

create or replace function bible.is_goal_member(p_goal uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from bible.goals g where g.id = p_goal and g.user_id = (select bmr.uid()))
      or exists (
        select 1 from bible.goal_invitations i
        where i.goal_id = p_goal and i.invitee_id = (select bmr.uid()) and i.status = 'accepted'
      )
$$;

grant execute on function bible.is_school_user() to authenticated;
grant execute on function bible.is_staff() to authenticated;
grant execute on function bible.is_conversation_member(uuid) to authenticated;
grant execute on function bible.is_goal_member(uuid) to authenticated;

-- ── 행 보안 정책(RLS) ─────────────────────────────────────────────────────
alter table bible.profiles enable row level security;
alter table bible.books enable row level security;
alter table bible.reading_completions enable row level security;
alter table bible.goals enable row level security;
alter table bible.goal_invitations enable row level security;
alter table bible.goal_messages enable row level security;
alter table bible.follows enable row level security;
alter table bible.conversations enable row level security;
alter table bible.conversation_members enable row level security;
alter table bible.messages enable row level security;
alter table bible.gratitude_entries enable row level security;
alter table bible.legacy_imports enable row level security;

-- profiles: 학교 계정은 서로의 이름·사진을 본다. 쓰기는 자기 것만.
drop policy if exists profiles_select on bible.profiles;
create policy profiles_select on bible.profiles for select to authenticated
  using ((select bible.is_school_user()));
drop policy if exists profiles_insert on bible.profiles;
create policy profiles_insert on bible.profiles for insert to authenticated
  with check (
    user_id = (select bmr.uid())
    and lower(email) = lower(coalesce((select bmr.email()), ''))
    and (select bible.is_school_user())
  );
drop policy if exists profiles_update on bible.profiles;
create policy profiles_update on bible.profiles for update to authenticated
  using (user_id = (select bmr.uid())) with check (user_id = (select bmr.uid()));

-- books: 카탈로그는 모두 읽기만.
drop policy if exists books_select on bible.books;
create policy books_select on bible.books for select to authenticated using (true);

-- reading_completions: 내 것만 쓰고, 남의 것은 읽기표를 공개한 사람만 읽는다.
drop policy if exists completions_select on bible.reading_completions;
create policy completions_select on bible.reading_completions for select to authenticated
  using (
    user_id = (select bmr.uid())
    or (
      (select bible.is_school_user())
      and exists (
        select 1 from bible.profiles p
        where p.user_id = reading_completions.user_id
          and p.is_active and p.checklist_visibility = 'school'
      )
    )
  );
drop policy if exists completions_insert on bible.reading_completions;
create policy completions_insert on bible.reading_completions for insert to authenticated
  with check (user_id = (select bmr.uid()));
drop policy if exists completions_update on bible.reading_completions;
create policy completions_update on bible.reading_completions for update to authenticated
  using (user_id = (select bmr.uid())) with check (user_id = (select bmr.uid()));
drop policy if exists completions_delete on bible.reading_completions;
create policy completions_delete on bible.reading_completions for delete to authenticated
  using (user_id = (select bmr.uid()));

-- goals: 내 목표 + 내가 수락한 함께 읽기 목표.
drop policy if exists goals_select on bible.goals;
create policy goals_select on bible.goals for select to authenticated
  using (
    user_id = (select bmr.uid())
    or exists (
      select 1 from bible.goal_invitations i
      where i.goal_id = goals.id and i.invitee_id = (select bmr.uid()) and i.status = 'accepted'
    )
  );
drop policy if exists goals_insert on bible.goals;
create policy goals_insert on bible.goals for insert to authenticated
  with check (user_id = (select bmr.uid()));
drop policy if exists goals_update on bible.goals;
create policy goals_update on bible.goals for update to authenticated
  using (user_id = (select bmr.uid())) with check (user_id = (select bmr.uid()));
drop policy if exists goals_delete on bible.goals;
create policy goals_delete on bible.goals for delete to authenticated
  using (user_id = (select bmr.uid()));

-- goal_invitations: 보낸 사람·받은 사람이 보고, 목표 주인만 보낸다.
drop policy if exists invitations_select on bible.goal_invitations;
create policy invitations_select on bible.goal_invitations for select to authenticated
  using (inviter_id = (select bmr.uid()) or invitee_id = (select bmr.uid()));
drop policy if exists invitations_insert on bible.goal_invitations;
create policy invitations_insert on bible.goal_invitations for insert to authenticated
  with check (
    inviter_id = (select bmr.uid())
    and exists (select 1 from bible.goals g where g.id = goal_id and g.user_id = (select bmr.uid()))
  );
drop policy if exists invitations_update on bible.goal_invitations;
create policy invitations_update on bible.goal_invitations for update to authenticated
  using (inviter_id = (select bmr.uid()) or invitee_id = (select bmr.uid()))
  with check (inviter_id = (select bmr.uid()) or invitee_id = (select bmr.uid()));
drop policy if exists invitations_delete on bible.goal_invitations;
create policy invitations_delete on bible.goal_invitations for delete to authenticated
  using (inviter_id = (select bmr.uid()));

-- goal_messages: 목표 주인과 수락한 참여자만.
drop policy if exists goal_messages_select on bible.goal_messages;
create policy goal_messages_select on bible.goal_messages for select to authenticated
  using ((select bible.is_goal_member(goal_id)));
drop policy if exists goal_messages_insert on bible.goal_messages;
create policy goal_messages_insert on bible.goal_messages for insert to authenticated
  with check (sender_id = (select bmr.uid()) and (select bible.is_goal_member(goal_id)));

-- follows: 학교 계정은 서로의 팔로우를 보고, 내 팔로우만 만든다.
drop policy if exists follows_select on bible.follows;
create policy follows_select on bible.follows for select to authenticated
  using ((select bible.is_school_user()));
drop policy if exists follows_insert on bible.follows;
create policy follows_insert on bible.follows for insert to authenticated
  with check (follower_id = (select bmr.uid()));
drop policy if exists follows_delete on bible.follows;
create policy follows_delete on bible.follows for delete to authenticated
  using (follower_id = (select bmr.uid()));

-- conversations / members / messages
drop policy if exists conversations_select on bible.conversations;
create policy conversations_select on bible.conversations for select to authenticated
  using ((select bible.is_conversation_member(id)));
drop policy if exists conversations_insert on bible.conversations;
create policy conversations_insert on bible.conversations for insert to authenticated
  with check ((select bible.is_school_user()));
drop policy if exists conversations_update on bible.conversations;
create policy conversations_update on bible.conversations for update to authenticated
  using ((select bible.is_conversation_member(id)))
  with check ((select bible.is_conversation_member(id)));

drop policy if exists conversation_members_select on bible.conversation_members;
create policy conversation_members_select on bible.conversation_members for select to authenticated
  using (user_id = (select bmr.uid()) or (select bible.is_conversation_member(conversation_id)));
drop policy if exists conversation_members_insert on bible.conversation_members;
create policy conversation_members_insert on bible.conversation_members for insert to authenticated
  with check (user_id = (select bmr.uid()) or (select bible.is_conversation_member(conversation_id)));
drop policy if exists conversation_members_update on bible.conversation_members;
create policy conversation_members_update on bible.conversation_members for update to authenticated
  using (user_id = (select bmr.uid())) with check (user_id = (select bmr.uid()));

drop policy if exists messages_select on bible.messages;
create policy messages_select on bible.messages for select to authenticated
  using ((select bible.is_conversation_member(conversation_id)));
drop policy if exists messages_insert on bible.messages;
create policy messages_insert on bible.messages for insert to authenticated
  with check (sender_id = (select bmr.uid()) and (select bible.is_conversation_member(conversation_id)));

-- 한줄감사: 항상 공개(같은 학교 사람끼리), 쓰기는 자기 것만.
drop policy if exists gratitude_select on bible.gratitude_entries;
create policy gratitude_select on bible.gratitude_entries for select to authenticated
  using ((select bible.is_school_user()));
drop policy if exists gratitude_insert on bible.gratitude_entries;
create policy gratitude_insert on bible.gratitude_entries for insert to authenticated
  with check (user_id = (select bmr.uid()));
drop policy if exists gratitude_update on bible.gratitude_entries;
create policy gratitude_update on bible.gratitude_entries for update to authenticated
  using (user_id = (select bmr.uid())) with check (user_id = (select bmr.uid()));
drop policy if exists gratitude_delete on bible.gratitude_entries;
create policy gratitude_delete on bible.gratitude_entries for delete to authenticated
  using (user_id = (select bmr.uid()));

-- 이전 자료: 자기 이메일 줄은 자기가 읽고 자기 계정으로 옮긴다. 올리기는 승인 개발자.
drop policy if exists legacy_select on bible.legacy_imports;
create policy legacy_select on bible.legacy_imports for select to authenticated
  using (lower(email) = lower(coalesce((select bmr.email()), '')) or (select bible.is_staff()));
drop policy if exists legacy_insert on bible.legacy_imports;
create policy legacy_insert on bible.legacy_imports for insert to authenticated
  with check (lower(email) = lower(coalesce((select bmr.email()), '')) or (select bible.is_staff()));
drop policy if exists legacy_update on bible.legacy_imports;
create policy legacy_update on bible.legacy_imports for update to authenticated
  using (lower(email) = lower(coalesce((select bmr.email()), '')) or (select bible.is_staff()))
  with check (lower(email) = lower(coalesce((select bmr.email()), '')) or (select bible.is_staff()));

-- ── 권한 ──────────────────────────────────────────────────────────────────
grant select on bible.profiles, bible.books, bible.reading_completions, bible.goals,
  bible.goal_invitations, bible.goal_messages, bible.follows, bible.conversations,
  bible.conversation_members, bible.messages, bible.gratitude_entries, bible.legacy_imports
  to authenticated;
grant insert, update, delete on bible.reading_completions, bible.goals, bible.goal_invitations,
  bible.goal_messages, bible.follows, bible.gratitude_entries to authenticated;
grant insert, update on bible.conversations, bible.conversation_members to authenticated;
grant insert on bible.messages to authenticated;
grant insert on bible.legacy_imports to authenticated;
grant update (payload, imported_at, claimed_at) on bible.legacy_imports to authenticated;
grant usage, select on all sequences in schema bible to authenticated;

-- ── 진행률 요약 보기(남의 읽기표는 RLS 가 공개한 사람만 남긴다) ────────────
create or replace view bible.progress_counts with (security_invoker = true) as
  select user_id, count(*)::int as completed from bible.reading_completions group by user_id;
grant select on bible.progress_counts to authenticated;

-- ── 성경 66권 시드 ────────────────────────────────────────────────────────
insert into bible.books (id, canonical_code, name_ko, testament, canonical_order, chapter_count) values
  ('gen', 'gen', '창세기', 'old', 1, 50),
  ('exo', 'exo', '출애굽기', 'old', 2, 40),
  ('lev', 'lev', '레위기', 'old', 3, 27),
  ('num', 'num', '민수기', 'old', 4, 36),
  ('deu', 'deu', '신명기', 'old', 5, 34),
  ('jos', 'jos', '여호수아', 'old', 6, 24),
  ('jdg', 'jdg', '사사기', 'old', 7, 21),
  ('rut', 'rut', '룻기', 'old', 8, 4),
  ('1sa', '1sa', '사무엘상', 'old', 9, 31),
  ('2sa', '2sa', '사무엘하', 'old', 10, 24),
  ('1ki', '1ki', '열왕기상', 'old', 11, 22),
  ('2ki', '2ki', '열왕기하', 'old', 12, 25),
  ('1ch', '1ch', '역대상', 'old', 13, 29),
  ('2ch', '2ch', '역대하', 'old', 14, 36),
  ('ezr', 'ezr', '에스라', 'old', 15, 10),
  ('neh', 'neh', '느헤미야', 'old', 16, 13),
  ('est', 'est', '에스더', 'old', 17, 10),
  ('job', 'job', '욥기', 'old', 18, 42),
  ('psa', 'psa', '시편', 'old', 19, 150),
  ('pro', 'pro', '잠언', 'old', 20, 31),
  ('ecc', 'ecc', '전도서', 'old', 21, 12),
  ('sng', 'sng', '아가', 'old', 22, 8),
  ('isa', 'isa', '이사야', 'old', 23, 66),
  ('jer', 'jer', '예레미야', 'old', 24, 52),
  ('lam', 'lam', '예레미야애가', 'old', 25, 5),
  ('ezk', 'ezk', '에스겔', 'old', 26, 48),
  ('dan', 'dan', '다니엘', 'old', 27, 12),
  ('hos', 'hos', '호세아', 'old', 28, 14),
  ('jol', 'jol', '요엘', 'old', 29, 3),
  ('amo', 'amo', '아모스', 'old', 30, 9),
  ('oba', 'oba', '오바댜', 'old', 31, 1),
  ('jon', 'jon', '요나', 'old', 32, 4),
  ('mic', 'mic', '미가', 'old', 33, 7),
  ('nam', 'nam', '나훔', 'old', 34, 3),
  ('hab', 'hab', '하박국', 'old', 35, 3),
  ('zep', 'zep', '스바냐', 'old', 36, 3),
  ('hag', 'hag', '학개', 'old', 37, 2),
  ('zec', 'zec', '스가랴', 'old', 38, 14),
  ('mal', 'mal', '말라기', 'old', 39, 4),
  ('mat', 'mat', '마태복음', 'new', 40, 28),
  ('mrk', 'mrk', '마가복음', 'new', 41, 16),
  ('luk', 'luk', '누가복음', 'new', 42, 24),
  ('jhn', 'jhn', '요한복음', 'new', 43, 21),
  ('act', 'act', '사도행전', 'new', 44, 28),
  ('rom', 'rom', '로마서', 'new', 45, 16),
  ('1co', '1co', '고린도전서', 'new', 46, 16),
  ('2co', '2co', '고린도후서', 'new', 47, 13),
  ('gal', 'gal', '갈라디아서', 'new', 48, 6),
  ('eph', 'eph', '에베소서', 'new', 49, 6),
  ('php', 'php', '빌립보서', 'new', 50, 4),
  ('col', 'col', '골로새서', 'new', 51, 4),
  ('1th', '1th', '데살로니가전서', 'new', 52, 5),
  ('2th', '2th', '데살로니가후서', 'new', 53, 3),
  ('1ti', '1ti', '디모데전서', 'new', 54, 6),
  ('2ti', '2ti', '디모데후서', 'new', 55, 4),
  ('tit', 'tit', '디도서', 'new', 56, 3),
  ('phm', 'phm', '빌레몬서', 'new', 57, 1),
  ('heb', 'heb', '히브리서', 'new', 58, 13),
  ('jas', 'jas', '야고보서', 'new', 59, 5),
  ('1pe', '1pe', '베드로전서', 'new', 60, 5),
  ('2pe', '2pe', '베드로후서', 'new', 61, 3),
  ('1jn', '1jn', '요한일서', 'new', 62, 5),
  ('2jn', '2jn', '요한이서', 'new', 63, 1),
  ('3jn', '3jn', '요한삼서', 'new', 64, 1),
  ('jud', 'jud', '유다서', 'new', 65, 1),
  ('rev', 'rev', '요한계시록', 'new', 66, 22)
on conflict (id) do nothing;

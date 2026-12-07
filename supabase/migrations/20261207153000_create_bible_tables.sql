-- 별무리 성경 읽기 v1 — 읽기 진도·형광펜·북마크·묵상 노트·공동체 읽기 방
-- 규칙: 모든 객체는 bible. 스키마 안에, 정책에서는 auth.uid() 대신 bmr.uid()

-- ---------- 내 프로필(방에 보이는 이름) ----------
create table if not exists bible.profiles (
  user_id uuid primary key,
  display_name text not null check (char_length(display_name) between 1 and 40),
  updated_at timestamptz not null default now()
);
alter table bible.profiles enable row level security;
drop policy if exists "내 프로필 읽기" on bible.profiles;
create policy "내 프로필 읽기" on bible.profiles for select to authenticated using (user_id = (select bmr.uid()));
drop policy if exists "내 프로필 쓰기" on bible.profiles;
create policy "내 프로필 쓰기" on bible.profiles for insert to authenticated with check (user_id = (select bmr.uid()));
drop policy if exists "내 프로필 고치기" on bible.profiles;
create policy "내 프로필 고치기" on bible.profiles for update to authenticated using (user_id = (select bmr.uid())) with check (user_id = (select bmr.uid()));
grant select, insert, update on bible.profiles to authenticated;

-- ---------- 읽기 계획 ----------
create table if not exists bible.plan_state (
  user_id uuid primary key,
  kind text not null default 'year' check (kind in ('year','mcheyne','nt90','custom')),
  start_date date not null default current_date,
  custom jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table bible.plan_state enable row level security;
drop policy if exists "내 계획" on bible.plan_state;
create policy "내 계획" on bible.plan_state for all to authenticated
  using (user_id = (select bmr.uid())) with check (user_id = (select bmr.uid()));
grant select, insert, update, delete on bible.plan_state to authenticated;

-- ---------- 완독한 장 ----------
create table if not exists bible.chapter_done (
  user_id uuid not null,
  book smallint not null check (book between 1 and 66),
  chapter smallint not null check (chapter between 1 and 150),
  done_at timestamptz not null default now(),
  primary key (user_id, book, chapter)
);
create index if not exists chapter_done_user_idx on bible.chapter_done (user_id, done_at desc);
alter table bible.chapter_done enable row level security;
drop policy if exists "내 완독" on bible.chapter_done;
create policy "내 완독" on bible.chapter_done for all to authenticated
  using (user_id = (select bmr.uid())) with check (user_id = (select bmr.uid()));
grant select, insert, update, delete on bible.chapter_done to authenticated;

-- ---------- 형광펜 ----------
create table if not exists bible.highlights (
  user_id uuid not null,
  book smallint not null check (book between 1 and 66),
  chapter smallint not null check (chapter between 1 and 150),
  verse smallint not null check (verse between 1 and 200),
  color text not null check (color in ('y','g','b','p','o')),
  updated_at timestamptz not null default now(),
  primary key (user_id, book, chapter, verse)
);
alter table bible.highlights enable row level security;
drop policy if exists "내 형광펜" on bible.highlights;
create policy "내 형광펜" on bible.highlights for all to authenticated
  using (user_id = (select bmr.uid())) with check (user_id = (select bmr.uid()));
grant select, insert, update, delete on bible.highlights to authenticated;

-- ---------- 북마크 ----------
create table if not exists bible.bookmarks (
  user_id uuid not null,
  book smallint not null check (book between 1 and 66),
  chapter smallint not null check (chapter between 1 and 150),
  verse smallint not null check (verse between 1 and 200),
  created_at timestamptz not null default now(),
  primary key (user_id, book, chapter, verse)
);
alter table bible.bookmarks enable row level security;
drop policy if exists "내 북마크" on bible.bookmarks;
create policy "내 북마크" on bible.bookmarks for all to authenticated
  using (user_id = (select bmr.uid())) with check (user_id = (select bmr.uid()));
grant select, insert, update, delete on bible.bookmarks to authenticated;

-- ---------- 묵상 노트 ----------
create table if not exists bible.notes (
  id text primary key,
  user_id uuid not null,
  book smallint not null check (book between 1 and 66),
  chapter smallint not null check (chapter between 1 and 150),
  verse smallint check (verse between 1 and 200),
  body text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists notes_user_idx on bible.notes (user_id, updated_at desc);
alter table bible.notes enable row level security;
drop policy if exists "내 노트" on bible.notes;
create policy "내 노트" on bible.notes for all to authenticated
  using (user_id = (select bmr.uid())) with check (user_id = (select bmr.uid()));
grant select, insert, update, delete on bible.notes to authenticated;

-- ---------- 공동체 읽기 방 ----------
create table if not exists bible.rooms (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  code text not null unique,
  owner uuid not null,
  plan jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create table if not exists bible.room_members (
  room_id uuid not null references bible.rooms(id) on delete cascade,
  user_id uuid not null,
  display_name text,
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id)
);
create index if not exists room_members_user_idx on bible.room_members (user_id);
create table if not exists bible.room_notes (
  id text primary key,
  room_id uuid not null references bible.rooms(id) on delete cascade,
  user_id uuid not null,
  display_name text,
  book smallint not null check (book between 1 and 66),
  chapter smallint not null check (chapter between 1 and 150),
  verse smallint check (verse between 1 and 200),
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists room_notes_room_idx on bible.room_notes (room_id, created_at desc);

-- 방 멤버인지 확인하는 도우미 (security definer 라 RLS 재귀가 없다)
create or replace function bible.is_room_member(p_room uuid, p_user uuid default bmr.uid())
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from bible.room_members m where m.room_id = p_room and m.user_id = p_user)
$$;

-- 초대 코드 만들기 (헷갈리는 글자 제외: I·O·0·1)
create or replace function bible.make_room_code()
returns text language plpgsql security definer set search_path = '' as $$
declare
  chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  c text;
  i int;
  j int;
begin
  for i in 1..80 loop
    c := '';
    for j in 1..6 loop
      c := c || substr(chars, 1 + floor(random() * length(chars))::int, 1);
    end loop;
    if not exists (select 1 from bible.rooms r where r.code = c) then
      return c;
    end if;
  end loop;
  return upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
end $$;

-- 프로필 이름 (없으면 '이름 없음')
create or replace function bible.display_name_of(p_user uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select p.display_name from bible.profiles p where p.user_id = p_user), '이름 없음')
$$;

alter table bible.rooms enable row level security;
alter table bible.room_members enable row level security;
alter table bible.room_notes enable row level security;

drop policy if exists "우리 방 읽기" on bible.rooms;
create policy "우리 방 읽기" on bible.rooms for select to authenticated
  using (bible.is_room_member(id));
drop policy if exists "방 고치기(방장)" on bible.rooms;
create policy "방 고치기(방장)" on bible.rooms for update to authenticated
  using (owner = (select bmr.uid())) with check (owner = (select bmr.uid()));

drop policy if exists "우리 방 멤버 보기" on bible.room_members;
create policy "우리 방 멤버 보기" on bible.room_members for select to authenticated
  using (bible.is_room_member(room_id));
drop policy if exists "내 멤버 자리 지우기" on bible.room_members;
create policy "내 멤버 자리 지우기" on bible.room_members for delete to authenticated
  using (user_id = (select bmr.uid()));

drop policy if exists "우리 방 나눔 보기" on bible.room_notes;
create policy "우리 방 나눔 보기" on bible.room_notes for select to authenticated
  using (bible.is_room_member(room_id));
drop policy if exists "우리 방 나눔 쓰기" on bible.room_notes;
create policy "우리 방 나눔 쓰기" on bible.room_notes for insert to authenticated
  with check (user_id = (select bmr.uid()) and bible.is_room_member(room_id));
drop policy if exists "내 나눔 지우기" on bible.room_notes;
create policy "내 나눔 지우기" on bible.room_notes for delete to authenticated
  using (user_id = (select bmr.uid()));

grant select, update on bible.rooms to authenticated;
grant select, delete on bible.room_members to authenticated;
grant select, insert, delete on bible.room_notes to authenticated;

-- ---------- 방 만들기·참여 (초대 코드 확인은 함수 안에서) ----------
create or replace function bible.create_room(p_name text, p_plan jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := bmr.uid();
  r bible.rooms;
begin
  if me is null then raise exception '로그인이 필요합니다.'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception '방 이름을 적어 주세요.'; end if;
  insert into bible.rooms (name, code, owner, plan)
  values (left(trim(p_name), 60), bible.make_room_code(), me, coalesce(p_plan, '{}'::jsonb))
  returning * into r;
  insert into bible.room_members (room_id, user_id, display_name)
  values (r.id, me, bible.display_name_of(me))
  on conflict do nothing;
  return jsonb_build_object('id', r.id, 'name', r.name, 'code', r.code, 'plan', r.plan, 'owner', r.owner, 'created_at', r.created_at);
end $$;

create or replace function bible.join_room(p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := bmr.uid();
  r bible.rooms;
begin
  if me is null then raise exception '로그인이 필요합니다.'; end if;
  select * into r from bible.rooms where upper(code) = upper(trim(p_code));
  if not found then raise exception '그 초대 코드의 방이 없습니다. 코드를 다시 확인해 주세요.'; end if;
  insert into bible.room_members (room_id, user_id, display_name)
  values (r.id, me, bible.display_name_of(me))
  on conflict (room_id, user_id) do update set display_name = excluded.display_name;
  return jsonb_build_object('id', r.id, 'name', r.name, 'code', r.code, 'plan', r.plan, 'owner', r.owner, 'created_at', r.created_at);
end $$;

-- 방 구성원 진도 (장 번호는 book*1000 + chapter 로 넘긴다)
create or replace function bible.room_progress(p_room_id uuid, p_chapters int[])
returns table (user_id uuid, display_name text, done_in_plan int, total_done int, last_done timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not bible.is_room_member(p_room_id) then
    raise exception '이 방의 멤버가 아닙니다.';
  end if;
  return query
    select m.user_id,
           coalesce(m.display_name, '이름 없음') as display_name,
           count(cd.book) filter (where (cd.book * 1000 + cd.chapter) = any (p_chapters))::int as done_in_plan,
           count(cd.book)::int as total_done,
           max(cd.done_at) as last_done
    from bible.room_members m
    left join bible.chapter_done cd on cd.user_id = m.user_id
    where m.room_id = p_room_id
    group by m.user_id, m.display_name;
end $$;

grant execute on function bible.is_room_member(uuid, uuid) to authenticated;
grant execute on function bible.display_name_of(uuid) to authenticated;
grant execute on function bible.create_room(text, jsonb) to authenticated;
grant execute on function bible.join_room(text) to authenticated;
grant execute on function bible.room_progress(uuid, int[]) to authenticated;

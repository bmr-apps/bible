-- 별무리 성경읽기 — 기도 나눔 (기도 제목 · 함께 기도했어요)
-- 2026-12-17 신규 메뉴 1/4:
--   기도 제목을 짧은 제목·본문으로 올리고(실명 기본, 익명 고르기), 각 카드에서
--   '🙏 함께 기도했어요'를 눌러 참여 수를 센다. 댓글은 두지 않는다(사용자 선택 2-1).
--   본인 글은 고치고 지울 수 있고, 관리자는 문제가 되는 글을 지울 수 있다.
--
-- 익명 글의 작성자는 묵상 나눔과 같은 방식으로 두 겹으로 감춘다.
--   · 원본 표(prayer_requests)의 user_id 칸은 앱 권한에서 읽지 못하게 막는다.
--   · 앱은 작성자 정보를 가려서 돌려주는 함수(prayer_feed)로만 글을 읽는다.
--   · 실제 작성자를 보는 것은 본인과 시스템 관리자(bmr.is_staff())뿐이다.
--     (일반 교사 계정에도 익명 글의 실명은 내려가지 않는다.)

-- ── 1. 표 ─────────────────────────────────────────────────────────────────
create table if not exists bible.prayer_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references bible.profiles(user_id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 80),
  body text not null check (length(btrim(body)) between 1 and 1500),
  is_anonymous boolean not null default false,
  is_answered boolean not null default false,
  edited_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists prayer_requests_created on bible.prayer_requests (created_at desc);
create index if not exists prayer_requests_user on bible.prayer_requests (user_id, created_at desc);

comment on table bible.prayer_requests is '기도 나눔의 기도 제목. 익명 글의 작성자는 prayer_feed()가 가려서 준다.';
comment on column bible.prayer_requests.is_answered is '응답받은 기도로 표시했는지(글쓴이가 바꾼다).';

-- '함께 기도했어요' 참여 기록 — 한 사람이 한 글에 한 번만 남을 수 있다.
create table if not exists bible.prayer_supports (
  request_id uuid not null references bible.prayer_requests(id) on delete cascade,
  user_id uuid not null references bible.profiles(user_id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (request_id, user_id)
);
create index if not exists prayer_supports_request on bible.prayer_supports (request_id);

-- ── 2. 행 보안 ────────────────────────────────────────────────────────────
alter table bible.prayer_requests enable row level security;
alter table bible.prayer_supports enable row level security;

-- 글: 별무리 학교 계정이면 모두 읽고, 쓰기·고치기는 자기 것만.
drop policy if exists prayer_requests_select on bible.prayer_requests;
create policy prayer_requests_select on bible.prayer_requests for select to authenticated
  using ((select bible.is_school_user()));
drop policy if exists prayer_requests_insert on bible.prayer_requests;
create policy prayer_requests_insert on bible.prayer_requests for insert to authenticated
  with check (user_id = (select bmr.uid()) and (select bible.is_school_user()));
drop policy if exists prayer_requests_update on bible.prayer_requests;
create policy prayer_requests_update on bible.prayer_requests for update to authenticated
  using (user_id = (select bmr.uid())) with check (user_id = (select bmr.uid()));
drop policy if exists prayer_requests_delete on bible.prayer_requests;
create policy prayer_requests_delete on bible.prayer_requests for delete to authenticated
  using (user_id = (select bmr.uid()) or (select bible.is_staff()));

-- 참여 기록: 앱은 함수(toggle_prayer_support)로만 남기고 지운다.
-- 표를 직접 읽거나 쓰는 길은 열지 않는다(누가 기도했는지는 참여 수로만 보인다).
drop policy if exists prayer_supports_select on bible.prayer_supports;
drop policy if exists prayer_supports_insert on bible.prayer_supports;
drop policy if exists prayer_supports_delete on bible.prayer_supports;

-- ── 3. 읽기 창구 — 작성자 정보를 가려서 돌려주는 함수 ─────────────────────
create or replace function bible.prayer_feed()
returns table (
  id uuid,
  author_id uuid,
  author_name text,
  author_avatar_url text,
  author_role text,
  mine boolean,
  title text,
  body text,
  is_anonymous boolean,
  is_answered boolean,
  support_count integer,
  supported boolean,
  created_at timestamptz,
  updated_at timestamptz,
  edited_count integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id,
    -- 익명 글이면 작성자 id 를 내보내지 않는다(본인·시스템 관리자에게만).
    case
      when p.is_anonymous
        and not (p.user_id = (select bmr.uid()) or (select bible.is_staff()))
        then null
      else p.user_id
    end as author_id,
    case
      when not p.is_anonymous then coalesce(pr.display_name, '친구')
      when p.user_id = (select bmr.uid()) then '익명 (내 글)'
      when (select bible.is_staff()) then '익명 (' || coalesce(pr.display_name, '알 수 없음') || ')'
      else '익명'
    end as author_name,
    case when p.is_anonymous then null else pr.avatar_url end as author_avatar_url,
    case
      when p.is_anonymous
        and not (p.user_id = (select bmr.uid()) or (select bible.is_staff()))
        then 'student'
      else coalesce(pr.role, 'student')
    end as author_role,
    (p.user_id = (select bmr.uid())) as mine,
    p.title,
    p.body,
    p.is_anonymous,
    p.is_answered,
    (select count(*)::int from bible.prayer_supports s where s.request_id = p.id) as support_count,
    exists (
      select 1 from bible.prayer_supports s
      where s.request_id = p.id and s.user_id = (select bmr.uid())
    ) as supported,
    p.created_at,
    p.updated_at,
    p.edited_count
  from bible.prayer_requests p
  left join bible.profiles pr on pr.user_id = p.user_id
  where (select bible.is_school_user())
$$;

comment on function bible.prayer_feed() is
  '기도 나눔 읽기 창구. 익명 글은 작성자를 가려서 돌려주고, 함께 기도한 수·내 참여 여부를 함께 준다.';

revoke all on function bible.prayer_feed() from public;
grant execute on function bible.prayer_feed() to authenticated;

-- ── 4. 함께 기도했어요 — 누르면 참여, 다시 누르면 취소 ─────────────────────
create or replace function bible.toggle_prayer_support(p_request uuid)
returns table (supported boolean, support_count integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select bmr.uid());
  v_supported boolean;
  v_count integer;
begin
  if v_me is null then
    raise exception '로그인이 필요해요.' using errcode = '28000';
  end if;
  if not (select bible.is_school_user()) then
    raise exception '별무리 학교 계정만 참여할 수 있어요.' using errcode = '42501';
  end if;
  if not exists (select 1 from bible.prayer_requests p where p.id = p_request) then
    raise exception '기도 제목을 찾을 수 없어요.' using errcode = 'P0002';
  end if;

  if exists (
    select 1 from bible.prayer_supports s where s.request_id = p_request and s.user_id = v_me
  ) then
    delete from bible.prayer_supports s where s.request_id = p_request and s.user_id = v_me;
    v_supported := false;
  else
    insert into bible.prayer_supports (request_id, user_id) values (p_request, v_me);
    v_supported := true;
  end if;

  select count(*)::int into v_count from bible.prayer_supports s where s.request_id = p_request;
  return query select v_supported, v_count;
end $$;

comment on function bible.toggle_prayer_support(uuid) is
  '함께 기도했어요 토글. 내 참여를 남기거나 지우고, 그 글의 참여 수를 돌려준다.';

revoke all on function bible.toggle_prayer_support(uuid) from public;
grant execute on function bible.toggle_prayer_support(uuid) to authenticated;

-- ── 5. 권한 ───────────────────────────────────────────────────────────────
-- 작성자 id(user_id)는 원본 표에서 내보내지 않는다 — 칸 목록으로 다시 준다.
revoke select on bible.prayer_requests from authenticated;
grant select (
  id, title, body, is_anonymous, is_answered, created_at, updated_at, edited_count
) on bible.prayer_requests to authenticated;
grant insert, update, delete on bible.prayer_requests to authenticated;

-- 참여 기록 표는 앱이 직접 만지지 않는다(위 함수만).
revoke select, insert, update, delete on bible.prayer_supports from authenticated;

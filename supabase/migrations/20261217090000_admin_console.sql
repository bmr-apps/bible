-- 별무리 성경읽기 — 관리자 전용 화면(/admin): 메뉴 순서·숨김, 관리자 지정/해제, 회원 역할 관리 (2026-12-17 15차 개편)
--
-- 1) bible.app_config — 모든 사용자가 함께 보는 앱 설정(지금은 메뉴 순서·숨김 두 가지).
--    읽기는 로그인한 사람 모두, 쓰기는 관리자만.
-- 2) bible.admin_members — 앱 안에서 관리자로 지정한 계정 목록.
--    표에는 정책을 두지 않고 관리자 전용 함수(security definer)로만 읽고 쓴다.
-- 3) bible.profiles.role_manual — 관리자가 직접 정한 역할. 로그인할 때 자동 판정이 덮어쓰지 않는다.
--
-- 저장소가 공개라 이름·이메일 원문은 어디에도 남기지 않는다(기본 관리자는 is_admin_email() 의 해시로만 안다).

-- ── 1. 앱 설정 표 ──────────────────────────────────────────────────────────
create table if not exists bible.app_config (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

alter table bible.app_config enable row level security;

grant select on bible.app_config to authenticated;
grant insert, update on bible.app_config to authenticated;

drop policy if exists app_config_select on bible.app_config;
create policy app_config_select on bible.app_config for select to authenticated using (true);

drop policy if exists app_config_insert on bible.app_config;
create policy app_config_insert on bible.app_config for insert to authenticated
  with check ((select bible.is_admin()));

drop policy if exists app_config_update on bible.app_config;
create policy app_config_update on bible.app_config for update to authenticated
  using ((select bible.is_admin())) with check ((select bible.is_admin()));

comment on table bible.app_config is
  '앱 전체가 함께 쓰는 설정(key → jsonb). 지금은 nav_order(메뉴 순서)·hidden_nav(숨긴 메뉴)를 둔다.';

-- ── 2. 앱 관리자 명단(DB 지정) ─────────────────────────────────────────────
create table if not exists bible.admin_members (
  user_id uuid primary key references bible.profiles(user_id) on delete cascade,
  granted_by uuid,
  created_at timestamptz not null default now()
);

alter table bible.admin_members enable row level security;
-- 정책을 두지 않는다 → 앱(브라우저)은 직접 읽지 못하고, 아래 관리자 전용 함수로만 다룬다.

comment on table bible.admin_members is
  '앱 안에서 관리자로 지정한 계정. is_admin() 이 이 표와 기본 관리자 해시·허브 staff 를 함께 본다.';

revoke all on table bible.admin_members from public;

-- ── 3. 프로필 — 관리자가 직접 정한 역할 ────────────────────────────────────
alter table bible.profiles add column if not exists role_manual boolean not null default false;

comment on column bible.profiles.role_manual is
  '관리자가 /admin 에서 직접 정한 역할이면 참. 로그인할 때 sync_my_role() 이 자동 판정으로 덮어쓰지 않는다.';

-- ── 4. is_admin() — 기본 해시 + 허브 staff + DB 관리자 ─────────────────────
create or replace function bible.is_admin() returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  v_email text;
  v_me uuid;
begin
  -- 로그인 정보가 없는 자리(비로그인 요청)에서도 오류 없이 거짓을 돌려준다.
  begin
    select bmr.email() into v_email;
    select bmr.uid() into v_me;
  exception when others then
    v_email := null;
    v_me := null;
  end;

  if bible.is_admin_email(v_email) then
    return true;
  end if;

  if v_me is not null
     and exists (select 1 from bible.admin_members m where m.user_id = v_me) then
    return true;
  end if;

  return (select bible.is_staff());
end $$;

comment on function bible.is_admin() is
  '이 앱의 관리자인지 — 기본 관리자 계정(해시)·허브 승인 개발자·/admin 에서 지정한 DB 관리자 중 하나면 참.';

revoke all on function bible.is_admin() from public;
grant execute on function bible.is_admin() to authenticated;

-- ── 5. 메뉴 순서·숨김 ──────────────────────────────────────────────────────
-- 메뉴 열쇠 10가지 — 화면(src/lib/nav.ts)과 같은 순서로 적어 둔다.
create or replace function bible.nav_keys() returns text[]
language sql immutable set search_path = '' as $$
  select array[
    'home', 'read', 'checklist', 'goal', 'gratitude',
    'meditation', 'prayer', 'qna', 'people', 'messages'
  ]::text[]
$$;

comment on function bible.nav_keys() is '사이드바·하단 탭의 기본 메뉴 열쇠 10가지(기본 순서).';

revoke all on function bible.nav_keys() from public;

-- 들어온 순서·숨김 값을 정리한다 — 모르는 열쇠는 버리고, 빠진 메뉴는 기본 순서로 뒤에 붙이며,
-- '홈'은 어떤 경우에도 숨기지 않는다.
create or replace function bible.nav_normalize(p_order text[], p_hidden text[]) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  v_order text[];
  v_missing text[];
  v_hidden text[];
begin
  select coalesce(array_agg(k order by first_seen), '{}')
    into v_order
    from (
      select k, min(ord) as first_seen
        from unnest(coalesce(p_order, '{}'::text[])) with ordinality as t(k, ord)
       where k = any (bible.nav_keys())
       group by k
    ) s;

  select coalesce(array_agg(k), '{}')
    into v_missing
    from unnest(bible.nav_keys()) as k
   where not (k = any (coalesce(v_order, '{}'::text[])));

  v_order := coalesce(v_order, '{}'::text[]) || coalesce(v_missing, '{}'::text[]);

  select coalesce(array_agg(k), '{}')
    into v_hidden
    from (
      select distinct k
        from unnest(coalesce(p_hidden, '{}'::text[])) as k
       where k = any (bible.nav_keys())
         and k <> 'home'
    ) s;

  return jsonb_build_object('order', to_jsonb(v_order), 'hidden', to_jsonb(v_hidden));
end $$;

comment on function bible.nav_normalize(text[], text[]) is
  '메뉴 순서·숨김 값을 정리한다. 모르는 열쇠 제거, 빠진 메뉴 보충, 홈은 숨김 불가.';

revoke all on function bible.nav_normalize(text[], text[]) from public;

-- app_config 에 저장된 배열 하나를 text[] 로 읽는다.
create or replace function bible.nav_read(p_key text) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(v), '{}')
    from bible.app_config c,
         jsonb_array_elements_text(
           case when jsonb_typeof(c.value) = 'array' then c.value else '[]'::jsonb end
         ) as v
   where c.key = p_key
$$;

comment on function bible.nav_read(text) is 'app_config 에 저장된 메뉴 배열 값(text[]) 하나를 읽는다.';

revoke all on function bible.nav_read(text) from public;

create or replace function bible.nav_config() returns jsonb
language sql stable security definer set search_path = '' as $$
  select bible.nav_normalize(bible.nav_read('nav_order'), bible.nav_read('hidden_nav'))
$$;

comment on function bible.nav_config() is
  '지금 적용 중인 메뉴 순서·숨김. 저장값이 없으면 기본 순서·모두 표시를 돌려준다.';

revoke all on function bible.nav_config() from public;
grant execute on function bible.nav_config() to authenticated;

create or replace function bible.save_nav_config(p_order text[], p_hidden text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v jsonb;
begin
  if not (select bible.is_admin()) then
    raise exception '관리자만 메뉴를 바꿀 수 있어요.' using errcode = '42501';
  end if;

  v := bible.nav_normalize(p_order, p_hidden);

  insert into bible.app_config (key, value, updated_at)
  values ('nav_order', v -> 'order', now())
  on conflict (key) do update set value = excluded.value, updated_at = now();

  insert into bible.app_config (key, value, updated_at)
  values ('hidden_nav', v -> 'hidden', now())
  on conflict (key) do update set value = excluded.value, updated_at = now();

  return v;
end $$;

comment on function bible.save_nav_config(text[], text[]) is
  '메뉴 순서·숨김을 저장한다(관리자만). 저장하면 모든 사용자의 사이드바·하단 탭에 함께 반영된다.';

revoke all on function bible.save_nav_config(text[], text[]) from public;
grant execute on function bible.save_nav_config(text[], text[]) to authenticated;

-- ── 6. 관리자 명단·회원 역할 (관리자 전용) ─────────────────────────────────
create or replace function bible.admin_flags()
returns table (
  m_user_id uuid,
  is_admin_member boolean,
  is_builtin_admin boolean,
  is_db_admin boolean,
  role_manual boolean
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (select bible.is_admin()) then
    raise exception '관리자만 볼 수 있어요.' using errcode = '42501';
  end if;

  return query
    select p.user_id,
           (bible.is_admin_email(p.email)
             or exists (select 1 from bible.admin_members m where m.user_id = p.user_id)) as is_admin_member,
           bible.is_admin_email(p.email) as is_builtin_admin,
           exists (select 1 from bible.admin_members m where m.user_id = p.user_id) as is_db_admin,
           coalesce(p.role_manual, false) as role_manual
      from bible.profiles p
     where p.is_active;
end $$;

comment on function bible.admin_flags() is
  '관리자 화면이 쓰는 회원별 관리자 여부 — 기본 관리자(해시), DB 관리자, 직접 지정한 역할인지.';

revoke all on function bible.admin_flags() from public;
grant execute on function bible.admin_flags() to authenticated;

create or replace function bible.set_db_admin(p_user uuid, p_admin boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := (select bmr.uid());
  v_email text;
begin
  if not (select bible.is_admin()) then
    raise exception '관리자만 관리자를 정할 수 있어요.' using errcode = '42501';
  end if;
  if p_user is null then
    raise exception '회원을 골라 주세요.' using errcode = '22023';
  end if;

  select p.email into v_email from bible.profiles p where p.user_id = p_user;
  if v_email is null then
    raise exception '없는 회원이에요.' using errcode = 'P0002';
  end if;

  if p_admin then
    insert into bible.admin_members (user_id, granted_by)
    values (p_user, v_me)
    on conflict (user_id) do nothing;
    return true;
  end if;

  -- 실수로 잠기지 않게 — 내 관리자 권한과 기본 관리자 계정은 해제하지 않는다.
  if p_user = v_me then
    raise exception '자기 자신의 관리자 권한은 해제할 수 없어요.' using errcode = 'P0001';
  end if;
  if bible.is_admin_email(v_email) then
    raise exception '앱 기본 관리자라 해제할 수 없어요.' using errcode = 'P0001';
  end if;

  delete from bible.admin_members m where m.user_id = p_user;
  return false;
end $$;

comment on function bible.set_db_admin(uuid, boolean) is
  'DB 관리자로 지정/해제한다(관리자만). 자기 자신과 기본 관리자 계정은 해제할 수 없다.';

revoke all on function bible.set_db_admin(uuid, boolean) from public;
grant execute on function bible.set_db_admin(uuid, boolean) to authenticated;

create or replace function bible.set_member_role(p_user uuid, p_role text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_email text;
  v_role text;
begin
  if not (select bible.is_admin()) then
    raise exception '관리자만 역할을 바꿀 수 있어요.' using errcode = '42501';
  end if;
  if p_user is null then
    raise exception '회원을 골라 주세요.' using errcode = '22023';
  end if;

  select p.email into v_email from bible.profiles p where p.user_id = p_user;
  if v_email is null then
    raise exception '없는 회원이에요.' using errcode = 'P0002';
  end if;

  -- p_role 이 없으면 '자동 판정으로 되돌리기' — 교사 이메일 규칙이 다시 정하게 한다.
  if p_role is null then
    v_role := case when bible.is_teacher_email(v_email) then 'teacher' else 'student' end;
    update bible.profiles
       set role = v_role, role_manual = false, updated_at = now()
     where user_id = p_user;
    return v_role;
  end if;

  if p_role not in ('student', 'teacher') then
    raise exception '역할은 학생(student) 또는 교사(teacher)만 고를 수 있어요.' using errcode = '22023';
  end if;

  update bible.profiles
     set role = p_role, role_manual = true, updated_at = now()
   where user_id = p_user;

  return p_role;
end $$;

comment on function bible.set_member_role(uuid, text) is
  '회원 역할(학생/교사)을 관리자가 직접 정한다. role_manual 을 세워 로그인 자동 판정이 덮어쓰지 않게 한다.';

revoke all on function bible.set_member_role(uuid, text) from public;
grant execute on function bible.set_member_role(uuid, text) to authenticated;

-- ── 7. 로그인 역할 동기화 — 관리자가 직접 정한 역할은 그대로 둔다 ──────────
create or replace function bible.sync_my_role() returns text
language plpgsql security definer set search_path = bible, public as $$
declare
  v_me uuid := (select bmr.uid());
  v_role text;
  v_email text;
  v_manual boolean;
begin
  if v_me is null then
    raise exception '로그인이 필요해요.' using errcode = '28000';
  end if;

  select p.role, p.email, coalesce(p.role_manual, false)
    into v_role, v_email, v_manual
    from bible.profiles p
   where p.user_id = v_me;

  if v_role is null then
    return null;
  end if;

  -- 관리자가 /admin 에서 직접 정한 역할이면 자동 판정으로 덮어쓰지 않는다.
  if v_manual then
    return v_role;
  end if;

  if v_role = 'student'
     and (bible.is_teacher_email(v_email) or (select bible.is_staff())) then
    update bible.profiles
       set role = 'teacher', updated_at = now()
     where user_id = v_me and role = 'student';
    v_role := 'teacher';
  end if;

  return v_role;
end $$;

revoke all on function bible.sync_my_role() from public;
grant execute on function bible.sync_my_role() to authenticated;

-- ── 8. 처음 들어온 사람 표에도 관리자 표시가 필요 없다 — 앱은 is_active 회원만 본다 ──
-- (프로필 insert 트리거는 그대로 둔다. 새로 만든 행의 role_manual 기본값은 거짓이다.)

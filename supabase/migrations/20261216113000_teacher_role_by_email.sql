-- 교사 계정 분류를 '허브 staff' 하나에서 '교사 이메일 규칙'까지 넓힌다.
--
-- 왜: 지금까지 교사 판별은 bmr.is_staff()(BMR APPS 승인 개발자·관리자)뿐이라,
--     허브에서 staff 로 표시되지 않은 교사 계정은 처음 로그인할 때 role='student' 로 남았다.
--     그래서 [친구들] 의 '교사' 필터·배지에 그 선생님들이 나오지 않았다.
--
-- 규칙: 별무리학교는 학생에게 숫자 학번(<학번>@bmrschool.org)을, 교사·교직원에게
--       영문 ID(<영문 ID>@bmrschool.org)를 준다. 그래서 '숫자 학번이 아닌 @bmrschool.org 계정'을 교사로 본다.
--       저장소가 공개라 이름·이메일 원문은 어디에도 남기지 않고, 이 규칙만 남긴다.
--       시스템이 쓰는 공용 계정(test, admin, dev …)은 사람이 아니므로 교사로 보지 않는다.
--
-- 적용 순서: 1) 규칙 함수  2) 이미 들어온 프로필 보정(재로그인 불필요)
--            3) 새 프로필 insert 트리거  4) 로그인 시 sync_my_role()  — 세 곳 모두 같은 규칙을 쓴다.

create or replace function bible.is_teacher_email(p_email text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(
    length(btrim(coalesce(p_email, ''))) > 0
    and lower(btrim(p_email)) like '%@bmrschool.org'
    and split_part(lower(btrim(p_email)), '@', 1) <> ''
    and split_part(lower(btrim(p_email)), '@', 1) !~ '^[0-9]+$'
    and split_part(lower(btrim(p_email)), '@', 1) not in (
      'test', 'ai', 'admin', 'dev', 'bmrapps', 'noreply', 'no-reply',
      'postmaster', 'help', 'support', 'webmaster', 'master', 'system'
    ),
    false
  )
$$;

comment on function bible.is_teacher_email(text) is
  '숫자 학번이 아닌 @bmrschool.org 계정(교사·교직원)인지. 공용 계정은 제외한다.';

-- 앱(브라우저)이 직접 부를 필요는 없다 — 트리거·sync_my_role 안에서만 쓴다.
revoke all on function bible.is_teacher_email(text) from public;

-- 1) 이미 만들어진 프로필 보정 — 본인이 다시 로그인하지 않아도 바로 '교사'가 된다.
--    이미 'admin' 인 행은 건드리지 않는다.
update bible.profiles
   set role = 'teacher', updated_at = now()
 where role = 'student'
   and bible.is_teacher_email(email);

-- 2) 새 프로필 — 교사 이메일 규칙에 맞거나 허브 staff 면 insert 순간 'teacher'.
create or replace function bible.profiles_set_teacher() returns trigger
language plpgsql
security definer
set search_path = bible, public
as $$
begin
  if new.role = 'student'
     and (bible.is_teacher_email(new.email) or (select bible.is_staff())) then
    new.role := 'teacher';
  end if;
  return new;
end $$;

drop trigger if exists profiles_set_teacher on bible.profiles;
create trigger profiles_set_teacher
  before insert on bible.profiles
  for each row execute function bible.profiles_set_teacher();

-- 3) 로그인할 때 부르는 sync_my_role() — 규칙이 늘어난 뒤에도 role 을 스스로 맞춘다.
create or replace function bible.sync_my_role() returns text
language plpgsql
security definer
set search_path = bible, public
as $$
declare
  v_me uuid := (select bmr.uid());
  v_role text;
  v_email text;
begin
  if v_me is null then
    raise exception '로그인이 필요해요.' using errcode = '28000';
  end if;

  select p.role, p.email into v_role, v_email from bible.profiles p where p.user_id = v_me;
  if v_role is null then
    return null;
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

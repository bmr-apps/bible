-- 교사 계정은 처음부터, 그리고 로그인할 때마다 'teacher' 로 맞춘다.
-- 판단은 DB(bible.is_staff())가 하고, 학생이 스스로 role 을 올릴 수는 없다.

-- 1) 새 프로필 — 교사(별무리 허브에서 staff 로 표시된 계정)면 insert 순간 'teacher' 로 들어간다.
create or replace function bible.profiles_set_teacher() returns trigger
language plpgsql
security definer
set search_path = bible, public
as $$
begin
  if new.role = 'student' and (select bible.is_staff()) then
    new.role := 'teacher';
  end if;
  return new;
end $$;

drop trigger if exists profiles_set_teacher on bible.profiles;
create trigger profiles_set_teacher
  before insert on bible.profiles
  for each row execute function bible.profiles_set_teacher();

-- 2) 이미 만들어진 프로필 — 로그인한 본인이 교사이고 아직 'student' 면 'teacher' 로 올리고 현재 role 을 돌려준다.
--    'admin' 은 건드리지 않는다.
create or replace function bible.sync_my_role() returns text
language plpgsql
security definer
set search_path = bible, public
as $$
declare
  v_me uuid := (select bmr.uid());
  v_role text;
begin
  if v_me is null then
    raise exception '로그인이 필요해요.' using errcode = '28000';
  end if;

  select p.role into v_role from bible.profiles p where p.user_id = v_me;
  if v_role is null then
    return null;
  end if;

  if v_role = 'student' and (select bible.is_staff()) then
    update bible.profiles
       set role = 'teacher', updated_at = now()
     where user_id = v_me and role = 'student';
    v_role := 'teacher';
  end if;

  return v_role;
end $$;

revoke all on function bible.sync_my_role() from public;
grant execute on function bible.sync_my_role() to authenticated;

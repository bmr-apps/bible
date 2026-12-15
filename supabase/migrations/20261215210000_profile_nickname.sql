-- 프로필 닉네임(nickname) — 홈 화면 인사와 친구 목록에서 '닉네임(성명)'으로 보여 준다.
-- 비워 두면(null) 지금처럼 성명(display_name)만 쓴다.

alter table bible.profiles
  add column if not exists nickname text;

comment on column bible.profiles.nickname is
  '홈 인사와 친구 목록에 쓰는 닉네임. 비어 있으면 성명(display_name)을 그대로 쓴다.';

-- 앞뒤 공백은 지우고, 빈 문자열은 null 로 정규화한다. 20자를 넘으면 저장하지 않는다.
create or replace function bible.normalize_nickname() returns trigger
language plpgsql
as $$
begin
  if new.nickname is not null then
    new.nickname := nullif(btrim(new.nickname), '');
    if new.nickname is not null and char_length(new.nickname) > 20 then
      raise exception 'nickname_too_long' using hint = '닉네임은 20자까지 쓸 수 있어요.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_normalize_nickname on bible.profiles;
create trigger profiles_normalize_nickname
  before insert or update of nickname on bible.profiles
  for each row execute function bible.normalize_nickname();

-- 앱에서 넣는 값도 한 번 더 막아 둔다(트리거를 지나지 않는 경로 대비).
alter table bible.profiles drop constraint if exists profiles_nickname_len;
alter table bible.profiles
  add constraint profiles_nickname_len
  check (nickname is null or char_length(nickname) <= 20);

-- 컬럼 권한: 20261215203000_hide_follow_counts.sql 에서 좁혀 둔 목록에 nickname 을 더한다.
-- 행 범위는 RLS(profiles_update: user_id = bmr.uid())가 자기 행만 허용하므로 본인만 바꿀 수 있다.
grant update (display_name, avatar_url, nickname, checklist_visibility, hide_follow_counts, last_login_at, updated_at)
  on bible.profiles to authenticated;

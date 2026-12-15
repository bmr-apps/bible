-- 프로필 사진(avatar_url) 정리 — 처음 만든 표에 이미 컬럼이 있다.
-- 이 마이그레이션은 (1) 없는 환경에도 컬럼을 만들어 두고,
-- (2) 사진 값 길이를 제한하며,
-- (3) 로그인한 사람이 자기 행의 이름·사진·공개 범위만 고치도록 컬럼 권한을 좁힌다.
--     (역할·활성 여부·이메일은 앱에서 바꿀 수 없다.)

alter table bible.profiles
  add column if not exists avatar_url text;

-- 사진은 160×160 으로 줄인 data URL 이라 보통 10KB 안쪽이다. 비정상적으로 큰 값은 막는다.
alter table bible.profiles drop constraint if exists profiles_avatar_url_len;
alter table bible.profiles
  add constraint profiles_avatar_url_len
  check (avatar_url is null or length(avatar_url) <= 200000);

-- 행 범위는 RLS(profiles_update: user_id = bmr.uid())가 이미 자기 행만 허용한다.
-- 여기에 컬럼 권한까지 좁혀 role·email·is_active 는 손대지 못하게 한다.
revoke update on bible.profiles from authenticated;
grant update (display_name, avatar_url, checklist_visibility, last_login_at, updated_at)
  on bible.profiles to authenticated;

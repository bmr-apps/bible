-- 팔로우·팔로잉 수 공개 여부(hide_follow_counts)
-- 켜 두면 다른 사람의 친구 화면(프로필)에서 팔로워·팔로잉 숫자 대신 '비공개'로 보인다.
-- 내 화면에서는 언제나 그대로 보인다.

alter table bible.profiles
  add column if not exists hide_follow_counts boolean not null default false;

comment on column bible.profiles.hide_follow_counts is
  '참이면 다른 사람에게 팔로워·팔로잉 숫자를 감춘다(본인에게는 그대로 보인다).';

-- 컬럼 권한: 20261215193000_profile_avatar.sql 에서 좁혀 둔 목록에 이 컬럼을 더한다.
-- 행 범위는 RLS(profiles_update: user_id = bmr.uid())가 자기 행만 허용하므로 본인만 바꿀 수 있다.
grant update (display_name, avatar_url, checklist_visibility, hide_follow_counts, last_login_at, updated_at)
  on bible.profiles to authenticated;

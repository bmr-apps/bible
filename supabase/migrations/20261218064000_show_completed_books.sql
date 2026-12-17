-- 66권 완독 현황 표시 여부(show_completed_books)
--   내 읽기표 위 통합 카드에서 'N / 66권 완독' 과 66권 칩을 보일지 내가 정한다.
--   기본값은 거짓 — 켠 사람에게만 보이고, 그 사람의 읽기표를 다른 사람이 볼 때도 같은 값을 따른다.

alter table bible.profiles
  add column if not exists show_completed_books boolean not null default false;

comment on column bible.profiles.show_completed_books is
  '참이면 읽기표 위 카드에 66권 완독 현황(N / 66권 + 66권 칩)을 보여 준다. 기본값은 거짓(숨김).';

-- 컬럼 권한: 20261215210000_profile_nickname.sql 이 좁혀 둔 수정 목록에 이 컬럼을 더한다.
-- 행 범위는 RLS(profiles_update: user_id = bmr.uid())가 자기 행만 허용하므로 본인만 바꿀 수 있고,
-- 읽기는 표 전체 select 권한이라 다른 사람이 내 읽기표를 볼 때도 이 값을 함께 읽는다.
grant update (display_name, avatar_url, nickname, checklist_visibility, hide_follow_counts,
  show_completed_books, last_login_at, updated_at)
  on bible.profiles to authenticated;

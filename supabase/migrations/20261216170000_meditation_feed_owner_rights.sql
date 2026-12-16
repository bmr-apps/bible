-- 별무리 성경읽기 — 묵상 나눔 읽기 창구(bible.meditation_feed)를 표 주인 권한으로 확실히 연다
--
-- 왜: 보기를 만든 뒤 묵상 목록을 읽으면 'permission denied'(42501)가 났다.
--     보기가 부른 사람(authenticated)의 권한으로 돌면, 익명 글 작성자를 감추려고
--     원본 표의 user_id 칸 SELECT 를 걷어 둔 탓에 보기 자체가 막힌다.
--     이 보기는 아래 where 절에서 공개 범위를 직접 지키므로, 표 주인 권한으로 도는 것이 맞다.
--     (원본 표의 RLS 도 같은 규칙으로 남아 있어 두 겹으로 막힌다.)

create or replace view bible.meditation_feed
with (security_invoker = false) as
select
  p.id,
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
  p.book_id,
  p.chapter_number,
  p.verse_start,
  p.verse_end,
  p.title,
  p.body,
  p.is_private,
  p.is_anonymous,
  p.created_at,
  p.updated_at,
  p.edited_count
from bible.meditation_posts p
left join bible.profiles pr on pr.user_id = p.user_id
where p.user_id = (select bmr.uid())
   or ((select bible.is_school_user()) and not p.is_private);

comment on view bible.meditation_feed is
  '묵상 나눔 읽기 창구. 나만 보기 글은 글쓴이에게만, 익명 글은 작성자를 가려서 돌려준다.';

-- 보기는 표 주인 권한으로 돌지만, 앱은 이 보기를 통해서만 글을 읽는다.
grant select on bible.meditation_feed to authenticated;

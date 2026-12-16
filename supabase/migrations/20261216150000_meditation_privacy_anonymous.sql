-- 별무리 성경읽기 — 묵상 나눔의 공개 범위(전체 공개 / 나만 보기)와 익명 작성
-- 2026-12-16 요청(#14361 항목 3, #14400 2-1·6-2):
--   1) 글을 쓸 때 '전체 공개' / '나만 보기'를 고른다. '나만 보기' 글은 글쓴이만 보고,
--      관리자(bmr.is_staff())를 포함한 다른 사람에게는 RLS 로 아예 내려가지 않는다.
--   2) '익명으로 올리기'를 고를 수 있다. 익명 글은 일반 회원·일반 교사에게 작성자를 '익명'으로만
--      보여 주고, 작성자 본인에게는 '익명 (내 글)', 시스템 관리자에게만 '익명 (실명)'으로 보인다.
--   3) 익명 글에 달리는 댓글은 누구나(글쓴이 포함) 실명으로 보인다.
--
-- 익명 글의 작성자를 앱에서 알아낼 수 없도록 두 겹으로 막는다.
--   · 원본 표(bible.meditation_posts)의 user_id 는 앱 권한(authenticated)에서 읽지 못하게 막는다.
--   · 앱은 작성자 정보를 가려서 돌려주는 보기(bible.meditation_feed)로만 글을 읽는다.

-- ── 1. 새 칸 ──────────────────────────────────────────────────────────────
alter table bible.meditation_posts
  add column if not exists is_private boolean not null default false,
  add column if not exists is_anonymous boolean not null default false;

comment on column bible.meditation_posts.is_private is
  '참이면 글쓴이만 보는 글(나만 보기). 관리자에게도 내려가지 않는다.';
comment on column bible.meditation_posts.is_anonymous is
  '참이면 작성자를 익명으로 보여 준다. 실제 작성자는 관리자에게만 보인다.';

-- ── 2. 행 보안 — 나만 보기 글은 글쓴이만 ───────────────────────────────────
drop policy if exists meditation_posts_select on bible.meditation_posts;
create policy meditation_posts_select on bible.meditation_posts for select to authenticated
  using (
    user_id = (select bmr.uid())
    or ((select bible.is_school_user()) and not is_private)
  );

-- 글 하나를 볼 수 있는지 — 댓글·공감 정책이 함께 쓴다.
-- (정책 안에서 표를 다시 읽으면 정책이 서로를 불러 멈추므로 definer 함수로 뺀다.)
create or replace function bible.can_see_meditation_post(p_post uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from bible.meditation_posts p
    where p.id = p_post
      and (
        p.user_id = (select bmr.uid())
        or ((select bible.is_school_user()) and not p.is_private)
      )
  )
$$;
grant execute on function bible.can_see_meditation_post(uuid) to authenticated;

-- 댓글·공감: 볼 수 있는 글에만 달리고, 볼 수 있는 글의 것만 보인다.
drop policy if exists meditation_comments_select on bible.meditation_comments;
create policy meditation_comments_select on bible.meditation_comments for select to authenticated
  using ((select bible.can_see_meditation_post(post_id)));
drop policy if exists meditation_comments_insert on bible.meditation_comments;
create policy meditation_comments_insert on bible.meditation_comments for insert to authenticated
  with check (
    user_id = (select bmr.uid())
    and (select bible.is_school_user())
    and (select bible.can_see_meditation_post(post_id))
  );

drop policy if exists meditation_likes_select on bible.meditation_likes;
create policy meditation_likes_select on bible.meditation_likes for select to authenticated
  using ((select bible.can_see_meditation_post(post_id)));
drop policy if exists meditation_likes_insert on bible.meditation_likes;
create policy meditation_likes_insert on bible.meditation_likes for insert to authenticated
  with check (
    user_id = (select bmr.uid())
    and (select bible.is_school_user())
    and (select bible.can_see_meditation_post(post_id))
  );

-- ── 3. 읽기 창구 — 작성자 정보를 가려서 돌려주는 보기 ─────────────────────
-- 보기는 표 주인 권한으로 도는 대신, 아래 where 절이 공개 범위를 그대로 지킨다.
-- (원본 표의 RLS 도 같은 규칙으로 남겨 두어 두 겹으로 막는다.)
create or replace view bible.meditation_feed as
select
  p.id,
  -- 익명 글이면 작성자 id 를 내보내지 않는다(관리자·본인에게만).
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

grant select on bible.meditation_feed to authenticated;

-- ── 4. 작성자 id 는 원본 표에서 더 이상 내보내지 않는다 ────────────────────
-- 표 수준 select 를 걷어내고 user_id 만 뺀 칸 목록으로 다시 준다.
-- (insert ... returning id, 고칠 때 edited_count 읽기 같은 앱 동작은 그대로 된다.)
revoke select on bible.meditation_posts from authenticated;
grant select (
  id, book_id, chapter_number, verse_start, verse_end, title, body,
  is_private, is_anonymous, created_at, updated_at, edited_count
) on bible.meditation_posts to authenticated;

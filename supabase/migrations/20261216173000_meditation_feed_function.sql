-- 별무리 성경읽기 — 묵상 나눔 읽기 창구를 보기(view)에서 함수(RPC)로 바꾼다
--
-- 왜: 보기로 만들면 부른 사람(authenticated)의 권한으로 돌아, 익명 글 작성자를 감추려고
--     원본 표의 user_id 칸 SELECT 를 걷어 둔 탓에 'permission denied for table meditation_posts'(42501)가 났다.
--     security definer 함수는 만든 사람(앱 DB 계정)의 권한으로 돌기 때문에 이 문제가 없다.
--     이미 1:1 대화를 여는 bible.create_direct_conversation 도 같은 방식으로 동작한다.
--
-- 공개 범위는 함수 안의 where 절이 지키고, 원본 표의 RLS 도 같은 규칙으로 남아 있어 두 겹으로 막힌다.
-- 익명 글은 작성자 id 를 내보내지 않는다 — 관리자(bmr.is_staff)와 본인에게만 채운다.

drop view if exists bible.meditation_feed;

create or replace function bible.meditation_feed()
returns table (
  id uuid,
  author_id uuid,
  author_name text,
  author_avatar_url text,
  author_role text,
  mine boolean,
  book_id text,
  chapter_number integer,
  verse_start integer,
  verse_end integer,
  title text,
  body text,
  is_private boolean,
  is_anonymous boolean,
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
     or ((select bible.is_school_user()) and not p.is_private)
$$;

comment on function bible.meditation_feed() is
  '묵상 나눔 읽기 창구. 나만 보기 글은 글쓴이에게만, 익명 글은 작성자를 가려서 돌려준다.';

revoke all on function bible.meditation_feed() from public;
grant execute on function bible.meditation_feed() to authenticated;

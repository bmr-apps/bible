-- 별무리 성경읽기 — 묵상 나눔 댓글 · 성경 Q&A 답변 익명 작성
-- 2026-12-21 요청(사용자 선택 1-2 · 2-1 · 3-3):
--   · 묵상 나눔 댓글과 성경 Q&A 답변을 익명으로 남길 수 있게 한다.
--   · 익명 댓글·답변은 작성자를 가려서 돌려준다("익명"). 본인에게는 '익명 (내 글)',
--     관리자에게는 '익명 (실명)' — 화면은 관리자 모드일 때만 실명을 보여 준다.
--   · 익명 Q&A 답변에는 '교사' 배지를 붙이지 않는다(배지가 신분을 드러내므로).
--   · 관리자가 게시판별 익명 작성을 끄면 새 익명 댓글·답변은 DB 에서 막는다.
--   · 기존 데이터는 모두 실명(false) 그대로다.
--
-- 19차(qna_answer_likes)에서 qna_answer_feed 를 다시 만들 때 빠졌던 is_hidden 칸과
-- 관리자(is_admin) 기준을 함께 되살린다.

-- ── 1. 칸 추가 ────────────────────────────────────────────────────────────
alter table bible.meditation_comments
  add column if not exists is_anonymous boolean not null default false;
alter table bible.qna_answers
  add column if not exists is_anonymous boolean not null default false;

comment on column bible.meditation_comments.is_anonymous is
  '참이면 댓글 작성자를 익명으로 보여 준다. 실제 작성자는 본인과 관리자에게만 보인다.';
comment on column bible.qna_answers.is_anonymous is
  '참이면 답변 작성자를 익명으로 보여 주고 교사 배지도 붙이지 않는다. 실제 작성자는 본인과 관리자에게만 보인다.';

-- ── 2. 행 보안 — 익명 금지 설정과 관리자 삭제 ─────────────────────────────
drop policy if exists meditation_comments_insert on bible.meditation_comments;
create policy meditation_comments_insert on bible.meditation_comments for insert to authenticated
  with check (
    user_id = (select bmr.uid())
    and (select bible.is_school_user())
    and (select bible.can_see_meditation_post(post_id))
    and not (select bible.am_i_muted())
    and (not is_anonymous or (select bible.allow_anonymous('meditation')))
  );

drop policy if exists qna_answers_insert on bible.qna_answers;
create policy qna_answers_insert on bible.qna_answers for insert to authenticated
  with check (
    user_id = (select bmr.uid())
    and (select bible.is_school_user())
    and not (select bible.am_i_muted())
    and (not is_anonymous or (select bible.allow_anonymous('qna')))
  );

-- 관리자는 남의 댓글도 지운다(화면의 ⋯ 삭제 메뉴), 나머지는 본인 댓글만.
drop policy if exists meditation_comments_delete on bible.meditation_comments;
create policy meditation_comments_delete on bible.meditation_comments for delete to authenticated
  using (user_id = (select bmr.uid()) or (select bible.is_admin()));

-- ── 3. 묵상 댓글 읽기 창구 — 작성자를 가려서 돌려준다 ─────────────────────
create or replace function bible.meditation_comment_feed(p_post uuid default null)
returns table (
  id uuid,
  post_id uuid,
  author_id uuid,
  author_name text,
  author_avatar_url text,
  author_role text,
  mine boolean,
  body text,
  is_anonymous boolean,
  created_at timestamptz,
  is_hidden boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    c.id,
    c.post_id,
    case
      when c.is_anonymous
        and not (c.user_id = (select bmr.uid()) or (select bible.is_admin()))
        then null
      else c.user_id
    end as author_id,
    case
      when not c.is_anonymous then coalesce(pr.display_name, '친구')
      when c.user_id = (select bmr.uid()) then '익명 (내 글)'
      when (select bible.is_admin()) then '익명 (' || coalesce(pr.display_name, '알 수 없음') || ')'
      else '익명'
    end as author_name,
    case when c.is_anonymous then null else pr.avatar_url end as author_avatar_url,
    case
      when c.is_anonymous
        and not (c.user_id = (select bmr.uid()) or (select bible.is_admin()))
        then 'student'
      else coalesce(pr.role, 'student')
    end as author_role,
    (c.user_id = (select bmr.uid())) as mine,
    c.body,
    c.is_anonymous,
    c.created_at,
    c.is_hidden
  from bible.meditation_comments c
  left join bible.profiles pr on pr.user_id = c.user_id
  where (p_post is null or c.post_id = p_post)
    and (select bible.can_see_meditation_post(c.post_id))
    and (not c.is_hidden or (select bible.is_admin()))
  order by c.created_at, c.id
$$;

comment on function bible.meditation_comment_feed(uuid) is
  '묵상 나눔 댓글 읽기 창구. 익명 댓글은 작성자를 가리고(관리자에게는 실명), 숨긴 댓글은 관리자에게만 돌려준다. p_post 를 비우면 볼 수 있는 글의 댓글 전체.';

revoke all on function bible.meditation_comment_feed(uuid) from public;
grant execute on function bible.meditation_comment_feed(uuid) to authenticated;

-- ── 4. 성경 Q&A 답변 읽기 창구 — 19차에서 빠진 숨김·관리자 기준을 되살린다 ──
drop function if exists bible.qna_answer_feed(uuid);
create function bible.qna_answer_feed(p_question uuid)
returns table (
  id uuid,
  question_id uuid,
  author_id uuid,
  author_name text,
  author_avatar_url text,
  author_role text,
  is_teacher_answer boolean,
  mine boolean,
  body text,
  is_anonymous boolean,
  like_count integer,
  liked_by_me boolean,
  created_at timestamptz,
  updated_at timestamptz,
  edited_count integer,
  is_hidden boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    a.id,
    a.question_id,
    case
      when a.is_anonymous
        and not (a.user_id = (select bmr.uid()) or (select bible.is_admin()))
        then null
      else a.user_id
    end as author_id,
    case
      when not a.is_anonymous then coalesce(pr.display_name, '친구')
      when a.user_id = (select bmr.uid()) then '익명 (내 글)'
      when (select bible.is_admin()) then '익명 (' || coalesce(pr.display_name, '알 수 없음') || ')'
      else '익명'
    end as author_name,
    case when a.is_anonymous then null else pr.avatar_url end as author_avatar_url,
    case
      when a.is_anonymous
        and not (a.user_id = (select bmr.uid()) or (select bible.is_admin()))
        then 'student'
      else coalesce(pr.role, 'student')
    end as author_role,
    -- 교사·관리자 답변에만 '교사' 배지 — 익명 답변에는 붙이지 않는다.
    (not a.is_anonymous and coalesce(pr.role, 'student') in ('teacher', 'admin')) as is_teacher_answer,
    (a.user_id = (select bmr.uid())) as mine,
    a.body,
    a.is_anonymous,
    (select count(*)::int from bible.qna_answer_likes l where l.answer_id = a.id) as like_count,
    exists (
      select 1 from bible.qna_answer_likes l
      where l.answer_id = a.id and l.user_id = (select bmr.uid())
    ) as liked_by_me,
    a.created_at,
    a.updated_at,
    a.edited_count,
    a.is_hidden
  from bible.qna_answers a
  left join bible.profiles pr on pr.user_id = a.user_id
  where a.question_id = p_question
    and (select bible.is_school_user())
    and (not a.is_hidden or (select bible.is_admin()))
$$;

comment on function bible.qna_answer_feed(uuid) is
  '성경 Q&A 답변 읽기 창구. 익명 답변은 작성자를 가리고(관리자에게는 실명), 실명 교사 답변에만 교사 배지 표시를 주며, 좋아요 수·내 좋아요 여부와 숨김 여부를 함께 준다(숨긴 답변은 관리자에게만).';

revoke all on function bible.qna_answer_feed(uuid) from public;
grant execute on function bible.qna_answer_feed(uuid) to authenticated;

-- ── 5. 권한 — 댓글 원본 표에서 user_id 는 앱 권한으로 읽지 못하게 막는다 ──
-- (qna_answers 는 qna_board.sql 에서 이미 user_id 를 뺀 칸 목록으로 열어 두었다.)
revoke select on bible.meditation_comments from authenticated;
grant select (id, post_id, body, is_anonymous, created_at, is_hidden)
  on bible.meditation_comments to authenticated;

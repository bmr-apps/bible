-- 별무리 성경읽기 — 성경 Q&A 답변 좋아요 (하트)
-- 2026-12-17 19차 개편:
--   답변 카드에 하트(좋아요)를 붙인다. 누가 눌렀는지는 어디에도 보여 주지 않고,
--   '몇 명이 좋아요를 눌렀는지(like_count)'와 '내가 눌렀는지(liked_by_me)'만 앱에 돌려준다.
--   · 표(qna_answer_likes)는 본인 좋아요만 남기고 지울 수 있다. 읽기(select)는 열지 않아
--     다른 사람의 user_id 목록이 앱으로 내려가지 않는다.
--   · 집계는 보안 정의(security definer) 함수 두 개로만 얻는다.
--       - bible.qna_answer_feed(uuid) : 답변 목록에 like_count·liked_by_me 를 함께 준다.
--       - bible.toggle_qna_answer_like(uuid) : 누르면 좋아요, 다시 누르면 취소.

-- ── 1. 표 ─────────────────────────────────────────────────────────────────
create table if not exists bible.qna_answer_likes (
  answer_id uuid not null references bible.qna_answers(id) on delete cascade,
  user_id uuid not null references bible.profiles(user_id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (answer_id, user_id)
);
create index if not exists qna_answer_likes_answer on bible.qna_answer_likes (answer_id);

comment on table bible.qna_answer_likes is
  '성경 Q&A 답변 좋아요. 누가 눌렀는지는 앱에 내보내지 않고 수만 집계한다.';

-- ── 2. 행 보안 ────────────────────────────────────────────────────────────
alter table bible.qna_answer_likes enable row level security;

-- 본인 좋아요만 남기고(insert) 지운다(delete). 읽기(select) 정책은 두지 않는다 —
-- 누가 눌렀는지 목록이 노출되면 안 되기 때문이다(집계는 아래 함수가 준다).
drop policy if exists qna_answer_likes_insert on bible.qna_answer_likes;
create policy qna_answer_likes_insert on bible.qna_answer_likes for insert to authenticated
  with check (user_id = (select bmr.uid()) and (select bible.is_school_user()));
drop policy if exists qna_answer_likes_delete on bible.qna_answer_likes;
create policy qna_answer_likes_delete on bible.qna_answer_likes for delete to authenticated
  using (user_id = (select bmr.uid()));
drop policy if exists qna_answer_likes_select on bible.qna_answer_likes;

-- ── 3. 답변 읽기 창구 — 좋아요 수·내 좋아요 여부를 함께 준다 ────────────────
-- 돌려주는 칸이 늘어나므로 기존 함수는 지우고 다시 만든다(권한은 아래에서 다시 준다).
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
  edited_count integer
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
        and not (a.user_id = (select bmr.uid()) or (select bible.is_staff()))
        then null
      else a.user_id
    end as author_id,
    case
      when not a.is_anonymous then coalesce(pr.display_name, '친구')
      when a.user_id = (select bmr.uid()) then '익명 (내 글)'
      when (select bible.is_staff()) then '익명 (' || coalesce(pr.display_name, '알 수 없음') || ')'
      else '익명'
    end as author_name,
    case when a.is_anonymous then null else pr.avatar_url end as author_avatar_url,
    case
      when a.is_anonymous
        and not (a.user_id = (select bmr.uid()) or (select bible.is_staff()))
        then 'student'
      else coalesce(pr.role, 'student')
    end as author_role,
    -- 교사·관리자 답변에만 '교사' 배지 — 익명 답변에는 붙이지 않는다.
    (not a.is_anonymous and coalesce(pr.role, 'student') in ('teacher', 'admin')) as is_teacher_answer,
    (a.user_id = (select bmr.uid())) as mine,
    a.body,
    a.is_anonymous,
    -- 좋아요는 수와 '내가 눌렀는지'만 — 누가 눌렀는지는 돌려주지 않는다.
    (select count(*)::int from bible.qna_answer_likes l where l.answer_id = a.id) as like_count,
    exists (
      select 1 from bible.qna_answer_likes l
      where l.answer_id = a.id and l.user_id = (select bmr.uid())
    ) as liked_by_me,
    a.created_at,
    a.updated_at,
    a.edited_count
  from bible.qna_answers a
  left join bible.profiles pr on pr.user_id = a.user_id
  where a.question_id = p_question
    and (select bible.is_school_user())
$$;

comment on function bible.qna_answer_feed(uuid) is
  '성경 Q&A 답변 읽기 창구. 익명 답변은 작성자를 가리고, 실명 교사 답변에만 교사 배지 표시를 주며, 좋아요 수와 내 좋아요 여부를 함께 준다.';

revoke all on function bible.qna_answer_feed(uuid) from public;
grant execute on function bible.qna_answer_feed(uuid) to authenticated;

-- ── 4. 좋아요 — 누르면 남기고, 다시 누르면 취소 ─────────────────────────────
create or replace function bible.toggle_qna_answer_like(p_answer uuid)
returns table (liked boolean, like_count integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select bmr.uid());
  v_liked boolean;
  v_count integer;
begin
  if v_me is null then
    raise exception '로그인이 필요해요.' using errcode = '28000';
  end if;
  if not (select bible.is_school_user()) then
    raise exception '별무리 학교 계정만 좋아요를 누를 수 있어요.' using errcode = '42501';
  end if;
  if not exists (select 1 from bible.qna_answers a where a.id = p_answer) then
    raise exception '답변을 찾을 수 없어요.' using errcode = 'P0002';
  end if;

  if exists (
    select 1 from bible.qna_answer_likes l where l.answer_id = p_answer and l.user_id = v_me
  ) then
    delete from bible.qna_answer_likes l where l.answer_id = p_answer and l.user_id = v_me;
    v_liked := false;
  else
    insert into bible.qna_answer_likes (answer_id, user_id) values (p_answer, v_me);
    v_liked := true;
  end if;

  select count(*)::int into v_count from bible.qna_answer_likes l where l.answer_id = p_answer;
  return query select v_liked, v_count;
end $$;

comment on function bible.toggle_qna_answer_like(uuid) is
  '성경 Q&A 답변 좋아요 토글. 내 좋아요를 남기거나 지우고, 그 답변의 좋아요 수를 돌려준다(누가 눌렀는지는 돌려주지 않는다).';

revoke all on function bible.toggle_qna_answer_like(uuid) from public;
grant execute on function bible.toggle_qna_answer_like(uuid) to authenticated;

-- ── 5. 권한 ───────────────────────────────────────────────────────────────
-- 좋아요 표는 읽지 못하게 두고(집계만 함수로), 추가·삭제만 본인 범위에서 연다.
revoke all on bible.qna_answer_likes from authenticated;
grant insert, delete on bible.qna_answer_likes to authenticated;

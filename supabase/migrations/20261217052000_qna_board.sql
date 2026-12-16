-- 별무리 성경읽기 — 성경 Q&A (질문 · 답변)
-- 2026-12-17 신규 메뉴 3/4:
--   성경·신앙에 대해 궁금한 것을 질문으로 올리고(익명이 기본, 실명으로 바꿀 수 있다 — 사용자 선택 2-1),
--   누구나 답변을 단다. 교사·관리자가 남긴 답변에는 '교사' 배지를 붙인다.
--   질문은 본인 또는 관리자가 '해결됨'으로 표시하거나 지울 수 있다.
--
-- 익명 글의 작성자는 묵상 나눔과 같은 방식으로 감춘다.
--   · 원본 표의 user_id 칸은 앱 권한에서 읽지 못하게 막는다.
--   · 앱은 작성자 정보를 가려서 돌려주는 함수(qna_question_feed·qna_answer_feed)로만 읽는다.
--   · 실제 작성자를 보는 것은 본인과 시스템 관리자(bmr.is_staff())뿐이다.
--   · 익명으로 쓴 교사 답변에는 '교사' 배지를 붙이지 않는다(배지가 신분을 드러내므로).

-- ── 1. 표 ─────────────────────────────────────────────────────────────────
create table if not exists bible.qna_questions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references bible.profiles(user_id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 120),
  body text not null check (length(btrim(body)) between 1 and 3000),
  -- 관련 성경 장·절(선택) — 예: '요한복음 3:16'
  verse_ref text check (verse_ref is null or length(verse_ref) <= 60),
  is_anonymous boolean not null default true,
  is_resolved boolean not null default false,
  edited_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists qna_questions_created on bible.qna_questions (created_at desc);
create index if not exists qna_questions_user on bible.qna_questions (user_id, created_at desc);

create table if not exists bible.qna_answers (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references bible.qna_questions(id) on delete cascade,
  user_id uuid not null references bible.profiles(user_id) on delete cascade,
  body text not null check (length(btrim(body)) between 1 and 3000),
  is_anonymous boolean not null default false,
  edited_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists qna_answers_question on bible.qna_answers (question_id, created_at);

comment on table bible.qna_questions is '성경 Q&A 질문. 익명 질문의 작성자는 qna_question_feed()가 가려서 준다.';
comment on table bible.qna_answers is '성경 Q&A 답변. 교사·관리자 답변에는 화면에서 교사 배지를 붙인다.';

-- ── 2. 행 보안 ────────────────────────────────────────────────────────────
alter table bible.qna_questions enable row level security;
alter table bible.qna_answers enable row level security;

drop policy if exists qna_questions_select on bible.qna_questions;
create policy qna_questions_select on bible.qna_questions for select to authenticated
  using ((select bible.is_school_user()));
drop policy if exists qna_questions_insert on bible.qna_questions;
create policy qna_questions_insert on bible.qna_questions for insert to authenticated
  with check (user_id = (select bmr.uid()) and (select bible.is_school_user()));
-- '해결됨' 표시는 본인 또는 관리자 — 고치기 권한도 같은 범위로 둔다.
drop policy if exists qna_questions_update on bible.qna_questions;
create policy qna_questions_update on bible.qna_questions for update to authenticated
  using (user_id = (select bmr.uid()) or (select bible.is_staff()))
  with check (user_id = (select bmr.uid()) or (select bible.is_staff()));
drop policy if exists qna_questions_delete on bible.qna_questions;
create policy qna_questions_delete on bible.qna_questions for delete to authenticated
  using (user_id = (select bmr.uid()) or (select bible.is_staff()));

drop policy if exists qna_answers_select on bible.qna_answers;
create policy qna_answers_select on bible.qna_answers for select to authenticated
  using ((select bible.is_school_user()));
drop policy if exists qna_answers_insert on bible.qna_answers;
create policy qna_answers_insert on bible.qna_answers for insert to authenticated
  with check (user_id = (select bmr.uid()) and (select bible.is_school_user()));
drop policy if exists qna_answers_update on bible.qna_answers;
create policy qna_answers_update on bible.qna_answers for update to authenticated
  using (user_id = (select bmr.uid())) with check (user_id = (select bmr.uid()));
drop policy if exists qna_answers_delete on bible.qna_answers;
create policy qna_answers_delete on bible.qna_answers for delete to authenticated
  using (user_id = (select bmr.uid()) or (select bible.is_staff()));

-- ── 3. 읽기 창구 ──────────────────────────────────────────────────────────
create or replace function bible.qna_question_feed()
returns table (
  id uuid,
  author_id uuid,
  author_name text,
  author_avatar_url text,
  author_role text,
  mine boolean,
  title text,
  body text,
  verse_ref text,
  is_anonymous boolean,
  is_resolved boolean,
  answer_count integer,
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
    q.id,
    case
      when q.is_anonymous
        and not (q.user_id = (select bmr.uid()) or (select bible.is_staff()))
        then null
      else q.user_id
    end as author_id,
    case
      when not q.is_anonymous then coalesce(pr.display_name, '친구')
      when q.user_id = (select bmr.uid()) then '익명 (내 글)'
      when (select bible.is_staff()) then '익명 (' || coalesce(pr.display_name, '알 수 없음') || ')'
      else '익명'
    end as author_name,
    case when q.is_anonymous then null else pr.avatar_url end as author_avatar_url,
    case
      when q.is_anonymous
        and not (q.user_id = (select bmr.uid()) or (select bible.is_staff()))
        then 'student'
      else coalesce(pr.role, 'student')
    end as author_role,
    (q.user_id = (select bmr.uid())) as mine,
    q.title,
    q.body,
    q.verse_ref,
    q.is_anonymous,
    q.is_resolved,
    (select count(*)::int from bible.qna_answers a where a.question_id = q.id) as answer_count,
    q.created_at,
    q.updated_at,
    q.edited_count
  from bible.qna_questions q
  left join bible.profiles pr on pr.user_id = q.user_id
  where (select bible.is_school_user())
$$;

comment on function bible.qna_question_feed() is
  '성경 Q&A 질문 읽기 창구. 익명 질문은 작성자를 가려서 돌려주고 답변 수를 함께 준다.';

revoke all on function bible.qna_question_feed() from public;
grant execute on function bible.qna_question_feed() to authenticated;

create or replace function bible.qna_answer_feed(p_question uuid)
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
    a.created_at,
    a.updated_at,
    a.edited_count
  from bible.qna_answers a
  left join bible.profiles pr on pr.user_id = a.user_id
  where a.question_id = p_question
    and (select bible.is_school_user())
$$;

comment on function bible.qna_answer_feed(uuid) is
  '성경 Q&A 답변 읽기 창구. 익명 답변은 작성자를 가리고, 실명 교사 답변에만 교사 배지 표시를 준다.';

revoke all on function bible.qna_answer_feed(uuid) from public;
grant execute on function bible.qna_answer_feed(uuid) to authenticated;

-- ── 4. 권한 ───────────────────────────────────────────────────────────────
revoke select on bible.qna_questions from authenticated;
grant select (id, title, body, verse_ref, is_anonymous, is_resolved, created_at, updated_at, edited_count)
  on bible.qna_questions to authenticated;
grant insert, update, delete on bible.qna_questions to authenticated;

revoke select on bible.qna_answers from authenticated;
grant select (id, question_id, body, is_anonymous, created_at, updated_at, edited_count)
  on bible.qna_answers to authenticated;
grant insert, update, delete on bible.qna_answers to authenticated;

-- 별무리 성경읽기 — 1분 성경 퀴즈 (문제 은행 · 매일 2문제 · 교사 출제)
-- 2026-12-17 신규 메뉴 4/4 (사용자 선택 4-2):
--   · 구약·신약 주요 내용을 묻는 4지선다 문제 은행(100문제 이상)을 시드로 넣어 두고,
--     매일(한국 시간 날짜) 2문제를 모두에게 같은 문제로 낸다.
--   · 교사가 노출 날짜를 정해 등록한 문제가 그날 있으면 먼저 낸다.
--   · 풀면 바로 정답·해설이 보이고, 연속 참여 일수(스트릭)와 누적 정답률을 보여 준다.
--   · 교사·관리자는 '문제 출제 / 관리' 화면에서 문제를 직접 넣고 지울 수 있다.
--
-- 정답을 미리 읽지 못하게 한다 — 앱 권한에는 answer_index·explanation 칸의 SELECT 를 주지 않고,
-- 문제를 낸 뒤에만 정답·해설을 돌려주는 함수(quiz_submit)를 쓴다.

-- ── 1. 교사 판별 도우미 ───────────────────────────────────────────────────
-- profiles.role 은 로그인할 때 sync_my_role() 과 이메일 규칙이 'teacher' 로 맞춰 둔다.
create or replace function bible.is_teacher() returns boolean
language sql stable security definer set search_path = '' as $$
  select (select bible.is_staff())
      or exists (
        select 1 from bible.profiles p
        where p.user_id = (select bmr.uid()) and p.role in ('teacher', 'admin')
      )
$$;

comment on function bible.is_teacher() is
  '교사·관리자(문제 출제 권한)인지. profiles.role 이 teacher/admin 이거나 허브 staff 면 참.';

revoke all on function bible.is_teacher() from public;
grant execute on function bible.is_teacher() to authenticated;

-- ── 2. 표 ─────────────────────────────────────────────────────────────────
create table if not exists bible.quiz_questions (
  id bigint generated always as identity primary key,
  question text not null check (length(btrim(question)) between 1 and 300),
  -- 보기 4개(문자열 배열)
  choices jsonb not null check (jsonb_typeof(choices) = 'array' and jsonb_array_length(choices) = 4),
  answer_index integer not null check (answer_index between 0 and 3),
  explanation text,
  -- 근거가 된 성경 장·절 — 예: '창세기 6:14'
  reference text,
  testament text check (testament in ('old', 'new')),
  -- 교사가 노출 날짜를 정한 문제. 비어 있으면 날짜별 무작위 풀에서 낸다.
  scheduled_date date,
  is_active boolean not null default true,
  created_by uuid references bible.profiles(user_id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists quiz_questions_scheduled on bible.quiz_questions (scheduled_date)
  where scheduled_date is not null;
create index if not exists quiz_questions_active on bible.quiz_questions (is_active);

create table if not exists bible.quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references bible.profiles(user_id) on delete cascade,
  quiz_date date not null,
  question_id bigint not null references bible.quiz_questions(id) on delete cascade,
  selected_index integer not null check (selected_index between 0 and 3),
  is_correct boolean not null,
  answered_at timestamptz not null default now(),
  -- 한 문제는 하루에 한 번만 — 같은 날 다시 눌러도 첫 답이 남는다.
  unique (user_id, quiz_date, question_id)
);
create index if not exists quiz_attempts_user_date on bible.quiz_attempts (user_id, quiz_date desc);

comment on table bible.quiz_questions is '1분 성경 퀴즈 문제 은행. 정답 칸은 앱이 직접 읽지 못하고 함수로만 받는다.';
comment on table bible.quiz_attempts is '퀴즈 답안 기록 — 사람·날짜·문제마다 한 줄.';

-- ── 3. 행 보안 ────────────────────────────────────────────────────────────
alter table bible.quiz_questions enable row level security;
alter table bible.quiz_attempts enable row level security;

drop policy if exists quiz_questions_select on bible.quiz_questions;
create policy quiz_questions_select on bible.quiz_questions for select to authenticated
  using ((select bible.is_school_user()));
drop policy if exists quiz_questions_insert on bible.quiz_questions;
create policy quiz_questions_insert on bible.quiz_questions for insert to authenticated
  with check ((select bible.is_teacher()));
drop policy if exists quiz_questions_update on bible.quiz_questions;
create policy quiz_questions_update on bible.quiz_questions for update to authenticated
  using ((select bible.is_teacher())) with check ((select bible.is_teacher()));
drop policy if exists quiz_questions_delete on bible.quiz_questions;
create policy quiz_questions_delete on bible.quiz_questions for delete to authenticated
  using ((select bible.is_teacher()));

-- 답안 기록은 함수(quiz_submit)로만 남긴다 — 표를 직접 읽거나 쓰는 길은 열지 않는다.
drop policy if exists quiz_attempts_select on bible.quiz_attempts;
drop policy if exists quiz_attempts_insert on bible.quiz_attempts;

-- ── 4. 오늘의 문제 고르기 ─────────────────────────────────────────────────
-- 같은 날 모두에게 같은 문제를 내야 하므로, 날짜로 정해지는 순서(md5)를 쓴다.
create or replace function bible.quiz_pick_ids(p_day date)
returns bigint[]
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_ids bigint[] := '{}';
  v_id bigint;
  v_need integer;
begin
  -- ① 교사가 그날로 정해 둔 문제 먼저
  for v_id in
    select q.id from bible.quiz_questions q
    where q.is_active and q.scheduled_date = p_day
    order by q.id
    limit 2
  loop
    v_ids := v_ids || v_id;
  end loop;

  -- ② 모자라면 무작위 풀에서 날짜 순서대로 채운다
  v_need := 2 - coalesce(array_length(v_ids, 1), 0);
  if v_need > 0 then
    for v_id in
      select q.id from bible.quiz_questions q
      where q.is_active
        and (q.scheduled_date is null or q.scheduled_date <> p_day)
        and not (q.id = any(v_ids))
      order by md5(q.id::text || p_day::text)
      limit v_need
    loop
      v_ids := v_ids || v_id;
    end loop;
  end if;

  return v_ids;
end $$;

comment on function bible.quiz_pick_ids(date) is
  '그날 낼 문제 2개의 번호. 교사가 날짜로 정한 문제를 먼저, 모자라면 날짜 순서(md5)로 채운다.';

revoke all on function bible.quiz_pick_ids(date) from public;

-- ── 5. 오늘의 퀴즈 읽기 ───────────────────────────────────────────────────
create or replace function bible.quiz_today()
returns table (
  id bigint,
  question text,
  choices jsonb,
  testament text,
  reference text,
  position integer,
  scheduled boolean,
  answered_index integer,
  answer_index integer,
  explanation text
)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_me uuid := (select bmr.uid());
  v_day date := (now() at time zone 'Asia/Seoul')::date;
  v_ids bigint[];
begin
  if v_me is null then
    raise exception '로그인이 필요해요.' using errcode = '28000';
  end if;
  if not (select bible.is_school_user()) then
    raise exception '별무리 학교 계정만 풀 수 있어요.' using errcode = '42501';
  end if;

  v_ids := bible.quiz_pick_ids(v_day);

  return query
  select
    q.id,
    q.question,
    q.choices,
    q.testament,
    q.reference,
    t.ord::int as position,
    (q.scheduled_date = v_day) as scheduled,
    a.selected_index as answered_index,
    -- 이미 푼 문제에만 정답·해설을 함께 준다(풀기 전에는 내려가지 않는다).
    case when a.id is null then null else q.answer_index end as answer_index,
    case when a.id is null then null else q.explanation end as explanation
  from unnest(v_ids) with ordinality as t(qid, ord)
  join bible.quiz_questions q on q.id = t.qid
  left join bible.quiz_attempts a
    on a.question_id = q.id and a.user_id = v_me and a.quiz_date = v_day
  order by t.ord;
end $$;

comment on function bible.quiz_today() is
  '오늘의 퀴즈 2문제. 내가 이미 푼 문제에만 정답·해설을 함께 돌려준다.';

revoke all on function bible.quiz_today() from public;
grant execute on function bible.quiz_today() to authenticated;

-- ── 6. 답 보내기 ──────────────────────────────────────────────────────────
create or replace function bible.quiz_submit(p_question bigint, p_selected integer)
returns table (
  is_correct boolean,
  answer_index integer,
  explanation text,
  reference text,
  already boolean
)
language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := (select bmr.uid());
  v_day date := (now() at time zone 'Asia/Seoul')::date;
  v_q bible.quiz_questions%rowtype;
  v_attempt bible.quiz_attempts%rowtype;
begin
  if v_me is null then
    raise exception '로그인이 필요해요.' using errcode = '28000';
  end if;
  if not (select bible.is_school_user()) then
    raise exception '별무리 학교 계정만 풀 수 있어요.' using errcode = '42501';
  end if;
  if p_selected is null or p_selected < 0 or p_selected > 3 then
    raise exception '보기를 골라 주세요.' using errcode = '22023';
  end if;

  select * into v_q from bible.quiz_questions q where q.id = p_question and q.is_active;
  if not found then
    raise exception '문제를 찾을 수 없어요.' using errcode = 'P0002';
  end if;
  if not (p_question = any(bible.quiz_pick_ids(v_day))) then
    raise exception '오늘의 문제가 아니에요.' using errcode = '22023';
  end if;

  select * into v_attempt from bible.quiz_attempts a
   where a.user_id = v_me and a.quiz_date = v_day and a.question_id = p_question;

  if found then
    return query select v_attempt.is_correct, v_q.answer_index, v_q.explanation, v_q.reference, true;
    return;
  end if;

  insert into bible.quiz_attempts (user_id, quiz_date, question_id, selected_index, is_correct)
  values (v_me, v_day, p_question, p_selected, p_selected = v_q.answer_index);

  return query
    select (p_selected = v_q.answer_index), v_q.answer_index, v_q.explanation, v_q.reference, false;
end $$;

comment on function bible.quiz_submit(bigint, integer) is
  '퀴즈 답을 남기고 정답·해설을 돌려준다. 같은 날 같은 문제는 첫 답만 남는다.';

revoke all on function bible.quiz_submit(bigint, integer) from public;
grant execute on function bible.quiz_submit(bigint, integer) to authenticated;

-- ── 7. 내 기록 — 스트릭·정답률 ────────────────────────────────────────────
create or replace function bible.quiz_stats()
returns table (
  streak integer,
  best_streak integer,
  total_answered integer,
  total_correct integer,
  accuracy integer,
  today_answered integer,
  today_correct integer
)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_me uuid := (select bmr.uid());
  v_day date := (now() at time zone 'Asia/Seoul')::date;
  v_last date;
  v_streak integer := 0;
  v_best integer := 0;
  v_run integer := 0;
  v_prev date;
  v_total integer := 0;
  v_correct integer := 0;
  v_today_a integer := 0;
  v_today_c integer := 0;
  r record;
begin
  if v_me is null then
    raise exception '로그인이 필요해요.' using errcode = '28000';
  end if;

  select count(*), count(*) filter (where a.is_correct)
    into v_total, v_correct
    from bible.quiz_attempts a where a.user_id = v_me;

  select count(*), count(*) filter (where a.is_correct)
    into v_today_a, v_today_c
    from bible.quiz_attempts a where a.user_id = v_me and a.quiz_date = v_day;

  select max(a.quiz_date) into v_last from bible.quiz_attempts a where a.user_id = v_me;

  -- 오늘 했으면 오늘부터, 아직 안 했으면 어제까지 이어진 연속 일수를 지금 스트릭으로 본다.
  if v_last is not null and v_last >= v_day - 1 then
    v_prev := v_last + 1;
    for r in
      select distinct a.quiz_date as d from bible.quiz_attempts a
      where a.user_id = v_me order by d desc
    loop
      exit when r.d <> v_prev - 1;
      v_streak := v_streak + 1;
      v_prev := r.d;
    end loop;
  end if;

  -- 지금까지 가장 길게 이어 간 기록
  v_prev := null;
  for r in
    select distinct a.quiz_date as d from bible.quiz_attempts a
    where a.user_id = v_me order by d asc
  loop
    if v_prev is not null and r.d = v_prev + 1 then
      v_run := v_run + 1;
    else
      v_run := 1;
    end if;
    v_best := greatest(v_best, v_run);
    v_prev := r.d;
  end loop;

  return query select
    v_streak,
    v_best,
    v_total,
    v_correct,
    case when v_total = 0 then 0 else round(100.0 * v_correct / v_total)::int end,
    v_today_a,
    v_today_c;
end $$;

comment on function bible.quiz_stats() is
  '내 퀴즈 기록 — 지금 연속 일수, 최고 기록, 누적 정답 수·정답률, 오늘 푼 수.';

revoke all on function bible.quiz_stats() from public;
grant execute on function bible.quiz_stats() to authenticated;

-- ── 8. 교사용 문제 목록(정답·해설 포함) ───────────────────────────────────
create or replace function bible.quiz_teacher_questions()
returns table (
  id bigint,
  question text,
  choices jsonb,
  answer_index integer,
  explanation text,
  reference text,
  testament text,
  scheduled_date date,
  is_active boolean,
  created_at timestamptz
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not (select bible.is_teacher()) then
    raise exception '교사만 볼 수 있어요.' using errcode = '42501';
  end if;
  return query
  select q.id, q.question, q.choices, q.answer_index, q.explanation, q.reference,
         q.testament, q.scheduled_date, q.is_active, q.created_at
  from bible.quiz_questions q
  order by q.scheduled_date desc nulls last, q.id desc;
end $$;

comment on function bible.quiz_teacher_questions() is
  '교사용 문제 목록 — 정답·해설까지 함께 준다(교사·관리자만).';

revoke all on function bible.quiz_teacher_questions() from public;
grant execute on function bible.quiz_teacher_questions() to authenticated;

-- ── 9. 권한 ───────────────────────────────────────────────────────────────
-- 정답·해설 칸은 앱에 직접 주지 않는다(quiz_submit·quiz_teacher_questions 로만).
revoke select on bible.quiz_questions from authenticated;
grant select (id, question, choices, testament, reference, scheduled_date, is_active, created_at)
  on bible.quiz_questions to authenticated;
grant insert, update, delete on bible.quiz_questions to authenticated;

revoke select, insert, update, delete on bible.quiz_attempts from authenticated;
grant usage, select on all sequences in schema bible to authenticated;

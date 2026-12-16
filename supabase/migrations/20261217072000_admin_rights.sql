-- 별무리 성경읽기 — 앱 관리자 두 사람에게 게시글 삭제·익명 작성자 확인 권한을 준다 (2026-12-17 개편 2-1)
--
-- 지금까지 '관리자'는 BMR APPS 허브의 승인 개발자(bmr.is_staff()) 뿐이었다.
-- 이제 이 앱이 정한 관리자 계정 두 개도 관리자로 본다.
--   · 묵상 나눔 · 기도 나눔 · 한줄감사 · 성경 Q&A(질문·답변)의 모든 글을 지울 수 있다.
--   · 익명 글에서 실제 작성자 이름을 '익명 (실명)'으로 볼 수 있다.
--
-- 저장소가 공개라 이름·이메일 원문은 어디에도 남기지 않는다. 아래에는 이메일의 SHA-256 해시만 둔다
-- (소문자·앞뒤 공백 제거 후 해시). 계정을 바꾸려면 이 목록의 해시만 바꾸면 된다.

create or replace function bible.is_admin_email(p_email text) returns boolean
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(lower(btrim(coalesce(p_email, ''))), 'UTF8')), 'hex') in (
    '55c9b531cee059eae03ebebdb1bd549cb8daba1ead611620f189ba194f7b1b15',
    'bdfbff4843616a7c1bde43818598bfd10acf19880e8f20212605c21527390e63'
  )
$$;

comment on function bible.is_admin_email(text) is
  '앱 관리자로 정한 계정의 이메일인지 — 이메일 원문 대신 SHA-256 해시로만 비교한다.';

revoke all on function bible.is_admin_email(text) from public;

create or replace function bible.is_admin() returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  v_email text;
begin
  -- 로그인 정보가 없는 자리(비로그인 요청)에서도 오류 없이 거짓을 돌려준다.
  begin
    select bmr.email() into v_email;
  exception when others then
    v_email := null;
  end;

  if bible.is_admin_email(v_email) then
    return true;
  end if;
  return (select bible.is_staff());
end $$;

comment on function bible.is_admin() is
  '이 앱의 관리자인지 — 허브 승인 개발자이거나, is_admin_email() 이 아는 계정이면 참.';

revoke all on function bible.is_admin() from public;
grant execute on function bible.is_admin() to authenticated;

-- ── 1. 읽기 창구 — 익명 글의 실명을 관리자에게 보여 준다 ──────────────────
-- (지금까지 is_staff() 였던 자리를 is_admin() 으로 바꾼 것 말고는 그대로다.)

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
    case
      when p.is_anonymous
        and not (p.user_id = (select bmr.uid()) or (select bible.is_admin()))
        then null
      else p.user_id
    end as author_id,
    case
      when not p.is_anonymous then coalesce(pr.display_name, '친구')
      when p.user_id = (select bmr.uid()) then '익명 (내 글)'
      when (select bible.is_admin()) then '익명 (' || coalesce(pr.display_name, '알 수 없음') || ')'
      else '익명'
    end as author_name,
    case when p.is_anonymous then null else pr.avatar_url end as author_avatar_url,
    case
      when p.is_anonymous
        and not (p.user_id = (select bmr.uid()) or (select bible.is_admin()))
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
  '묵상 나눔 읽기 창구. 나만 보기 글은 글쓴이에게만, 익명 글은 작성자를 가려서 돌려준다(관리자에게는 실명).';

revoke all on function bible.meditation_feed() from public;
grant execute on function bible.meditation_feed() to authenticated;

create or replace function bible.prayer_feed()
returns table (
  id uuid,
  author_id uuid,
  author_name text,
  author_avatar_url text,
  author_role text,
  mine boolean,
  title text,
  body text,
  is_anonymous boolean,
  is_answered boolean,
  support_count integer,
  supported boolean,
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
    case
      when p.is_anonymous
        and not (p.user_id = (select bmr.uid()) or (select bible.is_admin()))
        then null
      else p.user_id
    end as author_id,
    case
      when not p.is_anonymous then coalesce(pr.display_name, '친구')
      when p.user_id = (select bmr.uid()) then '익명 (내 글)'
      when (select bible.is_admin()) then '익명 (' || coalesce(pr.display_name, '알 수 없음') || ')'
      else '익명'
    end as author_name,
    case when p.is_anonymous then null else pr.avatar_url end as author_avatar_url,
    case
      when p.is_anonymous
        and not (p.user_id = (select bmr.uid()) or (select bible.is_admin()))
        then 'student'
      else coalesce(pr.role, 'student')
    end as author_role,
    (p.user_id = (select bmr.uid())) as mine,
    p.title,
    p.body,
    p.is_anonymous,
    p.is_answered,
    (select count(*)::int from bible.prayer_supports s where s.request_id = p.id) as support_count,
    exists (
      select 1 from bible.prayer_supports s
      where s.request_id = p.id and s.user_id = (select bmr.uid())
    ) as supported,
    p.created_at,
    p.updated_at,
    p.edited_count
  from bible.prayer_requests p
  left join bible.profiles pr on pr.user_id = p.user_id
  where (select bible.is_school_user())
$$;

comment on function bible.prayer_feed() is
  '기도 나눔 읽기 창구. 익명 글은 작성자를 가려서 돌려주고(관리자에게는 실명), 함께 기도한 수·내 참여 여부를 함께 준다.';

revoke all on function bible.prayer_feed() from public;
grant execute on function bible.prayer_feed() to authenticated;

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
        and not (q.user_id = (select bmr.uid()) or (select bible.is_admin()))
        then null
      else q.user_id
    end as author_id,
    case
      when not q.is_anonymous then coalesce(pr.display_name, '친구')
      when q.user_id = (select bmr.uid()) then '익명 (내 글)'
      when (select bible.is_admin()) then '익명 (' || coalesce(pr.display_name, '알 수 없음') || ')'
      else '익명'
    end as author_name,
    case when q.is_anonymous then null else pr.avatar_url end as author_avatar_url,
    case
      when q.is_anonymous
        and not (q.user_id = (select bmr.uid()) or (select bible.is_admin()))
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
  '성경 Q&A 질문 읽기 창구. 익명 질문은 작성자를 가려서 돌려주고(관리자에게는 실명) 답변 수를 함께 준다.';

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
  '성경 Q&A 답변 읽기 창구. 익명 답변은 작성자를 가리고(관리자에게는 실명), 실명 교사 답변에만 교사 배지 표시를 준다.';

revoke all on function bible.qna_answer_feed(uuid) from public;
grant execute on function bible.qna_answer_feed(uuid) to authenticated;

-- ── 2. 지우기 정책 — 관리자는 남의 글도 지운다 ────────────────────────────

drop policy if exists meditation_posts_delete on bible.meditation_posts;
create policy meditation_posts_delete on bible.meditation_posts for delete to authenticated
  using (user_id = (select bmr.uid()) or (select bible.is_admin()));

drop policy if exists prayer_requests_delete on bible.prayer_requests;
create policy prayer_requests_delete on bible.prayer_requests for delete to authenticated
  using (user_id = (select bmr.uid()) or (select bible.is_admin()));

drop policy if exists gratitude_delete on bible.gratitude_entries;
create policy gratitude_delete on bible.gratitude_entries for delete to authenticated
  using (user_id = (select bmr.uid()) or (select bible.is_admin()));

drop policy if exists qna_questions_delete on bible.qna_questions;
create policy qna_questions_delete on bible.qna_questions for delete to authenticated
  using (user_id = (select bmr.uid()) or (select bible.is_admin()));

drop policy if exists qna_answers_delete on bible.qna_answers;
create policy qna_answers_delete on bible.qna_answers for delete to authenticated
  using (user_id = (select bmr.uid()) or (select bible.is_admin()));

-- 질문 고치기는 글쓴이만(2026-12-17 에 '해결됨' 표시를 없애 관리자가 고칠 일도 사라졌다).
drop policy if exists qna_questions_update on bible.qna_questions;
create policy qna_questions_update on bible.qna_questions for update to authenticated
  using (user_id = (select bmr.uid())) with check (user_id = (select bmr.uid()));

-- ── 3. 이전 자료 등록 화면도 같은 관리자 기준을 쓴다 ──────────────────────
-- (앱의 권한 확인을 is_admin() 으로 바꿨으니, 표 정책도 같은 기준이어야 화면과 어긋나지 않는다.)

drop policy if exists legacy_select on bible.legacy_imports;
create policy legacy_select on bible.legacy_imports for select to authenticated
  using (lower(email) = lower(coalesce((select bmr.email()), '')) or (select bible.is_admin()));
drop policy if exists legacy_insert on bible.legacy_imports;
create policy legacy_insert on bible.legacy_imports for insert to authenticated
  with check (lower(email) = lower(coalesce((select bmr.email()), '')) or (select bible.is_admin()));
drop policy if exists legacy_update on bible.legacy_imports;
create policy legacy_update on bible.legacy_imports for update to authenticated
  using (lower(email) = lower(coalesce((select bmr.email()), '')) or (select bible.is_admin()))
  with check (lower(email) = lower(coalesce((select bmr.email()), '')) or (select bible.is_admin()));

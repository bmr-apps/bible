-- 별무리 성경읽기 — 17차 개편 (2026-12-17)
--
--   1) 기수 — profiles.cohort ('11기' | '12기' | '13기' | null).
--      관리자가 /admin 에서 '교사 / 11기 / 12기 / 13기' 중 하나로 직접 정한다.
--      정한 값은 학번·이메일 해시 추론보다 먼저 쓰인다(앱이 그렇게 읽는다).
--   2) 회원 관리 — 닉네임 변경(set_member_nickname), 멤버 삭제(delete_member).
--      삭제는 앱 안의 프로필 행을 지우고, 프로필을 참조하는 글·기록은 함께 지워진다(cascade).
--      나중에 같은 계정으로 다시 로그인하면 새 프로필이 만들어져 다시 쓸 수 있다.
--   3) 메뉴 설정 — app_config('nav_labels') 에 사용자 지정 메뉴 이름(한국어)을 함께 저장한다.
--      nav_config() / save_nav_config() 가 order·hidden·labels 세 가지를 함께 다룬다.
--   4) 관리자 모드 — 게시글 숨기기(is_hidden)와 숨김 토글 함수.
--      숨긴 글은 관리자에게만 내려가고, 앱은 관리자 모드가 켜졌을 때만 보여 준다.
--
-- 저장소가 공개라 이름·이메일 원문은 어디에도 적지 않는다.

-- ── 1. 기수 칸 ────────────────────────────────────────────────────────────
alter table bible.profiles add column if not exists cohort text;

alter table bible.profiles drop constraint if exists profiles_cohort_check;
alter table bible.profiles add constraint profiles_cohort_check
  check (cohort is null or cohort in ('11기', '12기', '13기'));

comment on column bible.profiles.cohort is
  '관리자가 /admin 에서 직접 정한 기수(11기·12기·13기). null 이면 학번 이메일 해시로 앱이 추론한다. 교사는 null.';

-- ── 2. 회원 역할 — 교사 / 11기 / 12기 / 13기 ──────────────────────────────
-- 돌려주는 값이 text 에서 jsonb 로 바뀌므로 기존 함수를 지우고 새로 만든다.
drop function if exists bible.set_member_role(uuid, text);

create or replace function bible.set_member_role(p_user uuid, p_role text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_email text;
  v_role text;
  v_cohort text;
begin
  if not (select bible.is_admin()) then
    raise exception '관리자만 역할을 바꿀 수 있어요.' using errcode = '42501';
  end if;
  if p_user is null then
    raise exception '회원을 골라 주세요.' using errcode = '22023';
  end if;

  select p.email into v_email from bible.profiles p where p.user_id = p_user;
  if v_email is null then
    raise exception '없는 회원이에요.' using errcode = 'P0002';
  end if;

  -- 값이 없으면 '자동 판정으로 되돌리기' — 교사 이메일 규칙이 다시 정하고 기수는 추론에 맡긴다.
  if p_role is null or btrim(p_role) = '' then
    v_role := case when bible.is_teacher_email(v_email) then 'teacher' else 'student' end;
    update bible.profiles
       set role = v_role, role_manual = false, cohort = null, updated_at = now()
     where user_id = p_user;
    return jsonb_build_object('role', v_role, 'cohort', null, 'role_manual', false);
  end if;

  -- 교사 — 기수는 비운다(교사에게는 기수를 붙이지 않는다).
  if p_role in ('교사', 'teacher') then
    update bible.profiles
       set role = 'teacher', role_manual = true, cohort = null, updated_at = now()
     where user_id = p_user;
    return jsonb_build_object('role', 'teacher', 'cohort', null, 'role_manual', true);
  end if;

  -- 기수 — 학생으로 두고, 고른 기수를 저장한다.
  if p_role in ('11기', '12기', '13기') then
    v_cohort := p_role;
    update bible.profiles
       set role = 'student', role_manual = true, cohort = v_cohort, updated_at = now()
     where user_id = p_user;
    return jsonb_build_object('role', 'student', 'cohort', v_cohort, 'role_manual', true);
  end if;

  -- 예전 화면이 보내던 값도 받아 준다.
  if p_role in ('학생', 'student') then
    update bible.profiles
       set role = 'student', role_manual = true, cohort = null, updated_at = now()
     where user_id = p_user;
    return jsonb_build_object('role', 'student', 'cohort', null, 'role_manual', true);
  end if;

  raise exception '역할은 교사·11기·12기·13기 중에서 골라 주세요.' using errcode = '22023';
end $$;

comment on function bible.set_member_role(uuid, text) is
  '회원 역할을 교사/11기/12기/13기 중에서 직접 정한다(관리자만). null 이면 자동 판정으로 되돌린다.';

revoke all on function bible.set_member_role(uuid, text) from public;
grant execute on function bible.set_member_role(uuid, text) to authenticated;

-- ── 3. 닉네임 변경 · 멤버 삭제 (관리자 전용) ──────────────────────────────
create or replace function bible.set_member_nickname(p_user uuid, p_nickname text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_nick text := nullif(btrim(coalesce(p_nickname, '')), '');
  v_name text;
begin
  if not (select bible.is_admin()) then
    raise exception '관리자만 닉네임을 바꿀 수 있어요.' using errcode = '42501';
  end if;
  if p_user is null then
    raise exception '회원을 골라 주세요.' using errcode = '22023';
  end if;

  select p.display_name into v_name from bible.profiles p where p.user_id = p_user;
  if v_name is null then
    raise exception '없는 회원이에요.' using errcode = 'P0002';
  end if;

  if v_nick is not null and char_length(v_nick) > 20 then
    raise exception '닉네임은 20자까지 쓸 수 있어요.' using errcode = '22023';
  end if;

  -- 비우면 null — 화면은 성명(display_name)을 그대로 쓴다.
  update bible.profiles
     set nickname = v_nick, updated_at = now()
   where user_id = p_user;

  return coalesce(v_nick, '');
end $$;

comment on function bible.set_member_nickname(uuid, text) is
  '회원 닉네임을 관리자가 직접 정한다(관리자만). 비우면 성명 표시로 돌아간다.';

revoke all on function bible.set_member_nickname(uuid, text) from public;
grant execute on function bible.set_member_nickname(uuid, text) to authenticated;

create or replace function bible.delete_member(p_user uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := (select bmr.uid());
  v_email text;
begin
  if not (select bible.is_admin()) then
    raise exception '관리자만 멤버를 삭제할 수 있어요.' using errcode = '42501';
  end if;
  if p_user is null then
    raise exception '회원을 골라 주세요.' using errcode = '22023';
  end if;

  select p.email into v_email from bible.profiles p where p.user_id = p_user;
  if v_email is null then
    raise exception '없는 회원이에요.' using errcode = 'P0002';
  end if;

  -- 안전장치 — 나 자신과 앱 기본 관리자 계정은 지우지 않는다.
  if p_user = v_me then
    raise exception '자기 자신은 삭제할 수 없어요.' using errcode = 'P0001';
  end if;
  if bible.is_admin_email(v_email) then
    raise exception '앱 기본 관리자는 삭제할 수 없어요.' using errcode = 'P0001';
  end if;

  -- 이 앱 안의 프로필 행을 지운다 — 프로필을 참조하는 읽기 기록·목표·글·댓글·팔로우·메시지는
  -- on delete cascade 로 함께 지워진다. 같은 계정으로 다시 로그인하면 새 프로필이 만들어진다.
  delete from bible.profiles p where p.user_id = p_user;

  return true;
end $$;

comment on function bible.delete_member(uuid) is
  '앱 안의 회원 프로필과 그 회원의 글·기록을 지운다(관리자만, 자기 자신·기본 관리자는 불가). 재가입은 가능하다.';

revoke all on function bible.delete_member(uuid) from public;
grant execute on function bible.delete_member(uuid) to authenticated;

-- 관리자 화면이 회원마다 기수를 함께 받는다 — 돌려주는 칸이 늘어나므로 지우고 새로 만든다.
drop function if exists bible.admin_flags();

create or replace function bible.admin_flags()
returns table (
  m_user_id uuid,
  is_admin_member boolean,
  is_builtin_admin boolean,
  is_db_admin boolean,
  role_manual boolean,
  is_muted boolean,
  cohort text
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (select bible.is_admin()) then
    raise exception '관리자만 볼 수 있어요.' using errcode = '42501';
  end if;

  return query
    select p.user_id,
           (bible.is_admin_email(p.email)
             or exists (select 1 from bible.admin_members m where m.user_id = p.user_id)) as is_admin_member,
           bible.is_admin_email(p.email) as is_builtin_admin,
           exists (select 1 from bible.admin_members m where m.user_id = p.user_id) as is_db_admin,
           coalesce(p.role_manual, false) as role_manual,
           coalesce(p.is_muted, false) as is_muted,
           p.cohort
      from bible.profiles p
     where p.is_active;
end $$;

comment on function bible.admin_flags() is
  '관리자 화면이 쓰는 회원별 관리자 여부·직접 지정한 역할·글쓰기 제한·기수.';

revoke all on function bible.admin_flags() from public;
grant execute on function bible.admin_flags() to authenticated;

-- ── 4. 메뉴 이름(사용자 지정 한국어) ──────────────────────────────────────
create or replace function bible.nav_read_json(p_key text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select c.value from bible.app_config c
      where c.key = p_key and jsonb_typeof(c.value) = 'object' limit 1),
    '{}'::jsonb
  )
$$;

comment on function bible.nav_read_json(text) is 'app_config 에 저장된 jsonb 객체 값 하나를 읽는다(없으면 빈 객체).';

revoke all on function bible.nav_read_json(text) from public;
grant execute on function bible.nav_read_json(text) to authenticated;

-- 메뉴 이름 정리 — 아는 메뉴 열쇠만, 앞뒤 공백 제거, 20자까지, 빈 값은 버린다.
create or replace function bible.nav_labels_normalize(p_labels jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(k, v), '{}'::jsonb)
    from (
      select key as k, left(btrim(value), 20) as v
        from jsonb_each_text(
               case when jsonb_typeof(p_labels) = 'object' then p_labels else '{}'::jsonb end
             )
       where key = any (bible.nav_keys())
         and btrim(value) <> ''
    ) s
$$;

comment on function bible.nav_labels_normalize(jsonb) is
  '메뉴 이름 값을 정리한다 — 모르는 열쇠 제거, 앞뒤 공백 제거, 20자 제한, 빈 값 제거.';

revoke all on function bible.nav_labels_normalize(jsonb) from public;

create or replace function bible.nav_config() returns jsonb
language sql stable security definer set search_path = '' as $$
  select bible.nav_normalize(bible.nav_read('nav_order'), bible.nav_read('hidden_nav'))
         || jsonb_build_object('labels', bible.nav_labels_normalize(bible.nav_read_json('nav_labels')))
$$;

comment on function bible.nav_config() is
  '지금 적용 중인 메뉴 순서·숨김·사용자 지정 이름. 저장값이 없으면 기본값을 돌려준다.';

revoke all on function bible.nav_config() from public;
grant execute on function bible.nav_config() to authenticated;

-- 세 번째 값(labels)이 늘었으므로 기존 두 인자 함수를 지우고 새로 만든다(모호한 호출 방지).
drop function if exists bible.save_nav_config(text[], text[]);

create or replace function bible.save_nav_config(
  p_order text[],
  p_hidden text[],
  p_labels jsonb default '{}'::jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v jsonb;
  v_labels jsonb;
begin
  if not (select bible.is_admin()) then
    raise exception '관리자만 메뉴를 바꿀 수 있어요.' using errcode = '42501';
  end if;

  v := bible.nav_normalize(p_order, p_hidden);
  v_labels := bible.nav_labels_normalize(p_labels);

  insert into bible.app_config (key, value, updated_at)
  values ('nav_order', v -> 'order', now())
  on conflict (key) do update set value = excluded.value, updated_at = now();

  insert into bible.app_config (key, value, updated_at)
  values ('hidden_nav', v -> 'hidden', now())
  on conflict (key) do update set value = excluded.value, updated_at = now();

  insert into bible.app_config (key, value, updated_at)
  values ('nav_labels', v_labels, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();

  return v || jsonb_build_object('labels', v_labels);
end $$;

comment on function bible.save_nav_config(text[], text[], jsonb) is
  '메뉴 순서·숨김·사용자 지정 이름을 저장한다(관리자만). 모든 사용자 화면에 함께 반영된다.';

revoke all on function bible.save_nav_config(text[], text[], jsonb) from public;
grant execute on function bible.save_nav_config(text[], text[], jsonb) to authenticated;

-- ── 5. 게시글 숨기기 — 칸 추가 ────────────────────────────────────────────
alter table bible.meditation_posts add column if not exists is_hidden boolean not null default false;
alter table bible.meditation_comments add column if not exists is_hidden boolean not null default false;
alter table bible.prayer_requests add column if not exists is_hidden boolean not null default false;
alter table bible.gratitude_entries add column if not exists is_hidden boolean not null default false;
alter table bible.qna_questions add column if not exists is_hidden boolean not null default false;
alter table bible.qna_answers add column if not exists is_hidden boolean not null default false;

comment on column bible.meditation_posts.is_hidden is '관리자가 숨긴 글 — 관리자에게만 내려가고, 앱은 관리자 모드에서만 보여 준다.';
comment on column bible.meditation_comments.is_hidden is '관리자가 숨긴 댓글 — 관리자에게만 내려간다.';
comment on column bible.prayer_requests.is_hidden is '관리자가 숨긴 기도제목 — 관리자에게만 내려간다.';
comment on column bible.gratitude_entries.is_hidden is '관리자가 숨긴 한줄감사 — 관리자에게만 내려간다.';
comment on column bible.qna_questions.is_hidden is '관리자가 숨긴 질문 — 관리자에게만 내려간다.';
comment on column bible.qna_answers.is_hidden is '관리자가 숨긴 답변 — 관리자에게만 내려간다.';

create or replace function bible.set_post_hidden(p_kind text, p_id uuid, p_hidden boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_hidden boolean := coalesce(p_hidden, true);
begin
  if not (select bible.is_admin()) then
    raise exception '관리자만 글을 숨길 수 있어요.' using errcode = '42501';
  end if;
  if p_id is null then
    raise exception '글을 골라 주세요.' using errcode = '22023';
  end if;

  if p_kind = 'meditation' then
    update bible.meditation_posts set is_hidden = v_hidden where id = p_id;
  elsif p_kind = 'meditation_comment' then
    update bible.meditation_comments set is_hidden = v_hidden where id = p_id;
  elsif p_kind = 'prayer' then
    update bible.prayer_requests set is_hidden = v_hidden where id = p_id;
  elsif p_kind = 'gratitude' then
    update bible.gratitude_entries set is_hidden = v_hidden where id = p_id;
  elsif p_kind = 'qna_question' then
    update bible.qna_questions set is_hidden = v_hidden where id = p_id;
  elsif p_kind = 'qna_answer' then
    update bible.qna_answers set is_hidden = v_hidden where id = p_id;
  else
    raise exception '알 수 없는 글 종류예요.' using errcode = '22023';
  end if;

  if not found then
    raise exception '없는 글이에요.' using errcode = 'P0002';
  end if;

  return v_hidden;
end $$;

comment on function bible.set_post_hidden(text, uuid, boolean) is
  '게시글을 숨기거나 숨김을 풀어 준다(관리자만). kind 는 meditation·meditation_comment·prayer·gratitude·qna_question·qna_answer.';

revoke all on function bible.set_post_hidden(text, uuid, boolean) from public;
grant execute on function bible.set_post_hidden(text, uuid, boolean) to authenticated;

-- ── 6. 읽기 창구 — 숨긴 글은 관리자에게만 ─────────────────────────────────
drop function if exists bible.meditation_feed();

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
  edited_count integer,
  is_hidden boolean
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
    p.edited_count,
    p.is_hidden
  from bible.meditation_posts p
  left join bible.profiles pr on pr.user_id = p.user_id
  where (
      p.user_id = (select bmr.uid())
      or ((select bible.is_school_user()) and not p.is_private)
    )
    and (not p.is_hidden or (select bible.is_admin()))
$$;

comment on function bible.meditation_feed() is
  '묵상 나눔 읽기 창구. 나만 보기 글은 글쓴이에게만, 익명 글은 작성자를 가려서(관리자에게는 실명), 숨긴 글은 관리자에게만 돌려준다.';

revoke all on function bible.meditation_feed() from public;
grant execute on function bible.meditation_feed() to authenticated;

drop function if exists bible.prayer_feed();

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
  edited_count integer,
  is_hidden boolean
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
    p.edited_count,
    p.is_hidden
  from bible.prayer_requests p
  left join bible.profiles pr on pr.user_id = p.user_id
  where (select bible.is_school_user())
    and (not p.is_hidden or (select bible.is_admin()))
$$;

comment on function bible.prayer_feed() is
  '기도 나눔 읽기 창구. 익명 글은 작성자를 가리고(관리자에게는 실명), 숨긴 글은 관리자에게만 돌려준다.';

revoke all on function bible.prayer_feed() from public;
grant execute on function bible.prayer_feed() to authenticated;

drop function if exists bible.qna_question_feed();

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
  edited_count integer,
  is_hidden boolean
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
    q.edited_count,
    q.is_hidden
  from bible.qna_questions q
  left join bible.profiles pr on pr.user_id = q.user_id
  where (select bible.is_school_user())
    and (not q.is_hidden or (select bible.is_admin()))
$$;

comment on function bible.qna_question_feed() is
  '성경 Q&A 질문 읽기 창구. 익명 질문은 작성자를 가리고(관리자에게는 실명), 숨긴 질문은 관리자에게만 돌려준다.';

revoke all on function bible.qna_question_feed() from public;
grant execute on function bible.qna_question_feed() to authenticated;

drop function if exists bible.qna_answer_feed(uuid);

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
    (not a.is_anonymous and coalesce(pr.role, 'student') in ('teacher', 'admin')) as is_teacher_answer,
    (a.user_id = (select bmr.uid())) as mine,
    a.body,
    a.is_anonymous,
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
  '성경 Q&A 답변 읽기 창구. 익명 답변은 작성자를 가리고(관리자에게는 실명), 숨긴 답변은 관리자에게만 돌려준다.';

revoke all on function bible.qna_answer_feed(uuid) from public;
grant execute on function bible.qna_answer_feed(uuid) to authenticated;

drop function if exists bible.gratitude_today();

create or replace function bible.gratitude_today()
returns table (
  id uuid,
  user_id uuid,
  display_name text,
  nickname text,
  avatar_url text,
  role text,
  body text,
  created_at timestamptz,
  updated_at timestamptz,
  edit_count integer,
  entry_index bigint,
  mine boolean,
  is_hidden boolean
)
language sql stable security definer set search_path = '' as $$
  select
    g.id,
    g.user_id,
    coalesce(p.display_name, '친구'),
    p.nickname,
    p.avatar_url,
    coalesce(p.role, 'student'),
    g.body,
    g.created_at,
    g.updated_at,
    g.edit_count,
    row_number() over (order by g.created_at, g.id),
    (g.user_id = (select bmr.uid())) as mine,
    g.is_hidden
  from bible.gratitude_entries g
  left join bible.profiles p on p.user_id = g.user_id
  where g.created_at >= (select bible.kst_today_start())
    and (
      g.user_id = (select bmr.uid())
      or (select bible.is_school_user())
    )
    and (not g.is_hidden or (select bible.is_admin()))
  order by g.created_at desc, g.id desc
$$;

comment on function bible.gratitude_today() is
  '오늘(한국 시간) 전체 멤버의 한줄감사 — 최신 순, 오늘 몇 번째 감사인지(entry_index)와 숨김 여부를 붙여 돌려준다(숨긴 글은 관리자에게만).';

revoke all on function bible.gratitude_today() from public;
grant execute on function bible.gratitude_today() to authenticated;

-- ── 7. 행 보안 — 숨긴 글은 관리자만 직접 읽는다 ───────────────────────────
drop policy if exists meditation_posts_select on bible.meditation_posts;
create policy meditation_posts_select on bible.meditation_posts for select to authenticated
  using (
    (
      user_id = (select bmr.uid())
      or ((select bible.is_school_user()) and not is_private)
    )
    and (not is_hidden or (select bible.is_admin()))
  );

drop policy if exists meditation_comments_select on bible.meditation_comments;
create policy meditation_comments_select on bible.meditation_comments for select to authenticated
  using (
    (select bible.can_see_meditation_post(post_id))
    and (not is_hidden or (select bible.is_admin()))
  );

drop policy if exists prayer_requests_select on bible.prayer_requests;
create policy prayer_requests_select on bible.prayer_requests for select to authenticated
  using (
    (select bible.is_school_user())
    and (not is_hidden or (select bible.is_admin()))
  );

drop policy if exists gratitude_select on bible.gratitude_entries;
create policy gratitude_select on bible.gratitude_entries for select to authenticated
  using (
    (
      user_id = (select bmr.uid())
      or (
        (select bible.is_school_user())
        and created_at >= (select bible.kst_today_start())
      )
    )
    and (not is_hidden or (select bible.is_admin()))
  );

drop policy if exists qna_questions_select on bible.qna_questions;
create policy qna_questions_select on bible.qna_questions for select to authenticated
  using (
    (select bible.is_school_user())
    and (not is_hidden or (select bible.is_admin()))
  );

drop policy if exists qna_answers_select on bible.qna_answers;
create policy qna_answers_select on bible.qna_answers for select to authenticated
  using (
    (select bible.is_school_user())
    and (not is_hidden or (select bible.is_admin()))
  );

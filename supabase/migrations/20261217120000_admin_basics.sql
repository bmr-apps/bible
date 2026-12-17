-- 별무리 성경읽기 — 관리자 기본 기능 3종 (2026-12-17 16차 개편)
--
--   1) 홈 상단 전체 공지 배너 — bible.app_config('site_banner') 에
--      { enabled, title, body, tone } 을 저장하고 관리자만 고친다.
--   2) 회원 글쓰기 제한(is_muted)과 닉네임 초기화 — 관리자 전용 함수 두 개.
--      글쓰기가 제한된 회원은 묵상·댓글·기도·한줄감사·성경 Q&A·1:1 메시지를 새로 쓰지 못한다
--      (읽기와 성경읽기표 체크는 그대로 할 수 있다).
--   3) 게시판 익명 작성 허용 — bible.app_config('board_settings') 의 세 가지 값(기본 모두 허용).
--      끄면 그 게시판에는 익명 글이 새로 올라가지 않는다(이미 올라온 익명 글은 그대로 둔다).
--
-- 저장소가 공개라 개인 이름·이메일 원문은 어디에도 적지 않는다.

-- ── 1. 글쓰기 제한 칸 ─────────────────────────────────────────────────────
alter table bible.profiles add column if not exists is_muted boolean not null default false;

comment on column bible.profiles.is_muted is
  '참이면 관리자가 글쓰기를 제한한 회원 — 새 글·댓글·메시지를 쓰지 못한다(읽기·읽기표 체크는 가능).';

-- 내가 글쓰기 제한 상태인지 — 아래 쓰기 정책들이 함께 본다.
create or replace function bible.am_i_muted() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select p.is_muted from bible.profiles p where p.user_id = (select bmr.uid())),
    false
  )
$$;

comment on function bible.am_i_muted() is
  '지금 로그인한 회원이 글쓰기 제한 상태인지. 쓰기 정책이 하나같이 이 함수를 거쳐 막는다.';

revoke all on function bible.am_i_muted() from public;
grant execute on function bible.am_i_muted() to authenticated;

-- ── 2. 관리자 전용 — 닉네임 초기화 · 글쓰기 제한 ───────────────────────────
create or replace function bible.reset_member_nickname(p_user uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_name text;
begin
  if not (select bible.is_admin()) then
    raise exception '관리자만 닉네임을 초기화할 수 있어요.' using errcode = '42501';
  end if;
  if p_user is null then
    raise exception '회원을 골라 주세요.' using errcode = '22023';
  end if;

  select p.display_name into v_name from bible.profiles p where p.user_id = p_user;
  if v_name is null then
    raise exception '없는 회원이에요.' using errcode = 'P0002';
  end if;

  -- 닉네임을 비우면 화면은 성명(display_name)을 그대로 쓴다.
  update bible.profiles
     set nickname = null, updated_at = now()
   where user_id = p_user;

  return v_name;
end $$;

comment on function bible.reset_member_nickname(uuid) is
  '회원 닉네임을 비워 성명 표시로 되돌린다(관리자만). 돌려주는 값은 그 회원의 성명.';

revoke all on function bible.reset_member_nickname(uuid) from public;
grant execute on function bible.reset_member_nickname(uuid) to authenticated;

create or replace function bible.set_member_muted(p_user uuid, p_muted boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := (select bmr.uid());
  v_name text;
  v_muted boolean := coalesce(p_muted, false);
begin
  if not (select bible.is_admin()) then
    raise exception '관리자만 글쓰기를 제한할 수 있어요.' using errcode = '42501';
  end if;
  if p_user is null then
    raise exception '회원을 골라 주세요.' using errcode = '22023';
  end if;

  select p.display_name into v_name from bible.profiles p where p.user_id = p_user;
  if v_name is null then
    raise exception '없는 회원이에요.' using errcode = 'P0002';
  end if;

  -- 안전장치 — 관리자가 실수로 자기 글쓰기를 막아 잠기지 않게 한다.
  if p_user = v_me then
    raise exception '자기 자신은 글쓰기를 제한할 수 없어요.' using errcode = 'P0001';
  end if;

  update bible.profiles
     set is_muted = v_muted, updated_at = now()
   where user_id = p_user;

  return v_muted;
end $$;

comment on function bible.set_member_muted(uuid, boolean) is
  '회원의 글쓰기를 제한하거나 풀어 준다(관리자만, 자기 자신은 제한 불가).';

revoke all on function bible.set_member_muted(uuid, boolean) from public;
grant execute on function bible.set_member_muted(uuid, boolean) to authenticated;

-- ── 3. 관리자 화면 회원 목록에 글쓰기 제한 상태를 함께 준다 ────────────────
-- 돌려주는 칸이 늘어나므로 기존 함수를 지우고 새로 만든다(권한도 다시 준다).
drop function if exists bible.admin_flags();

create or replace function bible.admin_flags()
returns table (
  m_user_id uuid,
  is_admin_member boolean,
  is_builtin_admin boolean,
  is_db_admin boolean,
  role_manual boolean,
  is_muted boolean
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
           coalesce(p.is_muted, false) as is_muted
      from bible.profiles p
     where p.is_active;
end $$;

comment on function bible.admin_flags() is
  '관리자 화면이 쓰는 회원별 관리자 여부·직접 지정한 역할·글쓰기 제한 상태.';

revoke all on function bible.admin_flags() from public;
grant execute on function bible.admin_flags() to authenticated;

-- ── 4. 홈 전체 공지 배너 (app_config: site_banner) ────────────────────────
create or replace function bible.site_banner_config() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (
      select jsonb_build_object(
        'enabled', case
                     when jsonb_typeof(c.value -> 'enabled') = 'boolean'
                       then (c.value -> 'enabled')::boolean
                     else false
                   end,
        'title', coalesce(c.value ->> 'title', ''),
        'body', coalesce(c.value ->> 'body', ''),
        'tone', case
                  when (c.value ->> 'tone') in ('info', 'warm', 'alert') then c.value ->> 'tone'
                  else 'info'
                end
      )
      from bible.app_config c
      where c.key = 'site_banner'
        and jsonb_typeof(c.value) = 'object'
      limit 1
    ),
    jsonb_build_object('enabled', false, 'title', '', 'body', '', 'tone', 'info')
  )
$$;

comment on function bible.site_banner_config() is
  '홈 화면 위에 띄우는 전체 공지 배너. 저장값이 없으면 꺼진 상태(기본값)를 돌려준다.';

revoke all on function bible.site_banner_config() from public;
grant execute on function bible.site_banner_config() to authenticated;

create or replace function bible.save_site_banner(
  p_enabled boolean,
  p_title text,
  p_body text,
  p_tone text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_enabled boolean := coalesce(p_enabled, false);
  v_title text := left(btrim(coalesce(p_title, '')), 80);
  v_body text := left(btrim(coalesce(p_body, '')), 300);
  v_tone text := case
                   when coalesce(p_tone, 'info') in ('info', 'warm', 'alert') then p_tone
                   else 'info'
                 end;
  v jsonb;
begin
  if not (select bible.is_admin()) then
    raise exception '관리자만 공지 배너를 바꿀 수 있어요.' using errcode = '42501';
  end if;

  -- 켜 두고 아무 글도 없으면 홈 위에 빈 띠만 남는다 — 저장 자체를 막는다.
  if v_enabled and v_title = '' and v_body = '' then
    raise exception '공지 배너에 보여 줄 제목이나 내용을 적어 주세요.' using errcode = '22023';
  end if;

  v := jsonb_build_object('enabled', v_enabled, 'title', v_title, 'body', v_body, 'tone', v_tone);

  insert into bible.app_config (key, value, updated_at)
  values ('site_banner', v, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();

  return v;
end $$;

comment on function bible.save_site_banner(boolean, text, text, text) is
  '홈 전체 공지 배너를 저장한다(관리자만). 켤 때는 제목이나 내용이 있어야 한다.';

revoke all on function bible.save_site_banner(boolean, text, text, text) from public;
grant execute on function bible.save_site_banner(boolean, text, text, text) to authenticated;

-- ── 5. 게시판 익명 작성 허용 (app_config: board_settings) ─────────────────
-- 게시판 이름은 meditation / prayer / qna 세 가지 — 칸 이름은 'allow_anonymous_<게시판>'.
create or replace function bible.allow_anonymous(p_board text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (
      select case
               when jsonb_typeof(c.value -> ('allow_anonymous_' || p_board)) = 'boolean'
                 then (c.value ->> ('allow_anonymous_' || p_board))::boolean
               else true
             end
        from bible.app_config c
       where c.key = 'board_settings'
         and p_board in ('meditation', 'prayer', 'qna')
    ),
    true
  )
$$;

comment on function bible.allow_anonymous(text) is
  '그 게시판(meditation·prayer·qna)에 익명으로 쓸 수 있는지. 저장값이 없으면 허용(기본값).';

revoke all on function bible.allow_anonymous(text) from public;
grant execute on function bible.allow_anonymous(text) to authenticated;

create or replace function bible.board_settings_config() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'allow_anonymous_meditation', bible.allow_anonymous('meditation'),
    'allow_anonymous_prayer', bible.allow_anonymous('prayer'),
    'allow_anonymous_qna', bible.allow_anonymous('qna')
  )
$$;

comment on function bible.board_settings_config() is
  '게시판별 익명 작성 허용 여부 — 묵상 나눔·기도 나눔·성경 Q&A. 저장값이 없으면 모두 허용.';

revoke all on function bible.board_settings_config() from public;
grant execute on function bible.board_settings_config() to authenticated;

create or replace function bible.save_board_settings(
  p_meditation boolean,
  p_prayer boolean,
  p_qna boolean
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v jsonb;
begin
  if not (select bible.is_admin()) then
    raise exception '관리자만 익명 설정을 바꿀 수 있어요.' using errcode = '42501';
  end if;

  v := jsonb_build_object(
    'allow_anonymous_meditation', coalesce(p_meditation, true),
    'allow_anonymous_prayer', coalesce(p_prayer, true),
    'allow_anonymous_qna', coalesce(p_qna, true)
  );

  insert into bible.app_config (key, value, updated_at)
  values ('board_settings', v, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();

  return v;
end $$;

comment on function bible.save_board_settings(boolean, boolean, boolean) is
  '게시판별 익명 작성 허용 여부를 저장한다(관리자만).';

revoke all on function bible.save_board_settings(boolean, boolean, boolean) from public;
grant execute on function bible.save_board_settings(boolean, boolean, boolean) to authenticated;

-- ── 6. 쓰기 정책 — 글쓰기 제한과 익명 금지를 DB 에서 막는다 ────────────────
-- (읽기·성경읽기표 체크·공감은 그대로 두고, 새로 쓰는 길만 막는다.)

-- 묵상 글
drop policy if exists meditation_posts_insert on bible.meditation_posts;
create policy meditation_posts_insert on bible.meditation_posts for insert to authenticated
  with check (
    user_id = (select bmr.uid())
    and (select bible.is_school_user())
    and not (select bible.am_i_muted())
    and (not is_anonymous or (select bible.allow_anonymous('meditation')))
  );

-- 묵상 댓글
drop policy if exists meditation_comments_insert on bible.meditation_comments;
create policy meditation_comments_insert on bible.meditation_comments for insert to authenticated
  with check (
    user_id = (select bmr.uid())
    and (select bible.is_school_user())
    and (select bible.can_see_meditation_post(post_id))
    and not (select bible.am_i_muted())
  );

-- 기도 제목
drop policy if exists prayer_requests_insert on bible.prayer_requests;
create policy prayer_requests_insert on bible.prayer_requests for insert to authenticated
  with check (
    user_id = (select bmr.uid())
    and (select bible.is_school_user())
    and not (select bible.am_i_muted())
    and (not is_anonymous or (select bible.allow_anonymous('prayer')))
  );

-- 한줄감사
drop policy if exists gratitude_insert on bible.gratitude_entries;
create policy gratitude_insert on bible.gratitude_entries for insert to authenticated
  with check (
    user_id = (select bmr.uid())
    and not (select bible.am_i_muted())
  );

-- 성경 Q&A 질문
drop policy if exists qna_questions_insert on bible.qna_questions;
create policy qna_questions_insert on bible.qna_questions for insert to authenticated
  with check (
    user_id = (select bmr.uid())
    and (select bible.is_school_user())
    and not (select bible.am_i_muted())
    and (not is_anonymous or (select bible.allow_anonymous('qna')))
  );

-- 성경 Q&A 답변
drop policy if exists qna_answers_insert on bible.qna_answers;
create policy qna_answers_insert on bible.qna_answers for insert to authenticated
  with check (
    user_id = (select bmr.uid())
    and (select bible.is_school_user())
    and not (select bible.am_i_muted())
    and (not is_anonymous or (select bible.allow_anonymous('qna')))
  );

-- 1:1 메시지
drop policy if exists messages_insert on bible.messages;
create policy messages_insert on bible.messages for insert to authenticated
  with check (
    sender_id = (select bmr.uid())
    and (select bible.is_conversation_member(conversation_id))
    and not (select bible.am_i_muted())
  );

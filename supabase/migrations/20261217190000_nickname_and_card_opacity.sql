-- 별무리 성경읽기 — 19차 개편 (2026-12-17)
--
--   1) 닉네임 사용 여부(allow_nickname) — /admin 의 [사이트 표시 설정]에서 끄면 앱 전체가
--      닉네임 대신 성명(display_name)만 보여 준다.
--      · bible.profiles.nickname 값은 지우지 않는다 — 다시 켜면 그대로 돌아온다.
--      · 화면 쪽(src/lib/format.ts·SettingsDialog·WelcomeDialog)과 함께,
--        닉네임을 돌려주는 DB 함수(bible.gratitude_today)도 이 값을 보고 가린다.
--   2) 테마 카드 배경 불투명도(card_opacity, 50~100%) — 모든 테마에 함께 적용된다.
--      비워 두면(null) 테마마다 정한 기본 알파(src/styles/tokens.css 의 --card-alpha)를 쓴다.
--
--   저장 자리는 메뉴·테마 설정과 같은 bible.app_config 의 key 'site_display':
--       { "allow_nickname": true, "card_opacity": 90 }   (card_opacity 는 null 일 수 있다)
--   읽기는 로그인한 사람 모두, 쓰기는 관리자만 — get_theme_config / save_theme_config 와
--   똑같은 구조·권한이다.
--
-- 저장소가 공개라 이름·이메일 원문은 어디에도 적지 않는다.

comment on table bible.app_config is
  '앱 전체가 함께 쓰는 설정(key → jsonb). 메뉴(nav_order·hidden_nav·nav_labels)와 테마(theme_order·hidden_theme·theme_names), 사이트 표시(site_display: 닉네임 사용 여부·카드 불투명도)를 둔다.';

-- ── 1. 저장값 읽기 ────────────────────────────────────────────────────────
-- site_display 값을 객체로 읽는다. 없거나 모양이 다르면 빈 객체.
create or replace function bible.site_display_raw() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(
           (select c.value
              from bible.app_config c
             where c.key = 'site_display'
               and jsonb_typeof(c.value) = 'object'),
           '{}'::jsonb
         )
$$;

comment on function bible.site_display_raw() is
  'app_config 의 site_display 값을 jsonb 객체로 읽는다(없으면 빈 객체).';

revoke all on function bible.site_display_raw() from public;

-- 닉네임 사용 여부 — 저장값이 없거나 모양이 다르면 켜진 것으로 본다.
create or replace function bible.allow_nickname() returns boolean
language sql stable security definer set search_path = '' as $$
  select case
           when jsonb_typeof(bible.site_display_raw() -> 'allow_nickname') = 'boolean'
             then (bible.site_display_raw() ->> 'allow_nickname')::boolean
           else true
         end
$$;

comment on function bible.allow_nickname() is
  '관리자가 닉네임 사용을 켜 두었는지. 거짓이면 화면과 아래 함수들이 닉네임 대신 성명만 쓴다.';

revoke all on function bible.allow_nickname() from public;

-- 카드 불투명도(%) — 50~100 사이 정수, 저장값이 없거나 모양이 다르면 null(테마 기본값).
create or replace function bible.card_opacity() returns integer
language sql stable security definer set search_path = '' as $$
  select case
           when jsonb_typeof(bible.site_display_raw() -> 'card_opacity') = 'number'
             then greatest(50, least(100, round((bible.site_display_raw() ->> 'card_opacity')::numeric)::integer))
         end
$$;

comment on function bible.card_opacity() is
  '관리자가 정한 테마 카드 배경 불투명도(50~100%). null 이면 테마마다 정한 기본값을 쓴다.';

revoke all on function bible.card_opacity() from public;

-- ── 2. 읽기·쓰기 창구 ─────────────────────────────────────────────────────
create or replace function bible.get_site_display_config() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'allow_nickname', bible.allow_nickname(),
    'card_opacity', bible.card_opacity()
  )
$$;

comment on function bible.get_site_display_config() is
  '지금 적용 중인 사이트 표시 설정 — 닉네임 사용 여부와 카드 불투명도. 저장값이 없으면 기본값(닉네임 사용·테마 기본 불투명도).';

revoke all on function bible.get_site_display_config() from public;
grant execute on function bible.get_site_display_config() to authenticated;

create or replace function bible.save_site_display_config(
  p_allow_nickname boolean default true,
  p_card_opacity integer default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v jsonb;
begin
  if not (select bible.is_admin()) then
    raise exception '관리자만 사이트 표시 설정을 바꿀 수 있어요.' using errcode = '42501';
  end if;

  v := jsonb_build_object(
    'allow_nickname', coalesce(p_allow_nickname, true),
    -- 50~100 밖의 값은 가장 가까운 끝값으로 맞춘다. 비우면 null — 테마 기본값.
    'card_opacity', case
                      when p_card_opacity is null then null
                      else greatest(50, least(100, p_card_opacity))
                    end
  );

  insert into bible.app_config (key, value, updated_at)
  values ('site_display', v, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();

  return bible.get_site_display_config();
end $$;

comment on function bible.save_site_display_config(boolean, integer) is
  '닉네임 사용 여부와 카드 불투명도를 저장한다(관리자만). 모든 사용자 화면에 함께 반영된다.';

revoke all on function bible.save_site_display_config(boolean, integer) from public;
grant execute on function bible.save_site_display_config(boolean, integer) to authenticated;

-- ── 3. 닉네임을 돌려주는 DB 함수 — 꺼져 있으면 가린다 ─────────────────────
-- 지금 닉네임을 돌려주는 함수는 한줄감사(bible.gratitude_today) 하나다.
-- 나머지 게시판 함수는 성명(display_name)만 쓰므로 그대로 둔다.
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
    case when bible.allow_nickname() then p.nickname else null end,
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
  '오늘(한국 시간) 전체 멤버의 한줄감사 — 최신 순, 오늘 몇 번째 감사인지(entry_index)와 숨김 여부를 붙여 돌려준다(숨긴 글은 관리자에게만). 관리자가 닉네임 사용을 꺼 두면 nickname 은 null 로 가린다.';

revoke all on function bible.gratitude_today() from public;
grant execute on function bible.gratitude_today() to authenticated;

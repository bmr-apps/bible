-- 별무리 성경읽기 — 18차 개편 (2026-12-17)
--
--   테마 설정 — 관리자 화면(/admin)의 [테마 설정]에서 정한 테마 순서·숨김·이름을
--   모든 사용자가 함께 쓴다. 저장 자리는 메뉴 설정과 같은 bible.app_config 이다.
--     · theme_order  — 테마 순서(text[])
--     · hidden_theme — 숨긴 테마(text[])
--     · theme_names  — 관리자가 직접 정한 테마 이름(jsonb 객체)
--   읽기는 로그인한 사람 모두, 쓰기는 관리자만 — 메뉴 설정(nav_config / save_nav_config)과
--   똑같은 구조·권한이다. 화면은 src/lib/settings.ts 의 THEMES 가 기본값을 들고 있다.
--
-- 저장소가 공개라 이름·이메일 원문은 어디에도 적지 않는다.

comment on table bible.app_config is
  '앱 전체가 함께 쓰는 설정(key → jsonb). 메뉴(nav_order·hidden_nav·nav_labels)와 테마(theme_order·hidden_theme·theme_names)를 둔다.';

-- ── 1. 테마 열쇠 ──────────────────────────────────────────────────────────
-- 테마 열쇠 10가지 — 화면(src/lib/settings.ts 의 THEMES)과 같은 순서로 적어 둔다.
create or replace function bible.theme_keys() returns text[]
language sql immutable set search_path = '' as $$
  select array[
    'default', 'classic', 'dark', 'night', 'pastel',
    'sky', 'pink', 'starry', 'cross', 'sea'
  ]::text[]
$$;

comment on function bible.theme_keys() is '설정 창 테마 열쇠 10가지(기본 순서).';

revoke all on function bible.theme_keys() from public;

-- ── 2. 순서·숨김 정리 ─────────────────────────────────────────────────────
-- 들어온 순서·숨김 값을 정리한다 — 모르는 열쇠는 버리고, 빠진 테마는 기본 순서로 뒤에 붙이며,
-- 테마가 모두 숨겨지면 기본 테마('default')는 남긴다(설정 창이 비지 않게).
create or replace function bible.theme_normalize(p_order text[], p_hidden text[]) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  v_order text[];
  v_missing text[];
  v_hidden text[];
begin
  select coalesce(array_agg(k order by first_seen), '{}')
    into v_order
    from (
      select k, min(ord) as first_seen
        from unnest(coalesce(p_order, '{}'::text[])) with ordinality as t(k, ord)
       where k = any (bible.theme_keys())
       group by k
    ) s;

  select coalesce(array_agg(k), '{}')
    into v_missing
    from unnest(bible.theme_keys()) as k
   where not (k = any (coalesce(v_order, '{}'::text[])));

  v_order := coalesce(v_order, '{}'::text[]) || coalesce(v_missing, '{}'::text[]);

  select coalesce(array_agg(k), '{}')
    into v_hidden
    from (
      select distinct k
        from unnest(coalesce(p_hidden, '{}'::text[])) as k
       where k = any (bible.theme_keys())
    ) s;

  -- 최소 한 가지 테마는 보여야 한다 — 전부 숨기려 하면 기본 테마를 되살린다.
  if v_hidden @> v_order then
    v_hidden := array_remove(v_hidden, 'default');
  end if;

  return jsonb_build_object('order', to_jsonb(v_order), 'hidden', to_jsonb(v_hidden));
end $$;

comment on function bible.theme_normalize(text[], text[]) is
  '테마 순서·숨김 값을 정리한다. 모르는 열쇠 제거, 빠진 테마 보충, 전부 숨김은 기본 테마를 남긴다.';

revoke all on function bible.theme_normalize(text[], text[]) from public;

-- ── 3. 테마 이름 정리 ─────────────────────────────────────────────────────
-- 아는 테마 열쇠만, 앞뒤 공백 제거, 20자까지, 빈 값은 버린다(빈 칸이면 기본 이름을 쓴다).
create or replace function bible.theme_names_normalize(p_names jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(k, v), '{}'::jsonb)
    from (
      select key as k, left(btrim(value), 20) as v
        from jsonb_each_text(
               case when jsonb_typeof(p_names) = 'object' then p_names else '{}'::jsonb end
             )
       where key = any (bible.theme_keys())
         and btrim(value) <> ''
    ) s
$$;

comment on function bible.theme_names_normalize(jsonb) is
  '테마 이름 값을 정리한다 — 모르는 열쇠 제거, 앞뒤 공백 제거, 20자 제한, 빈 값 제거.';

revoke all on function bible.theme_names_normalize(jsonb) from public;

-- ── 4. 읽기·쓰기 창구 ─────────────────────────────────────────────────────
create or replace function bible.get_theme_config() returns jsonb
language sql stable security definer set search_path = '' as $$
  select bible.theme_normalize(bible.nav_read('theme_order'), bible.nav_read('hidden_theme'))
         || jsonb_build_object('names', bible.theme_names_normalize(bible.nav_read_json('theme_names')))
$$;

comment on function bible.get_theme_config() is
  '지금 적용 중인 테마 순서·숨김·사용자 지정 이름. 저장값이 없으면 기본값을 돌려준다.';

revoke all on function bible.get_theme_config() from public;
grant execute on function bible.get_theme_config() to authenticated;

create or replace function bible.save_theme_config(
  p_order text[],
  p_hidden text[],
  p_names jsonb default '{}'::jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v jsonb;
  v_names jsonb;
begin
  if not (select bible.is_admin()) then
    raise exception '관리자만 테마를 바꿀 수 있어요.' using errcode = '42501';
  end if;

  v := bible.theme_normalize(p_order, p_hidden);
  v_names := bible.theme_names_normalize(p_names);

  insert into bible.app_config (key, value, updated_at)
  values ('theme_order', v -> 'order', now())
  on conflict (key) do update set value = excluded.value, updated_at = now();

  insert into bible.app_config (key, value, updated_at)
  values ('hidden_theme', v -> 'hidden', now())
  on conflict (key) do update set value = excluded.value, updated_at = now();

  insert into bible.app_config (key, value, updated_at)
  values ('theme_names', v_names, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();

  return v || jsonb_build_object('names', v_names);
end $$;

comment on function bible.save_theme_config(text[], text[], jsonb) is
  '테마 순서·숨김·사용자 지정 이름을 저장한다(관리자만). 모든 사용자 화면에 함께 반영된다.';

revoke all on function bible.save_theme_config(text[], text[], jsonb) from public;
grant execute on function bible.save_theme_config(text[], text[], jsonb) to authenticated;

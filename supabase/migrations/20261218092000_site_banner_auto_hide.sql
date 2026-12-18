-- 홈 전체 공지 배너에 자동 사라짐 시간(auto_hide_seconds)을 더한다.
--   0 = 계속 표시(기본값 — 예전에 저장해 둔 배너와도 그대로 호환)
--   1~10 = 그 초 뒤 홈 화면에서 부드럽게 사라진다.
-- 저장 위치는 그대로 bible.app_config('site_banner') 다.

drop function if exists bible.save_site_banner(boolean, text, text, text);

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
                end,
        'auto_hide_seconds', case
                               when jsonb_typeof(c.value -> 'auto_hide_seconds') = 'number'
                                 then greatest(0, least(10, round((c.value ->> 'auto_hide_seconds')::numeric)::int))
                               else 0
                             end
      )
      from bible.app_config c
      where c.key = 'site_banner'
        and jsonb_typeof(c.value) = 'object'
      limit 1
    ),
    jsonb_build_object('enabled', false, 'title', '', 'body', '', 'tone', 'info', 'auto_hide_seconds', 0)
  )
$$;

comment on function bible.site_banner_config() is
  '홈 화면 위에 띄우는 전체 공지 배너. 저장값이 없으면 꺼진 상태(기본값)를 돌려준다. auto_hide_seconds(0=계속 표시, 1~10초)가 함께 온다.';

revoke all on function bible.site_banner_config() from public;
grant execute on function bible.site_banner_config() to authenticated;

create or replace function bible.save_site_banner(
  p_enabled boolean,
  p_title text,
  p_body text,
  p_tone text,
  p_auto_hide_seconds integer default 0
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
  v_auto_hide integer := greatest(0, least(10, coalesce(p_auto_hide_seconds, 0)));
  v jsonb;
begin
  if not (select bible.is_admin()) then
    raise exception '관리자만 공지 배너를 바꿀 수 있어요.' using errcode = '42501';
  end if;

  -- 켜 두고 아무 글도 없으면 홈 위에 빈 띠만 남는다 — 저장 자체를 막는다.
  if v_enabled and v_title = '' and v_body = '' then
    raise exception '공지 배너에 보여 줄 제목이나 내용을 적어 주세요.' using errcode = '22023';
  end if;

  v := jsonb_build_object(
    'enabled', v_enabled,
    'title', v_title,
    'body', v_body,
    'tone', v_tone,
    'auto_hide_seconds', v_auto_hide
  );

  insert into bible.app_config (key, value, updated_at)
  values ('site_banner', v, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();

  return v;
end $$;

comment on function bible.save_site_banner(boolean, text, text, text, integer) is
  '홈 전체 공지 배너를 저장한다(관리자만). 켤 때는 제목이나 내용이 있어야 한다. p_auto_hide_seconds 는 0(계속 표시)~10초.';

revoke all on function bible.save_site_banner(boolean, text, text, text, integer) from public;
grant execute on function bible.save_site_banner(boolean, text, text, text, integer) to authenticated;

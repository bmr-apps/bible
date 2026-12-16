-- 별무리 성경읽기 — 오늘의 한줄감사를 전체 멤버 기준 순번과 함께 한 번에 돌려준다
-- 2026-12-16 요청(#14361 항목 7, #14400 3-1·8-1, #14407):
--   한줄감사 화면에서 다른 사람이 적은 오늘의 감사를 30개 제한 없이 모두 보고,
--   각 감사가 '오늘 전체 멤버 가운데 몇 번째 감사'인지 표시한다.
--   순번은 한국 시간 오늘 0시부터 쓴 순서(오래된 것이 1번째)이고, 화면에는 최신이 위로 온다.
--   내 감사도 같은 번호표를 받지만 화면의 [오늘의 내 감사] 는 내가 쓴 순서(나의 1번째·2번째)를 쓴다.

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
  mine boolean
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
    -- 오늘 0시(한국 시간)부터 쓴 순서 — 오래된 감사가 1번째.
    row_number() over (order by g.created_at, g.id),
    (g.user_id = (select bmr.uid())) as mine
  from bible.gratitude_entries g
  left join bible.profiles p on p.user_id = g.user_id
  where g.created_at >= (select bible.kst_today_start())
    and (
      g.user_id = (select bmr.uid())
      or (select bible.is_school_user())
    )
  order by g.created_at desc, g.id desc
$$;

comment on function bible.gratitude_today() is
  '오늘(한국 시간) 전체 멤버의 한줄감사 — 최신 순으로, 각 글에 오늘 몇 번째 감사인지(entry_index)를 붙여 돌려준다.';

grant execute on function bible.gratitude_today() to authenticated;

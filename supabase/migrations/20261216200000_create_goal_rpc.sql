-- 별무리 성경읽기 — 목표 만들기를 DB 함수로 옮긴다
-- 2026-12-16 요청(9차 개편): 새 목표를 저장할 때
--   'new row violates row-level security policy for table "goals"'(42501)로 거절됐다.
--   원인: 앱이 INSERT … RETURNING(select) 으로 넣었는데, RETURNING 은 새 행에 목표 SELECT 정책
--         (bible.is_goal_member)을 다시 적용한다. 같은 문장 안에서는 방금 넣은 행이 보이지 않아 정책이 거짓이 된다.
--   고침: 표 주인 권한으로 도는 함수가 목표를 넣고 그 행을 그대로 돌려준다(정책을 다시 태우지 않는다).
--         만든 사람은 언제나 로그인한 본인(bmr.uid())으로 고정한다.

create or replace function bible.create_goal(
  p_title text,
  p_start_date date,
  p_end_date date,
  p_scope_preset text default 'all',
  p_scope_spec jsonb default null
) returns setof bible.goals
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := (select bmr.uid());
  v_id uuid := gen_random_uuid();
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.' using errcode = '28000';
  end if;
  if p_start_date is null or p_end_date is null then
    raise exception '시작일과 종료일을 넣어 주세요.' using errcode = '22007';
  end if;
  if p_end_date < p_start_date then
    raise exception '종료일은 시작일보다 빠를 수 없어요.' using errcode = '22007';
  end if;

  insert into bible.goals (
    id, user_id, title, goal_type, start_date, end_date, status, scope_preset, scope_spec
  ) values (
    v_id,
    v_uid,
    coalesce(nullif(btrim(coalesce(p_title, '')), ''), '나의 읽기 목표'),
    'whole_bible_once',
    p_start_date,
    p_end_date,
    'active',
    coalesce(nullif(btrim(coalesce(p_scope_preset, '')), ''), 'all'),
    p_scope_spec
  );

  return query select g.* from bible.goals g where g.id = v_id;
end $$;

comment on function bible.create_goal(text, date, date, text, jsonb) is
  '로그인한 본인 이름으로 새 읽기 목표를 만들고 그 행을 돌려준다(INSERT … RETURNING 의 RLS 문제를 피한다).';

revoke all on function bible.create_goal(text, date, date, text, jsonb) from public;
grant execute on function bible.create_goal(text, date, date, text, jsonb) to authenticated;

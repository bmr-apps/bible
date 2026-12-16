-- 별무리 성경읽기 — 받은 함께 읽기 제안에 목표 제목·범위·기간을 함께 내려 준다
-- 2026-12-16 요청(9차 개편 항목 1): 초대받은 사람은 아직 그 목표의 참여자가 아니라
--   bible.goals 의 행 보안 정책(내 목표 + 수락한 목표만 읽기)에 막혀, 받은 제안 카드에
--   제목·기간이 '함께 읽기 · - — -' 처럼 비어 보였다.
--   받은 본인에게만 그 목표의 요약(title·범위·기간)을 돌려주는 security definer 함수로 바꾼다.
--   invitee_id = 지금 로그인한 사람 인 줄만 나가므로, 초대받지 않은 사람에게는 한 줄도 내려가지 않는다.

create or replace function bible.goal_invitations_for_me(p_status text default null)
returns table (
  id uuid,
  goal_id uuid,
  inviter_id uuid,
  invitee_id uuid,
  message text,
  status text,
  created_at timestamptz,
  responded_at timestamptz,
  goal_title text,
  goal_start_date date,
  goal_end_date date,
  goal_status text,
  goal_scope_preset text,
  goal_scope_spec jsonb
)
language sql stable security definer set search_path = '' as $$
  select
    i.id,
    i.goal_id,
    i.inviter_id,
    i.invitee_id,
    i.message,
    i.status,
    i.created_at,
    i.responded_at,
    g.title,
    g.start_date,
    g.end_date,
    g.status,
    g.scope_preset,
    g.scope_spec
  from bible.goal_invitations i
  join bible.goals g on g.id = i.goal_id
  where i.invitee_id = (select bmr.uid())
    and (p_status is null or i.status = p_status)
  order by i.created_at desc
$$;

comment on function bible.goal_invitations_for_me(text) is
  '나에게 온 함께 읽기 제안 — 초대받은 사람에게만, 제안과 함께 목표 제목·범위·기간을 돌려준다.';

revoke all on function bible.goal_invitations_for_me(text) from public;
grant execute on function bible.goal_invitations_for_me(text) to authenticated;

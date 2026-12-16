-- 함께 읽기 친구 초대가 실패하던 문제 수정 —
--   오류: infinite recursion detected in policy for relation "goal_invitations" (42P17)
--   원인: goal_invitations 의 INSERT 정책(invitations_insert)이 bible.goals 를 조회하고,
--         goals 의 SELECT 정책(goals_select)이 다시 bible.goal_invitations 를 조회해서
--         초대 행을 넣을 때 정책 평가가 goals → goal_invitations → goals … 로 끝없이 돌았다.
--         (목표 목록·목표 대화는 조회 경로라 재귀가 끊겨 정상 동작했다.)
--   고침: 두 정책이 다른 테이블을 직접 조회하지 않게 SECURITY DEFINER 함수로 바꾼다.
--         함수 안에서는 RLS 가 다시 걸리지 않으므로 순환이 끊긴다.

-- 내가 만든 목표인가 — 초대 INSERT 정책이 goals 를 직접 조회하지 않도록 함수로 뺀다.
create or replace function bible.owns_goal(p_goal uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from bible.goals g
    where g.id = p_goal and g.user_id = (select bmr.uid())
  )
$$;

grant execute on function bible.owns_goal(uuid) to authenticated;

-- 목표 SELECT: 이미 있는 헬퍼(만든 사람 또는 수락한 참여자)를 그대로 쓴다.
drop policy if exists goals_select on bible.goals;
create policy goals_select on bible.goals for select to authenticated
  using ((select bible.is_goal_member(id)));

-- 초대 INSERT: 만든 사람만 보낼 수 있다는 조건은 그대로, 조회만 함수로 바꾼다.
drop policy if exists invitations_insert on bible.goal_invitations;
create policy invitations_insert on bible.goal_invitations for insert to authenticated
  with check (
    inviter_id = (select bmr.uid())
    and (select bible.owns_goal(goal_id))
  );

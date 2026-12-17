-- 별무리 성경읽기 — 목표에 '참여자 초대 권한'과 '채팅방 유무' 설정을 더한다
-- 2026-12-17 요청(18차 개편 항목 4):
--   · 목표를 만들거나 고칠 때 (1) 수락한 참여자(멤버)도 다른 회원을 초대할 수 있는지,
--     (2) 이 목표 전용 채팅방을 카드에 보여 줄지를 정할 수 있게 한다.
--   · 표에 두 칸을 더하고, 목표 만들기 함수·초대 정책·목표 조회 정책을 그에 맞춰 고친다.
--   · 달성률(범위 안에서 읽은 장 수) 계산은 지금처럼 앱이 한다. 여기서는 '누가 이 목표의
--     멤버인지'만 정확히 내려 주면 되므로, 수락한 멤버가 같은 목표의 참여자 명단을 볼 수 있게
--     초대 조회 정책만 넓힌다(명단을 봐야 팀 평균 달성률을 낼 수 있다).

-- ── 1. 목표 표에 설정 두 칸 ────────────────────────────────────────────────
-- allow_member_invite: 참이면 수락한 참여자도 친구를 초대할 수 있다(기본은 만든 사람만).
-- enable_chat:         거짓이면 목표 카드에서 전용 채팅방을 숨긴다(기본은 켜짐).
alter table bible.goals
  add column if not exists allow_member_invite boolean not null default false;
alter table bible.goals
  add column if not exists enable_chat boolean not null default true;

comment on column bible.goals.allow_member_invite is
  '참이면 수락한 참여자(멤버)도 이 목표에 다른 회원을 초대할 수 있다.';
comment on column bible.goals.enable_chat is
  '거짓이면 이 목표 카드에 전용 채팅방 영역을 보여 주지 않는다.';

-- ── 2. 목표 만들기 — 두 설정을 함께 넣는다 ─────────────────────────────────
-- 인자를 더하면 예전 5인자 함수와 겹쳐(기본값 때문에 호출이 모호해짐) 오류가 나므로,
-- 예전 함수를 지우고 7인자 함수 하나만 남긴다.
drop function if exists bible.create_goal(text, date, date, text, jsonb);

create or replace function bible.create_goal(
  p_title text,
  p_start_date date,
  p_end_date date,
  p_scope_preset text default 'all',
  p_scope_spec jsonb default null,
  p_allow_member_invite boolean default false,
  p_enable_chat boolean default true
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
    id, user_id, title, goal_type, start_date, end_date, status,
    scope_preset, scope_spec, allow_member_invite, enable_chat
  ) values (
    v_id,
    v_uid,
    coalesce(nullif(btrim(coalesce(p_title, '')), ''), '나의 읽기 목표'),
    'whole_bible_once',
    p_start_date,
    p_end_date,
    'active',
    coalesce(nullif(btrim(coalesce(p_scope_preset, '')), ''), 'all'),
    p_scope_spec,
    coalesce(p_allow_member_invite, false),
    coalesce(p_enable_chat, true)
  );

  return query select g.* from bible.goals g where g.id = v_id;
end $$;

comment on function bible.create_goal(text, date, date, text, jsonb, boolean, boolean) is
  '로그인한 본인 이름으로 새 읽기 목표를 만들고 그 행을 돌려준다(초대 권한·채팅방 설정 포함).';

revoke all on function bible.create_goal(text, date, date, text, jsonb, boolean, boolean) from public;
grant execute on function bible.create_goal(text, date, date, text, jsonb, boolean, boolean) to authenticated;

-- ── 3. 초대할 수 있는 사람인가 — 만든 사람, 또는 초대를 열어 둔 목표의 수락한 멤버 ──
-- 정책이 goals·goal_invitations 를 직접 조회하면 정책 평가가 서로를 부르며 끝없이 돌므로
-- (2026-12-16 에 고친 재귀 문제와 같은 이유) 표 주인 권한으로 도는 함수 하나로 모은다.
create or replace function bible.can_invite_goal(p_goal uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
      select 1 from bible.goals g
      where g.id = p_goal and g.user_id = (select bmr.uid())
    )
    or exists (
      select 1
      from bible.goal_invitations i
      join bible.goals g on g.id = i.goal_id
      where i.goal_id = p_goal
        and g.allow_member_invite
        and i.invitee_id = (select bmr.uid())
        and i.status = 'accepted'
    )
$$;

comment on function bible.can_invite_goal(uuid) is
  '이 목표에 사람을 초대할 수 있는가 — 만든 사람이거나, 초대 권한을 열어 둔 목표의 수락한 멤버.';

grant execute on function bible.can_invite_goal(uuid) to authenticated;

-- 초대 INSERT: 보낸 사람은 로그인한 본인으로 고정하고, 초대 자격만 함수로 확인한다.
drop policy if exists invitations_insert on bible.goal_invitations;
create policy invitations_insert on bible.goal_invitations for insert to authenticated
  with check (
    inviter_id = (select bmr.uid())
    and (select bible.can_invite_goal(goal_id))
  );

-- 초대 SELECT: 보낸 사람·받은 사람에 더해, 그 목표의 멤버(만든 사람·수락한 참여자)도
-- 참여자 명단을 본다 — 카드의 팀 평균 달성률과 '누가 함께 읽는지'를 모두에게 같은 값으로 보여 준다.
drop policy if exists invitations_select on bible.goal_invitations;
create policy invitations_select on bible.goal_invitations for select to authenticated
  using (
    inviter_id = (select bmr.uid())
    or invitee_id = (select bmr.uid())
    or (select bible.is_goal_member(goal_id))
  );

-- 목표 조회(goals_select)는 그대로 bible.is_goal_member(id) 를 쓴다 — 위에서 더한 두 칸은
-- 목표 행을 읽을 수 있는 사람(만든 사람·수락한 멤버)에게 함께 내려간다.

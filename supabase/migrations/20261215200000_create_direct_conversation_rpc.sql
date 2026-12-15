-- 1:1 대화 시작 — 대화 행 + 두 멤버를 한 번에 만든다.
-- conversations_insert 정책이 "이미 그 대화의 멤버" 를 요구하므로, 앱에서 conversations 에 먼저 insert 하면
-- 아직 멤버 행이 없어 RLS(42501)에 막힌다. 그래서 security definer 함수가 두 insert 를 한 트랜잭션에서 처리한다.
create or replace function bible.create_direct_conversation(partner_id uuid)
returns uuid
language plpgsql
security definer
set search_path = bible, public
as $$
declare
  v_me uuid := (select bmr.uid());
  v_id uuid;
begin
  if v_me is null then
    raise exception '로그인이 필요해요.' using errcode = '28000';
  end if;

  -- 별무리학교(@bmrschool.org) 구성원만 쓸 수 있다.
  if not (select bible.is_school_user()) then
    raise exception 'school_only' using errcode = '42501';
  end if;

  if partner_id is null or partner_id = v_me then
    raise exception '자기 자신과는 대화를 시작할 수 없습니다.' using errcode = '22023';
  end if;

  if not exists (
    select 1 from bible.profiles p
    where p.user_id = partner_id and p.is_active = true
  ) then
    raise exception '대화 상대를 찾을 수 없어요.' using errcode = '22023';
  end if;

  -- 이미 나와 상대, 둘만 멤버인 1:1 대화가 있으면 그 대화를 그대로 쓴다.
  select c.id into v_id
  from bible.conversations c
  join bible.conversation_members me
    on me.conversation_id = c.id and me.user_id = v_me
  join bible.conversation_members you
    on you.conversation_id = c.id and you.user_id = partner_id
  where (select count(*) from bible.conversation_members m where m.conversation_id = c.id) = 2
  order by c.updated_at desc
  limit 1;

  if v_id is not null then
    return v_id;
  end if;

  insert into bible.conversations default values returning id into v_id;

  insert into bible.conversation_members (conversation_id, user_id)
  values (v_id, v_me), (v_id, partner_id);

  return v_id;
end $$;

revoke all on function bible.create_direct_conversation(uuid) from public;
grant execute on function bible.create_direct_conversation(uuid) to authenticated;

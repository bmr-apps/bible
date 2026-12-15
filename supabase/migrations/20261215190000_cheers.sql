-- 별무리 성경읽기 — 친구 응원(👏) 보내기
-- 2026-12-15 요청(#12362): 홈 친구 소식에서 팔로우한 친구에게 원터치로 응원을 보내고,
--   받은 응원을 "오늘 ○○님 외 N명이 나를 응원했어요" 처럼 보여 준다.
--   같은 사람에게는 하루 한 번만 보낼 수 있다.

create table if not exists bible.cheers (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references bible.profiles(user_id) on delete cascade,
  recipient_id uuid not null references bible.profiles(user_id) on delete cascade,
  -- 한국 시간 기준 날짜 — 하루 한 번 제한의 기준
  cheer_date date not null default ((now() at time zone 'Asia/Seoul')::date),
  created_at timestamptz not null default now(),
  unique (sender_id, recipient_id, cheer_date),
  check (sender_id <> recipient_id)
);
create index if not exists cheers_recipient_day on bible.cheers (recipient_id, cheer_date);
create index if not exists cheers_sender_day on bible.cheers (sender_id, cheer_date);

alter table bible.cheers enable row level security;

-- 받은 사람과 보낸 사람이 자기 응원을 보고, 보내는 것은 자기 이름으로만.
drop policy if exists cheers_select on bible.cheers;
create policy cheers_select on bible.cheers for select to authenticated
  using (
    sender_id = (select bmr.uid())
    or recipient_id = (select bmr.uid())
  );
drop policy if exists cheers_insert on bible.cheers;
create policy cheers_insert on bible.cheers for insert to authenticated
  with check (
    sender_id = (select bmr.uid())
    and (select bible.is_school_user())
  );
drop policy if exists cheers_delete on bible.cheers;
create policy cheers_delete on bible.cheers for delete to authenticated
  using (sender_id = (select bmr.uid()));

grant select, insert, delete on bible.cheers to authenticated;

comment on table bible.cheers is '친구끼리 하루 한 번 보내는 응원(👏). 같은 상대에게 하루 한 번만';

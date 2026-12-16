-- 별무리 성경읽기 — 오늘의 말씀 뽑기 (하루 한 번)
-- 2026-12-17 신규 메뉴 2/4:
--   하루에 딱 한 번만 말씀을 뽑는다(사용자 선택 3-1, 다시 뽑기 없음).
--   뽑은 말씀은 그날의 기록으로 남겨, 앱을 다시 열어도 같은 카드를 보여 준다.
--   말씀 목록(큐레이션)은 앱 안의 정적 자료(src/api/verse-deck.ts)에 있고,
--   여기에는 '내가 언제 어떤 말씀을 뽑았는지'만 남긴다.
--
-- 하루 1번은 (user_id, draw_date) 기본키가 지킨다 — 같은 날 두 번째 줄은 들어가지 않는다.
-- draw_date 는 한국 시간(KST) 날짜다.

create table if not exists bible.verse_draws (
  user_id uuid not null references bible.profiles(user_id) on delete cascade,
  draw_date date not null,
  -- 뽑은 말씀의 신분 — 말씀 목록에서 찾는 열쇠이자, 목록이 바뀌어도 그대로 보여 줄 기록.
  verse_key text not null,
  book_id text,
  chapter_number integer,
  verse_start integer,
  verse_end integer,
  verse_ref text not null,
  verse_text text not null,
  -- 카드 배경 테마(1~5). 뽑을 때 함께 정해 두어 새로고침해도 같은 카드가 나온다.
  theme integer not null default 1 check (theme between 1 and 5),
  created_at timestamptz not null default now(),
  primary key (user_id, draw_date)
);
create index if not exists verse_draws_user on bible.verse_draws (user_id, draw_date desc);

comment on table bible.verse_draws is '오늘의 말씀 뽑기 기록 — 사람마다 하루 한 줄. (user_id, draw_date)가 하루 1번을 지킨다.';

alter table bible.verse_draws enable row level security;

-- 내 기록만 읽고, 내 기록만 새로 넣는다(고치기·지우기는 열지 않는다 — 하루 1번 규칙 보호).
drop policy if exists verse_draws_select on bible.verse_draws;
create policy verse_draws_select on bible.verse_draws for select to authenticated
  using (user_id = (select bmr.uid()));
drop policy if exists verse_draws_insert on bible.verse_draws;
create policy verse_draws_insert on bible.verse_draws for insert to authenticated
  with check (user_id = (select bmr.uid()) and (select bible.is_school_user()));

grant select, insert on bible.verse_draws to authenticated;

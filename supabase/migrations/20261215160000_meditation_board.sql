-- 별무리 성경읽기 — 묵상 나눔 게시판 + 한줄감사 지난 기록 보호
-- 2026-12-15 요청:
--   1) 읽은 말씀을 나누는 묵상 나눔 게시판(글·공감·댓글)
--   2) 한줄감사는 오늘 것만 모두에게 보이고, 지난 감사는 본인만 볼 수 있게

-- ── 묵상 글 ───────────────────────────────────────────────────────────────
create table if not exists bible.meditation_posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references bible.profiles(user_id) on delete cascade,
  -- 읽은 말씀(선택 사항) — 권과 장을 고르면 함께 보여 준다.
  book_id text references bible.books(id),
  chapter_number integer check (chapter_number is null or chapter_number > 0),
  title text not null check (length(btrim(title)) between 1 and 80),
  body text not null check (length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  edited_count integer not null default 0
);
create index if not exists meditation_posts_created on bible.meditation_posts (created_at desc);
create index if not exists meditation_posts_user on bible.meditation_posts (user_id, created_at desc);

-- ── 공감(하트) ────────────────────────────────────────────────────────────
create table if not exists bible.meditation_likes (
  post_id uuid not null references bible.meditation_posts(id) on delete cascade,
  user_id uuid not null references bible.profiles(user_id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index if not exists meditation_likes_post on bible.meditation_likes (post_id);

-- ── 댓글 ──────────────────────────────────────────────────────────────────
create table if not exists bible.meditation_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references bible.meditation_posts(id) on delete cascade,
  user_id uuid not null references bible.profiles(user_id) on delete cascade,
  body text not null check (length(btrim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists meditation_comments_post on bible.meditation_comments (post_id, created_at);

-- ── 오늘(한국 시간)의 시작 ────────────────────────────────────────────────
create or replace function bible.kst_today_start() returns timestamptz
language sql stable set search_path = '' as $$
  select (date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul')
$$;
grant execute on function bible.kst_today_start() to authenticated;

-- ── 행 보안 정책 ──────────────────────────────────────────────────────────
alter table bible.meditation_posts enable row level security;
alter table bible.meditation_likes enable row level security;
alter table bible.meditation_comments enable row level security;

-- 글: 학교 계정이면 모두 읽고, 쓰기·고치기·지우기는 자기 것만.
drop policy if exists meditation_posts_select on bible.meditation_posts;
create policy meditation_posts_select on bible.meditation_posts for select to authenticated
  using (user_id = (select bmr.uid()) or (select bible.is_school_user()));
drop policy if exists meditation_posts_insert on bible.meditation_posts;
create policy meditation_posts_insert on bible.meditation_posts for insert to authenticated
  with check (user_id = (select bmr.uid()) and (select bible.is_school_user()));
drop policy if exists meditation_posts_update on bible.meditation_posts;
create policy meditation_posts_update on bible.meditation_posts for update to authenticated
  using (user_id = (select bmr.uid())) with check (user_id = (select bmr.uid()));
drop policy if exists meditation_posts_delete on bible.meditation_posts;
create policy meditation_posts_delete on bible.meditation_posts for delete to authenticated
  using (user_id = (select bmr.uid()));

-- 공감: 학교 계정은 모두 보고, 누르고 취소하는 것은 자기 것만.
drop policy if exists meditation_likes_select on bible.meditation_likes;
create policy meditation_likes_select on bible.meditation_likes for select to authenticated
  using (user_id = (select bmr.uid()) or (select bible.is_school_user()));
drop policy if exists meditation_likes_insert on bible.meditation_likes;
create policy meditation_likes_insert on bible.meditation_likes for insert to authenticated
  with check (user_id = (select bmr.uid()) and (select bible.is_school_user()));
drop policy if exists meditation_likes_delete on bible.meditation_likes;
create policy meditation_likes_delete on bible.meditation_likes for delete to authenticated
  using (user_id = (select bmr.uid()));

-- 댓글: 학교 계정은 모두 읽고, 쓰기·지우기는 자기 것만.
drop policy if exists meditation_comments_select on bible.meditation_comments;
create policy meditation_comments_select on bible.meditation_comments for select to authenticated
  using (user_id = (select bmr.uid()) or (select bible.is_school_user()));
drop policy if exists meditation_comments_insert on bible.meditation_comments;
create policy meditation_comments_insert on bible.meditation_comments for insert to authenticated
  with check (user_id = (select bmr.uid()) and (select bible.is_school_user()));
drop policy if exists meditation_comments_delete on bible.meditation_comments;
create policy meditation_comments_delete on bible.meditation_comments for delete to authenticated
  using (user_id = (select bmr.uid()));

-- 한줄감사: 지난 감사는 본인만, 다른 사람 감사는 오늘(한국 시간) 것만 보인다.
drop policy if exists gratitude_select on bible.gratitude_entries;
create policy gratitude_select on bible.gratitude_entries for select to authenticated
  using (
    user_id = (select bmr.uid())
    or (
      (select bible.is_school_user())
      and created_at >= (select bible.kst_today_start())
    )
  );

-- ── 권한 ──────────────────────────────────────────────────────────────────
grant select on bible.meditation_posts, bible.meditation_likes, bible.meditation_comments to authenticated;
grant insert, update, delete on bible.meditation_posts to authenticated;
grant insert, delete on bible.meditation_likes to authenticated;
grant insert, delete on bible.meditation_comments to authenticated;

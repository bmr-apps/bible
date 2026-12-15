-- 별무리 성경읽기 — 묵상 나눔의 읽은 말씀을 절 단위·범위까지 고를 수 있게
-- 2026-12-15 요청(#12258):
--   묵상 글을 쓸 때 권 → 장 → 시작 절 → 끝 절(단일 절 또는 범위)까지 고르고,
--   목록·상세의 말씀 칩에 '창세기 1:1', '시편 23:1-6' 처럼 표기한다.
--   절을 고르지 않고 장만 고르던 예전 글은 verse_start/verse_end 가 null 로 남아 그대로 동작한다.

alter table bible.meditation_posts
  add column if not exists verse_start integer,
  add column if not exists verse_end integer;

-- 절 번호는 1 이상, 끝 절은 시작 절보다 앞서지 않는다. 절을 고르려면 장이 있어야 한다.
alter table bible.meditation_posts
  drop constraint if exists meditation_posts_verse_range_check;
alter table bible.meditation_posts
  add constraint meditation_posts_verse_range_check check (
    (verse_start is null and verse_end is null)
    or (
      verse_start is not null
      and verse_end is not null
      and verse_start > 0
      and verse_end >= verse_start
      and chapter_number is not null
    )
  );

comment on column bible.meditation_posts.verse_start is '읽은 말씀 시작 절(선택). 장만 골랐으면 null';
comment on column bible.meditation_posts.verse_end is '읽은 말씀 끝 절(선택). 한 절이면 verse_start 와 같다';

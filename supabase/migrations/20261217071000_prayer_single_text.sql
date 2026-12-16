-- 별무리 성경읽기 — 기도 나눔을 '한 칸 입력'으로 바꾼다 (2026-12-17 개편 1-2)
--
-- 기도제목을 제목·내용으로 나누지 않고 한 번에 적는다. 새 글은 body 에 전체 글이 들어가고
-- title 은 빈 문자열로 둔다 — 그래서 title 의 '1자 이상' 조건을 '80자 이하'로 풀어 둔다.
-- 2026-12-17 이전에 쓴 글은 title·body 가 그대로 남아 있고, 화면이 두 덩이를 합쳐 보여 준다.

alter table bible.prayer_requests drop constraint if exists prayer_requests_title_check;
alter table bible.prayer_requests
  add constraint prayer_requests_title_check check (length(btrim(title)) <= 80);

comment on column bible.prayer_requests.title is
  '2026-12-17 이전 글의 제목. 새 글은 빈 문자열이고, 전체 글은 body 에 있다(화면이 합쳐서 보여 준다).';

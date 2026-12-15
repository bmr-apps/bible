-- 내 프로필 만들기·고치기 권한 (처음 로그인할 때 행을 하나 만든다).
-- RLS 정책은 자기 행만 허용하므로, 쓰기 권한만 열어 주면 된다.
grant insert, update on bible.profiles to authenticated;

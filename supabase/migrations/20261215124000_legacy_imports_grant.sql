-- 이전 자료 올리기(upsert)는 충돌 시 email 포함 여러 칸을 다시 쓴다.
-- RLS 가 자기 이메일 줄(또는 승인 개발자)로 제한하므로 표 전체 update 권한을 준다.
grant update on bible.legacy_imports to authenticated;

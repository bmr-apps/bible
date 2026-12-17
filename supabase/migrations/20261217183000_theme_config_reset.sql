-- 별무리 성경읽기 — 테마 설정 확인용 시험값 지우기 (2026-12-17)
--
-- [테마 설정]을 라이브에서 확인하며 저장한 값(이름·숨김·순서)을 지워 기본값으로 되돌린다.
-- 관리자 화면의 '기본값으로 되돌리기' + '저장'과 같은 결과다 — 저장값이 없으면
-- bible.get_theme_config() 가 기본 순서·이름·모두 표시를 돌려준다.
-- 저장 값이 이미 기본값이거나 없으면 아무 일도 하지 않는다.

delete from bible.app_config
 where key in ('theme_order', 'hidden_theme', 'theme_names');

-- 별무리 성경읽기 — 말씀 뽑기 · 1분 성경 퀴즈를 앱과 DB 에서 함께 걷어낸다 (2026-12-17 개편 3-2)
--
-- 화면(메뉴·라우터·페이지)은 앱 코드에서 지웠고, 여기서는 그 두 메뉴가 남긴 DB 물건을 지운다.
--   · 표  : verse_draws · quiz_questions · quiz_attempts  (지운 기록은 되살리지 않는다)
--   · 함수: draw 계열 · quiz_* · 교사 판별(is_teacher — 퀴즈 출제 화면에서만 썼다)
--
-- 함수는 이름으로 찾아 시그니처와 상관없이 지운다(인자 모양이 바뀌어도 남지 않게).

do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'bible'
      and p.proname in (
        'quiz_pick_ids', 'quiz_today', 'quiz_submit', 'quiz_stats',
        'quiz_teacher_questions', 'is_teacher'
      )
  loop
    execute format('drop function if exists %s cascade', r.sig);
  end loop;
end $$;

drop table if exists bible.quiz_attempts cascade;
drop table if exists bible.quiz_questions cascade;
drop table if exists bible.verse_draws cascade;

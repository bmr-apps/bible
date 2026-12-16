-- 별무리 성경읽기 — 1분 성경 퀴즈 시드 문구 바로잡기
-- 시드에 들어간 문제 하나의 오타('건른' → '건넌')를 고친다.
-- 이미 DB 에 들어간 시드는 파일을 고쳐도 다시 실행되지 않으므로, 이 파일로 값을 바로잡는다.
-- (scripts/build-quiz-seed.mjs 의 원본도 함께 고쳐 두었다.)

update bible.quiz_questions
   set question = replace(question, '홍해를 건른 뒤', '홍해를 건넌 뒤')
 where question like '%홍해를 건른%';

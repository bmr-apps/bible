-- 별무리 성경읽기 — 읽기표를 별무리학교 계정이면 항상 볼 수 있게(비공개 설정 없음)
-- 2026-12-15 요청(#12334): 읽기표 공개 범위 선택을 없애고 모두에게 공개한다.
--   예전 profiles.checklist_visibility 값('school'/'private')은 남겨 두되 더 이상 조회를 막지 않는다.
--   (예전 앱에서 'private' 로 저장된 사람도 이제 모두에게 보인다.)

drop policy if exists completions_select on bible.reading_completions;
create policy completions_select on bible.reading_completions for select to authenticated
  using (
    user_id = (select bmr.uid())
    or (select bible.is_school_user())
  );

comment on column bible.profiles.checklist_visibility is
  '예전 설정값. 지금은 읽기를 막지 않는다 — 학교 계정이면 모두 읽기표를 볼 수 있다.';

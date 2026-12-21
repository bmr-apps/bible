-- 별무리 성경읽기 — 1차 금칙어 필터 어절 경계 보완 (2026-12-21)
--
--   문제: bible.safety_normalize() 가 모든 공백을 지운 뒤 부분 문자열로 찾아서
--         "다시 발견"(다시·발견), "도시 발전", "상처 박히다" 처럼 정상 어절이
--         공백을 사이에 두고 만날 때 우연히 금칙어 조각(시발·처박)이 만들어져
--         진지한 묵상 글이 막히는 오탐이 있었다.
--   고침: 어절(공백 기준)마다 특수문자·숫자를 지우고,
--         · 연속된 1글자 한글/자모 어절(시 발, 시 1 발, ㅅ ㅂ, 씨 * 발)만 하나로
--           이어 붙여 우회 입력은 그대로 잡는다.
--         · 2글자 이상 정상 어절 사이에는 공백을 남겨 두어 서로 다른 단어의
--           글자끼리 붙어 금칙어가 만들어지지 않게 한다.
--   함께: 숫자 뒤에 붙어 햇수를 세는 "3개년" 같은 표현은 욕설 '개년'으로 보지 않고,
--         "상처박히다"·"애자일" 처럼 정상 표현 안에 들어 있는 글자 조각은 예외로 지킨다.
--
--   적용: deploy.yml 의 DB 자동 반영이 이 파일을 한 번 실행한다. 기존 설정(app_config)과
--         이미 저장된 금칙어 목록은 건드리지 않는다(규칙 함수만 바뀐다).

-- ── 1. 정규화 — 어절 경계를 지킨다 ──────────────────────────────────────────
-- 한 어절 안에서는 한글 음절·자모·영문만 남기고(숫자·특수문자 제거),
-- 1글자 한글/자모 어절이 이어지면 하나로 붙이고, 2글자 이상 어절은 공백으로 나눈다.
--   "오늘 말씀을 다시 발견했어요" → "오늘 말씀을 다시 발견했어요" (시발이 생기지 않음)
--   "시 1 발" / "ㅅ ㅂ" / "씨 * 발" → "시발" / "ㅅㅂ" / "씨발" (우회는 그대로 잡음)
create or replace function bible.safety_normalize(p_text text) returns text
language sql immutable set search_path = '' as $$
  with tokens as (
    select t.ord,
           regexp_replace(t.tok, '[^가-힣ㄱ-ㅎㅏ-ㅣa-z]', '', 'g') as tok
      from regexp_split_to_table(lower(coalesce(p_text, '')), '[[:space:]]+')
           with ordinality as t(tok, ord)
  ),
  kept as (
    select ord, tok,
           (char_length(tok) = 1 and tok ~ '^[가-힣ㄱ-ㅎㅏ-ㅣ]$') as single
      from tokens
     where tok <> ''
  ),
  marked as (
    -- 어절 앞에 2글자 이상 어절이 몇 개 있었는지 — 이어진 1글자 묶음을 원래 순서대로
    -- 되돌리는 데 쓴다(2글자 이상 어절은 저마다 따로 떨어진다).
    select ord, tok, single,
           coalesce(
             sum(case when single then 0 else 1 end)
               over (order by ord rows between unbounded preceding and 1 preceding),
             0
           ) as multi_before
      from kept
  ),
  parts as (
    select min(ord) as first_ord,
           string_agg(tok, '' order by ord) as part
      from marked
     group by multi_before, single
  )
  select coalesce(string_agg(part, ' ' order by first_ord), '')
    from parts
$$;

comment on function bible.safety_normalize(text) is
  '금칙어 검사용 정규화 — 어절별로 숫자·특수문자를 지우고, 연속된 1글자 한글/자모 어절만 이어 붙인다. 2글자 이상 어절 사이의 공백은 남긴다.';

-- ── 2. 정상 표현 예외 목록 보완 ────────────────────────────────────────────
-- "상처박히다"(띄어쓰기 없는 표기), "애자일"(agile), "몇 개년간" 같은 햇수 단위.
create or replace function bible.safety_allowed_words() returns text[]
language sql immutable set search_path = '' as $$
  select array[
    '시발점','시발역','시발지','시발일','시발시각','시발시간',
    '시발하는','시발하면','시발하여','시발한다','시발하였다','시발한','시발부터','시발까지','시발로',
    '십팔','십팔기','십팔번','십팔세','십팔살',
    '자지러','자지러지',
    '상처박','애자일',
    '개년도','개년간','개년씩','개년치'
  ]::text[]
$$;

comment on function bible.safety_allowed_words() is
  '정상 단어 예외 목록 — "시발점", "십팔", "상처박히다", "애자일" 처럼 금칙어 조각을 품고 있어도 막지 않는다.';

-- ── 3. 1차 금칙어 검사 — 공백을 넘지 않는 부분 문자열 찾기 ─────────────────
create or replace function bible.safety_rule_check(p_text text) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_words jsonb := bible.safety_config_internal() -> 'banned_words';
  v_norm text;
  v_scrub text;
  v_aw text;
  v_term text;
  v_nt text;
begin
  -- "3개년"처럼 숫자에 붙어 햇수를 세는 '개년'은 욕설로 보지 않는다(검사 전에 뺀다).
  v_norm := bible.safety_normalize(
    regexp_replace(coalesce(p_text, ''), '[0-9]+[[:space:]]*개[[:space:]]*년', ' ', 'g')
  );
  if v_norm = '' then
    return jsonb_build_object('blocked', false);
  end if;

  -- 정상 단어('시발점' 등)를 먼저 가려 둔다.
  v_scrub := v_norm;
  foreach v_aw in array bible.safety_allowed_words() loop
    if char_length(v_aw) > 0 then
      v_scrub := replace(v_scrub, v_aw, repeat('#', char_length(v_aw)));
    end if;
  end loop;

  for v_term in select jsonb_array_elements_text(v_words) loop
    v_nt := bible.safety_normalize(v_term);
    -- v_scrub 은 정상 어절 사이에 공백을 남겨 두므로("다시 발견" ≠ "시발"),
    -- 서로 다른 단어의 글자가 우연히 붙어 금칙어가 되는 일은 없다.
    if char_length(v_nt) > 0 and strpos(v_scrub, v_nt) > 0 then
      return jsonb_build_object(
        'blocked', true,
        'matched', v_term,
        'category', 'profanity',
        'reason', '금칙어 "' || v_term || '" 포함'
      );
    end if;
  end loop;

  return jsonb_build_object('blocked', false);
end $$;

comment on function bible.safety_rule_check(text) is
  '1차 금칙어 검사 — 어절 경계를 지킨 정규화 뒤 예외 단어를 빼고 금칙어를 찾는다. "다시 발견"처럼 정상 단어 사이에서는 금칙어를 만들지 않는다.';

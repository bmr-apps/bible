-- 별무리 성경읽기 — 금칙어·AI 안전 필터 (2026-12-21)
--
--   1) 1차 금칙어·우회 패턴 필터
--      · bible.safety_guard() 트리거가 사용자 글·댓글·채팅·메시지·닉네임을 저장하기 전에
--        DB 에서 직접 검사한다. 어떤 경로로 저장하더라도(앱·직접 호출) 거쳐 간다.
--      · 공백·숫자·특수문자를 끼워 넣은 우회(시1발, 씨*발, ㅅ.ㅂ)는 정규화 후 검사한다.
--      · '시발점'·'십팔'·성경 본문 표현처럼 정상 단어는 예외 목록으로 지킨다.
--      · 차단되면 SQLSTATE 'BB001' 로 'safety_blocked' 예외를 던진다. 앱은 이 코드를 보고
--        "공동체 분위기에 맞지 않는 표현이 포함되어 등록할 수 없어요." 안내를 띄운다.
--   2) 설정 — bible.app_config(key = 'safety_filter') 하나만 더한다.
--      · primary_enabled(1차 필터 ON/OFF), ai_enabled(2차 AI 문맥 검사 ON/OFF),
--        banned_words(관리자가 고친 금칙어 전체 목록, 없으면 기본 목록),
--        ai_prompt(AI 판정 프롬프트, 비우면 기본 프롬프트).
--      · 기존 메뉴·테마·사이트 표시·공지 배너 등 다른 설정은 건드리지 않는다.
--   3) 차단 로그 — bible.safety_logs. 앱이 저장 전에 부르는 서버 함수(bible-fn)가
--      차단을 확인하면 이 표에 남긴다. 관리자만 조회·삭제할 수 있다.
--   4) 2차 AI 문맥 검사는 서버 함수 supabase/functions/bible-fn 이 한다
--      (BIBLE_OPENAI_API_KEY 또는 BIBLE_GEMINI_API_KEY 가 있을 때만, 없으면 1차 필터만).
--      AI 가 쓰는 판정 프롬프트와 금칙어 설정을 이 스키마의 함수로 함께 읽는다.
--
-- 저장소가 공개라 개인 이름·이메일 원문은 어디에도 적지 않는다.

-- ── 1. 차단 로그 표 ────────────────────────────────────────────────────────
create table if not exists bible.safety_logs (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  user_id uuid,
  user_name text,
  board text not null,
  field text,
  source text not null default 'rule' check (source in ('rule', 'ai')),
  category text not null default 'profanity',
  matched text,
  reason text,
  excerpt text
);
create index if not exists safety_logs_created on bible.safety_logs (created_at desc);

alter table bible.safety_logs enable row level security;
revoke all on table bible.safety_logs from public;
revoke all on table bible.safety_logs from authenticated;

comment on table bible.safety_logs is
  '금칙어·AI 안전 필터가 막은 글 시도 기록(관리자 전용). 함수와 관리자 RPC 로만 읽고 지운다.';

-- ── 2. 기본 금칙어·예외 목록 ───────────────────────────────────────────────
-- 모두 정규화된 모양(소문자, 공백·숫자·특수문자 없음)으로 적는다.
create or replace function bible.default_banned_words() returns text[]
language sql immutable set search_path = '' as $$
  select array[
    -- 비속어·욕설
    '개새끼','개새기','개색기','개색끼','개쉐이','개쉑','개씹','개좆','개지랄','개또라이','개자식',
    '개년','개놈','개찌질','개수작','개소리','개같은','개같아','개빡','개빡쳐','개빡치','개미친',
    '개돌았','개한심',
    '씨발','씨팔','씨빨','씨부랄','씨불','씨부레','씨발년','씨발놈','씨발새끼','씨발롬','씨발련',
    '씨발아','씨발라','씨빨년','씨팔년','씨팔놈',
    '시발','시팔','시빨','시발년','시발놈','시발새끼','시발롬','시발련','시발아','시발라',
    '씹새끼','씹새기','씹년','씹놈','씹덕','씹창','씹할','씹좆','씹조까','씹알',
    '좆','좆같','좆나','좆도','좆밥','좆만','좆까','좆팔','좆새끼','좆년','좆놈',
    '좃같','좃나','조까','조까라','조낸',
    '존나','존니',
    '지랄','지랄맞','지랄년','지랄놈','지랄새끼','지랄병','지랄염병','지랄하',
    '염병할','옘병',
    '병신','병씬','뱅신','병신년','병신놈','병신새끼','병신짓','병신같',
    '또라이','또라이년','또라이놈',
    '미친놈','미친년','미친새끼','미친짓',
    '닥쳐','닥치라','닥치세요','닥치라고',
    '아가리','아가리를',
    '꺼져라','꺼지세요','꺼져버','아예꺼져',
    '처먹','쳐먹','처죽','쳐죽','처맞','쳐맞','처바르','쳐바르','처발','쳐발','처박','쳐박',
    '엿먹','엿먹어','엿먹어라',
    '빡대가리','돌대가리','돌아이',
    '찐따','찐따새끼',
    -- 혐오·차별·괴롭힘 표현
    '틀딱','급식충','한남충','김치녀','된장녀','꽃뱀','메갈','일베충','워마드',
    '애자','애자새끼','저능아','정신병자','장애새끼',
    -- 음담패설·성적 은어
    '섹스','섹스하','섹스해','야동','야설','포르노','음란물','음란한','딸딸이',
    '자위행위','자위하','자위질','자위영상','오르가즘','애무','음경','음핵','질내',
    '구강성교','항문성교','몰카','카섹','조건만남','콜걸','성매매','매춘','걸레년',
    '딥페이크','성착취','아청물','리벤지포르노',
    -- 초성 욕설
    'ㅅㅂ','ㅆㅂ','ㅂㅅ','ㅈㄹ','ㄲㅈ','ㅁㅊ','ㅅㅋ'
  ]::text[]
$$;

comment on function bible.default_banned_words() is
  '1차 금칙어 기본 목록(정규화된 모양). 관리자가 따로 저장한 목록이 없을 때 쓴다.';

-- 정상 단어 보호 — 이 말 안에 들어 있는 금칙어 조각은 막지 않는다.
create or replace function bible.safety_allowed_words() returns text[]
language sql immutable set search_path = '' as $$
  select array[
    '시발점','시발역','시발지','시발일','시발시각','시발시간',
    '시발하는','시발하면','시발하여','시발한다','시발하였다','시발한','시발부터','시발까지','시발로',
    '십팔','십팔기','십팔번','십팔세','십팔살',
    '자지러','자지러지'
  ]::text[]
$$;

comment on function bible.safety_allowed_words() is
  '정상 단어 예외 목록 — "시발점", "십팔"처럼 금칙어 조각을 품고 있어도 막지 않는다.';

-- 정규화: 소문자로 만들고 한글 음절·자모·영문만 남긴다(공백·숫자·특수문자 제거).
create or replace function bible.safety_normalize(p_text text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(lower(coalesce(p_text, '')), '[^가-힣ㄱ-ㅎㅏ-ㅣa-z]', '', 'g')
$$;

comment on function bible.safety_normalize(text) is
  '금칙어 검사용 정규화 — 소문자로 바꾸고 공백·숫자·특수문자를 지워 우회를 펴 준다.';

-- 기본 AI 판정 프롬프트 (관리자가 따로 적지 않으면 이 문장을 쓴다).
create or replace function bible.default_ai_prompt() returns text
language sql immutable set search_path = '' as $p$
  select $t$당신은 별무리학교 공동체 웹앱 '별무리 성경읽기'의 안전 검사기입니다.
사용자가 게시판에 올리려는 글을 읽고, 공동체에 올리기에 적절한지 한국어로 판단하세요.

[차단 — allow: false]
- 비속어·욕설·우회 욕설
- 음담패설·성적 묘사·성희롱·선정적 은어
- 특정 학생·교사·타인 조롱·따돌림·모욕·인신공격
- 혐오·차별
- 자해·폭력 조장
- 악의적 도배·장난

[허용 — allow: true]
- 신앙적 고민
- 성경 본문 질문(성경 속 죄·전쟁·심판 등 내용 질문 포함)
- 솔직한 감정 나눔이나 힘든 일상 고백
- 악의나 비속어가 없는 가벼운 표현

반드시 아래 JSON 형식으로만 답하세요. 다른 설명은 쓰지 마세요.
{"allow": true 또는 false, "category": "clean|profanity|sexual|harassment|hate|spam", "reason": "짧은 사유 (한국어)"}$t$::text
$p$;

comment on function bible.default_ai_prompt() is
  '2차 AI 문맥 검사 기본 프롬프트. 관리자가 /admin 에서 고친 프롬프트가 없을 때 쓴다.';

-- ── 3. 설정 읽기/쓰기 ──────────────────────────────────────────────────────
create or replace function bible.safety_config_internal() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v jsonb;
  v_words jsonb;
begin
  select c.value into v
    from bible.app_config c
   where c.key = 'safety_filter'
     and jsonb_typeof(c.value) = 'object'
   limit 1;
  v := coalesce(v, '{}'::jsonb);

  if jsonb_typeof(v -> 'banned_words') = 'array' then
    select coalesce(jsonb_agg(to_jsonb(x.w) order by x.ord), '[]'::jsonb)
      into v_words
      from (
        select distinct bible.safety_normalize(val) as w, min(ord) as ord
          from jsonb_array_elements_text(v -> 'banned_words') with ordinality as t(val, ord)
         where bible.safety_normalize(val) <> ''
         group by bible.safety_normalize(val)
      ) x;
  else
    select coalesce(jsonb_agg(to_jsonb(t.w) order by t.ord), '[]'::jsonb)
      into v_words
      from unnest(bible.default_banned_words()) with ordinality as t(w, ord);
  end if;

  return jsonb_build_object(
    'primary_enabled', case
                         when jsonb_typeof(v -> 'primary_enabled') = 'boolean'
                           then (v -> 'primary_enabled')::boolean
                         else true
                       end,
    'ai_enabled', case
                    when jsonb_typeof(v -> 'ai_enabled') = 'boolean'
                      then (v -> 'ai_enabled')::boolean
                    else true
                  end,
    'banned_words', coalesce(v_words, '[]'::jsonb),
    'banned_words_custom', jsonb_typeof(v -> 'banned_words') = 'array',
    'ai_prompt', coalesce(nullif(btrim(coalesce(v ->> 'ai_prompt', '')), ''), bible.default_ai_prompt()),
    'default_ai_prompt', bible.default_ai_prompt(),
    'default_banned_words', to_jsonb(bible.default_banned_words())
  );
end $$;

comment on function bible.safety_config_internal() is
  '금칙어·안전 필터의 지금 설정. 저장값이 없으면 기본값(모두 켜짐·기본 목록·기본 프롬프트)을 돌려준다.';

-- 1차 금칙어 검사 — 정규화한 글에서 예외 단어를 가리고 금칙어를 찾는다.
create or replace function bible.safety_rule_check(p_text text) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_words jsonb := bible.safety_config_internal() -> 'banned_words';
  v_norm text := bible.safety_normalize(p_text);
  v_scrub text;
  v_aw text;
  v_term text;
  v_nt text;
begin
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
  '1차 금칙어 검사 — 정규화(공백·숫자·특수문자 제거) 뒤 예외 단어를 빼고 금칙어를 찾는다.';

-- ── 4. 저장 직전 1차 필터 트리거 ───────────────────────────────────────────
create or replace function bible.safety_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_board text := TG_ARGV[0];
  v_cfg jsonb;
  v_new jsonb := to_jsonb(NEW);
  v_old jsonb := case when TG_OP = 'UPDATE' then to_jsonb(OLD) else '{}'::jsonb end;
  v_fields text[];
  v_field text;
  v_text text;
  v_res jsonb;
begin
  v_cfg := bible.safety_config_internal();
  if not coalesce((v_cfg ->> 'primary_enabled')::boolean, true) then
    return NEW;
  end if;

  case v_board
    when 'meditation' then v_fields := array['title', 'body'];
    when 'meditation_comment' then v_fields := array['body'];
    when 'prayer' then v_fields := array['title', 'body'];
    when 'gratitude' then v_fields := array['body'];
    when 'qna_question' then v_fields := array['title', 'body', 'verse_ref'];
    when 'qna_answer' then v_fields := array['body'];
    when 'goal_message' then v_fields := array['body'];
    when 'message' then v_fields := array['body'];
    when 'goal_invitation' then v_fields := array['message'];
    when 'goal' then v_fields := array['title'];
    when 'profile' then
      if TG_OP = 'INSERT' then
        v_fields := array['nickname'];
      else
        v_fields := array['nickname', 'display_name'];
      end if;
    else
      v_fields := array[]::text[];
  end case;

  foreach v_field in array v_fields loop
    v_text := v_new ->> v_field;
    if v_text is null or btrim(v_text) = '' then
      continue;
    end if;
    -- 고치기일 때 바뀌지 않은 칸은 다시 보지 않는다.
    if TG_OP = 'UPDATE' and v_text is not distinct from (v_old ->> v_field) then
      continue;
    end if;

    v_res := bible.safety_rule_check(v_text);
    if coalesce((v_res ->> 'blocked')::boolean, false) then
      raise exception 'safety_blocked' using errcode = 'BB001';
    end if;
  end loop;

  return NEW;
end $$;

comment on function bible.safety_guard() is
  '사용자 글이 저장되기 전에 1차 금칙어를 검사하는 트리거 함수. 걸리면 SQLSTATE BB001 로 막는다.';

-- 붙일 트리거들 — 글·댓글·채팅·메시지·목표 제목·초대 메시지·닉네임
drop trigger if exists safety_guard_meditation_posts on bible.meditation_posts;
create trigger safety_guard_meditation_posts
  before insert or update of title, body on bible.meditation_posts
  for each row execute function bible.safety_guard('meditation');

drop trigger if exists safety_guard_meditation_comments on bible.meditation_comments;
create trigger safety_guard_meditation_comments
  before insert or update of body on bible.meditation_comments
  for each row execute function bible.safety_guard('meditation_comment');

drop trigger if exists safety_guard_prayer_requests on bible.prayer_requests;
create trigger safety_guard_prayer_requests
  before insert or update of title, body on bible.prayer_requests
  for each row execute function bible.safety_guard('prayer');

drop trigger if exists safety_guard_gratitude_entries on bible.gratitude_entries;
create trigger safety_guard_gratitude_entries
  before insert or update of body on bible.gratitude_entries
  for each row execute function bible.safety_guard('gratitude');

drop trigger if exists safety_guard_qna_questions on bible.qna_questions;
create trigger safety_guard_qna_questions
  before insert or update of title, body, verse_ref on bible.qna_questions
  for each row execute function bible.safety_guard('qna_question');

drop trigger if exists safety_guard_qna_answers on bible.qna_answers;
create trigger safety_guard_qna_answers
  before insert or update of body on bible.qna_answers
  for each row execute function bible.safety_guard('qna_answer');

drop trigger if exists safety_guard_goal_messages on bible.goal_messages;
create trigger safety_guard_goal_messages
  before insert or update of body on bible.goal_messages
  for each row execute function bible.safety_guard('goal_message');

drop trigger if exists safety_guard_messages on bible.messages;
create trigger safety_guard_messages
  before insert or update of body on bible.messages
  for each row execute function bible.safety_guard('message');

drop trigger if exists safety_guard_goal_invitations on bible.goal_invitations;
create trigger safety_guard_goal_invitations
  before insert or update of message on bible.goal_invitations
  for each row execute function bible.safety_guard('goal_invitation');

drop trigger if exists safety_guard_goals on bible.goals;
create trigger safety_guard_goals
  before insert or update of title on bible.goals
  for each row execute function bible.safety_guard('goal');

drop trigger if exists safety_guard_profiles on bible.profiles;
create trigger safety_guard_profiles
  before insert or update of nickname, display_name on bible.profiles
  for each row execute function bible.safety_guard('profile');

-- ── 5. 관리자 전용 RPC — 설정 조회·저장, 차단 로그 ──────────────────────────
create or replace function bible.get_safety_config() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (select bible.is_admin()) then
    raise exception '관리자만 볼 수 있어요.' using errcode = '42501';
  end if;
  return bible.safety_config_internal();
end $$;

comment on function bible.get_safety_config() is
  '금칙어·안전 필터 설정을 관리자에게 돌려준다(기본값 포함).';

revoke all on function bible.get_safety_config() from public;
grant execute on function bible.get_safety_config() to authenticated;

create or replace function bible.save_safety_config(
  p_primary_enabled boolean,
  p_ai_enabled boolean,
  p_banned_words jsonb,
  p_ai_prompt text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_arr text[] := '{}';
  v_item text;
  v_norm text;
  v_words jsonb := null;
  v_prompt text := left(btrim(coalesce(p_ai_prompt, '')), 6000);
  v jsonb;
begin
  if not (select bible.is_admin()) then
    raise exception '관리자만 안전 필터 설정을 바꿀 수 있어요.' using errcode = '42501';
  end if;

  if p_banned_words is not null and jsonb_typeof(p_banned_words) = 'array' then
    for v_item in select jsonb_array_elements_text(p_banned_words) loop
      v_norm := left(bible.safety_normalize(v_item), 30);
      if char_length(v_norm) > 0 and not (v_norm = any (v_arr)) then
        v_arr := array_append(v_arr, v_norm);
      end if;
      exit when coalesce(array_length(v_arr, 1), 0) >= 500;
    end loop;
    v_words := to_jsonb(v_arr);
  end if;

  v := jsonb_build_object(
    'primary_enabled', coalesce(p_primary_enabled, true),
    'ai_enabled', coalesce(p_ai_enabled, true),
    'ai_prompt', v_prompt
  );
  if v_words is not null then
    v := v || jsonb_build_object('banned_words', v_words);
  end if;

  insert into bible.app_config (key, value, updated_at)
  values ('safety_filter', v, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();

  return bible.safety_config_internal();
end $$;

comment on function bible.save_safety_config(boolean, boolean, jsonb, text) is
  '금칙어·안전 필터 설정을 저장한다(관리자만). 금칙어는 정규화해서 최대 500개까지 둔다.';

revoke all on function bible.save_safety_config(boolean, boolean, jsonb, text) from public;
grant execute on function bible.save_safety_config(boolean, boolean, jsonb, text) to authenticated;

create or replace function bible.safety_logs_list(p_limit integer default 100)
returns table (
  id bigint,
  created_at timestamptz,
  user_id uuid,
  user_name text,
  board text,
  field text,
  source text,
  category text,
  matched text,
  reason text,
  excerpt text
)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 100), 1), 500);
begin
  if not (select bible.is_admin()) then
    raise exception '관리자만 볼 수 있어요.' using errcode = '42501';
  end if;

  return query
    select l.id, l.created_at, l.user_id, l.user_name, l.board, l.field, l.source,
           l.category, l.matched, l.reason, l.excerpt
      from bible.safety_logs l
     order by l.created_at desc, l.id desc
     limit v_limit;
end $$;

comment on function bible.safety_logs_list(integer) is
  '차단 로그를 최신 순으로 돌려준다(관리자만, 최대 500건).';

revoke all on function bible.safety_logs_list(integer) from public;
grant execute on function bible.safety_logs_list(integer) to authenticated;

create or replace function bible.delete_safety_log(p_id bigint) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not (select bible.is_admin()) then
    raise exception '관리자만 차단 기록을 지울 수 있어요.' using errcode = '42501';
  end if;
  if p_id is null then
    raise exception '지울 기록을 골라 주세요.' using errcode = '22023';
  end if;

  delete from bible.safety_logs l where l.id = p_id;
  return found;
end $$;

comment on function bible.delete_safety_log(bigint) is
  '차단 로그 한 건을 지운다(관리자만).';

revoke all on function bible.delete_safety_log(bigint) from public;
grant execute on function bible.delete_safety_log(bigint) to authenticated;

create or replace function bible.clear_safety_logs() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_count integer := 0;
begin
  if not (select bible.is_admin()) then
    raise exception '관리자만 차단 기록을 지울 수 있어요.' using errcode = '42501';
  end if;

  delete from bible.safety_logs;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

comment on function bible.clear_safety_logs() is
  '차단 로그를 모두 지우고 지운 건수를 돌려준다(관리자만).';

revoke all on function bible.clear_safety_logs() from public;
grant execute on function bible.clear_safety_logs() to authenticated;

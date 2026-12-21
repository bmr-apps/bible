-- 별무리 성경읽기 — 게시판 비동기 2차 AI 검사 · 자동 숨김 · 관리자 알림 (2026-12-21)
--
--   게시판 글·댓글 6종(묵상 글·묵상 댓글·기도·Q&A 질문·Q&A 답변·한줄감사)은
--   1차 금칙어만 저장 직전에 보고(DB 트리거 safety_guard + 서버 함수 primary_only),
--   저장이 끝난 뒤 서버 함수(bible-fn /moderation/scan-post)가 2차 AI 문맥 검사를 이어서 한다.
--   AI 가 부적절하다고 판정하면 서버 함수가 그 글의 is_hidden 을 true 로 바꾸고
--   safety_logs 에 auto_hidden=true 로 남기며 관리자에게 메일을 보낸다.
--
-- 이 파일이 하는 일
--   1) bible.safety_logs 에 자동 숨김 기록용 칸(target_id·auto_hidden·acknowledged·acknowledged_at)을 더한다.
--   2) 차단 로그 조회(safety_logs_list)가 새 칸을 함께 돌려주도록 다시 만든다.
--   3) 관리자 화면의 '미확인 자동 숨김' 배지용 함수(safety_alert_count)와
--      확인 처리 함수(acknowledge_safety_alert · acknowledge_safety_alerts)를 더한다.
--
-- 이미 있는 6개 표의 is_hidden 칸과 읽기 창구(meditation_feed·meditation_comment_feed·prayer_feed·
-- qna_question_feed·qna_answer_feed·gratitude_today)는 20261217140000·20261217190000·
-- 20261221210000 마이그레이션에서 이미 숨긴 글을 관리자에게만 돌려주도록 되어 있다.
-- 기존 app_config 값(안전 필터 설정 포함)은 건드리지 않는다.

-- ── 1. safety_logs 칸 추가 ────────────────────────────────────────────────
alter table bible.safety_logs add column if not exists target_id uuid;
alter table bible.safety_logs add column if not exists auto_hidden boolean not null default false;
alter table bible.safety_logs add column if not exists acknowledged boolean not null default false;
alter table bible.safety_logs add column if not exists acknowledged_at timestamptz;

comment on column bible.safety_logs.target_id is
  '자동 숨김된 게시판 글·댓글의 id. 차단만 된 시도(저장 전 차단)에는 없다.';
comment on column bible.safety_logs.auto_hidden is
  'AI 문맥 검사가 부적절하다고 판정해 글을 자동으로 숨김(is_hidden=true) 처리한 기록인지.';
comment on column bible.safety_logs.acknowledged is
  '관리자가 자동 숨김 알림을 확인했는지. 확인 전 기록을 관리자 메뉴 배지로 센다.';
comment on column bible.safety_logs.acknowledged_at is
  '관리자가 자동 숨김 알림을 확인한 시각.';

create index if not exists safety_logs_auto_unack
  on bible.safety_logs (auto_hidden, acknowledged, created_at desc);

-- ── 2. 차단 로그 조회 — 새 칸 포함 ─────────────────────────────────────────
-- 반환 칸 목록이 바뀌므로 먼저 지우고 다시 만든다.
drop function if exists bible.safety_logs_list(integer);

create function bible.safety_logs_list(p_limit integer default 100)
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
  excerpt text,
  target_id uuid,
  auto_hidden boolean,
  acknowledged boolean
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
           l.category, l.matched, l.reason, l.excerpt,
           l.target_id, l.auto_hidden, l.acknowledged
      from bible.safety_logs l
     order by l.created_at desc, l.id desc
     limit v_limit;
end $$;

comment on function bible.safety_logs_list(integer) is
  '차단 로그를 최신 순으로 돌려준다(관리자만, 최대 500건). 자동 숨김 기록은 target_id·auto_hidden·acknowledged 를 함께 준다.';

revoke all on function bible.safety_logs_list(integer) from public;
grant execute on function bible.safety_logs_list(integer) to authenticated;

-- ── 3. 관리자 알림 — 미확인 자동 숨김 개수 · 확인 처리 ────────────────────
create or replace function bible.safety_alert_count() returns integer
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (select bible.is_admin()) then
    raise exception '관리자만 볼 수 있어요.' using errcode = '42501';
  end if;

  return (
    select count(*)::integer
      from bible.safety_logs l
     where l.auto_hidden
       and not l.acknowledged
  );
end $$;

comment on function bible.safety_alert_count() is
  '관리자가 아직 확인하지 않은 AI 자동 숨김 기록 수 — 관리자 메뉴 배지에 쓴다(관리자만).';

revoke all on function bible.safety_alert_count() from public;
grant execute on function bible.safety_alert_count() to authenticated;

create or replace function bible.acknowledge_safety_alert(p_id bigint) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not (select bible.is_admin()) then
    raise exception '관리자만 알림을 확인할 수 있어요.' using errcode = '42501';
  end if;
  if p_id is null then
    raise exception '확인할 알림을 골라 주세요.' using errcode = '22023';
  end if;

  update bible.safety_logs l
     set acknowledged = true,
         acknowledged_at = now()
   where l.id = p_id
     and l.auto_hidden
     and not l.acknowledged;

  return found;
end $$;

comment on function bible.acknowledge_safety_alert(bigint) is
  '자동 숨김 알림 한 건을 확인 처리한다(관리자만). 로그 자체는 남고 배지에서만 빠진다.';

revoke all on function bible.acknowledge_safety_alert(bigint) from public;
grant execute on function bible.acknowledge_safety_alert(bigint) to authenticated;

create or replace function bible.acknowledge_safety_alerts() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_count integer := 0;
begin
  if not (select bible.is_admin()) then
    raise exception '관리자만 알림을 확인할 수 있어요.' using errcode = '42501';
  end if;

  update bible.safety_logs l
     set acknowledged = true,
         acknowledged_at = now()
   where l.auto_hidden
     and not l.acknowledged;
  get diagnostics v_count = row_count;

  return v_count;
end $$;

comment on function bible.acknowledge_safety_alerts() is
  '자동 숨김 알림을 모두 확인 처리하고 처리한 건수를 돌려준다(관리자만).';

revoke all on function bible.acknowledge_safety_alerts() from public;
grant execute on function bible.acknowledge_safety_alerts() to authenticated;

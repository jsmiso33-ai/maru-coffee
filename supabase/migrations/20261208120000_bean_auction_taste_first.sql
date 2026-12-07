-- 원두 경매 v2 — 맛 먼저: 블라인드 시음·채점 → 맛으로 경매 → 원두 정체·실제가 공개
-- 20261207230000_bean_auction.sql(정보 카드 먼저 방식)을 대체한다.
-- 이미 만든 경매·조는 그대로 두고(단계·설정 열만 새 방식으로), 나머지 표·함수는 지우고 새로 만든다.
-- 로트·참가자·입찰·채점·예측이 하나라도 있으면 아무것도 지우지 않고 멈춘다. Supabase SQL Editor에 전체를 붙여넣고 Run.
-- (002_activities.sql 의 touch_updated_at(), schema.sql 의 is_admin()을 쓴다)
--
-- 흐름(phase): setup 준비 → tasting 블라인드 시음·채점·감정 예측 → auction 컵 코드로 경매 → reveal 공개
--
-- 누가 무엇을 보나
--   · 경매·컵(코드)·조·입찰·참가자: 누구나 읽기, 운영진만 쓰기 (참가 등록은 본인이)
--   · 원두 정체·실제가(auction_lot_info): 운영진만. 공개 단계에서 운영진이 컵별로 열면 그 컵만 모두에게
--   · 채점(auction_scores): 본인 것과 운영진만. 컵별 평균은 auction_lot_results()로, 공개 단계에서 모두에게
--   · 감정 예측(auction_predictions): 같은 조와 운영진만, 공개 단계에서 모두에게

do $$
declare
  t text;
  n bigint;
begin
  foreach t in array array['auction_lots', 'auction_entries', 'auction_bids', 'auction_scores', 'auction_predictions'] loop
    if to_regclass('public.' || t) is not null then
      execute format('select count(*) from public.%I', t) into n;
      if n > 0 then
        raise exception '%에 기록이 % 줄 있어 멈췄어요. 로트·참가자·입찰·채점이 없는 경매만 옮길 수 있어요.', t, n;
      end if;
    end if;
  end loop;
end;
$$;

drop table if exists
  public.auction_scores, public.auction_cups, public.auction_predictions, public.auction_entries,
  public.auction_bids, public.auction_lot_prices, public.auction_lot_info, public.auction_lots
  cascade;

drop function if exists
  public.auction_same_session(), public.auction_stamp_prediction(), public.auction_stamp_score(),
  public.auction_phase(uuid), public.auction_my_team(uuid), public.auction_can_score(uuid),
  public.auction_scoring_cups(uuid), public.auction_cup_results(uuid), public.auction_lot_results(uuid),
  public.auction_server_time()
  cascade;

-- ───────────────────────── 경매(행사 1회) ─────────────────────────
create table if not exists public.auction_sessions (
  id              uuid primary key default gen_random_uuid(),
  title           text not null check (char_length(title) between 1 and 60),
  held_on         date not null default current_date,
  phase           text not null default 'setup' check (phase in ('setup', 'tasting', 'auction', 'reveal')),
  budget          integer not null default 1000 check (budget between 1 and 1000000),
  start_price     integer not null default 100 check (start_price >= 0),
  bid_step        integer not null default 20 check (bid_step between 1 and 100000),
  bonus_divisor   integer not null default 50 check (bonus_divisor between 1 and 100000),
  sim_lots        smallint not null default 2 check (sim_lots between 0 and 10),     -- 마지막 몇 개를 동시 경매로
  sim_seconds     smallint not null default 60 check (sim_seconds between 10 and 600),
  timer_ends_at   timestamptz,                                                       -- 동시 경매 타이머
  awards_revealed boolean not null default false,
  created_by      uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
-- 이전 방식으로 만든 경매: 벌칙 원두 열을 빼고, 단계를 새 단계로 옮긴다
alter table public.auction_sessions drop column if exists penalty_label, drop column if exists penalty_price;
alter table public.auction_sessions drop constraint if exists auction_sessions_phase_check;
update public.auction_sessions set phase = case phase when 'preview' then 'tasting' when 'scoring' then 'reveal' else phase end
  where phase not in ('setup', 'tasting', 'auction', 'reveal');
alter table public.auction_sessions add constraint auction_sessions_phase_check check (phase in ('setup', 'tasting', 'auction', 'reveal'));
create index if not exists auction_sessions_held_idx on public.auction_sessions (held_on desc);

drop trigger if exists auction_sessions_touch on public.auction_sessions;
create trigger auction_sessions_touch before update on public.auction_sessions
  for each row execute function public.touch_updated_at();

-- ───────────────────────── 조 ─────────────────────────
create table if not exists public.auction_teams (
  id         uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.auction_sessions (id) on delete cascade,
  sort       smallint not null default 0,
  name       text not null check (char_length(name) between 1 and 20)
);
create index if not exists auction_teams_session_idx on public.auction_teams (session_id, sort);

-- ───────────────────────── 컵(로트) — 공개되는 것은 세 자리 코드와 경매 결과뿐 ─────────────────────────
create table public.auction_lots (
  id             uuid primary key default gen_random_uuid(),
  session_id     uuid not null references public.auction_sessions (id) on delete cascade,
  code           text not null check (code ~ '^[1-9][0-9]{2}$'),
  status         text not null default 'waiting' check (status in ('waiting', 'open', 'sold', 'unsold')),
  round          text check (round in ('single', 'sim')),
  opened_order   smallint,
  winner_team_id uuid references public.auction_teams (id) on delete set null,
  price          integer check (price >= 0),
  revealed       boolean not null default false,   -- 공개 단계에서 원두 정체·실제가를 연 컵
  unique (session_id, code),
  check (status <> 'sold' or (winner_team_id is not null and price is not null))
);
create index auction_lots_session_idx on public.auction_lots (session_id, code);
-- 조당 낙찰은 1개
create unique index auction_lots_one_per_team on public.auction_lots (winner_team_id) where status = 'sold';

-- 원두 정체와 실제 소매가: 컵과 분리해 운영진만 읽는다 (로트 번호도 순서가 새지 않게 여기에)
create table public.auction_lot_info (
  lot_id      uuid primary key references public.auction_lots (id) on delete cascade,
  session_id  uuid not null references public.auction_sessions (id) on delete cascade,
  no          smallint not null check (no between 1 and 30),
  origin      text not null check (char_length(origin) between 1 and 60),   -- 국가·지역
  farm        text check (char_length(farm) <= 60),
  variety     text check (char_length(variety) <= 40),
  process     text check (char_length(process) <= 30),
  altitude    text check (char_length(altitude) <= 30),
  roast_level text check (char_length(roast_level) <= 30),
  roasted_on  date,
  note        text check (char_length(note) <= 200),
  retail_100g integer check (retail_100g >= 0),   -- 원/100g
  unique (session_id, no)
);
create index auction_lot_info_session_idx on public.auction_lot_info (session_id, no);

-- ───────────────────────── 입찰 기록 ─────────────────────────
create table public.auction_bids (
  id         uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.auction_sessions (id) on delete cascade,
  lot_id     uuid not null references public.auction_lots (id) on delete cascade,
  team_id    uuid not null references public.auction_teams (id) on delete cascade,
  amount     integer not null check (amount >= 0),
  created_at timestamptz not null default now(),
  unique (lot_id, amount)
);
create index auction_bids_session_idx on public.auction_bids (session_id, created_at);

-- ───────────────────────── 참가 등록(사람 → 조) ─────────────────────────
create table public.auction_entries (
  session_id uuid not null references public.auction_sessions (id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  team_id    uuid not null references public.auction_teams (id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 20),
  created_at timestamptz not null default now(),
  primary key (session_id, user_id)
);

-- ───────────────────────── 감정 예측(조별, 맛만 보고 실제가 비싼 순서) ─────────────────────────
create table public.auction_predictions (
  session_id uuid not null references public.auction_sessions (id) on delete cascade,
  team_id    uuid not null references public.auction_teams (id) on delete cascade,
  ranking    uuid[] not null check (cardinality(ranking) between 1 and 30),
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (session_id, team_id)
);

-- ───────────────────────── 블라인드 채점(항목당 0~20, 모두가 모든 컵을) ─────────────────────────
create table public.auction_scores (
  lot_id     uuid not null references public.auction_lots (id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  session_id uuid not null references public.auction_sessions (id) on delete cascade,
  aroma      smallint not null check (aroma between 0 and 20),
  acidity    smallint not null check (acidity between 0 and 20),
  sweetness  smallint not null check (sweetness between 0 and 20),
  body       smallint not null check (body between 0 and 20),
  overall    smallint not null check (overall between 0 and 20),
  updated_at timestamptz not null default now(),
  primary key (lot_id, user_id)
);
create index auction_scores_session_idx on public.auction_scores (session_id);

create trigger auction_scores_touch before update on public.auction_scores
  for each row execute function public.touch_updated_at();

-- ───────────────────────── 무결성 트리거 ─────────────────────────
-- 조·컵이 같은 경매의 것인지 확인 (team_id / winner_team_id / lot_id 열이 있는 표에 공통)
create or replace function public.auction_same_session()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  r jsonb := to_jsonb(new);
  t uuid := coalesce(r ->> 'team_id', r ->> 'winner_team_id')::uuid;
  l uuid := (r ->> 'lot_id')::uuid;
begin
  if t is not null and not exists (select 1 from public.auction_teams where id = t and session_id = new.session_id) then
    raise exception '이 경매의 조가 아니에요';
  end if;
  if l is not null and not exists (select 1 from public.auction_lots where id = l and session_id = new.session_id) then
    raise exception '이 경매의 컵이 아니에요';
  end if;
  return new;
end;
$$;

create trigger auction_lots_same before insert or update on public.auction_lots
  for each row execute function public.auction_same_session();
create trigger auction_lot_info_same before insert or update on public.auction_lot_info
  for each row execute function public.auction_same_session();
create trigger auction_bids_same before insert or update on public.auction_bids
  for each row execute function public.auction_same_session();
create trigger auction_entries_same before insert or update on public.auction_entries
  for each row execute function public.auction_same_session();
create trigger auction_predictions_same before insert or update on public.auction_predictions
  for each row execute function public.auction_same_session();
create trigger auction_scores_same before insert or update on public.auction_scores
  for each row execute function public.auction_same_session();

-- 감정 예측: 마지막으로 고친 사람·시각
create or replace function public.auction_stamp_prediction()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end;
$$;
create trigger auction_predictions_stamp before insert or update on public.auction_predictions
  for each row execute function public.auction_stamp_prediction();

-- ───────────────────────── 도우미 함수 ─────────────────────────
create or replace function public.auction_phase(p_session uuid)
returns text language sql stable security definer set search_path = ''
as $$
  select phase from public.auction_sessions where id = p_session
$$;

-- 지금 로그인한 사람이 등록한 조
create or replace function public.auction_my_team(p_session uuid)
returns uuid language sql stable security definer set search_path = ''
as $$
  select team_id from public.auction_entries where session_id = p_session and user_id = auth.uid()
$$;

-- 채점할 수 있는 컵인가: 시음 단계 + 참가 등록
create or replace function public.auction_can_score(p_lot uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.auction_lots l
    join public.auction_sessions s on s.id = l.session_id
    join public.auction_entries e on e.session_id = l.session_id and e.user_id = auth.uid()
    where l.id = p_lot and s.phase = 'tasting'
  )
$$;

-- 컵별 평균: 총점은 최고·최저 한 명씩 뺀 평균(채점자 3명 이상일 때). 운영진은 언제나, 그 외는 공개 단계에서
create or replace function public.auction_lot_results(p_session uuid)
returns table (lot_id uuid, raters integer, score numeric, aroma numeric, acidity numeric, sweetness numeric, body numeric, overall numeric)
language sql stable security definer set search_path = ''
as $$
  with t as (
    select sc.lot_id, sc.aroma, sc.acidity, sc.sweetness, sc.body, sc.overall,
           (sc.aroma + sc.acidity + sc.sweetness + sc.body + sc.overall) as total
    from public.auction_scores sc
    where sc.session_id = p_session
  )
  select t.lot_id,
         count(*)::integer,
         round(case when count(*) >= 3
                    then (sum(t.total) - max(t.total) - min(t.total))::numeric / (count(*) - 2)
                    else avg(t.total) end, 1),
         round(avg(t.aroma), 1), round(avg(t.acidity), 1), round(avg(t.sweetness), 1),
         round(avg(t.body), 1), round(avg(t.overall), 1)
  from t
  where exists (
    select 1 from public.auction_sessions s
    where s.id = p_session and (s.phase = 'reveal' or public.is_admin())
  )
  group by t.lot_id
$$;

-- 기기마다 시계가 달라 동시 경매 타이머를 서버 시각에 맞춘다
create or replace function public.auction_server_time()
returns timestamptz language sql stable set search_path = ''
as $$
  select now()
$$;

revoke all on function
  public.auction_phase(uuid), public.auction_my_team(uuid), public.auction_can_score(uuid),
  public.auction_lot_results(uuid), public.auction_server_time()
  from public;
grant execute on function
  public.auction_phase(uuid), public.auction_my_team(uuid), public.auction_can_score(uuid),
  public.auction_lot_results(uuid), public.auction_server_time()
  to anon, authenticated;
revoke all on function public.auction_same_session(), public.auction_stamp_prediction() from public, anon, authenticated;

-- ───────────────────────── 권한(RLS) ─────────────────────────
alter table public.auction_sessions    enable row level security;
alter table public.auction_teams       enable row level security;
alter table public.auction_lots        enable row level security;
alter table public.auction_lot_info    enable row level security;
alter table public.auction_bids        enable row level security;
alter table public.auction_entries     enable row level security;
alter table public.auction_predictions enable row level security;
alter table public.auction_scores      enable row level security;

-- 공개 표: 누구나 읽기, 운영진만 쓰기
do $$
declare
  t text;
begin
  foreach t in array array['auction_sessions', 'auction_teams', 'auction_lots', 'auction_bids'] loop
    execute format('drop policy if exists "%s: 누구나 읽기" on public.%I', t, t);
    execute format('drop policy if exists "%s: 운영진 쓰기" on public.%I', t, t);
    execute format('create policy "%s: 누구나 읽기" on public.%I for select to anon, authenticated using (true)', t, t);
    execute format(
      'create policy "%s: 운영진 쓰기" on public.%I for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()))',
      t, t);
  end loop;
end;
$$;

-- 원두 정체·실제가: 운영진, 또는 공개된 컵만
create policy "auction_lot_info: 운영진·공개된 컵 읽기" on public.auction_lot_info
  for select to anon, authenticated
  using ((select public.is_admin()) or exists (select 1 from public.auction_lots l where l.id = lot_id and l.revealed));
create policy "auction_lot_info: 운영진 쓰기" on public.auction_lot_info
  for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

-- 참가 등록: 누구나 명단을 보고, 본인은 시음 단계에서 등록·조 변경·취소(경매 중 늦게 온 사람은 등록만), 운영진은 언제나
create policy "auction_entries: 누구나 읽기" on public.auction_entries
  for select to anon, authenticated using (true);
create policy "auction_entries: 본인 등록" on public.auction_entries
  for insert to authenticated
  with check (
    (user_id = (select auth.uid()) and public.auction_phase(session_id) in ('tasting', 'auction'))
    or (select public.is_admin())
  );
create policy "auction_entries: 본인 변경" on public.auction_entries
  for update to authenticated
  using ((user_id = (select auth.uid()) and public.auction_phase(session_id) = 'tasting') or (select public.is_admin()))
  with check ((user_id = (select auth.uid()) and public.auction_phase(session_id) = 'tasting') or (select public.is_admin()));
create policy "auction_entries: 본인 취소" on public.auction_entries
  for delete to authenticated
  using ((user_id = (select auth.uid()) and public.auction_phase(session_id) = 'tasting') or (select public.is_admin()));

-- 감정 예측: 같은 조·운영진(공개 단계엔 모두)이 읽고, 같은 조가 시음 단계에서만 제출
create policy "auction_predictions: 같은 조·운영진 읽기" on public.auction_predictions
  for select to anon, authenticated
  using (
    (select public.is_admin())
    or team_id = public.auction_my_team(session_id)
    or public.auction_phase(session_id) = 'reveal'
  );
create policy "auction_predictions: 같은 조 제출" on public.auction_predictions
  for insert to authenticated
  with check (
    (team_id = public.auction_my_team(session_id) and public.auction_phase(session_id) = 'tasting')
    or (select public.is_admin())
  );
create policy "auction_predictions: 같은 조 수정" on public.auction_predictions
  for update to authenticated
  using ((team_id = public.auction_my_team(session_id) and public.auction_phase(session_id) = 'tasting') or (select public.is_admin()))
  with check ((team_id = public.auction_my_team(session_id) and public.auction_phase(session_id) = 'tasting') or (select public.is_admin()));
create policy "auction_predictions: 운영진 삭제" on public.auction_predictions
  for delete to authenticated using ((select public.is_admin()));

-- 채점: 본인 것만 읽고 쓴다(시음 단계에서만). 운영진은 모두 읽고 지울 수 있다
create policy "auction_scores: 본인·운영진 읽기" on public.auction_scores
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));
create policy "auction_scores: 본인 채점" on public.auction_scores
  for insert to authenticated
  with check (user_id = (select auth.uid()) and public.auction_can_score(lot_id));
create policy "auction_scores: 본인 수정" on public.auction_scores
  for update to authenticated
  using (user_id = (select auth.uid()) and public.auction_can_score(lot_id))
  with check (user_id = (select auth.uid()) and public.auction_can_score(lot_id));
create policy "auction_scores: 운영진 삭제" on public.auction_scores
  for delete to authenticated using ((select public.is_admin()));

-- ───────────────────────── 실시간 반영 ─────────────────────────
-- 화면들이 새로고침 없이 따라오도록 Realtime에 등록 (각자 읽을 수 있는 줄만 전달된다)
do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array[
      'auction_sessions', 'auction_teams', 'auction_lots', 'auction_lot_info', 'auction_bids',
      'auction_entries', 'auction_predictions', 'auction_scores'
    ] loop
      if not exists (
        select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
      ) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end;
$$;

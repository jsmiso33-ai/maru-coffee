-- 카페 투어 — 카페를 고르고 후보 날짜를 올리면, 부원들이 갈 수 있는 날을 눌러 같이 갈 날을 정한다
-- Supabase SQL Editor에 이 파일 전체를 붙여넣고 Run. 여러 번 실행해도 안전하다. 기존 데이터는 건드리지 않는다.
--
-- 권한
--   · 읽기: 로그인한 사람만. 다른 기록과 달리 "누가 언제 어디에 가는지"라서 전체 공개하지 않는다.
--   · 투어 열기: 로그인한 누구나. 수정·날짜 확정은 연 사람만, 삭제는 연 사람·운영진.
--   · 갈 수 있는 날: 각자 자기 것만 고르고 바꾼다.
-- 날짜는 한국 시각 그대로(timestamp, 시간대 없음) 저장한다.

-- ───────────────────────── 1. 투어 ─────────────────────────
create table if not exists public.cafe_tours (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  author_name    text not null,
  author_avatar  text,
  slots          timestamp[] not null check (cardinality(slots) between 1 and 6 and array_position(slots, null) is null),
  confirmed_slot timestamp,
  memo           text check (char_length(memo) <= 500),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint cafe_tours_confirmed_in_slots check (confirmed_slot is null or confirmed_slot = any (slots))
);
create index if not exists cafe_tours_created_idx on public.cafe_tours (created_at desc);
create index if not exists cafe_tours_user_idx on public.cafe_tours (user_id);

drop trigger if exists cafe_tours_stamp on public.cafe_tours;
create trigger cafe_tours_stamp before insert or update on public.cafe_tours
  for each row execute function public.stamp_author();

-- 들를 카페(순서대로 최대 4곳)
create table if not exists public.cafe_tour_stops (
  tour_id uuid not null references public.cafe_tours (id) on delete cascade,
  cafe_id uuid not null references public.cafes (id) on delete cascade,
  sort    smallint not null default 0,
  primary key (tour_id, cafe_id)
);
create index if not exists cafe_tour_stops_cafe_idx on public.cafe_tour_stops (cafe_id);

-- 부원별 갈 수 있는 날. 연 사람은 모든 후보 날짜에 갈 수 있는 것으로 보고 따로 저장하지 않는다.
create table if not exists public.cafe_tour_votes (
  tour_id       uuid not null references public.cafe_tours (id) on delete cascade,
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  author_name   text not null,
  author_avatar text,
  picks         timestamp[] not null default '{}',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  primary key (tour_id, user_id)
);
create index if not exists cafe_tour_votes_user_idx on public.cafe_tour_votes (user_id);

drop trigger if exists cafe_tour_votes_stamp on public.cafe_tour_votes;
create trigger cafe_tour_votes_stamp before insert or update on public.cafe_tour_votes
  for each row execute function public.stamp_author();

-- 후보에 없는 날짜는 버리고, 고칠 때 다른 투어로 옮기지 못하게
create or replace function public.clean_tour_vote()
returns trigger language plpgsql set search_path = ''
as $$
declare
  v_slots timestamp[];
begin
  if tg_op = 'UPDATE' then
    new.tour_id := old.tour_id;
  end if;
  select t.slots into v_slots from public.cafe_tours t where t.id = new.tour_id;
  new.picks := coalesce(
    (select array_agg(distinct p order by p) from unnest(new.picks) p where p = any (v_slots)),
    '{}'
  );
  return new;
end;
$$;
drop trigger if exists cafe_tour_votes_clean on public.cafe_tour_votes;
create trigger cafe_tour_votes_clean before insert or update on public.cafe_tour_votes
  for each row execute function public.clean_tour_vote();

-- ───────────────────────── 2. 권한 ─────────────────────────
alter table public.cafe_tours      enable row level security;
alter table public.cafe_tour_stops enable row level security;
alter table public.cafe_tour_votes enable row level security;

drop policy if exists "cafe_tours: 로그인 읽기" on public.cafe_tours;
create policy "cafe_tours: 로그인 읽기" on public.cafe_tours for select to authenticated using (true);
drop policy if exists "cafe_tours: 로그인 작성" on public.cafe_tours;
create policy "cafe_tours: 로그인 작성" on public.cafe_tours for insert to authenticated with check ((select public.is_member()));
drop policy if exists "cafe_tours: 본인 수정" on public.cafe_tours;
create policy "cafe_tours: 본인 수정" on public.cafe_tours for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "cafe_tours: 본인·운영진 삭제" on public.cafe_tours;
create policy "cafe_tours: 본인·운영진 삭제" on public.cafe_tours for delete to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists "cafe_tour_stops: 로그인 읽기" on public.cafe_tour_stops;
create policy "cafe_tour_stops: 로그인 읽기" on public.cafe_tour_stops for select to authenticated using (true);
drop policy if exists "cafe_tour_stops: 투어 연 사람 추가" on public.cafe_tour_stops;
create policy "cafe_tour_stops: 투어 연 사람 추가" on public.cafe_tour_stops for insert to authenticated
  with check (exists (select 1 from public.cafe_tours t where t.id = tour_id and t.user_id = (select auth.uid())));
drop policy if exists "cafe_tour_stops: 투어 연 사람 삭제" on public.cafe_tour_stops;
create policy "cafe_tour_stops: 투어 연 사람 삭제" on public.cafe_tour_stops for delete to authenticated
  using (exists (select 1 from public.cafe_tours t where t.id = tour_id and t.user_id = (select auth.uid())));

drop policy if exists "cafe_tour_votes: 로그인 읽기" on public.cafe_tour_votes;
create policy "cafe_tour_votes: 로그인 읽기" on public.cafe_tour_votes for select to authenticated using (true);
drop policy if exists "cafe_tour_votes: 본인 추가" on public.cafe_tour_votes;
create policy "cafe_tour_votes: 본인 추가" on public.cafe_tour_votes for insert to authenticated
  with check (user_id = (select auth.uid()));
drop policy if exists "cafe_tour_votes: 본인 수정" on public.cafe_tour_votes;
create policy "cafe_tour_votes: 본인 수정" on public.cafe_tour_votes for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "cafe_tour_votes: 본인 삭제" on public.cafe_tour_votes;
create policy "cafe_tour_votes: 본인 삭제" on public.cafe_tour_votes for delete to authenticated
  using (user_id = (select auth.uid()));

-- ───────────────────────── 3. 투어 저장 (투어 + 들를 카페를 한 번에) ─────────────────────────
-- p_id가 없으면 새로 만들고, 있으면 고친다. 호출한 사람의 권한(위 정책)으로 실행된다.
-- 후보가 하루뿐이면 바로 확정하고, 고칠 때는 확정한 날이 후보에 남아 있으면 그대로 둔다.
create or replace function public.save_cafe_tour(p_id uuid, p_cafe_ids uuid[], p_slots timestamp[], p_memo text)
returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  v_id    uuid := p_id;
  v_slots timestamp[];
begin
  select array_agg(distinct s order by s) into v_slots from unnest(p_slots) s where s is not null;
  if coalesce(cardinality(v_slots), 0) not between 1 and 6 then
    raise exception '후보 날짜는 1개에서 6개까지 고를 수 있어요.';
  end if;
  if coalesce(cardinality(p_cafe_ids), 0) not between 1 and 4 then
    raise exception '카페는 1곳에서 4곳까지 고를 수 있어요.';
  end if;

  if v_id is null then
    insert into public.cafe_tours (slots, confirmed_slot, memo)
    values (v_slots, case when cardinality(v_slots) = 1 then v_slots[1] end, nullif(btrim(p_memo), ''))
    returning id into v_id;
  else
    update public.cafe_tours t set
      slots = v_slots,
      confirmed_slot = case
        when cardinality(v_slots) = 1 then v_slots[1]
        when t.confirmed_slot = any (v_slots) then t.confirmed_slot
      end,
      memo = nullif(btrim(p_memo), '')
    where t.id = v_id and t.user_id = auth.uid();
    if not found then
      raise exception '투어를 연 사람만 고칠 수 있어요.';
    end if;
    delete from public.cafe_tour_stops where tour_id = v_id;
  end if;

  insert into public.cafe_tour_stops (tour_id, cafe_id, sort)
  select v_id, c.id, c.ord - 1 from unnest(p_cafe_ids) with ordinality as c(id, ord);
  return v_id;
end;
$$;
revoke all on function public.save_cafe_tour(uuid, uuid[], timestamp[], text) from public, anon;
grant execute on function public.save_cafe_tour(uuid, uuid[], timestamp[], text) to authenticated;

// 원두 경매 — Supabase 읽기·쓰기와 실시간 동기화 훅
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from './supabase.js';
import { friendlyError } from './db.js';
import { useAuth } from './auth.jsx';

function unwrap({ data, error }) {
  if (error) throw new Error(auctionError(error));
  return data;
}

function auctionError(error) {
  const msg = error?.message ?? String(error);
  if (/auction_lots_one_per_team/.test(msg)) return '그 조는 이미 다른 로트를 낙찰받았어요.';
  if (/auction_bids_lot_id_amount_key/.test(msg)) return '같은 금액의 입찰이 이미 있어요. 화면을 새로고침해 주세요.';
  if (/auction_lots_session_id_no_key/.test(msg)) return '로트 번호가 겹쳐요.';
  if (/auction_cups_session_id_code_key/.test(msg)) return '컵 코드가 겹쳐요. 다시 만들어 주세요.';
  return friendlyError(error);
}

const SESSION_FIELDS = [
  'title', 'held_on', 'budget', 'start_price', 'bid_step', 'bonus_divisor',
  'sim_lots', 'sim_seconds', 'penalty_label', 'penalty_price',
];
const LOT_FIELDS = ['no', 'origin', 'farm', 'variety', 'process', 'altitude', 'roast_level', 'roasted_on', 'note'];

const blank = (v) => (v === '' || v === undefined ? null : v);
const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => k in obj).map((k) => [k, blank(obj[k])]));

// ───────────────────────── 경매 목록·생성 ─────────────────────────
export async function listAuctions() {
  if (!supabase) return [];
  return unwrap(await supabase.from('auction_sessions').select('*').order('held_on', { ascending: false }).order('created_at', { ascending: false }).limit(100));
}

export async function createAuction({ title, held_on, teamCount = 5 }) {
  const session = unwrap(await supabase.from('auction_sessions').insert({ title, held_on }).select().single());
  const teams = Array.from({ length: teamCount }, (_, i) => ({ session_id: session.id, sort: i + 1, name: `${i + 1}조` }));
  if (teams.length) unwrap(await supabase.from('auction_teams').insert(teams));
  return session;
}

export async function deleteAuction(id) {
  unwrap(await supabase.from('auction_sessions').delete().eq('id', id));
}

// ───────────────────────── 한 경매의 모든 데이터 ─────────────────────────
// 숨겨진 것(실제가·컵 연결·남의 점수)은 RLS가 걸러서 보낸다 — 참가자에게는 빈 목록으로 온다.
export async function loadAuction(id) {
  const q = (table) => supabase.from(table).select('*').eq('session_id', id);
  const [session, teams, lots, bids, entries, prices, predictions, cups, scores, scoringCups, cupResults] = await Promise.all([
    supabase.from('auction_sessions').select('*').eq('id', id).maybeSingle().then(unwrap),
    q('auction_teams').order('sort').then(unwrap),
    q('auction_lots').order('no').then(unwrap),
    q('auction_bids').order('created_at').then(unwrap),
    q('auction_entries').order('created_at').then(unwrap),
    q('auction_lot_prices').then(unwrap),
    q('auction_predictions').then(unwrap),
    q('auction_cups').order('code').then(unwrap),
    q('auction_scores').then(unwrap),
    supabase.rpc('auction_scoring_cups', { p_session: id }).then(unwrap),
    supabase.rpc('auction_cup_results', { p_session: id }).then(unwrap),
  ]);
  if (!session) return null;
  return { session, teams, lots, bids, entries, prices, predictions, cups, scores, scoringCups, cupResults };
}

// ───────────────────────── 실시간 훅 ─────────────────────────
const LIVE_TABLES = [
  'auction_teams', 'auction_lots', 'auction_lot_prices', 'auction_bids', 'auction_entries',
  'auction_predictions', 'auction_cups', 'auction_scores',
];
const POLL_MS = 8000;

// { data, error, loading, reload } — Realtime으로 바뀔 때마다 다시 읽고, 연결이 끊겨도 8초마다 따라온다
export function useAuctionLive(id) {
  const { user, loading: authLoading } = useAuth();
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const seq = useRef(0);
  const userId = user?.id ?? null;

  const reload = useCallback(async () => {
    if (!supabase) {
      setState({ data: null, error: 'Supabase가 연결되면 열려요.', loading: false });
      return;
    }
    const mine = ++seq.current;
    try {
      const data = await loadAuction(id);
      if (mine === seq.current) setState({ data, error: null, loading: false });
    } catch (e) {
      // 이미 화면에 데이터가 있으면 잠깐의 네트워크 오류로 지우지 않는다
      if (mine === seq.current) setState((s) => ({ data: s.data, error: s.data ? null : e.message, loading: false }));
    }
  }, [id]);

  useEffect(() => {
    if (authLoading) return;
    reload();
  }, [reload, authLoading, userId]);

  useEffect(() => {
    if (!supabase) return undefined;
    let timer;
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(reload, 120);
    };
    const channel = supabase.channel(`auction-${id}-${Math.random().toString(36).slice(2, 8)}`);
    channel.on('postgres_changes', { event: '*', schema: 'public', table: 'auction_sessions', filter: `id=eq.${id}` }, soon);
    LIVE_TABLES.forEach((table) => {
      channel.on('postgres_changes', { event: '*', schema: 'public', table, filter: `session_id=eq.${id}` }, soon);
    });
    // 지운 줄(입찰 취소 등)은 필터가 안 걸릴 수 있어 따로 받는다
    channel.on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'auction_bids' }, soon);
    channel.subscribe();
    return () => {
      clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [id, reload]);

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === 'visible') reload();
    };
    const iv = setInterval(tick, POLL_MS);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('online', tick);
    return () => {
      clearInterval(iv);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('online', tick);
    };
  }, [reload]);

  return { ...state, reload };
}

// 서버 시각 - 이 기기 시각(ms). 동시 경매 타이머를 모든 기기에서 같게 보이게
export function useServerOffset() {
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    if (!supabase) return undefined;
    let alive = true;
    const t0 = Date.now();
    supabase.rpc('auction_server_time').then(({ data, error }) => {
      const t1 = Date.now();
      if (!alive || error || !data) return;
      setOffset(Date.parse(data) - (t0 + t1) / 2);
    });
    return () => { alive = false; };
  }, []);
  return offset;
}

export async function serverNow() {
  const t0 = Date.now();
  const { data, error } = await supabase.rpc('auction_server_time');
  if (error || !data) return new Date();
  return new Date(Date.parse(data) + (Date.now() - t0) / 2);
}

// ───────────────────────── 운영진: 준비 ─────────────────────────
export async function saveSession(id, fields) {
  return unwrap(await supabase.from('auction_sessions').update(pick(fields, SESSION_FIELDS)).eq('id', id).select().single());
}

export async function setPhase(id, phase) {
  const patch = { phase };
  if (phase !== 'reveal') patch.awards_revealed = false;
  unwrap(await supabase.from('auction_sessions').update(patch).eq('id', id));
}

export async function setAwardsRevealed(id, on) {
  unwrap(await supabase.from('auction_sessions').update({ awards_revealed: on }).eq('id', id));
}

export async function saveTeams(sessionId, teams, removedIds = []) {
  if (removedIds.length) unwrap(await supabase.from('auction_teams').delete().in('id', removedIds));
  const rows = teams.map((t, i) => ({ ...(t.id ? { id: t.id } : {}), session_id: sessionId, sort: i + 1, name: t.name.trim() }));
  const existing = rows.filter((r) => r.id);
  const fresh = rows.filter((r) => !r.id);
  if (existing.length) unwrap(await supabase.from('auction_teams').upsert(existing));
  if (fresh.length) unwrap(await supabase.from('auction_teams').insert(fresh));
}

// lots: [{ id?, no, origin, ..., retail_100g }]
export async function saveLots(sessionId, lots, removedIds = []) {
  if (removedIds.length) unwrap(await supabase.from('auction_lots').delete().in('id', removedIds));
  // 번호를 서로 바꿀 때 unique(session_id, no)에 걸리지 않게, 번호가 바뀌는 로트만 먼저 임시 번호로 비켜 둔다
  const moving = lots.filter((l) => l.id && l.prev_no != null && l.prev_no !== l.no);
  for (const [i, l] of moving.entries()) {
    unwrap(await supabase.from('auction_lots').update({ no: 30 - i }).eq('id', l.id));
  }
  const saved = [];
  for (const lot of lots) {
    const row = { ...pick(lot, LOT_FIELDS), session_id: sessionId };
    const q = lot.id
      ? supabase.from('auction_lots').update(row).eq('id', lot.id)
      : supabase.from('auction_lots').insert(row);
    saved.push({ lot: unwrap(await q.select().single()), retail: lot.retail_100g });
  }
  const priced = saved.filter((s) => s.retail !== '' && s.retail != null);
  const unpriced = saved.filter((s) => s.retail === '' || s.retail == null);
  if (priced.length) {
    unwrap(await supabase.from('auction_lot_prices').upsert(
      priced.map((s) => ({ lot_id: s.lot.id, session_id: sessionId, retail_100g: Number(s.retail) })),
    ));
  }
  if (unpriced.length) unwrap(await supabase.from('auction_lot_prices').delete().in('lot_id', unpriced.map((s) => s.lot.id)));
}

export async function moveEntry(sessionId, userId, teamId) {
  unwrap(await supabase.from('auction_entries').update({ team_id: teamId }).eq('session_id', sessionId).eq('user_id', userId));
}

export async function removeEntry(sessionId, userId) {
  unwrap(await supabase.from('auction_entries').delete().eq('session_id', sessionId).eq('user_id', userId));
}

// ───────────────────────── 운영진: 경매 진행 ─────────────────────────
export async function openLots(sessionId, lotIds, { round, firstOrder, timerSeconds }) {
  for (const [i, id] of lotIds.entries()) {
    unwrap(await supabase.from('auction_lots')
      .update({ status: 'open', round, opened_order: firstOrder + i, winner_team_id: null, price: null })
      .eq('id', id));
  }
  if (timerSeconds) await restartTimer(sessionId, timerSeconds);
}

export async function restartTimer(sessionId, seconds) {
  const now = await serverNow();
  const ends = seconds ? new Date(now.getTime() + seconds * 1000).toISOString() : null;
  unwrap(await supabase.from('auction_sessions').update({ timer_ends_at: ends }).eq('id', sessionId));
}

export async function recordBid(sessionId, { lotId, teamId, amount }, { timerSeconds } = {}) {
  unwrap(await supabase.from('auction_bids').insert({ session_id: sessionId, lot_id: lotId, team_id: teamId, amount }));
  if (timerSeconds) await restartTimer(sessionId, timerSeconds);
}

export async function undoBid(bidId) {
  unwrap(await supabase.from('auction_bids').delete().eq('id', bidId));
}

// outcomes: [{ id, status, winner_team_id, price }]
export async function closeLots(sessionId, outcomes) {
  // 유찰 먼저, 낙찰 나중 (조당 1개 제약을 건드리지 않게)
  const ordered = [...outcomes].sort((a, b) => (a.status === 'sold') - (b.status === 'sold'));
  for (const o of ordered) {
    unwrap(await supabase.from('auction_lots')
      .update({ status: o.status, winner_team_id: o.winner_team_id, price: o.price })
      .eq('id', o.id));
  }
  unwrap(await supabase.from('auction_sessions').update({ timer_ends_at: null }).eq('id', sessionId));
}

export async function reopenLots(lotIds) {
  unwrap(await supabase.from('auction_lots').update({ status: 'open', winner_team_id: null, price: null }).in('id', lotIds));
}

export async function resetLots(lotIds) {
  unwrap(await supabase.from('auction_lots')
    .update({ status: 'waiting', round: null, opened_order: null, winner_team_id: null, price: null })
    .in('id', lotIds));
}

export async function markUnsold(lotIds, firstOrder) {
  for (const [i, id] of lotIds.entries()) {
    unwrap(await supabase.from('auction_lots')
      .update({ status: 'unsold', round: null, opened_order: firstOrder + i, winner_team_id: null, price: null })
      .eq('id', id));
  }
}

// ───────────────────────── 운영진: 컵·공개 ─────────────────────────
export async function replaceCups(sessionId, cups) {
  unwrap(await supabase.from('auction_cups').delete().eq('session_id', sessionId));
  if (cups.length) {
    unwrap(await supabase.from('auction_cups').insert(cups.map((c) => ({
      session_id: sessionId, code: c.code, kind: c.kind, team_id: c.team_id, lot_id: c.lot_id,
    }))));
  }
}

export async function setPriceRevealed(lotIds, on) {
  if (!lotIds.length) return;
  unwrap(await supabase.from('auction_lots').update({ price_revealed: on }).in('id', lotIds));
}

// ───────────────────────── 참가자 ─────────────────────────
export async function register(sessionId, userId, { teamId, name }) {
  unwrap(await supabase.from('auction_entries')
    .upsert({ session_id: sessionId, user_id: userId, team_id: teamId, name: name.trim() }, { onConflict: 'session_id,user_id' }));
}

export async function unregister(sessionId, userId) {
  unwrap(await supabase.from('auction_entries').delete().eq('session_id', sessionId).eq('user_id', userId));
}

export async function savePrediction(sessionId, teamId, ranking) {
  unwrap(await supabase.from('auction_predictions')
    .upsert({ session_id: sessionId, team_id: teamId, ranking }, { onConflict: 'session_id,team_id' }));
}

export async function saveScore(cupId, userId, values) {
  unwrap(await supabase.from('auction_scores')
    .upsert({ cup_id: cupId, user_id: userId, ...values }, { onConflict: 'cup_id,user_id' }));
}

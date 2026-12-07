// 원두 경매 규칙 — 참가자 화면·운영 콘솔·큰 화면이 함께 쓰는 순수 함수 (DB 접근 없음)
//
// 규칙 요약 (맛 먼저)
//   · 원두 정체를 모른 채 세 자리 코드만 붙은 컵을 모두 맛보고 채점한다. 조별로 실제가 순위도 예측한다.
//   · 경매는 컵 코드로 한다. 조당 정확히 1개 낙찰, 낙찰받은 조는 더 입찰하지 않는다.
//   · 시작가에 아무도 안 부르면 유찰 → 그 컵은 사라진다(다시 나오지 않음).
//   · 앞쪽은 한 컵씩 공개 호가, 마지막 sim_lots개는 COE식 동시 경매(입찰마다 타이머 리셋).
//   · 베스트 컵 = 낙찰된 컵 중 전체 평균 점수 1위를 가져간 조.
//   · 베스트 딜 = 낙찰받은 컵의 전체 평균 점수 + 남은 크레딧 ÷ bonus_divisor (낙찰 못 받은 조는 제외).
//   · 감정가상 = 실제가 순위 예측 오차 합이 가장 작은 조, 동점이면 가장 비싼 원두를 맞힌 조.

export const PHASES = [
  { key: 'setup', label: '준비', desc: '운영진이 원두와 조를 준비하고 있어요.' },
  { key: 'tasting', label: '시음', desc: '원두 정체는 비밀이에요. 컵 코드만 보고 모든 컵을 맛보고 채점한 뒤, 조별로 실제 가격 순위를 예측해요.' },
  { key: 'auction', label: '경매', desc: '컵 코드로 경매해요. 조당 정확히 1개, 시작가에 아무도 안 부르면 그 컵은 사라져요.' },
  { key: 'reveal', label: '공개', desc: '평균 점수와 낙찰가를 놓고, 컵마다 원두 정체와 실제 가격을 하나씩 엽니다.' },
];

export function phaseIndex(phase) {
  return Math.max(0, PHASES.findIndex((p) => p.key === phase));
}

export function phaseInfo(phase) {
  return PHASES[phaseIndex(phase)];
}

export const SCORE_ITEMS = [
  { key: 'aroma', label: '향' },
  { key: 'acidity', label: '산미' },
  { key: 'sweetness', label: '단맛' },
  { key: 'body', label: '바디' },
  { key: 'overall', label: '전체' },
];
export const SCORE_MAX = 20;
export const SCORE_DEFAULT = 12;
export const SCORE_ANCHORS = [
  { value: 20, label: '인생 커피' },
  { value: 16, label: '인상적이다' },
  { value: 12, label: '평범한 카페 커피' },
  { value: 8, label: '결점이 느껴진다' },
];

export function anchorFor(value) {
  if (value == null) return '';
  return SCORE_ANCHORS.find((a) => value >= a.value)?.label ?? '마시기 힘들다';
}

export function scoreTotal(s) {
  return s ? SCORE_ITEMS.reduce((sum, i) => sum + s[i.key], 0) : null;
}

// 운영 콘솔의 "예시 7종 채우기" — 룰 문서의 예시 구성. 농장·고도 등은 실제 원두에 맞게 채운다.
export const EXAMPLE_LOTS = [
  { origin: '브라질', process: '내추럴' },
  { origin: '콜롬비아', process: '워시드' },
  { origin: '에티오피아 예가체프' },
  { origin: '과테말라 안티구아' },
  { origin: '코스타리카', process: '허니' },
  { origin: '케냐', variety: 'SL28' },
  { origin: '파나마', variety: '게이샤' },
];

export const LOT_FIELDS = [
  { key: 'origin', label: '국가·지역', required: true },
  { key: 'farm', label: '농장' },
  { key: 'variety', label: '품종' },
  { key: 'process', label: '가공 방식' },
  { key: 'altitude', label: '고도' },
  { key: 'roast_level', label: '로스팅 레벨' },
];

const CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
export function lotMark(no) {
  return CIRCLED[no - 1] ?? `${no}번`;
}

// "382번 컵" 또는 원두 정체를 볼 수 있으면 "382번 컵 · 브라질"
export function cupName(lot, info) {
  if (!lot) return '';
  return info ? `${lot.code}번 컵 · ${info.origin}` : `${lot.code}번 컵`;
}

export function credits(n) {
  return n == null ? '—' : Number(n).toLocaleString('ko-KR');
}

export function won(n) {
  return n == null ? '—' : `${Number(n).toLocaleString('ko-KR')}원`;
}

export function round1(n) {
  return Math.round(n * 10) / 10;
}

export const byCode = (a, b) => String(a.code).localeCompare(String(b.code));
const byOpened = (a, b) => (a.opened_order ?? 99) - (b.opened_order ?? 99) || byCode(a, b);
const bySort = (a, b) => (a.sort ?? 0) - (b.sort ?? 0) || String(a.name).localeCompare(String(b.name), 'ko');

export function sortTeams(teams) {
  return [...teams].sort(bySort);
}

// ───────────────────────── 경매 상태 ─────────────────────────

// 컵별 최고 호가 (입찰 기록에서)
export function highBids(bids) {
  const highs = new Map();
  for (const b of bids) {
    const cur = highs.get(b.lot_id);
    if (!cur || b.amount > cur.amount) highs.set(b.lot_id, b);
  }
  return highs;
}

export function auctionState({ session, teams, lots, bids }) {
  const won = new Map(lots.filter((l) => l.status === 'sold').map((l) => [l.winner_team_id, l]));
  const teamRows = sortTeams(teams).map((team) => {
    const lot = won.get(team.id) ?? null;
    const spent = lot?.price ?? 0;
    return { team, lot, spent, balance: session.budget - spent, eligible: !lot };
  });
  const teamById = new Map(teamRows.map((r) => [r.team.id, r]));
  const open = lots.filter((l) => l.status === 'open').sort(byOpened);
  const waiting = lots.filter((l) => l.status === 'waiting').sort(byCode);
  const closed = lots.filter((l) => l.status === 'sold' || l.status === 'unsold').sort(byOpened);
  const highs = highBids(bids);
  const leading = new Map();
  for (const lot of open) {
    const h = highs.get(lot.id);
    if (h) leading.set(h.team_id, lot.id);
  }
  const eligibleTeams = teamRows.filter((r) => r.eligible);

  let next;
  if (open.length) next = { kind: open.some((l) => l.round === 'sim') ? 'sim-running' : 'single-running' };
  else if (!waiting.length) next = { kind: 'finished' };
  else if (!eligibleTeams.length) next = { kind: 'no-bidders', count: waiting.length };
  else if (waiting.length <= session.sim_lots) next = { kind: 'sim', count: waiting.length };
  else next = { kind: 'single' };

  return {
    teams: teamRows,
    teamById,
    open,
    waiting,
    closed,
    highs,
    leading,
    eligibleTeams,
    next,
    openedCount: lots.filter((l) => l.opened_order != null).length,
    finished: next.kind === 'finished',
  };
}

export function minBid(session, high) {
  return high ? high.amount + session.bid_step : session.start_price;
}

// 입찰을 기록해도 되는지. 문제가 있으면 이유(문장), 없으면 null
export function bidError({ session, state, lot, teamId, amount }) {
  if (!lot || lot.status !== 'open') return '진행 중인 컵이 아니에요.';
  const row = state.teamById.get(teamId);
  if (!row) return '입찰한 조를 골라 주세요.';
  const name = row.team.name;
  if (!row.eligible) return `${name}: 이미 낙찰받은 조예요.`;
  if (!Number.isInteger(amount) || amount < 0) return '금액을 숫자로 입력해 주세요.';
  const high = state.highs.get(lot.id);
  if (high?.team_id === teamId) return `${name}: 이미 이 컵의 최고가예요.`;
  const min = minBid(session, high);
  if (amount < min) return `${credits(min)} 이상 불러야 해요.`;
  if ((amount - session.start_price) % session.bid_step !== 0) return `호가는 ${credits(session.bid_step)} 단위예요.`;
  if (amount > row.balance) return `${name}: 잔액 ${credits(row.balance)}을 넘어요.`;
  const leadingLot = state.leading.get(teamId);
  if (leadingLot && leadingLot !== lot.id) return `${name}: 다른 컵에서 최고가예요. 한 번에 한 컵만 이끌 수 있어요.`;
  return null;
}

// 망치를 내릴 때의 결과
export function closeOutcome(high) {
  return high
    ? { status: 'sold', winner_team_id: high.team_id, price: high.amount }
    : { status: 'unsold', winner_team_id: null, price: null };
}

export function pickRandom(list, rng = Math.random) {
  return list[Math.floor(rng() * list.length)];
}

// 남은 시간(초). offsetMs = 서버 시각 - 이 기기 시각
export function secondsLeft(endsAt, offsetMs = 0, now = Date.now()) {
  if (!endsAt) return null;
  return Math.max(0, Math.ceil((Date.parse(endsAt) - (now + offsetMs)) / 1000));
}

// ───────────────────────── 컵 코드 ─────────────────────────

export function shuffle(list, rng = Math.random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// 이미 쓴 코드(taken)와 겹치지 않는 세 자리 코드 n개. 가능하면 첫 자리도 서로 달라서 헷갈리지 않게
export function freshCodes(taken, n, rng = Math.random) {
  const used = new Set(taken);
  const usedFirst = new Set([...used].map((c) => String(c)[0]));
  const freeFirsts = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9].filter((d) => !usedFirst.has(String(d))), rng);
  const out = [];
  for (let guard = 0; out.length < n && guard < 20000; guard += 1) {
    const first = freeFirsts.length ? freeFirsts[0] : 1 + Math.floor(rng() * 9);
    const code = String(first * 100 + Math.floor(rng() * 100));
    if (used.has(code)) continue;
    used.add(code);
    out.push(code);
    if (freeFirsts.length) freeFirsts.shift();
  }
  return out;
}

// 시음 순서: 사람마다 시작 컵을 다르게 해서 한 방향으로 돈다
export function tastingOrder(lots, startIndex = 0) {
  const sorted = [...lots].sort(byCode);
  if (!sorted.length) return sorted;
  const k = ((startIndex % sorted.length) + sorted.length) % sorted.length;
  return [...sorted.slice(k), ...sorted.slice(0, k)];
}

// ───────────────────────── 공개·시상 ─────────────────────────

// 원두 정체·실제가를 여는 순서: 평균 점수가 낮은 컵부터, 점수 없는 컵은 맨 뒤
export function revealSequence({ lots, results }) {
  const score = new Map(results.map((r) => [r.lot_id, Number(r.score)]));
  return [...lots]
    .sort((a, b) => (score.get(a.id) ?? Infinity) - (score.get(b.id) ?? Infinity) || byCode(a, b))
    .map((l) => l.id);
}

// 값이 클수록 1위, 같은 값은 같은 순위(1, 2, 2, 4)
function competitionRank(items, value) {
  const sorted = [...items].sort((a, b) => value(b) - value(a));
  const rank = new Map();
  sorted.forEach((item, i) => {
    const prev = sorted[i - 1];
    rank.set(item.id, prev && value(prev) === value(item) ? rank.get(prev.id) : i + 1);
  });
  return rank;
}

function winnersBy(rows, key) {
  const scored = rows.filter((r) => r[key] != null);
  if (!scored.length) return [];
  const best = Math.max(...scored.map((r) => r[key]));
  return scored.filter((r) => r[key] === best).map((r) => r.team.id);
}

// 예측 순위 오차 합: |예측 순위 − 실제 순위|. 예측에서 빠진 컵은 꼴찌로 친다
export function appraisalError(ranking, lots, actualRank) {
  const ids = new Set(lots.map((l) => l.id));
  const order = ranking.filter((id) => ids.has(id));
  const predicted = new Map(order.map((id, i) => [id, i + 1]));
  return lots.reduce((sum, l) => sum + Math.abs((predicted.get(l.id) ?? lots.length) - actualRank.get(l.id)), 0);
}

export function computeResults({ session, teams, lots, info, results, predictions }) {
  const resultByLot = new Map(results.map((r) => [r.lot_id, r]));
  const infoByLot = new Map(info.map((i) => [i.lot_id, i]));
  const teamById = new Map(teams.map((t) => [t.id, t]));
  const scoreOf = (lot) => (resultByLot.has(lot.id) ? Number(resultByLot.get(lot.id).score) : null);

  const lotRows = lots.map((lot) => ({
    lot,
    info: infoByLot.get(lot.id) ?? null,
    team: lot.status === 'sold' ? teamById.get(lot.winner_team_id) ?? null : null,
    result: resultByLot.get(lot.id) ?? null,
    score: scoreOf(lot),
  }));

  const teamRows = sortTeams(teams).map((team) => {
    const lot = lots.find((l) => l.status === 'sold' && l.winner_team_id === team.id) ?? null;
    const spent = lot?.price ?? 0;
    const leftover = session.budget - spent;
    const bonus = lot ? round1(leftover / session.bonus_divisor) : 0;
    const score = lot ? scoreOf(lot) : null;
    return { team, lot, spent, leftover, bonus, score, deal: score == null ? null : round1(score + bonus) };
  });

  const allPriced = lots.length > 0 && lots.every((l) => infoByLot.get(l.id)?.retail_100g != null);
  let appraisal = null;
  if (allPriced) {
    const actualRank = competitionRank(lots, (l) => infoByLot.get(l.id).retail_100g);
    const rows = predictions
      .filter((p) => teamById.has(p.team_id))
      .map((p) => ({
        team: teamById.get(p.team_id),
        ranking: p.ranking,
        error: appraisalError(p.ranking, lots, actualRank),
        topHit: actualRank.get(p.ranking[0]) === 1,
      }))
      .sort((a, b) => a.error - b.error || Number(b.topHit) - Number(a.topHit) || bySort(a.team, b.team));
    let winners = [];
    if (rows.length) {
      const least = rows.filter((r) => r.error === rows[0].error);
      const hit = least.filter((r) => r.topHit);
      winners = (hit.length ? hit : least).map((r) => r.team.id);
    }
    appraisal = { rows, winners, actualRank };
  }

  return {
    lotRows,
    teamRows,
    bestCup: winnersBy(teamRows, 'score'),
    bestDeal: winnersBy(teamRows, 'deal'),
    appraisal,
    allPriced,
  };
}

// 감정 예측 화면의 시작 순서: 저장된 예측이 지금 컵들과 맞으면 그대로, 아니면 코드 순
export function initialRanking(lots, saved) {
  const ids = [...lots].sort(byCode).map((l) => l.id);
  if (saved?.length === ids.length && ids.every((id) => saved.includes(id))) return [...saved];
  return ids;
}

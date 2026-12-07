import { useEffect, useState } from 'react';
import { Check, Crown, Gavel, Timer } from 'lucide-react';
import { Card, cx } from '../ui.jsx';
import {
  PHASES, LOT_FIELDS, credits, lotMark, minBid, phaseIndex, secondsLeft,
} from '../../lib/auction.js';
import { formatDate, mmss } from '../../lib/format.js';

// ───────────────────────── 단계 표시 ─────────────────────────
export function PhaseSteps({ phase, big = false }) {
  const current = phaseIndex(phase);
  return (
    <ol className={cx('flex flex-wrap items-center gap-1 sm:gap-1.5', big ? 'text-base' : 'text-xs sm:text-sm')} aria-label="진행 단계">
      {PHASES.map((p, i) => (
        <li key={p.key} className="flex items-center gap-1.5">
          <span
            aria-current={i === current ? 'step' : undefined}
            className={cx(
              'inline-flex items-center gap-1 rounded-full px-2 py-1 font-semibold sm:px-2.5',
              i === current ? 'bg-accent text-white' : i < current ? 'bg-sunken text-ink-soft' : 'text-muted',
            )}
          >
            {i < current && <Check size={12} aria-hidden />}
            {p.label}
          </span>
          {i < PHASES.length - 1 && <span aria-hidden className="h-px w-1.5 bg-line-strong sm:w-3" />}
        </li>
      ))}
    </ol>
  );
}

// ───────────────────────── 로트(정보 카드) ─────────────────────────
export function LotStatus({ lot, teamName }) {
  const map = {
    waiting: { text: '대기', cls: 'bg-sunken text-muted' },
    open: { text: '경매 중', cls: 'bg-accent text-white' },
    sold: { text: teamName ? `낙찰 · ${teamName} ${credits(lot.price)}` : `낙찰 ${credits(lot.price)}`, cls: 'bg-ink text-paper' },
    unsold: { text: '유찰', cls: 'border border-line-strong text-ink-soft' },
  };
  const s = map[lot.status] ?? map.waiting;
  return <span className={cx('inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-semibold', s.cls)}>{s.text}</span>;
}

export function LotCard({ lot, teamName, showStatus = true, big = false, className, children }) {
  const fields = LOT_FIELDS.filter((f) => f.key !== 'origin' && lot[f.key]);
  return (
    <Card className={cx(big ? 'p-6' : 'p-4', className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className={cx('font-display leading-none text-accent', big ? 'text-4xl' : 'text-2xl')} aria-label={`${lot.no}번 로트`}>{lotMark(lot.no)}</p>
          <h3 className={cx('mt-1.5 font-bold leading-snug tracking-[-0.02em]', big ? 'text-3xl' : 'text-lg')}>{lot.origin}</h3>
        </div>
        {showStatus && <LotStatus lot={lot} teamName={teamName} />}
      </div>
      {(fields.length > 0 || lot.roasted_on) && (
        <dl className={cx('mt-3 grid grid-cols-2 gap-x-4 gap-y-2', big ? 'text-lg' : 'text-sm')}>
          {fields.map((f) => (
            <div key={f.key} className="min-w-0">
              <dt className={cx('text-muted', big ? 'text-sm' : 'text-xs')}>{f.label}</dt>
              <dd className="break-words font-semibold">{lot[f.key]}</dd>
            </div>
          ))}
          {lot.roasted_on && (
            <div>
              <dt className={cx('text-muted', big ? 'text-sm' : 'text-xs')}>로스팅일</dt>
              <dd className="font-semibold tnum">{formatDate(lot.roasted_on)}</dd>
            </div>
          )}
        </dl>
      )}
      {lot.note && <p className={cx('mt-3 leading-relaxed text-ink-soft', big ? 'text-base' : 'text-sm')}>{lot.note}</p>}
      {children}
    </Card>
  );
}

// ───────────────────────── 타이머 ─────────────────────────
export function useTicker(active, ms = 250) {
  const [, setNow] = useState(0);
  useEffect(() => {
    if (!active) return undefined;
    const iv = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(iv);
  }, [active, ms]);
}

export function Countdown({ endsAt, offset, big = false }) {
  useTicker(Boolean(endsAt));
  const left = secondsLeft(endsAt, offset);
  if (left == null) return <span className="text-muted">타이머 대기</span>;
  return (
    <span
      role="timer"
      aria-live="off"
      className={cx(
        'inline-flex items-center gap-2 font-display tnum leading-none',
        big ? 'text-7xl' : 'text-4xl',
        left === 0 ? 'text-accent' : left <= 10 ? 'text-accent' : 'text-ink',
      )}
    >
      <Timer size={big ? 44 : 26} aria-hidden className="shrink-0" />
      {left === 0 ? '마감' : mmss(left)}
    </span>
  );
}

// ───────────────────────── 진행 중인 로트 ─────────────────────────
export function LiveLots({ session, state, bids, offset, big = false, myTeamId, controls, simActions }) {
  const { open } = state;
  if (!open.length) return null;
  const sim = open.some((l) => l.round === 'sim');
  const teamName = (id) => state.teamById.get(id)?.team.name ?? '?';
  return (
    <section aria-label="진행 중인 로트" className="space-y-4">
      {sim && (
        <Card className={cx('flex flex-wrap items-center justify-between gap-4 border-accent/40', big ? 'p-6' : 'p-4')}>
          <div>
            <p className={cx('font-bold', big ? 'text-2xl' : 'text-base')}>동시 경매 · 남은 {open.length}개</p>
            <p className={cx('text-muted', big ? 'text-lg' : 'text-sm')}>
              어느 로트든 새 호가가 나오면 {session.sim_seconds}초로 돌아가요. 한 조는 한 번에 한 로트만 이끌 수 있어요.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Countdown endsAt={session.timer_ends_at} offset={offset} big={big} />
            {simActions}
          </div>
        </Card>
      )}
      <div className={cx('grid gap-4', open.length > 1 && 'lg:grid-cols-2')}>
        {open.map((lot) => {
          const high = state.highs.get(lot.id);
          const history = bids.filter((b) => b.lot_id === lot.id).sort((a, b) => b.amount - a.amount);
          const mine = high && myTeamId && high.team_id === myTeamId;
          return (
            <LotCard key={lot.id} lot={lot} big={big} showStatus={false} className={cx(mine && 'ring-2 ring-accent')}>
              <div className={cx('mt-4 rounded-2xl bg-sunken/70', big ? 'p-5' : 'p-4')}>
                <p className={cx('font-semibold text-muted', big ? 'text-lg' : 'text-xs')}>현재 최고가</p>
                {high ? (
                  <p className="mt-1 flex flex-wrap items-baseline gap-x-3">
                    <span className={cx('font-display tnum leading-none', big ? 'text-8xl' : 'text-5xl')}>{credits(high.amount)}</span>
                    <span className={cx('font-bold', big ? 'text-4xl' : 'text-xl', mine && 'text-accent')}>{teamName(high.team_id)}</span>
                  </p>
                ) : (
                  <p className={cx('mt-1 font-bold', big ? 'text-4xl' : 'text-xl')}>
                    아직 입찰 없음 <span className="font-normal text-muted">· 시작가 {credits(session.start_price)}</span>
                  </p>
                )}
                <p className={cx('mt-2 text-muted', big ? 'text-lg' : 'text-sm')}>
                  다음 호가는 <strong className="tnum text-ink">{credits(minBid(session, high))}</strong> 이상
                </p>
              </div>
              {history.length > 1 && (
                <ol className={cx('mt-3 flex flex-wrap gap-x-3 gap-y-1 text-muted', big ? 'text-lg' : 'text-sm')} aria-label="입찰 기록">
                  {history.slice(1, 6).map((b) => (
                    <li key={b.id} className="tnum">{teamName(b.team_id)} {credits(b.amount)}</li>
                  ))}
                </ol>
              )}
              {controls?.(lot, high)}
            </LotCard>
          );
        })}
      </div>
    </section>
  );
}

// ───────────────────────── 조별 현황 ─────────────────────────
export function TeamBoard({ state, entries, myTeamId, finished = false, big = false, session }) {
  const members = (teamId) => entries.filter((e) => e.team_id === teamId).map((e) => e.name);
  return (
    <Card className="overflow-hidden">
      <table className={cx('w-full text-left', big ? 'text-xl' : 'text-sm')}>
        <caption className="sr-only">조별 낙찰 현황</caption>
        <thead className={cx('border-b border-line text-muted', big ? 'text-base' : 'text-xs')}>
          <tr>
            <th scope="col" className="px-3 py-2.5 font-semibold sm:px-4">조</th>
            <th scope="col" className="px-3 py-2.5 font-semibold sm:px-4">낙찰</th>
            <th scope="col" className="px-3 py-2.5 text-right font-semibold sm:px-4">잔액</th>
          </tr>
        </thead>
        <tbody>
          {state.teams.map(({ team, lot, balance }) => (
            <tr key={team.id} className={cx('border-b border-line last:border-0', team.id === myTeamId && 'bg-accent-soft')}>
              <th scope="row" className="whitespace-nowrap px-3 py-3 align-top font-bold sm:px-4">
                {team.name}
                {team.id === myTeamId && <span className="block text-xs font-semibold text-accent">우리 조</span>}
                {members(team.id).length > 0 && (
                  <span className={cx('block whitespace-normal font-normal text-muted', big ? 'text-base' : 'text-xs')}>{members(team.id).join(', ')}</span>
                )}
              </th>
              <td className="px-3 py-3 align-top sm:px-4">
                {lot ? (
                  <span className="font-semibold">
                    {lotMark(lot.no)} {lot.origin} <span className="tnum text-muted">· {credits(lot.price)}</span>
                  </span>
                ) : finished ? (
                  <span className="font-semibold text-accent">{session?.penalty_label ?? '벌칙 원두'}</span>
                ) : (
                  <span className="text-muted">—</span>
                )}
              </td>
              <td className="whitespace-nowrap px-3 py-3 text-right align-top font-semibold tnum sm:px-4">{credits(balance)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

export function ClosedLots({ state, big = false }) {
  if (!state.closed.length) return null;
  const teamName = (id) => state.teamById.get(id)?.team.name ?? '?';
  return (
    <section aria-label="끝난 로트">
      <h2 className={cx('mb-2 font-bold', big ? 'text-2xl' : 'text-base')}>끝난 로트</h2>
      <ol className="flex flex-wrap gap-2">
        {state.closed.map((lot) => (
          <li
            key={lot.id}
            className={cx(
              'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5',
              big ? 'text-lg' : 'text-sm',
              lot.status === 'sold' ? 'border-ink bg-ink text-paper' : 'border-line-strong text-muted line-through decoration-1',
            )}
          >
            {lot.status === 'sold' && <Gavel size={big ? 18 : 14} aria-hidden />}
            <span className="font-semibold">{lotMark(lot.no)} {lot.origin}</span>
            {lot.status === 'sold' ? <span className="tnum">· {teamName(lot.winner_team_id)} {credits(lot.price)}</span> : <span className="sr-only">유찰</span>}
          </li>
        ))}
      </ol>
    </section>
  );
}

// ───────────────────────── 규칙 요약 ─────────────────────────
export function RulesCard({ session, lotCount, teamCount }) {
  const rows = [
    ['예산', `조당 ${credits(session.budget)} 크레딧`],
    ['시작가 · 호가', `${credits(session.start_price)}부터 ${credits(session.bid_step)} 단위`],
    ['낙찰', `조당 정확히 1개. 못 받으면 ${session.penalty_label}`],
    ['유찰', '시작가에 아무도 안 부르면 그 로트는 사라져요'],
    ['진행', session.sim_lots > 0
      ? `한 로트씩 공개 호가 → 마지막 ${session.sim_lots}개는 동시 경매(${session.sim_seconds}초)`
      : '한 로트씩 공개 호가'],
    ['평가 컵', `조별 ${teamCount}잔 + 유찰 컵 1잔, 자기 조 컵은 채점 안 함`],
    ['베스트 딜', `컵 점수 + 남은 크레딧 ÷ ${session.bonus_divisor} (벌칙 원두 조는 보너스 없음)`],
    ['감정가상', `${lotCount}개 로트의 실제가 순위 예측 오차가 가장 작은 조`],
  ];
  return (
    <Card className="p-4 sm:p-5">
      <h2 className="text-base font-bold">규칙</h2>
      <dl className="mt-3 grid gap-x-6 gap-y-2.5 text-sm sm:grid-cols-[7rem_1fr]">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="font-semibold text-muted">{k}</dt>
            <dd className="text-ink">{v}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

export function AwardBadge({ children }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-crema/25 px-2 py-0.5 text-xs font-bold text-accent-strong">
      <Crown size={12} aria-hidden /> {children}
    </span>
  );
}

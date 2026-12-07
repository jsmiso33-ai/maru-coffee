import { Crown, EyeOff } from 'lucide-react';
import { Card, cx } from '../ui.jsx';
import { AwardBadge } from './AuctionBits.jsx';
import { CUP_KIND, computeResults, credits, lotMark, won } from '../../lib/auction.js';

// 공개 단계 화이트보드: 컵 점수 순위 + 낙찰가 + 실제가(공개된 것만) + 시상
// adminView: 운영 콘솔 미리보기 — 아직 안 연 실제가와 시상도 흐리게 보여 준다
export default function RevealBoard({ data, big = false, adminView = false }) {
  const { session, teams, lots, cups, cupResults, prices, predictions } = data;
  const results = computeResults({ session, teams, lots, cups, cupResults, prices, predictions });
  const priceByLot = new Map(prices.map((p) => [p.lot_id, p.retail_100g]));
  const rows = [...results.cupRows].sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.cup.code.localeCompare(b.cup.code));
  const cupLotIds = new Set(cups.map((c) => c.lot_id).filter(Boolean));
  const leftovers = lots.filter((l) => !cupLotIds.has(l.id)).sort((a, b) => a.no - b.no);
  const revealed = lots.filter((l) => l.price_revealed).length;
  const unsoldRank = rows.findIndex((r) => r.cup.kind === 'unsold') + 1;
  const showAwards = session.awards_revealed || adminView;

  const priceCell = (lot) => {
    if (!lot) return null;
    const price = priceByLot.get(lot.id);
    if (lot.price_revealed && price != null) return <span className="font-bold tnum">{won(price)}</span>;
    if (adminView && price != null) {
      return (
        <span className="inline-flex items-center gap-1 text-muted tnum" title="아직 공개 전">
          <EyeOff size={13} aria-hidden /> {won(price)}
        </span>
      );
    }
    return <span className="font-display text-muted" aria-label="아직 공개 전">?</span>;
  };

  const text = big ? 'text-xl' : 'text-sm';
  return (
    <div className="space-y-5">
      <Card className="overflow-x-auto">
        <table className={cx('w-full min-w-[40rem] text-left', text)}>
          <caption className={cx('px-4 pt-4 text-left font-bold', big ? 'text-2xl' : 'text-base')}>
            블라인드 컵 결과 <span className="font-normal text-muted">· 실제가 공개 {revealed}/{lots.length}</span>
          </caption>
          <thead className={cx('border-b border-line text-muted', big ? 'text-base' : 'text-xs')}>
            <tr>
              <th scope="col" className="px-4 py-2.5 font-semibold">순위</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">컵</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">원두</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">조</th>
              <th scope="col" className="px-3 py-2.5 text-right font-semibold">낙찰가</th>
              <th scope="col" className="px-3 py-2.5 text-right font-semibold">컵 점수</th>
              <th scope="col" className="px-4 py-2.5 text-right font-semibold">실제가 (100g)</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const { cup, lot, team, result } = r;
              return (
                <tr key={cup.id} className={cx('border-b border-line last:border-0', cup.kind === 'unsold' && 'bg-accent-soft/60')}>
                  <td className="px-4 py-3 font-display tnum">{r.score == null ? '—' : i + 1}</td>
                  <td className="px-3 py-3 font-display tnum">{cup.code}</td>
                  <td className="px-3 py-3">
                    <span className="font-semibold">
                      {lot ? `${lotMark(lot.no)} ${lot.origin}` : session.penalty_label}
                    </span>
                    {result && !big && (
                      <span className="block text-xs text-muted tnum">
                        향 {result.aroma} · 산미 {result.acidity} · 단맛 {result.sweetness} · 바디 {result.body} · 전체 {result.overall}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    {cup.kind === 'unsold' ? <span className="font-semibold text-accent">{CUP_KIND.unsold}</span> : team?.name}
                    {cup.kind === 'penalty' && <span className="ml-1 text-xs text-muted">(벌칙)</span>}
                  </td>
                  <td className="px-3 py-3 text-right tnum">{cup.kind === 'lot' ? credits(lot?.price) : '—'}</td>
                  <td className="px-3 py-3 text-right">
                    <span className={cx('font-display tnum', big ? 'text-3xl' : 'text-lg')}>{r.score ?? '—'}</span>
                    {result && <span className="block text-xs text-muted">{result.raters}명</span>}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {cup.kind === 'penalty'
                      ? (session.penalty_price != null ? <span className="tnum">{won(session.penalty_price)}</span> : '—')
                      : priceCell(lot)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {leftovers.length > 0 && (
          <div className={cx('border-t border-line px-4 py-3', text)}>
            <p className="font-semibold text-muted">컵으로 내리지 않은 로트</p>
            <ul className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1">
              {leftovers.map((lot) => (
                <li key={lot.id}>
                  {lotMark(lot.no)} {lot.origin} {lot.status === 'unsold' ? <span className="text-muted">(유찰)</span> : null} · {priceCell(lot)}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      {unsoldRank > 0 && unsoldRank <= 2 && rows[unsoldRank - 1].score != null && (
        <p className={cx('rounded-2xl bg-ink px-4 py-3 font-semibold text-paper', big ? 'text-2xl' : 'text-sm')}>
          아무도 사지 않은 원두가 {unsoldRank}위예요.
        </p>
      )}

      {showAwards && <Awards results={results} session={session} big={big} preview={adminView && !session.awards_revealed} />}
    </div>
  );
}

function Awards({ results, session, big, preview }) {
  const name = (row) => row.team.name;
  const deals = [...results.teamRows].sort((a, b) => (b.deal ?? -1) - (a.deal ?? -1));
  const bestCupRows = results.teamRows.filter((r) => results.bestCup.includes(r.team.id));
  const text = big ? 'text-xl' : 'text-sm';
  return (
    <section aria-label="시상" className={cx('space-y-4', preview && 'opacity-70')}>
      <h2 className={cx('flex items-center gap-2 font-bold', big ? 'text-3xl' : 'text-lg')}>
        <Crown size={big ? 28 : 20} className="text-crema" aria-hidden /> 시상
        {preview && <span className="text-sm font-normal text-muted">(운영진 미리보기 — 아직 공개 전)</span>}
      </h2>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="p-4 sm:p-5">
          <h3 className={cx('font-bold', big && 'text-2xl')}>베스트 컵</h3>
          <p className={cx('text-muted', big ? 'text-base' : 'text-xs')}>조별 컵 중 점수 1위, 순수하게 맛만</p>
          {bestCupRows.length ? bestCupRows.map((r) => (
            <p key={r.team.id} className={cx('mt-3', text)}>
              <span className={cx('font-bold', big ? 'text-3xl' : 'text-2xl')}>{name(r)}</span>
              <span className="block text-muted">
                {r.lot ? `${lotMark(r.lot.no)} ${r.lot.origin}` : session.penalty_label} · <span className="tnum">{r.score}점</span>
              </span>
            </p>
          )) : <p className="mt-3 text-sm text-muted">점수가 아직 없어요.</p>}
        </Card>

        <Card className="p-4 sm:p-5 lg:col-span-2">
          <h3 className={cx('font-bold', big && 'text-2xl')}>베스트 딜</h3>
          <p className={cx('text-muted', big ? 'text-base' : 'text-xs')}>컵 점수 + 남은 크레딧 ÷ {session.bonus_divisor} · 벌칙 원두 조는 보너스 없음</p>
          <table className={cx('mt-2 w-full text-left', text)}>
            <thead className={cx('text-muted', big ? 'text-base' : 'text-xs')}>
              <tr>
                <th scope="col" className="py-1.5 font-semibold">조</th>
                <th scope="col" className="py-1.5 text-right font-semibold">컵 점수</th>
                <th scope="col" className="py-1.5 text-right font-semibold">남은 크레딧</th>
                <th scope="col" className="py-1.5 text-right font-semibold">보너스</th>
                <th scope="col" className="py-1.5 text-right font-semibold">최종</th>
              </tr>
            </thead>
            <tbody>
              {deals.map((r) => (
                <tr key={r.team.id} className="border-t border-line">
                  <th scope="row" className="py-2 font-semibold">
                    {name(r)} {results.bestDeal.includes(r.team.id) && <AwardBadge>베스트 딜</AwardBadge>}
                  </th>
                  <td className="py-2 text-right tnum">{r.score ?? '—'}</td>
                  <td className="py-2 text-right tnum">{r.penalty ? <span className="text-muted">벌칙</span> : credits(r.leftover)}</td>
                  <td className="py-2 text-right tnum">+{r.bonus}</td>
                  <td className="py-2 text-right font-bold tnum">{r.deal ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card className="p-4 sm:p-5 lg:col-span-3">
          <h3 className={cx('font-bold', big && 'text-2xl')}>감정가상</h3>
          <p className={cx('text-muted', big ? 'text-base' : 'text-xs')}>실제가 순위 예측 오차 합이 가장 작은 조 · 동점이면 가장 비싼 로트를 맞힌 조</p>
          {!results.appraisal ? (
            <p className="mt-3 text-sm text-muted">실제가를 모두 공개하면 계산돼요.</p>
          ) : !results.appraisal.rows.length ? (
            <p className="mt-3 text-sm text-muted">제출된 예측이 없어요.</p>
          ) : (
            <ul className={cx('mt-3 flex flex-wrap gap-3', text)}>
              {results.appraisal.rows.map((r) => (
                <li key={r.team.id} className="rounded-xl border border-line px-3 py-2">
                  <span className="font-bold">{r.team.name}</span>{' '}
                  <span className="tnum">오차 {r.error}</span>
                  {r.topHit && <span className="text-muted"> · 1위 적중</span>}
                  {results.appraisal.winners.includes(r.team.id) && <> <AwardBadge>감정가상</AwardBadge></>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </section>
  );
}

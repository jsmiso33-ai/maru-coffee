import { Crown, EyeOff } from 'lucide-react';
import { Card, cx } from '../ui.jsx';
import { AwardBadge } from './AuctionBits.jsx';
import { computeResults, credits, won } from '../../lib/auction.js';

// 공개 단계 화이트보드: 평균 점수 순위 + 낙찰가 + 원두 정체·실제가(연 컵만) + 시상
// adminView: 운영 콘솔 미리보기 — 아직 안 연 정체·실제가와 시상도 흐리게 보여 준다
export default function RevealBoard({ data, big = false, adminView = false }) {
  const { session, teams, lots, info, results, predictions } = data;
  const res = computeResults({ session, teams, lots, info, results, predictions });
  const rows = [...res.lotRows].sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || Number(a.lot.code) - Number(b.lot.code));
  const revealedCount = lots.filter((l) => l.revealed).length;
  const unsoldTop = rows.slice(0, 2).findIndex((r) => r.lot.status === 'unsold' && r.score != null);
  const showAwards = session.awards_revealed || adminView;

  // 원두 정체·실제가 칸: 연 컵은 그대로, 운영진 미리보기는 흐리게, 그 외는 물음표
  const hidden = (row, children) => {
    if (row.lot.revealed && row.info) return children;
    if (adminView && row.info) {
      return (
        <span className="inline-flex items-center gap-1 text-muted" title="아직 공개 전">
          <EyeOff size={13} aria-hidden /> {children}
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
            블라인드 시음 결과 <span className="font-normal text-muted">· 정체 공개 {revealedCount}/{lots.length}</span>
          </caption>
          <thead className={cx('border-b border-line text-muted', big ? 'text-base' : 'text-xs')}>
            <tr>
              <th scope="col" className="px-4 py-2.5 font-semibold">순위</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">컵</th>
              <th scope="col" className="px-3 py-2.5 text-right font-semibold">평균 점수</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">낙찰</th>
              <th scope="col" className="px-3 py-2.5 text-right font-semibold">낙찰가</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">원두</th>
              <th scope="col" className="px-4 py-2.5 text-right font-semibold">실제가 (100g)</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.lot.id} className={cx('border-b border-line last:border-0', r.lot.status === 'unsold' && 'bg-accent-soft/60')}>
                <td className="px-4 py-3 font-display tnum">{r.score == null ? '—' : rows.filter((o) => o.score != null && o.score > r.score).length + 1}</td>
                <td className="px-3 py-3 font-display tnum">{r.lot.code}번</td>
                <td className="px-3 py-3 text-right">
                  <span className={cx('font-display tnum', big ? 'text-3xl' : 'text-lg')}>{r.score ?? '—'}</span>
                  {r.result && <span className="block text-xs text-muted">{r.result.raters}명</span>}
                </td>
                <td className="px-3 py-3">
                  {r.lot.status === 'sold'
                    ? <span className="font-semibold">{r.team?.name}</span>
                    : <span className="font-semibold text-accent">{r.lot.status === 'unsold' ? '유찰' : '—'}</span>}
                </td>
                <td className="px-3 py-3 text-right tnum">{r.lot.status === 'sold' ? credits(r.lot.price) : '—'}</td>
                <td className="px-3 py-3">
                  {hidden(r, (
                    <span>
                      <span className="font-semibold">{r.info?.origin}</span>
                      {r.info && (r.info.variety || r.info.process) && !big && (
                        <span className="block text-xs text-muted">{[r.info.variety, r.info.process].filter(Boolean).join(' · ')}</span>
                      )}
                    </span>
                  ))}
                </td>
                <td className="px-4 py-3 text-right">
                  {hidden(r, <span className="font-bold tnum">{won(r.info?.retail_100g)}</span>)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {unsoldTop >= 0 && (
        <p className={cx('rounded-2xl bg-ink px-4 py-3 font-semibold text-paper', big ? 'text-2xl' : 'text-sm')}>
          아무도 사지 않은 컵이 평균 점수 {unsoldTop + 1}위예요.
        </p>
      )}

      {showAwards && <Awards res={res} session={session} big={big} preview={adminView && !session.awards_revealed} />}
    </div>
  );
}

function Awards({ res, session, big, preview }) {
  const deals = [...res.teamRows].sort((a, b) => (b.deal ?? -1) - (a.deal ?? -1));
  const bestCupRows = res.teamRows.filter((r) => res.bestCup.includes(r.team.id));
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
          <p className={cx('text-muted', big ? 'text-base' : 'text-xs')}>낙찰된 컵 중 평균 점수 1위를 가져간 조</p>
          {bestCupRows.length ? bestCupRows.map((r) => (
            <p key={r.team.id} className={cx('mt-3', text)}>
              <span className={cx('font-bold', big ? 'text-3xl' : 'text-2xl')}>{r.team.name}</span>
              <span className="block text-muted">
                <span className="font-display tnum">{r.lot.code}</span>번 컵 · <span className="tnum">{r.score}점</span>
              </span>
            </p>
          )) : <p className="mt-3 text-sm text-muted">점수가 아직 없어요.</p>}
        </Card>

        <Card className="p-4 sm:p-5 lg:col-span-2">
          <h3 className={cx('font-bold', big && 'text-2xl')}>베스트 딜</h3>
          <p className={cx('text-muted', big ? 'text-base' : 'text-xs')}>평균 점수 + 남은 크레딧 ÷ {session.bonus_divisor} · 낙찰 못 받은 조는 제외</p>
          <table className={cx('mt-2 w-full text-left', text)}>
            <thead className={cx('text-muted', big ? 'text-base' : 'text-xs')}>
              <tr>
                <th scope="col" className="py-1.5 font-semibold">조</th>
                <th scope="col" className="py-1.5 text-right font-semibold">평균 점수</th>
                <th scope="col" className="py-1.5 text-right font-semibold">남은 크레딧</th>
                <th scope="col" className="py-1.5 text-right font-semibold">보너스</th>
                <th scope="col" className="py-1.5 text-right font-semibold">최종</th>
              </tr>
            </thead>
            <tbody>
              {deals.map((r) => (
                <tr key={r.team.id} className="border-t border-line">
                  <th scope="row" className="py-2 font-semibold">
                    {r.team.name} {res.bestDeal.includes(r.team.id) && <AwardBadge>베스트 딜</AwardBadge>}
                  </th>
                  <td className="py-2 text-right tnum">{r.score ?? '—'}</td>
                  <td className="py-2 text-right tnum">{r.lot ? credits(r.leftover) : <span className="text-muted">낙찰 없음</span>}</td>
                  <td className="py-2 text-right tnum">{r.lot ? `+${r.bonus}` : '—'}</td>
                  <td className="py-2 text-right font-bold tnum">{r.deal ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card className="p-4 sm:p-5 lg:col-span-3">
          <h3 className={cx('font-bold', big && 'text-2xl')}>감정가상</h3>
          <p className={cx('text-muted', big ? 'text-base' : 'text-xs')}>맛만 보고 매긴 실제가 순위의 오차 합이 가장 작은 조 · 동점이면 가장 비싼 원두를 맞힌 조</p>
          {!res.appraisal ? (
            <p className="mt-3 text-sm text-muted">모든 컵의 실제가가 공개되면 계산돼요.</p>
          ) : !res.appraisal.rows.length ? (
            <p className="mt-3 text-sm text-muted">제출된 예측이 없어요.</p>
          ) : (
            <ul className={cx('mt-3 flex flex-wrap gap-3', text)}>
              {res.appraisal.rows.map((r) => (
                <li key={r.team.id} className="rounded-xl border border-line px-3 py-2">
                  <span className="font-bold">{r.team.name}</span>{' '}
                  <span className="tnum">오차 {r.error}</span>
                  {r.topHit && <span className="text-muted"> · 1위 적중</span>}
                  {res.appraisal.winners.includes(r.team.id) && <> <AwardBadge>감정가상</AwardBadge></>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </section>
  );
}

import { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { Button, Card, cx } from '../ui.jsx';
import { initialRanking, scoreTotal } from '../../lib/auction.js';
import { savePrediction } from '../../lib/auctionDb.js';

// 감정가상: 맛만 보고 실제 소매가가 비싼 순서대로 정렬. 같은 조 누구든 저장할 수 있고 마지막 저장이 조의 예측이 된다
export default function PredictionForm({ session, lots, saved, entries, teamId, locked, myScores, onSaved }) {
  const [order, setOrder] = useState(() => initialRanking(lots, saved?.ranking));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lotById = new Map(lots.map((l) => [l.id, l]));
  const dirty = !saved || order.join() !== saved.ranking.join();
  const savedBy = saved && entries.find((e) => e.user_id === saved.updated_by)?.name;

  const move = (i, dir) => {
    const j = i + dir;
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j], next[i]];
    setOrder(next);
  };

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      await savePrediction(session.id, teamId, order);
      onSaved?.();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="p-4 sm:p-5">
      <h2 className="text-lg font-bold">감정 예측</h2>
      <p className="mt-1 text-sm leading-relaxed text-muted">
        {locked
          ? '경매가 시작돼 잠겼어요. 공개 단계에서 실제 순위와 비교해요.'
          : '맛만 보고, 실제 소매가(100g)가 비쌀 것 같은 컵부터 위에서 아래로 정렬하세요. 조원 누구든 저장할 수 있고, 마지막 저장이 우리 조 예측이 돼요. 경매가 시작되면 잠겨요.'}
      </p>
      {saved
        ? <p className="mt-2 text-xs font-semibold text-ok">저장됨{savedBy ? ` · ${savedBy}` : ''}</p>
        : <p className="mt-2 text-xs font-semibold text-accent">아직 제출 안 함</p>}
      <ol className="mt-4 space-y-2">
        {order.map((id, i) => {
          const lot = lotById.get(id);
          if (!lot) return null;
          const mine = myScores?.get(id);
          return (
            <li key={id} className="flex items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2">
              <span className={cx('w-10 shrink-0 font-display text-lg tnum', i === 0 ? 'text-accent' : 'text-ink-soft')}>
                {i + 1}위
              </span>
              <span className="min-w-0 flex-1">
                <span className="font-display text-xl tnum">{lot.code}번 컵</span>
                <span className="block text-xs text-muted tnum">{mine ? `내 점수 ${scoreTotal(mine)}` : '아직 채점 안 함'}</span>
              </span>
              {!locked && (
                <span className="flex shrink-0 gap-1">
                  <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`${lot.code}번 컵 한 칸 위로`} className="grid size-10 place-items-center rounded-lg bg-sunken text-ink-soft hover:bg-line disabled:opacity-30">
                    <ChevronUp size={18} />
                  </button>
                  <button type="button" onClick={() => move(i, 1)} disabled={i === order.length - 1} aria-label={`${lot.code}번 컵 한 칸 아래로`} className="grid size-10 place-items-center rounded-lg bg-sunken text-ink-soft hover:bg-line disabled:opacity-30">
                    <ChevronDown size={18} />
                  </button>
                </span>
              )}
            </li>
          );
        })}
      </ol>
      {order.length > 1 && <p className="mt-2 text-xs text-muted">위가 가장 비쌀 것 같은 컵 · 아래가 가장 쌀 것 같은 컵</p>}
      {error && <p className="mt-3 text-sm text-accent" role="alert">{error}</p>}
      {!locked && (
        <Button className="mt-4 w-full" onClick={save} disabled={busy || !dirty}>
          {busy ? '저장 중…' : dirty ? '우리 조 예측 저장' : '저장됨'}
        </Button>
      )}
    </Card>
  );
}

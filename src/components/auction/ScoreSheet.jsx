import { useState } from 'react';
import { Check, Minus, Plus } from 'lucide-react';
import { Button, Card, cx } from '../ui.jsx';
import { SCORE_ANCHORS, SCORE_DEFAULT, SCORE_ITEMS, SCORE_MAX, anchorFor, tastingOrder } from '../../lib/auction.js';
import { saveScore } from '../../lib/auctionDb.js';

export function ScoreAnchors({ big = false }) {
  return (
    <ul className={cx('flex flex-wrap gap-2', big ? 'text-xl' : 'text-xs sm:text-sm')} aria-label="채점 기준">
      {SCORE_ANCHORS.map((a) => (
        <li key={a.value} className="rounded-full border border-line bg-surface px-3 py-1">
          <strong className="tnum">{a.value}</strong> <span className="text-ink-soft">{a.label}</span>
        </li>
      ))}
    </ul>
  );
}

// 참가자 채점표: 모든 컵을 다섯 항목(0~20)으로. startIndex로 사람마다 시작 컵을 다르게 한다
export default function ScoreSheet({ sessionId, lots, scores, userId, startIndex = 0, locked = false, onSaved }) {
  const mine = new Map(scores.filter((s) => s.user_id === userId).map((s) => [s.lot_id, s]));
  const order = tastingOrder(lots, startIndex);
  const done = order.filter((l) => mine.has(l.id)).length;
  return (
    <section aria-label="채점표" className="space-y-4">
      <Card className="space-y-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-bold">채점표</h2>
          <p className="text-sm font-semibold tnum" aria-live="polite">
            {done}/{order.length}잔 저장
          </p>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-sunken" aria-hidden>
          <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${order.length ? (done / order.length) * 100 : 0}%` }} />
        </div>
        {order.length > 0 && !locked && (
          <p className="text-sm text-ink-soft">
            <strong className="font-display text-base tnum">{order[0].code}</strong>번 컵부터 아래 순서대로 마셔요. 사람마다 시작 컵이 달라요.
          </p>
        )}
        <p className="text-sm text-muted">
          {locked ? '경매가 시작돼 채점이 잠겼어요. 경매 중에 내 점수를 참고하세요.' : '항목마다 0~20점. 채점 전에 기준을 맞춰 두세요.'}
        </p>
        <ScoreAnchors />
      </Card>
      {!order.length && <p className="text-sm text-muted">컵이 준비되면 여기에 컵 번호가 나타나요.</p>}
      <div className="grid gap-4 md:grid-cols-2">
        {order.map((lot) => (
          <CupScoreCard
            key={`${lot.id}-${mine.get(lot.id)?.updated_at ?? 'new'}`}
            sessionId={sessionId}
            lot={lot}
            saved={mine.get(lot.id) ?? null}
            userId={userId}
            locked={locked}
            onSaved={onSaved}
          />
        ))}
      </div>
    </section>
  );
}

function CupScoreCard({ sessionId, lot, saved, userId, locked, onSaved }) {
  const [values, setValues] = useState(() => Object.fromEntries(SCORE_ITEMS.map((i) => [i.key, saved?.[i.key] ?? SCORE_DEFAULT])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const total = SCORE_ITEMS.reduce((s, i) => s + values[i.key], 0);
  const dirty = !saved || SCORE_ITEMS.some((i) => values[i.key] !== saved[i.key]);
  const set = (key, v) => setValues((cur) => ({ ...cur, [key]: Math.max(0, Math.min(SCORE_MAX, v)) }));

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      await saveScore(sessionId, lot.id, userId, values);
      onSaved?.();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const status = locked
    ? (saved ? <span className="text-ink-soft">저장된 점수</span> : <span className="text-muted">채점 안 함</span>)
    : saved && !dirty
      ? <span className="inline-flex items-center gap-1 text-ok"><Check size={15} aria-hidden /> 저장됨</span>
      : saved ? <span className="text-accent">바꾼 점수는 아직 저장 전</span> : <span className="text-muted">아직 저장 안 함</span>;

  return (
    <Card className={cx('p-4 sm:p-5', saved && !dirty && 'border-ok/50')}>
      <div className="flex items-start justify-between gap-3">
        <h3 className="font-display text-4xl leading-none tnum" aria-label={`${lot.code}번 컵`}>{lot.code}<span className="ml-1 font-sans text-base font-semibold text-muted">번 컵</span></h3>
        <p className="text-right">
          <span className="font-display text-3xl tnum">{locked && !saved ? '—' : total}</span><span className="text-sm text-muted">/100</span>
          <span className="block text-xs font-semibold">{status}</span>
        </p>
      </div>
      <fieldset disabled={locked || busy} className="mt-4 space-y-3">
        <legend className="sr-only">{lot.code}번 컵 항목별 점수</legend>
        {SCORE_ITEMS.map((item) => {
          const id = `score-${lot.id}-${item.key}`;
          const v = values[item.key];
          return (
            <div key={item.key}>
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <label htmlFor={id} className="font-bold">{item.label}</label>
                <span className="text-xs text-muted">{anchorFor(v)}</span>
              </div>
              <div className="mt-1 flex items-center gap-2">
                <button type="button" onClick={() => set(item.key, v - 1)} aria-label={`${item.label} 1점 내리기`} className="grid size-10 shrink-0 place-items-center rounded-lg bg-sunken text-ink-soft hover:bg-line disabled:opacity-50">
                  <Minus size={16} />
                </button>
                <input
                  id={id}
                  type="range"
                  min={0}
                  max={SCORE_MAX}
                  step={1}
                  value={v}
                  onChange={(e) => set(item.key, Number(e.target.value))}
                  className="h-10 w-full min-w-0 cursor-pointer accent-[var(--color-accent)]"
                  aria-valuetext={`${v}점, ${anchorFor(v)}`}
                />
                <button type="button" onClick={() => set(item.key, v + 1)} aria-label={`${item.label} 1점 올리기`} className="grid size-10 shrink-0 place-items-center rounded-lg bg-sunken text-ink-soft hover:bg-line disabled:opacity-50">
                  <Plus size={16} />
                </button>
                <output htmlFor={id} className="w-8 shrink-0 text-right font-display text-xl tnum">{v}</output>
              </div>
            </div>
          );
        })}
      </fieldset>
      {error && <p className="mt-3 text-sm text-accent" role="alert">{error}</p>}
      {!locked && (
        <Button className="mt-4 w-full" variant={dirty ? 'primary' : 'outline'} onClick={save} disabled={busy || !dirty}>
          {busy ? '저장 중…' : saved ? (dirty ? '바꾼 점수 저장' : '저장됨') : '이 컵 점수 저장'}
        </Button>
      )}
    </Card>
  );
}

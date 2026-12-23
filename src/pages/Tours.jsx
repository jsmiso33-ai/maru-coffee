import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ArrowLeft, CalendarCheck, Check, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { confirmTour, deleteTour, getTour, listTours, saveTourPicks, useAsync } from '../lib/db.js';
import { useAuth } from '../lib/auth.jsx';
import { daysUntil, formatClock, formatDay } from '../lib/format.js';
import { shareUrl } from '../lib/share.js';
import { goingOn, nextSlot, slotDay, slotLabel } from '../lib/tours.js';
import MemberGate from '../components/MemberGate.jsx';
import NaverMapButton from '../components/NaverMapButton.jsx';
import ShareButton from '../components/ShareButton.jsx';
import { TourRow, TourStatus } from '../components/TourBits.jsx';
import { Avatar, Button, Card, Notice, PageHeader, Spinner, cx } from '../components/ui.jsx';
import { NotFound } from './NotFound.jsx';

const CafeMap = lazy(() => import('../components/CafeMap.jsx'));

// /cafes/tours — 목록, /cafes/tours/?id=… — 투어 하나 (주소를 그대로 공유해도 미리보기가 뜨도록 ?id= 를 쓴다)
export default function Tours() {
  const [params] = useSearchParams();
  const id = params.get('id');
  return (
    <MemberGate what="카페 투어를 보려면">
      {id ? <TourDetail key={id} id={id} /> : <TourList />}
    </MemberGate>
  );
}

function TourList() {
  const { data, loading, error } = useAsync(listTours, []);
  const open = (data ?? []).filter((t) => !t.past).sort((a, b) => nextSlot(a).localeCompare(nextSlot(b)));
  const past = (data ?? []).filter((t) => t.past).sort((a, b) => nextSlot(b).localeCompare(nextSlot(a)));

  return (
    <div className="mx-auto max-w-3xl">
      <BackLink to="/cafes">카페 지도</BackLink>
      <PageHeader
        eyebrow="Café Tour" title="카페 투어"
        action={!error && <Button to="/cafes/tours/new"><Plus size={18} /> 투어 열기</Button>}
      >
        가고 싶은 카페와 후보 날짜를 올리면, 갈 수 있는 날을 모아 같이 가요.
      </PageHeader>
      {error && <Notice tone="accent">{error}</Notice>}
      {loading ? <Spinner /> : !error && (
        <div className="space-y-8">
          {open.length ? (
            <ul className="space-y-2.5">{open.map((t) => <li key={t.id}><TourRow tour={t} /></li>)}</ul>
          ) : (
            <Card className="px-6 py-12 text-center">
              <p className="font-semibold">모집 중인 투어가 없어요</p>
              <p className="mt-1 text-sm text-muted">가 보고 싶은 카페를 골라 첫 투어를 열어 보세요.</p>
              <Button to="/cafes/tours/new" size="sm" variant="outline" className="mt-4"><Plus size={15} /> 투어 열기</Button>
            </Card>
          )}
          {past.length > 0 && (
            <section>
              <h2 className="mb-3 text-lg font-bold">지난 투어</h2>
              <ul className="space-y-2.5">{past.map((t) => <li key={t.id}><TourRow tour={t} /></li>)}</ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
}

function TourDetail({ id }) {
  const { data: tour, loading, error, reload } = useAsync(() => getTour(id), [id]);
  useEffect(() => { window.scrollTo(0, 0); }, []);
  if (loading && !tour) return <Spinner />;
  if (error) return <Notice tone="accent">{error}</Notice>;
  if (!tour) return <NotFound what="투어" />;
  return <TourView tour={tour} reload={reload} />;
}

function TourView({ tour, reload }) {
  const navigate = useNavigate();
  const { user, isAdmin, displayName, avatar } = useAuth();
  const [myPicks, setMyPicks] = useState(null); // 방금 누른 선택. 저장을 기다리지 않고 바로 보여 준다
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');

  const isHost = user?.id === tour.user_id;
  const saved = tour.people.find((p) => p.user_id === user?.id);
  const picks = (myPicks ?? saved?.picks ?? []).filter((p) => tour.slots.includes(p));
  const me = { user_id: user?.id, author_name: saved?.author_name ?? displayName, author_avatar: saved?.author_avatar ?? avatar, picks };
  const people = isHost || !myPicks ? tour.people : saved ? tour.people.map((p) => (p === saved ? me : p)) : [...tour.people, me];

  // 답을 누를 때마다 투어를 다시 읽는데, 카페가 그대로면 지도는 다시 그리지 않는다
  const stopKey = tour.cafes.map((c) => c.id).join();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const mapCafes = useMemo(() => tour.cafes, [stopKey]);

  const run = async (action) => {
    setBusy(true);
    setError('');
    try {
      await action();
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (slot) => {
    const next = picks.includes(slot) ? picks.filter((p) => p !== slot) : [...picks, slot];
    setMyPicks(next);
    if (await run(() => saveTourPicks(tour.id, next))) reload();
    else setMyPicks(picks);
  };
  const confirm = async (slot) => { if (await run(() => confirmTour(tour.id, slot))) reload(); };
  const remove = async () => { if (await run(() => deleteTour(tour.id))) navigate('/cafes/tours', { replace: true }); };

  const shareText = tour.confirmed
    ? `[MARU 카페 투어] ${tour.title}\n${slotLabel(tour.confirmed)}에 같이 가요.`
    : `[MARU 카페 투어] ${tour.title}\n갈 수 있는 날을 골라 주세요.`;

  return (
    <article className="mx-auto max-w-3xl">
      <BackLink to="/cafes/tours">카페 투어</BackLink>
      <TourStatus tour={tour} />
      <h1 className="mt-3 text-3xl font-bold leading-tight tracking-tight sm:text-4xl">{tour.title}</h1>
      <p className="mt-3 flex items-center gap-2 text-sm text-muted">
        <Avatar name={tour.author_name} src={tour.author_avatar} size={24} /> {tour.author_name} 님이 열었어요
      </p>
      {tour.memo && <p className="mt-4 whitespace-pre-line leading-relaxed text-ink-soft">{tour.memo}</p>}

      <div className="mt-6">
        {tour.confirmed
          ? <ConfirmedDay tour={tour} people={people} isHost={isHost} going={picks.includes(tour.confirmed)} busy={busy} onToggle={toggle} onReopen={() => confirm(null)} />
          : <SlotPicker tour={tour} people={people} isHost={isHost} picks={picks} busy={busy} onToggle={toggle} onConfirm={confirm} />}
        {error && <p role="alert" className="mt-3 text-sm text-accent">{error}</p>}
      </div>

      {!tour.past && (
        <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-3">
          <ShareButton url={shareUrl('cafes/tours', tour.id)} text={shareText} className="w-full sm:w-auto" />
          {tour.waiting.length > 0 && (
            <p className="min-w-0 flex-1 basis-60 text-sm text-muted">
              이 카페를 찜한 <strong className="font-semibold text-ink-soft">{tour.waiting.join(', ')}</strong> 님은 아직 답이 없어요.
            </p>
          )}
        </div>
      )}

      <section className="mt-10" aria-labelledby="stops-title">
        <h2 id="stops-title" className="mb-3 text-xl font-bold tracking-tight">들를 카페</h2>
        {tour.cafes.length ? (
          <>
            <ol className="mb-4 space-y-2.5">
              {tour.cafes.map((c, i) => (
                <li key={c.id}>
                  <Card className="flex flex-wrap items-center gap-3 p-4">
                    <span className="grid size-7 shrink-0 place-items-center rounded-full bg-ink font-display text-sm text-paper">{i + 1}</span>
                    <Link to={`/cafes/${c.id}`} className="min-w-0 flex-1 basis-40 hover:text-accent">
                      <span className="block truncate font-bold">{c.name}</span>
                      <span className="block truncate text-sm text-muted">{c.address || c.region}</span>
                    </Link>
                    {tour.past && tour.confirmed
                      ? <Button to={`/cafes/${c.id}/review`} size="sm" variant="accent"><Star size={15} /> 후기 남기기</Button>
                      : <NaverMapButton cafe={c} />}
                  </Card>
                </li>
              ))}
            </ol>
            <Suspense fallback={<div className="h-64 animate-pulse rounded-[var(--radius-card)] bg-sunken" />}>
              <CafeMap cafes={mapCafes} className="h-64" />
            </Suspense>
          </>
        ) : (
          <Card className="px-6 py-8 text-center text-sm text-muted">골랐던 카페가 지도에서 지워졌어요.</Card>
        )}
      </section>

      {(isHost || isAdmin) && (
        <div className="mt-8 flex flex-wrap items-center justify-end gap-2 border-t border-line pt-5">
          {confirming ? (
            <>
              <span className="text-sm text-ink-soft">투어를 삭제할까요? 모인 답도 함께 지워져요.</span>
              <Button variant="ghost" size="sm" onClick={() => setConfirming(false)} disabled={busy}>취소</Button>
              <Button variant="accent" size="sm" onClick={remove} disabled={busy}>삭제</Button>
            </>
          ) : (
            <>
              <Button variant="danger" size="sm" onClick={() => setConfirming(true)}><Trash2 size={15} /> 삭제</Button>
              {isHost && <Button variant="outline" size="sm" to={`/cafes/tours/${tour.id}/edit`}><Pencil size={15} /> 수정</Button>}
            </>
          )}
        </div>
      )}
    </article>
  );
}

function SlotPicker({ tour, people, isHost, picks, busy, onToggle, onConfirm }) {
  const counts = tour.slots.map((s) => goingOn(people, s).length);
  const best = Math.max(...counts);
  const title = tour.past ? '후보 날짜가 모두 지났어요'
    : !isHost ? '갈 수 있는 날을 모두 눌러 주세요'
    : people.length > 1 ? '모인 답을 보고 날짜를 확정해 주세요' : '링크를 보내 갈 수 있는 날을 물어보세요';

  return (
    <section aria-labelledby="slots-title">
      <h2 id="slots-title" className="text-lg font-bold">{title}</h2>
      {tour.past && <p className="mt-1 text-sm text-muted">{isHost ? '아래 수정에서 새 날짜를 올릴 수 있어요.' : '투어를 연 사람이 새 날짜를 올리면 다시 고를 수 있어요.'}</p>}
      <ul className="mt-3 space-y-2">
        {tour.slots.map((slot, i) => {
          const gone = daysUntil(slotDay(slot)) < 0;
          const on = picks.includes(slot);
          const names = goingOn(people, slot).map((p) => p.author_name).join(', ');
          const body = (
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-bold">{formatDay(slotDay(slot))}</span>
                <span className="text-sm">{formatClock(slot.slice(11))}</span>
                {best > 1 && counts[i] === best && !gone && <span className="text-xs font-bold text-accent">가장 많아요</span>}
              </span>
              <span className="mt-0.5 block text-sm text-muted"><span className="tnum">{counts[i]}명</span> · {names}</span>
            </span>
          );
          return (
            <li key={slot} className={cx('rounded-[var(--radius-card)] border bg-surface', on && !isHost ? 'border-accent' : 'border-line', gone && 'opacity-55')}>
              {isHost ? (
                <div className="flex items-center gap-3 p-4">
                  {body}
                  {!gone && <Button size="sm" variant="outline" className="shrink-0" disabled={busy} onClick={() => onConfirm(slot)} aria-label={`${slotLabel(slot)}로 확정`}>이날로 확정</Button>}
                </div>
              ) : (
                <button type="button" aria-pressed={on} disabled={busy || gone} onClick={() => onToggle(slot)} className="flex w-full items-center gap-3 rounded-[inherit] p-4 text-left">
                  <span aria-hidden className={cx('grid size-6 shrink-0 place-items-center rounded-full border transition-colors', on ? 'border-accent bg-accent text-white' : 'border-line-strong')}>
                    {on && <Check size={15} strokeWidth={3} />}
                  </span>
                  {body}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ConfirmedDay({ tour, people, isHost, going, busy, onToggle, onReopen }) {
  const names = goingOn(people, tour.confirmed).map((p) => p.author_name);
  return (
    <section aria-label="확정된 날짜" className="rounded-[var(--radius-card)] bg-ink p-6 text-paper">
      <p className="flex items-center gap-1.5 text-sm font-semibold text-crema"><CalendarCheck size={16} aria-hidden /> {tour.past ? '다녀온 날' : '이날 만나요'}</p>
      <p className="mt-2 text-2xl font-bold sm:text-3xl">{slotLabel(tour.confirmed)}</p>
      <p className="mt-2 text-paper/80"><span className="tnum">{names.length}명</span> · {names.join(', ')}</p>
      {!tour.past && (isHost ? (
        tour.slots.length > 1 && (
          <button type="button" disabled={busy} onClick={onReopen} className="-mb-2 mt-3 min-h-11 text-sm font-semibold text-paper/75 underline underline-offset-4 hover:text-paper disabled:opacity-50">날짜 다시 고르기</button>
        )
      ) : (
        <button
          type="button"
          aria-pressed={going}
          disabled={busy}
          onClick={() => onToggle(tour.confirmed)}
          className={cx('mt-5 inline-flex h-11 items-center gap-2 rounded-lg px-5 font-semibold transition-colors', going ? 'border border-paper/50 hover:bg-paper/10' : 'bg-paper text-ink hover:bg-sunken')}
        >
          {going ? <><Check size={17} /> 같이 가요</> : '나도 갈래요'}
        </button>
      ))}
    </section>
  );
}

function BackLink({ to, children }) {
  return (
    <Link to={to} className="mb-6 inline-flex items-center gap-1 text-sm font-semibold text-muted hover:text-ink">
      <ArrowLeft size={16} /> {children}
    </Link>
  );
}

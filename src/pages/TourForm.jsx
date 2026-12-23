import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { ArrowLeft, Plus, X } from 'lucide-react';
import { getTour, listCafes, saveTour } from '../lib/db.js';
import { useAuth } from '../lib/auth.jsx';
import { daysUntil, toDateKey, todayKey } from '../lib/format.js';
import { MAX_SLOTS, MAX_STOPS, tourPath } from '../lib/tours.js';
import MemberGate from '../components/MemberGate.jsx';
import { WishCount } from '../components/TourBits.jsx';
import { Button, Card, Label, Notice, Spinner, cx } from '../components/ui.jsx';
import { NotFound } from './NotFound.jsx';

// 휴대폰은 칸을 누르면 바로 선택 창이 떠서 아이콘이 필요 없다. 좁은 화면에서 시간이 잘리지 않게 숨긴다
const SLOT_FIELD = 'field px-2 sm:px-2.5 max-sm:[&::-webkit-calendar-picker-indicator]:hidden';

export default function TourForm() {
  return (
    <MemberGate what="카페 투어를 열려면">
      <TourFormInner />
    </MemberGate>
  );
}

// 처음 보여 줄 후보: 다가오는 토·일 오후 2시
function weekendSlots() {
  const sat = new Date();
  sat.setDate(sat.getDate() + ((6 - sat.getDay() + 7) % 7 || 7));
  const sun = new Date(sat);
  sun.setDate(sat.getDate() + 1);
  return [sat, sun].map((d) => ({ date: toDateKey(d), time: '14:00' }));
}

function TourFormInner() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [cafes, setCafes] = useState(null);
  const [form, setForm] = useState(null); // { cafeIds, slots: [{ date, time }], memo }
  const [pinned, setPinned] = useState([]); // 처음부터 골라져 있던 카페는 목록 맨 위에
  const [query, setQuery] = useState('');
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const requested = params.get('cafe');
  useEffect(() => {
    let alive = true;
    Promise.all([listCafes(), id ? getTour(id) : null]).then(([list, tour]) => {
      if (!alive) return;
      if (id && tour?.user_id !== user?.id) return setNotFound(true);
      const cafeIds = tour ? tour.cafes.map((c) => c.id) : list.filter((c) => c.id === requested).map((c) => c.id);
      setCafes(list);
      setPinned(cafeIds);
      setForm({
        cafeIds,
        slots: tour ? tour.slots.map((s) => ({ date: s.slice(0, 10), time: s.slice(11) })) : weekendSlots(),
        memo: tour?.memo ?? '',
      });
    }).catch((e) => alive && setLoadError(e.message));
    return () => { alive = false; };
  }, [id, requested, user?.id]);

  // 찜이 많은 카페부터
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (cafes ?? [])
      .filter((c) => !q || `${c.name} ${c.region} ${c.address ?? ''}`.toLowerCase().includes(q))
      .sort((a, b) => pinned.includes(b.id) - pinned.includes(a.id) || b.wishCount - a.wishCount || a.name.localeCompare(b.name, 'ko'));
  }, [cafes, query, pinned]);

  if (notFound) return <NotFound what="투어" />;
  if (loadError) return <Notice tone="accent">{loadError}</Notice>;
  if (!form) return <Spinner />;

  const { cafeIds, slots } = form;
  const full = cafeIds.length >= MAX_STOPS;
  const toggleCafe = (cafeId) => setForm((f) => ({
    ...f, cafeIds: f.cafeIds.includes(cafeId) ? f.cafeIds.filter((x) => x !== cafeId) : [...f.cafeIds, cafeId],
  }));
  const setSlot = (i, key, value) => setForm((f) => ({ ...f, slots: f.slots.map((s, j) => (j === i ? { ...s, [key]: value } : s)) }));
  // 새 후보는 마지막 후보 다음 날 같은 시각으로
  const addSlot = () => setForm((f) => {
    const last = f.slots.at(-1);
    const [y, m, d] = (last.date || todayKey()).split('-').map(Number);
    return { ...f, slots: [...f.slots, { date: toDateKey(new Date(y, m - 1, d + 1)), time: last.time || '14:00' }] };
  });

  const cafeError = !cafeIds.length && '카페를 한 곳 이상 골라 주세요.';
  const slotError = slots.some((s) => !s.date || !s.time)
    ? '날짜와 시간을 모두 골라 주세요.'
    : slots.every((s) => daysUntil(s.date) < 0) && '오늘 이후 날짜를 하나 이상 넣어 주세요.';

  const submit = async (e) => {
    e.preventDefault();
    setTouched(true);
    if (cafeError || slotError) {
      document.getElementById(cafeError ? 'tour-cafes' : 'tour-slots')?.scrollIntoView({ block: 'center' });
      return;
    }
    setSaving(true);
    setError('');
    try {
      const saved = await saveTour({ cafeIds, slots: slots.map((s) => `${s.date}T${s.time}`), memo: form.memo }, id);
      navigate(tourPath(saved), { replace: true });
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="mx-auto max-w-3xl">
      <Link to={id ? tourPath(id) : '/cafes/tours'} className="mb-6 inline-flex items-center gap-1 text-sm font-semibold text-muted hover:text-ink">
        <ArrowLeft size={16} /> 카페 투어
      </Link>
      <h1 className="mb-6 text-3xl font-bold tracking-tight">{id ? '투어 수정' : '카페 투어 열기'}</h1>

      <div className="space-y-5">
        <Card className="p-5 sm:p-6">
          <fieldset id="tour-cafes">
            <legend className="text-lg font-bold">어디로 갈까요</legend>
            <p className="mt-1 text-sm text-muted">들를 순서대로 최대 {MAX_STOPS}곳까지 골라요. 찜이 많은 카페가 위에 있어요.</p>
            {cafes.length > 8 && (
              <input value={query} onChange={(e) => setQuery(e.target.value)} className="field mt-4" placeholder="카페 이름이나 지역으로 찾기" aria-label="카페 찾기" />
            )}
            <ul className="mt-3 max-h-88 space-y-1.5 overflow-y-auto">
              {shown.map((c) => {
                const order = cafeIds.indexOf(c.id) + 1;
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      aria-pressed={order > 0}
                      disabled={!order && full}
                      onClick={() => toggleCafe(c.id)}
                      className={cx('flex min-h-14 w-full items-center gap-3 rounded-xl border px-3.5 py-2 text-left transition-colors disabled:opacity-45', order ? 'border-accent bg-accent-soft' : 'border-line hover:border-line-strong')}
                    >
                      <span aria-hidden className={cx('grid size-6 shrink-0 place-items-center rounded-full border text-xs font-bold tnum', order ? 'border-accent bg-accent text-white' : 'border-line-strong')}>{order || ''}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold">{c.name}</span>
                        <span className="block truncate text-xs text-muted">{c.region}{c.wishCount > 0 && ` · ${c.wishes.map((w) => w.author_name).join(', ')} 님이 찜했어요`}</span>
                      </span>
                      <WishCount count={c.wishCount} />
                    </button>
                  </li>
                );
              })}
            </ul>
            {!shown.length && <p className="mt-3 text-sm text-muted">{cafes.length ? '찾는 카페가 없어요.' : '아직 지도에 카페가 없어요.'}</p>}
            {touched && cafeError && <p className="mt-2 text-sm text-accent">{cafeError}</p>}
            <p className="mt-3 text-sm text-muted">목록에 없나요? <Link to="/cafes/new" className="font-semibold text-ink underline underline-offset-2">카페를 먼저 추가해 주세요</Link></p>
          </fieldset>
        </Card>

        <Card className="p-5 sm:p-6">
          <fieldset id="tour-slots">
            <legend className="text-lg font-bold">언제가 좋을까요</legend>
            <p className="mt-1 text-sm text-muted">후보를 여러 개 올리면 부원들이 갈 수 있는 날을 골라요. 하나만 올리면 그날로 확정돼요.</p>
            <ol className="mt-4 space-y-2">
              {slots.map((s, i) => (
                <li key={i} className="grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_2.25rem] items-center gap-1.5 sm:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_2.75rem] sm:gap-2">
                  <input type="date" value={s.date} min={id ? undefined : todayKey()} onChange={(e) => setSlot(i, 'date', e.target.value)} className={SLOT_FIELD} aria-label={`${i + 1}번 후보 날짜`} aria-invalid={touched && !s.date} />
                  <input type="time" step={600} value={s.time} onChange={(e) => setSlot(i, 'time', e.target.value)} className={SLOT_FIELD} aria-label={`${i + 1}번 후보 시간`} aria-invalid={touched && !s.time} />
                  <button type="button" disabled={slots.length === 1} onClick={() => setForm((f) => ({ ...f, slots: f.slots.filter((_, j) => j !== i) }))} aria-label={`${i + 1}번 후보 빼기`} className="grid h-11 place-items-center rounded-full text-muted hover:bg-sunken hover:text-accent disabled:opacity-30">
                    <X size={16} />
                  </button>
                </li>
              ))}
            </ol>
            {touched && slotError && <p className="mt-2 text-sm text-accent">{slotError}</p>}
            <Button variant="outline" size="sm" className="mt-3" onClick={addSlot} disabled={slots.length >= MAX_SLOTS}><Plus size={15} /> 후보 추가</Button>
          </fieldset>
        </Card>

        <Card className="p-5 sm:p-6">
          <Label htmlFor="memo" hint="선택">한마디</Label>
          <textarea id="memo" value={form.memo} onChange={(e) => setForm((f) => ({ ...f, memo: e.target.value }))} rows={3} maxLength={500} className="field resize-y leading-relaxed" placeholder="예: 안암역 2번 출구에서 만나서 같이 가요" />
        </Card>
      </div>

      {error && <div className="mt-5"><Notice tone="accent">{error}</Notice></div>}

      <div className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-10 mt-6 flex justify-end md:bottom-4">
        <div className="flex gap-2 rounded-full border border-line bg-surface/95 p-1.5 shadow-[var(--shadow-card)] backdrop-blur">
          <Button variant="ghost" onClick={() => navigate(-1)} disabled={saving}>취소</Button>
          <button type="submit" disabled={saving} className="inline-flex h-11 items-center rounded-full bg-accent px-6 font-semibold text-white hover:bg-accent-strong disabled:opacity-50">
            {saving ? '저장 중…' : id ? '수정 완료' : '투어 열기'}
          </button>
        </div>
      </div>
    </form>
  );
}

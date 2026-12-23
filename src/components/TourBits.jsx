import { Link } from 'react-router';
import { ChevronRight, Heart, UsersRound } from 'lucide-react';
import { listTours, useAsync } from '../lib/db.js';
import { useAuth } from '../lib/auth.jsx';
import { formatDay, parseDateKey } from '../lib/format.js';
import { goingOn, nextSlot, slotDay, slotLabel, tourPath } from '../lib/tours.js';
import { DDay } from './ActivityBits.jsx';
import { Button, cx } from './ui.jsx';

// 아직 안 지난 투어를 가까운 날짜순으로. 로그인 전이거나 불러오지 못하면 빈 목록
export function useOpenTours() {
  const { user } = useAuth();
  const { data } = useAsync(() => (user ? listTours() : Promise.resolve([])), [user?.id]);
  return (data ?? []).filter((t) => !t.past).sort((a, b) => nextSlot(a).localeCompare(nextSlot(b)));
}

export function TourStatus({ tour }) {
  const label = tour.past ? '지난 투어' : tour.confirmed ? '날짜 확정' : '날짜 고르는 중';
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <span className={cx('rounded-full px-2.5 py-0.5 text-xs font-semibold', tour.confirmed && !tour.past ? 'bg-ink text-paper' : 'bg-sunken text-ink-soft')}>{label}</span>
      {tour.confirmed && !tour.past && <DDay date={slotDay(tour.confirmed)} />}
    </span>
  );
}

// 카페 지도·홈에 놓는 한 줄 안내. hideEmpty: 모집 중인 투어가 없으면 아예 숨긴다
export function TourBar({ hideEmpty = false, className }) {
  const tours = useOpenTours();
  const [first] = tours;
  if (!first && hideEmpty) return null;
  return (
    <Link
      to={tours.length === 1 ? tourPath(first.id) : '/cafes/tours'}
      className={cx('group flex min-h-14 min-w-0 items-center gap-3 rounded-[var(--radius-card)] border border-line bg-surface px-4 py-2.5 transition-colors hover:border-line-strong', className)}
    >
      <UsersRound size={20} className="shrink-0 text-accent" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block font-bold group-hover:text-accent">
          카페 투어{tours.length > 0 && <span className="ml-1.5 text-sm text-accent tnum">{tours.length}</span>}
        </span>
        <span className="block truncate text-sm text-muted">
          {first ? `${first.title} · ${first.confirmed ? slotLabel(first.confirmed) : '갈 수 있는 날을 골라 주세요'}` : '같이 갈 사람을 모으고 날짜를 맞춰요'}
        </span>
      </span>
      <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
    </Link>
  );
}

// 카페 상세: 이 카페에 가는 투어가 있으면 그리로, 없으면 새로 열기
export function CafeTourLink({ cafeId }) {
  const tour = useOpenTours().find((t) => t.cafes.some((c) => c.id === cafeId));
  return tour ? (
    <Button to={tourPath(tour.id)} size="sm"><UsersRound size={15} /> 모집 중인 투어 보기</Button>
  ) : (
    <Button to={`/cafes/tours/new?cafe=${cafeId}`} size="sm" variant="outline"><UsersRound size={15} /> 같이 갈 사람 모으기</Button>
  );
}

// 목록 한 줄: 왼쪽 날짜(확정 전이면 후보 개수) + 카페 이름·참여 인원
export function TourRow({ tour }) {
  const date = tour.confirmed && parseDateKey(slotDay(tour.confirmed));
  const count = tour.confirmed ? goingOn(tour.people, tour.confirmed).length : tour.people.filter((p) => p.picks.length).length;
  return (
    <Link to={tourPath(tour.id)} className="group flex items-center gap-4 rounded-2xl border border-line bg-surface p-4 transition-colors hover:border-line-strong">
      <span className={cx('grid w-14 shrink-0 place-items-center rounded-xl py-2 text-center', date && !tour.past ? 'bg-ink text-paper' : 'bg-sunken text-ink-soft')}>
        <span className="text-[0.7rem] font-semibold opacity-75">{date ? `${date.getMonth() + 1}월` : '후보'}</span>
        <span className="font-display text-2xl leading-none tnum">{date ? date.getDate() : tour.slots.length}</span>
      </span>
      <span className="min-w-0 flex-1">
        <TourStatus tour={tour} />
        <span className="mt-1.5 block truncate font-bold group-hover:text-accent">{tour.title}</span>
        <span className="mt-0.5 block truncate text-sm text-muted">
          {tour.author_name} · {count}명{!tour.confirmed && ` · ${formatDay(slotDay(tour.slots[0]))}${tour.slots.length > 1 ? '부터' : ''}`}
        </span>
      </span>
    </Link>
  );
}

export function WishCount({ count }) {
  if (!count) return null;
  return <span className="inline-flex shrink-0 items-center gap-1 text-xs text-accent tnum"><Heart size={12} fill="currentColor" aria-hidden /> {count}</span>;
}

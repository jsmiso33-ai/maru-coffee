import { daysUntil, formatClock, formatDay } from './format.js';

// 카페 투어 화면에서 쓰는 계산. 날짜 후보(slot)는 'YYYY-MM-DDTHH:MM' 한국 시각 문자열로 다룬다.
export const MAX_SLOTS = 6;
export const MAX_STOPS = 4;

const toSlot = (v) => v.replace(' ', 'T').slice(0, 16);
export const slotDay = (slot) => slot.slice(0, 10);
export const slotLabel = (slot) => `${formatDay(slotDay(slot))} ${formatClock(slot.slice(11))}`;

export const tourPath = (id) => `/cafes/tours/?id=${id}`;

// DB 한 줄 → 화면용. 연 사람은 모든 후보 날짜에 갈 수 있는 것으로 본다.
export function shapeTour(row) {
  const slots = row.slots.map(toSlot).sort();
  const cafes = [...(row.stops ?? [])].sort((a, b) => a.sort - b.sort).map((s) => s.cafe).filter(Boolean);
  const guests = (row.votes ?? [])
    .filter((v) => v.user_id !== row.user_id)
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map((v) => ({ ...v, picks: v.picks.map(toSlot).filter((p) => slots.includes(p)) }));
  const host = { user_id: row.user_id, author_name: row.author_name, author_avatar: row.author_avatar, picks: slots };
  const answered = new Set([host, ...guests].map((p) => p.user_id));
  const waiting = new Map(); // 카페를 찜했지만 아직 답이 없는 부원
  cafes.forEach((c) => c.wishes?.forEach((w) => { if (!answered.has(w.user_id)) waiting.set(w.user_id, w.author_name); }));

  const confirmed = row.confirmed_slot ? toSlot(row.confirmed_slot) : null;
  return {
    ...row,
    slots,
    cafes,
    confirmed,
    people: [host, ...guests],
    waiting: [...waiting.values()],
    title: tourTitle(cafes),
    past: daysUntil(slotDay(confirmed ?? slots.at(-1))) < 0,
  };
}

function tourTitle(cafes) {
  if (!cafes.length) return '카페 투어';
  return cafes.length <= 2 ? cafes.map((c) => c.name).join(' · ') : `${cafes[0].name} 외 ${cafes.length - 1}곳`;
}

export const goingOn = (people, slot) => people.filter((p) => p.picks.includes(slot));

// 다음에 볼 날짜: 확정한 날, 없으면 아직 안 지난 가장 빠른 후보
export function nextSlot(tour) {
  return tour.confirmed ?? tour.slots.find((s) => daysUntil(slotDay(s)) >= 0) ?? tour.slots.at(-1);
}

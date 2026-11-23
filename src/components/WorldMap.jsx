import { useEffect, useMemo, useRef, useState } from 'react';
import { geoContains, geoNaturalEarth1, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import { ZoomOut } from 'lucide-react';
import { COFFEE_ORIGINS, originById } from '../data/origins.js';
import { cx } from './ui.jsx';

const W = 960;
const H = 400;
const TROPIC = 23.44;
const COFFEE_IDS = new Set(COFFEE_ORIGINS.map((o) => o.id));
const FULL = { x: 0, y: 0, w: W, h: H };
const MAX_ZOOM = 10;
const MAX_NEAR = 6;

// 누른 곳 주변 몇 px(화면 기준)까지 그 나라를 누른 걸로 볼지. 손가락은 마우스보다 넓게 닿는다.
//   near  : 이 안에 닿는 나라는 모두 후보
//   sure  : 한 나라 안쪽으로 이만큼 들어가 눌렀으면 그 나라를 확실히 누른 것
//           (경계에서 이만큼 안쪽이면 큰 나라라도 헷갈리는 후보로 친다)
//   small : 화면에서 이보다 작은 나라는 near 안에만 들어와도 후보 (작은 나라 끌어당기기)
//   tiny / tinyPull : 확실히 누른 나라가 있어도, 이보다 작은 나라가 tinyPull 안에 있으면 같이 후보
const REACH = {
  touch: { near: 14, sure: 4.5, small: 28, tiny: 7, tinyPull: 8 },
  mouse: { near: 5, sure: 1.6, small: 10, tiny: 4, tinyPull: 3 },
};
// 누른 점 둘레를 살펴보는 고리 (near에 대한 비율). 두 번째 고리가 sure를 막 넘는다
const RINGS = [0.18, 0.33, 0.57, 1];

// 지도 데이터(약 100KB)는 지도가 처음 보일 때 한 번만 받는다
let atlasPromise = null;
function loadCountries() {
  atlasPromise ??= import('world-atlas/countries-110m.json').then((m) => {
    const topo = m.default ?? m;
    return feature(topo, topo.objects.countries).features;
  });
  return atlasPromise;
}

// 커피 벨트 주변(멕시코~파푸아뉴기니, 남위 35°~북위 40°)만 잘라 크게 보여 준다
const projection = geoNaturalEarth1().fitSize([W, H], {
  type: 'MultiPoint',
  coordinates: [[-118, -35], [158, -35], [-118, 40], [158, 40]],
});
const path = geoPath(projection);

// (px, py) 둘레 r 안에 닿는 산지 나라 — 가까운 순. d는 경계까지 대략의 거리(지도 단위)
// centerId: 누른 점이 들어 있는 산지 나라, depth: 그 나라 경계에서 안쪽으로 얼마나 들어가 눌렀는지
function nearbyCountries(list, px, py, r) {
  const box = list.filter(({ b }) => px >= b[0][0] - r && px <= b[1][0] + r && py >= b[0][1] - r && py <= b[1][1] + r);
  if (!box.length) return { found: [], centerId: null, depth: 0 };
  const inside = (x, y) => {
    const ll = projection.invert([x, y]);
    if (!ll || !Number.isFinite(ll[0]) || !Number.isFinite(ll[1])) return [];
    return box.filter((c) => geoContains(c.f, ll)).map((c) => c.id);
  };
  const hits = new Map();
  const centerId = inside(px, py)[0] ?? null;
  if (centerId) hits.set(centerId, 0);
  let depth = centerId ? r : 0;
  let prev = 0;
  for (const f of RINGS) {
    const d = r * f;
    let ringInside = true;
    for (let i = 0; i < 16; i++) {
      const a = ((i + f) / 16) * Math.PI * 2;
      const ids = inside(px + Math.cos(a) * d, py + Math.sin(a) * d);
      if (centerId && !ids.includes(centerId)) ringInside = false;
      for (const id of ids) if (!hits.has(id)) hits.set(id, d);
    }
    if (centerId && !ringInside && depth === r) depth = prev;
    prev = d;
  }
  // 점만 한 나라(자메이카 등)는 표본 사이로 빠질 수 있어 중심점 거리도 본다
  for (const c of box) {
    const d = Math.hypot(c.c[0] - px, c.c[1] - py);
    if (!hits.has(c.id) && d <= r) hits.set(c.id, d);
  }
  const found = [...hits]
    .map(([id, d]) => {
      const c = box.find((x) => x.id === id);
      return { id, d, size: c.size, cd: Math.hypot(c.c[0] - px, c.c[1] - py) };
    })
    .sort((a, b) => a.d - b.d || a.cd - b.cd);
  return { found, centerId, depth };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * counts     : Map(국가 id → 노트 수) — 있으면 진하기로 표시하고 점 크기로 강조
 * selectedId : 고른 나라 (진한 크림슨 + 핀)
 * onSelect   : 주면 산지 나라를 누를 수 있다 (노트 작성·필터)
 *              작은 나라가 몰린 곳을 누르면 그쪽으로 확대하고, 지도 아래에 근처 나라 버튼을 띄운다
 */
export default function WorldMap({ counts, selectedId, onSelect, className, caption }) {
  const [countries, setCountries] = useState(null);
  const [failed, setFailed] = useState(false);
  const [hoverId, setHoverId] = useState(null);
  const [near, setNear] = useState([]);
  const [view, setView] = useState(FULL);
  const viewRef = useRef(FULL);
  const animRef = useRef(0);
  const svgRef = useRef(null);
  const pointerRef = useRef('touch');

  useEffect(() => {
    let alive = true;
    loadCountries().then((f) => alive && setCountries(f)).catch(() => alive && setFailed(true));
    return () => { alive = false; };
  }, []);
  useEffect(() => () => cancelAnimationFrame(animRef.current), []);

  const shapes = useMemo(() => {
    if (!countries) return null;
    return countries.map((f) => ({
      id: f.id,
      d: path(f),
      coffee: COFFEE_IDS.has(f.id),
      centroid: COFFEE_IDS.has(f.id) ? path.centroid(f) : null,
    }));
  }, [countries]);

  // 누른 곳 판정용: 산지 나라의 모양·화면 상자·중심
  const coffee = useMemo(() => {
    if (!countries) return null;
    return countries.filter((f) => COFFEE_IDS.has(f.id)).map((f) => {
      const b = path.bounds(f);
      return { id: f.id, f, b, c: path.centroid(f), size: Math.max(b[1][0] - b[0][0], b[1][1] - b[0][1]) };
    });
  }, [countries]);

  const max = counts ? Math.max(1, ...counts.values()) : 1;
  const interactive = Boolean(onSelect);
  const activeId = hoverId ?? selectedId;
  const active = activeId ? originById(activeId) : null;
  const yN = projection([0, TROPIC])[1];
  const yS = projection([0, -TROPIC])[1];
  const k = W / view.w; // 지금 확대 배율
  const zoomed = k > 1.01;

  const fillOf = (s) => {
    if (!s.coffee) return 'var(--color-sunken)';
    if (s.id === selectedId) return 'var(--color-accent)';
    const n = counts?.get(s.id) || 0;
    if (n > 0) return `color-mix(in srgb, var(--color-accent) ${Math.round(30 + (n / max) * 55)}%, var(--color-surface))`;
    return 'color-mix(in srgb, var(--color-crema) 38%, var(--color-surface))';
  };

  const select = (id) => {
    const o = originById(id);
    if (o) onSelect?.(o);
  };

  const zoomTo = (target) => {
    cancelAnimationFrame(animRef.current);
    const from = viewRef.current;
    const done = () => { viewRef.current = target; setView(target); };
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return done();
    const fc = [from.x + from.w / 2, from.y + from.h / 2];
    const tc = [target.x + target.w / 2, target.y + target.h / 2];
    const t0 = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - t0) / 380);
      if (t >= 1) return done();
      const e = 1 - (1 - t) ** 3;
      const w = from.w * (target.w / from.w) ** e;
      const h = (w * H) / W;
      const v = { x: fc[0] + (tc[0] - fc[0]) * e - w / 2, y: fc[1] + (tc[1] - fc[1]) * e - h / 2, w, h };
      viewRef.current = v;
      setView(v);
      animRef.current = requestAnimationFrame(step);
    };
    animRef.current = requestAnimationFrame(step);
  };

  const zoomAround = (cx0, cy0, zoom) => {
    const w = W / zoom;
    const h = H / zoom;
    zoomTo({ x: clamp(cx0 - w / 2, 0, W - w), y: clamp(cy0 - h / 2, 0, H - h), w, h });
  };

  const resetView = () => {
    setNear([]);
    zoomTo(FULL);
  };

  // 지도를 누르면: 닿은 나라가 하나면 바로 고르고, 여럿이면 확대 + 근처 나라 버튼
  const onMapClick = (e) => {
    if (!interactive || !coffee) return;
    const ctm = svgRef.current?.getScreenCTM();
    if (!ctm) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    const scale = ctm.a; // 지도 1단위 = 화면 몇 px
    const reach = pointerRef.current === 'mouse' ? REACH.mouse : REACH.touch;
    const { found, centerId, depth } = nearbyCountries(coffee, p.x, p.y, reach.near / scale);
    const px = (v) => v * scale;
    // 한 나라 안쪽을 확실히 눌렀으면 그 나라 — 바로 옆의 아주 작은 나라만 같이 후보로
    const solid = centerId && px(depth) >= reach.sure;
    const contenders = solid
      ? found.filter((c) => c.id === centerId || (px(c.size) < reach.tiny && px(c.d) <= reach.tinyPull))
      : found.filter((c) => px(c.d) <= reach.sure || px(c.size) < reach.small);
    const pool = contenders.length ? contenders : found;

    if (!pool.length) return setNear([]);
    if (pool.length === 1) {
      setNear([]);
      return select(pool[0].id);
    }
    setNear(pool.slice(0, MAX_NEAR).map((c) => c.id));
    const kNow = W / viewRef.current.w;
    if (kNow < MAX_ZOOM - 0.01) zoomAround(p.x, p.y, Math.min(MAX_ZOOM, Math.max(3, kNow * 3)));
  };

  // 나라 모양은 확대·축소 중에 다시 그릴 필요가 없다 (선 굵기는 non-scaling-stroke)
  const baseLayer = useMemo(() => shapes?.filter((s) => !s.coffee).map((s) => (
    <path key={s.id ?? s.d.slice(0, 20)} d={s.d} fill="var(--color-sunken)" stroke="var(--color-surface)" strokeWidth={0.6} vectorEffect="non-scaling-stroke" />
  )), [shapes]);

  const coffeeLayer = useMemo(() => shapes?.filter((s) => s.coffee).map((s) => {
    const o = originById(s.id);
    const n = counts?.get(s.id) || 0;
    return (
      <path
        key={s.id}
        d={s.d}
        fill={fillOf(s)}
        stroke={s.id === activeId ? 'var(--color-ink)' : 'var(--color-surface)'}
        strokeWidth={s.id === activeId ? 1.6 : 0.8}
        vectorEffect="non-scaling-stroke"
        className={cx('transition-[fill] duration-150', interactive && 'outline-none')}
        onPointerEnter={() => setHoverId(s.id)}
        onPointerLeave={() => setHoverId(null)}
        {...(interactive && {
          role: 'button',
          tabIndex: 0,
          'aria-label': `${o.name}${counts ? `, 노트 ${n}개` : ''}`,
          'aria-pressed': s.id === selectedId,
          onFocus: () => setHoverId(s.id),
          onBlur: () => setHoverId(null),
          onKeyDown: (e) => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(s.id); }
          },
        })}
      />
    );
  }), [shapes, counts, max, selectedId, activeId, interactive, onSelect]);

  return (
    <figure className={cx('m-0', className)}>
      <div className="relative overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface" style={{ aspectRatio: `${W} / ${H}` }}>
        {failed ? (
          <p className="grid h-full place-items-center text-sm text-muted">지도를 불러오지 못했어요</p>
        ) : !shapes ? (
          <div className="h-full animate-pulse bg-sunken/50" aria-hidden />
        ) : (
          <svg
            ref={svgRef}
            viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
            className={cx('block h-full w-full', interactive && 'cursor-pointer')}
            style={interactive ? { touchAction: 'manipulation' } : undefined}
            role={interactive ? 'group' : 'img'}
            aria-label={caption || '커피 산지 지도'}
            onPointerDown={(e) => { pointerRef.current = e.pointerType === 'mouse' ? 'mouse' : 'touch'; }}
            onClick={interactive ? onMapClick : undefined}
          >
            {/* 커피 벨트: 남·북회귀선 사이 */}
            <rect x={0} y={yN} width={W} height={yS - yN} fill="var(--color-crema)" opacity={0.08} />
            {[yN, yS].map((y) => (
              <line key={y} x1={0} x2={W} y1={y} y2={y} stroke="var(--color-crema)" strokeWidth={1} strokeDasharray="4 6" opacity={0.7} vectorEffect="non-scaling-stroke" />
            ))}
            {!zoomed && (
              <text x={W - 12} y={yN - 7} textAnchor="end" fontSize={13} fill="var(--color-muted)" fontWeight={600} letterSpacing="0.08em">COFFEE BELT</text>
            )}

            {baseLayer}
            {coffeeLayer}

            {/* 노트가 있는 나라는 점으로 한 번 더 — 르완다·엘살바도르처럼 작은 나라도 보이게 */}
            {counts && shapes.filter((s) => s.coffee && counts.get(s.id) && s.id !== selectedId).map((s) => (
              <circle
                key={`dot-${s.id}`}
                cx={s.centroid[0]}
                cy={s.centroid[1]}
                r={(3 + Math.sqrt(counts.get(s.id) / max) * 7) / k}
                fill="var(--color-accent)"
                stroke="var(--color-surface)"
                strokeWidth={1.5}
                vectorEffect="non-scaling-stroke"
                pointerEvents="none"
              />
            ))}

            {/* 고른 나라에 핀 */}
            {selectedId && shapes.find((s) => s.id === selectedId) && (() => {
              const [x, y] = shapes.find((s) => s.id === selectedId).centroid;
              return (
                <g transform={`translate(${x} ${y}) scale(${1 / k})`} pointerEvents="none">
                  <path d="M0 0 C-9 -12 -12 -17 -12 -23 A12 12 0 1 1 12 -23 C12 -17 9 -12 0 0Z" fill="var(--color-ink)" stroke="var(--color-surface)" strokeWidth={2} />
                  <circle cy={-23} r={4.5} fill="var(--color-surface)" />
                </g>
              );
            })()}
          </svg>
        )}

        {active && (
          <span className="pointer-events-none absolute bottom-3 left-3 rounded-full bg-ink px-3 py-1 text-sm font-semibold text-paper shadow-sm" aria-hidden>
            {active.name}
            {counts && <span className="ml-1.5 font-normal text-paper/70 tnum">노트 {counts.get(active.id) || 0}</span>}
          </span>
        )}

        {interactive && zoomed && (
          <button
            type="button"
            onClick={resetView}
            className="absolute right-2 top-2 inline-flex h-10 items-center gap-1.5 rounded-full border border-line bg-surface/95 px-3.5 text-sm font-semibold text-ink-soft shadow-sm hover:text-ink sm:h-9"
          >
            <ZoomOut size={15} aria-hidden /> 전체 지도
          </button>
        )}
      </div>

      {/* 작은 나라가 몰린 곳을 누르면: 그 근처 나라를 큰 버튼으로 */}
      {interactive && near.length > 0 && (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5" role="group" aria-label="누른 곳 근처 나라">
          <span className="mr-0.5 text-xs font-semibold text-muted">이 근처</span>
          {near.map((id) => {
            const o = originById(id);
            const on = id === selectedId;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={on}
                onClick={() => select(id)}
                className={cx(
                  'h-11 rounded-full border px-3.5 text-sm sm:h-9',
                  on ? 'border-ink bg-ink font-semibold text-paper' : 'border-line bg-surface text-ink-soft hover:border-line-strong',
                )}
              >
                {o.name}
                {counts?.get(id) > 0 && <span className={cx('ml-1 tnum', on ? 'text-paper/70' : 'text-muted')}>{counts.get(id)}</span>}
              </button>
            );
          })}
        </div>
      )}
      {caption && <figcaption className="mt-2 text-xs text-muted">{caption}</figcaption>}
    </figure>
  );
}

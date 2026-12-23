import { Component, Suspense, lazy } from 'react';
import { cx } from './ui.jsx';

// 네이버 지도 키(VITE_NAVER_MAP_KEY)가 있으면 네이버 지도, 없으면 OpenStreetMap(Leaflet).
// 두 지도는 같은 props를 받는다 — 페이지 코드는 어느 쪽인지 몰라도 된다.
const NAVER_KEY = import.meta.env.VITE_NAVER_MAP_KEY;
const Provider = NAVER_KEY
  ? lazy(() => import('./NaverMap.jsx'))
  : lazy(() => import('./LeafletMap.jsx'));

export const mapProvider = NAVER_KEY ? 'naver' : 'osm';

// 네이버 인증이 실패하면 핀을 그리다 오류가 나고, 그대로 두면 페이지 전체가 하얗게 된다 → 지도 자리만 안내로 바꾼다
class MapBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <p className={cx('grid place-items-center rounded-[var(--radius-card)] border border-line bg-sunken p-6 text-center text-sm text-muted', this.props.className)}>
        지도를 불러오지 못했어요. 새로고침해 주세요.
      </p>
    );
  }
}

export default function CafeMap(props) {
  return (
    <MapBoundary className={props.className}>
      <Suspense fallback={<div className={`animate-pulse rounded-[var(--radius-card)] bg-sunken ${props.className ?? ''}`} />}>
        <Provider {...props} />
      </Suspense>
    </MapBoundary>
  );
}

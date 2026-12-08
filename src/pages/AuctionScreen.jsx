import { useMemo } from 'react';
import { Link, useHref, useParams } from 'react-router';
import { QRCodeCanvas } from 'qrcode.react';
import { ArrowLeft, Maximize } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { useAuctionLive, useServerOffset } from '../lib/auctionDb.js';
import { auctionState, byCode } from '../lib/auction.js';
import { Card, Notice, Spinner } from '../components/ui.jsx';
import { ClosedLots, LiveLots, PhaseSteps, TeamBoard } from '../components/auction/AuctionBits.jsx';
import { ScoreAnchors } from '../components/auction/ScoreSheet.jsx';
import RevealBoard from '../components/auction/RevealBoard.jsx';
import { CLUB } from '../lib/config.js';

// 큰 화면(프로젝터·TV) — 사이트 메뉴 없이 전체 화면으로 띄운다.
// 원두 정체가 새지 않게 운영진 계정으로 열어도 공개 전 정보는 보여 주지 않는다. 채점 현황은 운영진 계정일 때만.
export default function AuctionScreen() {
  const { id } = useParams();
  const { data, loading, error } = useAuctionLive(id);
  return (
    <div className="min-h-dvh bg-paper px-5 py-6 text-ink lg:px-10 lg:py-8">
      {loading ? <Spinner /> : error ? <Notice tone="accent">{error}</Notice> : !data ? <Notice>경매를 찾지 못했어요.</Notice> : <Screen data={data} />}
    </div>
  );
}

function Screen({ data }) {
  const { session, teams, lots, bids, entries } = data;
  const offset = useServerOffset();
  const state = useMemo(() => auctionState({ session, teams, lots, bids }), [session, teams, lots, bids]);
  const href = useHref(`/auction/${session.id}`);
  const url = new URL(href, window.location.origin).href;
  const phase = session.phase;
  const fullscreen = () => document.documentElement.requestFullscreen?.().catch(() => {});
  // 공개된 컵의 정체만 (운영진 노트북으로 띄워도 비밀 유지)
  const revealedInfo = new Map(data.info.filter((i) => lots.find((l) => l.id === i.lot_id)?.revealed).map((i) => [i.lot_id, i]));
  // 큰 화면의 공개 보드도 운영진 데이터를 쓰지 않게, 열린 컵의 정보만 넘긴다
  const publicData = { ...data, info: [...revealedInfo.values()], results: phase === 'reveal' ? data.results : [] };

  return (
    <div className="mx-auto max-w-[110rem] space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Link to={`/auction/${session.id}/run`} className="text-muted hover:text-ink" aria-label="운영 콘솔로"><ArrowLeft size={22} /></Link>
          <div>
            <p className="font-display text-lg font-semibold text-accent">{CLUB.name} · Bean Auction</p>
            <h1 className="text-4xl font-bold tracking-[-0.04em]">{session.title}</h1>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <PhaseSteps phase={phase} big />
          <button type="button" onClick={fullscreen} className="grid size-11 place-items-center rounded-lg text-muted hover:bg-sunken" aria-label="전체 화면">
            <Maximize size={20} />
          </button>
        </div>
      </header>

      {(phase === 'setup' || phase === 'tasting') && (
        <div className="grid gap-6 xl:grid-cols-[22rem_1fr]">
          <Card className="flex flex-col items-center gap-4 p-6 text-center xl:sticky xl:top-6 xl:self-start">
            <QRCodeCanvas value={url} size={280} marginSize={2} />
            <p className="text-2xl font-bold">휴대폰으로 찍고 입장</p>
            <p className="text-lg text-muted">구글 로그인 → 조 선택 → 채점 → 감정 예측</p>
          </Card>
          {phase === 'tasting' ? <TastingScreen data={data} /> : (
            <Card className="grid min-h-[22rem] place-items-center p-10 text-center">
              <p className="text-4xl font-bold">곧 블라인드 시음을 시작해요</p>
            </Card>
          )}
        </div>
      )}

      {phase === 'auction' && (
        <div className="grid gap-6 xl:grid-cols-[1fr_30rem]">
          <div className="space-y-6">
            {!state.open.length && (
              <Card className="grid min-h-[22rem] place-items-center p-10 text-center">
                <p className="text-5xl font-bold">
                  {state.finished ? '경매 종료 — 곧 정체를 공개합니다' : state.next.kind === 'sim' ? `남은 ${state.waiting.length}개는 동시 경매` : '다음 컵을 추첨합니다'}
                </p>
              </Card>
            )}
            <LiveLots session={session} state={state} bids={bids} offset={offset} big />
          </div>
          <div className="space-y-6">
            <TeamBoard state={state} entries={entries} finished={state.finished} big />
            <ClosedLots state={state} big />
          </div>
        </div>
      )}

      {phase === 'reveal' && <RevealBoard data={publicData} big />}
    </div>
  );
}

function TastingScreen({ data }) {
  const { entries, scores, lots } = data;
  const { isAdmin } = useAuth();
  const codes = [...lots].sort(byCode);
  // 운영진 계정으로 열었을 때만 누가 얼마나 채점했는지 알 수 있다
  const progress = isAdmin && lots.length > 0
    ? entries.map((e) => ({ ...e, done: scores.filter((s) => s.user_id === e.user_id).length >= lots.length }))
    : null;
  const predicted = new Set(data.predictions.map((p) => p.team_id));
  return (
    <div className="space-y-8">
      <Card className="p-8">
        <p className="text-3xl font-bold">블라인드 시음 중</p>
        <p className="mt-2 text-xl text-muted">모든 컵을 항목마다 0~20점 · 원두 정체는 공개 때까지 비밀</p>
        <div className="mt-5"><ScoreAnchors big /></div>
      </Card>
      {codes.length > 0 && (
        <div className="flex flex-wrap gap-5">
          {codes.map((c) => (
            <span key={c.id} className="rounded-3xl border border-line bg-surface px-10 py-6 font-display text-7xl tnum shadow-[var(--shadow-card)]">{c.code}<span className="ml-1 font-sans text-3xl font-semibold text-muted">번</span></span>
          ))}
        </div>
      )}
      {progress && (
        <div className="space-y-4">
          <div>
            <p className="text-2xl font-bold">채점 완료 {progress.filter((p) => p.done).length}/{progress.length}명</p>
            <ul className="mt-3 flex flex-wrap gap-2 text-lg">
              {progress.map((p) => (
                <li key={p.user_id} className={p.done ? 'rounded-full bg-ink px-4 py-1.5 text-paper' : 'rounded-full border border-line px-4 py-1.5 text-muted'}>{p.name}</li>
              ))}
            </ul>
          </div>
          <p className="text-xl text-muted">감정 예측 제출 {predicted.size}/{data.teams.length}개 조</p>
        </div>
      )}
    </div>
  );
}

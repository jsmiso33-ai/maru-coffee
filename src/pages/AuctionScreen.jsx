import { useMemo } from 'react';
import { Link, useHref, useParams } from 'react-router';
import { QRCodeCanvas } from 'qrcode.react';
import { ArrowLeft, Maximize } from 'lucide-react';
import { useAuctionLive, useServerOffset } from '../lib/auctionDb.js';
import { auctionState } from '../lib/auction.js';
import { Card, Notice, Spinner } from '../components/ui.jsx';
import { ClosedLots, LiveLots, LotCard, PhaseSteps, TeamBoard } from '../components/auction/AuctionBits.jsx';
import { ScoreAnchors } from '../components/auction/ScoreSheet.jsx';
import RevealBoard from '../components/auction/RevealBoard.jsx';
import { CLUB } from '../lib/config.js';

// 큰 화면(프로젝터·TV) — 사이트 메뉴 없이 전체 화면으로 띄운다. 운영진 노트북에서 열면 채점 현황까지 보인다.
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

      {(phase === 'setup' || phase === 'preview') && (
        <div className="grid gap-6 xl:grid-cols-[22rem_1fr]">
          <Card className="flex flex-col items-center gap-4 p-6 text-center xl:sticky xl:top-6 xl:self-start">
            <QRCodeCanvas value={url} size={280} marginSize={2} />
            <p className="text-2xl font-bold">휴대폰으로 찍고 입장</p>
            <p className="text-lg text-muted">구글 로그인 → 조 선택 → 감정 예측</p>
            <p className="text-base text-ink-soft">실물과 향만, 시음은 금지</p>
          </Card>
          <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {lots.map((lot) => <LotCard key={lot.id} lot={lot} showStatus={false} />)}
          </div>
        </div>
      )}

      {phase === 'auction' && (
        <div className="grid gap-6 xl:grid-cols-[1fr_30rem]">
          <div className="space-y-6">
            {!state.open.length && (
              <Card className="grid min-h-[22rem] place-items-center p-10 text-center">
                <p className="text-5xl font-bold">
                  {state.finished ? '경매 종료 — 이제 추출 시간' : state.next.kind === 'sim' ? `남은 ${state.waiting.length}개는 동시 경매` : '다음 로트를 추첨합니다'}
                </p>
              </Card>
            )}
            <LiveLots session={session} state={state} bids={bids} offset={offset} big />
          </div>
          <div className="space-y-6">
            <TeamBoard state={state} entries={entries} finished={state.finished} session={session} big />
            <ClosedLots state={state} big />
          </div>
        </div>
      )}

      {phase === 'scoring' && <ScoringScreen data={data} />}

      {phase === 'reveal' && <RevealBoard data={data} big />}
    </div>
  );
}

function ScoringScreen({ data }) {
  const { entries, scores, scoringCups, cups } = data;
  // 운영진 계정으로 열었을 때만 누가 얼마나 채점했는지 알 수 있다
  const progress = cups.length > 0 ? entries.map((e) => {
    const expected = cups.filter((c) => c.team_id !== e.team_id).length;
    const done = scores.filter((s) => s.user_id === e.user_id).length;
    return { ...e, done: done >= expected };
  }) : null;
  return (
    <div className="space-y-8">
      <Card className="p-8">
        <p className="text-3xl font-bold">블라인드 채점 중</p>
        <p className="mt-2 text-xl text-muted">항목마다 0~20점 · 우리 조 컵은 채점하지 않아요</p>
        <div className="mt-5"><ScoreAnchors big /></div>
      </Card>
      {scoringCups.length > 0 && (
        <div className="flex flex-wrap gap-5">
          {scoringCups.map((c) => (
            <span key={c.id} className="rounded-3xl border border-line bg-surface px-10 py-6 font-display text-7xl tnum shadow-[var(--shadow-card)]">{c.code}</span>
          ))}
        </div>
      )}
      {progress && (
        <div>
          <p className="text-2xl font-bold">채점 완료 {progress.filter((p) => p.done).length}/{progress.length}명</p>
          <ul className="mt-3 flex flex-wrap gap-2 text-lg">
            {progress.map((p) => (
              <li key={p.user_id} className={p.done ? 'rounded-full bg-ink px-4 py-1.5 text-paper' : 'rounded-full border border-line px-4 py-1.5 text-muted'}>{p.name}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

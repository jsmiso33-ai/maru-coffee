import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowLeft, Monitor, Settings2, Users } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { register, unregister, useAuctionLive, useServerOffset } from '../lib/auctionDb.js';
import { auctionState, credits, lotMark, phaseInfo } from '../lib/auction.js';
import { formatDate } from '../lib/format.js';
import { Button, Card, Label, Notice, Spinner, cx } from '../components/ui.jsx';
import { GoogleMark } from '../components/Layout.jsx';
import { NotFound } from './NotFound.jsx';
import {
  ClosedLots, LiveLots, LotCard, PhaseSteps, RulesCard, TeamBoard,
} from '../components/auction/AuctionBits.jsx';
import PredictionForm from '../components/auction/PredictionForm.jsx';
import ScoreSheet from '../components/auction/ScoreSheet.jsx';
import RevealBoard from '../components/auction/RevealBoard.jsx';

// 참가자 화면 — 휴대폰으로 QR을 찍고 들어온다. 단계에 따라 보이는 것이 바뀐다.
export default function AuctionRoom() {
  const { id } = useParams();
  const { data, loading, error, reload } = useAuctionLive(id);
  if (loading) return <Spinner />;
  if (error) return <Notice tone="accent">{error}</Notice>;
  if (!data) return <NotFound what="경매" />;
  return <Room data={data} reload={reload} />;
}

function Room({ data, reload }) {
  const { session, teams, lots, bids, entries } = data;
  const { user, isAdmin, displayName } = useAuth();
  const offset = useServerOffset();
  const state = useMemo(() => auctionState({ session, teams, lots, bids }), [session, teams, lots, bids]);
  const me = user ? entries.find((e) => e.user_id === user.id) ?? null : null;
  const myTeam = me ? teams.find((t) => t.id === me.team_id) : null;
  const phase = session.phase;
  const canJoin = phase === 'preview' || phase === 'auction';

  return (
    <article className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to="/auction" className="inline-flex items-center gap-1 text-sm font-semibold text-muted hover:text-ink">
          <ArrowLeft size={16} /> 원두 경매
        </Link>
        {isAdmin && (
          <div className="flex gap-2">
            <Button variant="outline" size="sm" to={`/auction/${session.id}/screen`}><Monitor size={16} /> 큰 화면</Button>
            <Button size="sm" to={`/auction/${session.id}/run`}><Settings2 size={16} /> 운영 콘솔</Button>
          </div>
        )}
      </div>

      <header className="space-y-3">
        <div>
          <p className="text-sm font-semibold text-accent tnum">{formatDate(session.held_on)}</p>
          <h1 className="text-[clamp(1.7rem,3vw,2.3rem)] font-bold leading-tight tracking-[-0.05em]">{session.title}</h1>
        </div>
        <PhaseSteps phase={phase} />
        <p className="text-sm text-muted">{phaseInfo(phase).desc}</p>
      </header>

      {/* 참가 등록 / 우리 조 */}
      {!user ? (
        phase !== 'reveal' && <LoginCard />
      ) : me ? (
        <MyTeamCard data={data} me={me} myTeam={myTeam} state={state} editable={phase === 'preview'} reload={reload} />
      ) : canJoin ? (
        <JoinCard data={data} userId={user.id} defaultName={displayName} reload={reload} />
      ) : phase === 'scoring' ? (
        <Notice>채점은 참가 등록한 사람만 할 수 있어요. 등록이 필요하면 운영진에게 말해 주세요.</Notice>
      ) : null}

      {phase === 'setup' && <Notice>운영진이 로트와 조를 준비하고 있어요. 열람이 시작되면 이 화면에 정보 카드가 나타나요.</Notice>}

      {phase === 'preview' && (
        <>
          <LotGrid lots={lots} />
          {me && (
            <PredictionForm
              key={data.predictions.find((p) => p.team_id === me.team_id)?.updated_at ?? 'new'}
              session={session}
              lots={lots}
              saved={data.predictions.find((p) => p.team_id === me.team_id)}
              entries={entries}
              teamId={me.team_id}
              locked={false}
              onSaved={reload}
            />
          )}
          <RulesCard session={session} lotCount={lots.length} teamCount={teams.length} />
        </>
      )}

      {phase === 'auction' && (
        <>
          {!state.open.length && !state.finished && (
            <Notice>다음 로트를 기다리는 중이에요. 남은 로트 {state.waiting.length}개.</Notice>
          )}
          {state.finished && <Notice tone="accent">경매가 끝났어요. 이제 추출 시간 — 운영진 안내에 따라 컵을 내려 주세요.</Notice>}
          <LiveLots session={session} state={state} bids={bids} offset={offset} myTeamId={me?.team_id} />
          <TeamBoard state={state} entries={entries} myTeamId={me?.team_id} finished={state.finished} session={session} />
          <ClosedLots state={state} />
          {state.waiting.length > 0 && (
            <details className="group">
              <summary className="cursor-pointer text-sm font-semibold text-muted hover:text-ink">남은 로트 {state.waiting.length}개 보기</summary>
              <div className="mt-3"><LotGrid lots={state.waiting} /></div>
            </details>
          )}
          {me && (
            <details>
              <summary className="cursor-pointer text-sm font-semibold text-muted hover:text-ink">우리 조 감정 예측 보기</summary>
              <div className="mt-3">
                <PredictionForm session={session} lots={lots} saved={data.predictions.find((p) => p.team_id === me.team_id)} entries={entries} teamId={me.team_id} locked />
              </div>
            </details>
          )}
        </>
      )}

      {phase === 'scoring' && me && (
        <ScoreSheet cups={data.scoringCups} scores={data.scores} userId={user.id} onSaved={reload} />
      )}

      {phase === 'reveal' && (
        <>
          <RevealBoard data={data} />
          {me && data.scores.some((s) => s.user_id === user.id) && <MyScores data={data} userId={user.id} />}
        </>
      )}
    </article>
  );
}

function LotGrid({ lots }) {
  return (
    <section aria-label="정보 카드">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {lots.map((lot) => <LotCard key={lot.id} lot={lot} showStatus={lot.status !== 'waiting'} />)}
      </div>
    </section>
  );
}

function LoginCard() {
  const { signIn } = useAuth();
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
      <p className="text-sm text-ink-soft">참가 등록·감정 예측·채점은 구글 로그인 후에 할 수 있어요.</p>
      <Button variant="outline" onClick={signIn}><GoogleMark /> 구글로 로그인</Button>
    </Card>
  );
}

function TeamPicker({ teams, entries, value, onChange, exceptUserId }) {
  return (
    <div role="radiogroup" aria-label="조 선택" className="grid grid-cols-2 gap-2 sm:grid-cols-5">
      {teams.map((t) => {
        const members = entries.filter((e) => e.team_id === t.id && e.user_id !== exceptUserId);
        return (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={value === t.id}
            onClick={() => onChange(t.id)}
            className={cx(
              'min-h-16 rounded-xl border px-3 py-2 text-left transition-colors',
              value === t.id ? 'border-ink bg-ink text-paper' : 'border-line bg-surface hover:border-line-strong',
            )}
          >
            <span className="block font-bold">{t.name}</span>
            <span className={cx('block truncate text-xs', value === t.id ? 'text-paper/80' : 'text-muted')}>
              {members.length ? members.map((m) => m.name).join(', ') : '아직 없음'}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function JoinCard({ data, userId, defaultName, reload }) {
  const [teamId, setTeamId] = useState('');
  const [name, setName] = useState((defaultName || '').slice(0, 20));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (!teamId) { setError('조를 골라 주세요.'); return; }
    setBusy(true);
    setError('');
    try {
      await register(data.session.id, userId, { teamId, name });
      reload();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Card as="form" onSubmit={submit} className="space-y-4 p-4 sm:p-5">
      <h2 className="flex items-center gap-2 text-lg font-bold"><Users size={20} aria-hidden /> 참가 등록</h2>
      <TeamPicker teams={data.teams} entries={data.entries} value={teamId} onChange={setTeamId} />
      <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <div>
          <Label htmlFor="join-name">이름 (화면에 보일 이름)</Label>
          <input id="join-name" className="field" required maxLength={20} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <Button type="submit" disabled={busy}>{busy ? '등록 중…' : '이 조로 참가'}</Button>
      </div>
      {error && <p className="text-sm text-accent" role="alert">{error}</p>}
    </Card>
  );
}

function MyTeamCard({ data, me, myTeam, state, editable, reload }) {
  const [editing, setEditing] = useState(false);
  const [teamId, setTeamId] = useState(me.team_id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const row = state.teamById.get(me.team_id);
  const mates = data.entries.filter((e) => e.team_id === me.team_id && e.user_id !== me.user_id).map((e) => e.name);

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      await register(data.session.id, me.user_id, { teamId, name: me.name });
      setEditing(false);
      reload();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const leave = async () => {
    setBusy(true);
    try {
      await unregister(data.session.id, me.user_id);
      reload();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  return (
    <Card className="p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-muted">{me.name} · 우리 조</p>
          <p className="text-xl font-bold">
            {myTeam?.name ?? '?'}
            {mates.length > 0 && <span className="ml-2 text-sm font-normal text-muted">{mates.join(', ')}</span>}
          </p>
        </div>
        {editable && !editing && <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>조 바꾸기</Button>}
      </div>
      {row?.lot && (
        <p className="mt-3 rounded-xl bg-sunken px-3 py-2 text-sm">
          낙찰 · <strong>{lotMark(row.lot.no)} {row.lot.origin}</strong> · <strong className="tnum">{credits(row.lot.price)}</strong> 크레딧
          <span className="text-muted"> (남은 크레딧 <strong className="tnum text-ink">{credits(row.balance)}</strong>)</span>
        </p>
      )}
      {editing && (
        <div className="mt-4 space-y-3">
          <TeamPicker teams={data.teams} entries={data.entries} value={teamId} onChange={setTeamId} exceptUserId={me.user_id} />
          <div className="flex flex-wrap gap-2">
            <Button onClick={save} disabled={busy || teamId === me.team_id}>저장</Button>
            <Button variant="ghost" onClick={() => { setEditing(false); setTeamId(me.team_id); }}>취소</Button>
            <Button variant="danger" className="ml-auto" onClick={leave} disabled={busy}>참가 취소</Button>
          </div>
        </div>
      )}
      {error && <p className="mt-3 text-sm text-accent" role="alert">{error}</p>}
    </Card>
  );
}

function MyScores({ data, userId }) {
  const cupById = new Map(data.cups.map((c) => [c.id, c]));
  const lotById = new Map(data.lots.map((l) => [l.id, l]));
  const mine = data.scores.filter((s) => s.user_id === userId);
  return (
    <details>
      <summary className="cursor-pointer text-sm font-semibold text-muted hover:text-ink">내가 준 점수 보기</summary>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">
        {mine.map((s) => {
          const cup = cupById.get(s.cup_id);
          const lot = cup && lotById.get(cup.lot_id);
          const total = s.aroma + s.acidity + s.sweetness + s.body + s.overall;
          return (
            <li key={s.cup_id} className="flex items-center justify-between rounded-xl border border-line bg-surface px-3 py-2 text-sm">
              <span><span className="font-display tnum">{cup?.code}</span> · {lot ? `${lotMark(lot.no)} ${lot.origin}` : data.session.penalty_label}</span>
              <span className="font-bold tnum">{total}</span>
            </li>
          );
        })}
      </ul>
    </details>
  );
}

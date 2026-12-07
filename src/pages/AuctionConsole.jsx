import { useEffect, useMemo, useState } from 'react';
import { Link, useHref, useNavigate, useParams } from 'react-router';
import { QRCodeCanvas } from 'qrcode.react';
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Eye, EyeOff, Gavel, Link2, Monitor, Plus, Printer, RotateCcw, Shuffle, Timer, Trash2, Undo2,
} from 'lucide-react';
import MemberGate from '../components/MemberGate.jsx';
import { Button, Card, Label, Notice, Segmented, Spinner, cx } from '../components/ui.jsx';
import {
  ClosedLots, LiveLots, PhaseSteps, TeamBoard,
} from '../components/auction/AuctionBits.jsx';
import RevealBoard from '../components/auction/RevealBoard.jsx';
import { NotFound } from './NotFound.jsx';
import {
  CUP_KIND, EXAMPLE_LOTS, LOT_FIELDS, PHASES, auctionState, bidError, closeOutcome, credits, lotMark,
  minBid, phaseIndex, pickRandom, planCups, revealSequence, won,
} from '../lib/auction.js';
import {
  closeLots, deleteAuction, markUnsold, moveEntry, openLots, recordBid, removeEntry, reopenLots, replaceCups,
  resetLots, restartTimer, saveLots, saveSession, saveTeams, setAwardsRevealed, setPhase, setPriceRevealed,
  undoBid, useAuctionLive, useServerOffset,
} from '../lib/auctionDb.js';

export default function AuctionConsole() {
  return (
    <MemberGate admin what="경매 운영은">
      <ConsoleLoader />
    </MemberGate>
  );
}

function ConsoleLoader() {
  const { id } = useParams();
  const { data, loading, error, reload } = useAuctionLive(id);
  if (loading) return <Spinner />;
  if (error) return <Notice tone="accent">{error}</Notice>;
  if (!data) return <NotFound what="경매" />;
  return <Console data={data} reload={reload} />;
}

// 버튼 한 번 더 눌러 확인
function ConfirmButton({ children, question, onConfirm, variant = 'primary', size, disabled, className }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return <Button variant={variant} size={size} disabled={disabled} className={className} onClick={() => setAsking(true)}>{children}</Button>;
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2" role="group" aria-label="확인">
      <span className="text-sm font-semibold">{question}</span>
      <Button size={size} variant={variant === 'danger' ? 'accent' : variant} onClick={() => { setAsking(false); onConfirm(); }}>확인</Button>
      <Button size={size} variant="ghost" onClick={() => setAsking(false)}>취소</Button>
    </span>
  );
}

// 운영 동작: 실행 중 표시 + 오류 표시 + 끝나면 다시 읽기
function useAction(reload) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setBusy(false);
      reload();
    }
  };
  return { run, busy, error, setError };
}

function ErrorLine({ error }) {
  return error ? <p className="text-sm font-semibold text-accent" role="alert">{error}</p> : null;
}

const TABS = [
  { value: 'setup', label: '준비' },
  { value: 'auction', label: '경매' },
  { value: 'cups', label: '컵·채점' },
  { value: 'reveal', label: '공개' },
];
const TAB_FOR_PHASE = { setup: 'setup', preview: 'setup', auction: 'auction', scoring: 'cups', reveal: 'reveal' };

function Console({ data, reload }) {
  const { session, teams, lots, bids } = data;
  const state = useMemo(() => auctionState({ session, teams, lots, bids }), [session, teams, lots, bids]);
  const [tab, setTab] = useState(TAB_FOR_PHASE[session.phase]);
  const [lastPhase, setLastPhase] = useState(session.phase);
  if (lastPhase !== session.phase) {
    setLastPhase(session.phase);
    setTab(TAB_FOR_PHASE[session.phase]);
  }

  return (
    <article className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to="/auction" className="inline-flex items-center gap-1 text-sm font-semibold text-muted hover:text-ink">
          <ArrowLeft size={16} /> 원두 경매
        </Link>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" to={`/auction/${session.id}`}>참가자 화면</Button>
          <Button variant="outline" size="sm" to={`/auction/${session.id}/screen`}><Monitor size={16} /> 큰 화면</Button>
        </div>
      </div>

      <header className="space-y-3">
        <div>
          <p className="text-sm font-semibold text-accent">운영 콘솔</p>
          <h1 className="text-[clamp(1.7rem,3vw,2.3rem)] font-bold leading-tight tracking-[-0.05em]">{session.title}</h1>
        </div>
        <PhaseSteps phase={session.phase} />
        <PhaseControl data={data} state={state} reload={reload} />
      </header>

      <Segmented label="운영 화면" options={TABS} value={tab} onChange={setTab} />

      {tab === 'setup' && <SetupTab data={data} state={state} reload={reload} />}
      {tab === 'auction' && <AuctionTab data={data} state={state} reload={reload} onDone={() => setTab('cups')} />}
      {tab === 'cups' && <CupsTab data={data} state={state} reload={reload} />}
      {tab === 'reveal' && <RevealTab data={data} reload={reload} />}
    </article>
  );
}

// ───────────────────────── 단계 넘기기 ─────────────────────────
function PhaseControl({ data, state, reload }) {
  const { session, teams, lots, prices, cups } = data;
  const { run, busy, error } = useAction(reload);
  const idx = phaseIndex(session.phase);
  const next = PHASES[idx + 1];
  const prev = PHASES[idx - 1];

  let blocked = '';
  const warnings = [];
  if (session.phase === 'setup') {
    if (!teams.length) blocked = '조를 먼저 만들어 주세요.';
    else if (!lots.length) blocked = '로트를 먼저 등록해 주세요.';
    const priced = new Set(prices.map((p) => p.lot_id));
    const missing = lots.filter((l) => !priced.has(l.id)).length;
    if (missing) warnings.push(`실제가가 없는 로트 ${missing}개 — 감정가상 계산에 필요해요.`);
  }
  if (session.phase === 'auction') {
    if (!state.finished) blocked = '경매가 끝나야 채점을 시작할 수 있어요.';
    else if (!cups.length) blocked = '컵·채점 탭에서 컵을 먼저 만들어 주세요.';
  }
  const nextLabel = {
    preview: '열람 시작 (참가 등록·감정 예측 열기)',
    auction: '경매 시작 (등록 변경·예측 잠금)',
    scoring: '채점 시작',
    reveal: '공개 시작',
  }[next?.key];

  return (
    <Card className="flex flex-wrap items-center gap-3 p-3 sm:p-4">
      {next ? (
        <ConfirmButton question={`${next.label} 단계로 넘길까요?`} onConfirm={() => run(() => setPhase(session.id, next.key))} disabled={busy || Boolean(blocked)}>
          {nextLabel} <ArrowRight size={16} />
        </ConfirmButton>
      ) : <span className="text-sm font-semibold text-muted">마지막 단계예요.</span>}
      {prev && (
        <ConfirmButton variant="ghost" size="sm" question={`${prev.label} 단계로 되돌릴까요?`} onConfirm={() => run(() => setPhase(session.id, prev.key))} disabled={busy}>
          <ArrowLeft size={14} /> {prev.label}로 되돌리기
        </ConfirmButton>
      )}
      <div className="w-full space-y-1 empty:hidden">
        {blocked && <p className="text-sm text-muted">{blocked}</p>}
        {warnings.map((w) => <p key={w} className="text-sm text-accent">{w}</p>)}
        <ErrorLine error={error} />
      </div>
    </Card>
  );
}

// ───────────────────────── 준비 탭 ─────────────────────────
function SetupTab({ data, state, reload }) {
  return (
    <div className="space-y-6">
      <ShareCard session={data.session} />
      <SettingsForm key={data.session.updated_at} session={data.session} reload={reload} />
      <TeamsEditor key={data.teams.map((t) => t.id + t.name).join()} data={data} state={state} reload={reload} />
      <LotsEditor key={data.lots.map((l) => l.id + l.no).join() + data.prices.length} data={data} reload={reload} />
      <Roster data={data} reload={reload} />
      <DangerZone session={data.session} />
    </div>
  );
}

function ShareCard({ session }) {
  const href = useHref(`/auction/${session.id}`);
  const url = new URL(href, window.location.origin).href;
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* 복사 차단 */ }
  };
  return (
    <Card className="flex flex-wrap items-center gap-5 p-4 sm:p-5">
      <QRCodeCanvas value={url} size={132} marginSize={2} className="rounded-lg border border-line" />
      <div className="min-w-0 flex-1 space-y-2">
        <h2 className="text-lg font-bold">참가자 입장</h2>
        <p className="text-sm text-muted">참가자는 이 QR로 들어와 구글 로그인 후 조를 고릅니다. 큰 화면에도 같은 QR이 떠요.</p>
        <p className="break-all text-xs text-muted">{url}</p>
        <Button variant="outline" size="sm" onClick={copy}><Link2 size={14} /> {copied ? '복사했어요' : '주소 복사'}</Button>
      </div>
    </Card>
  );
}

const NUM_FIELDS = [
  { key: 'budget', label: '조당 예산', hint: '크레딧' },
  { key: 'start_price', label: '시작가' },
  { key: 'bid_step', label: '호가 단위' },
  { key: 'bonus_divisor', label: '베스트 딜 보너스', hint: '남은 크레딧 ÷' },
  { key: 'sim_lots', label: '동시 경매 로트 수', hint: '마지막 N개' },
  { key: 'sim_seconds', label: '동시 경매 타이머', hint: '초' },
];

function SettingsForm({ session, reload }) {
  const [form, setForm] = useState(() => ({ ...session, penalty_price: session.penalty_price ?? '' }));
  const { run, busy, error } = useAction(reload);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const submit = (e) => {
    e.preventDefault();
    const fields = { title: form.title.trim(), held_on: form.held_on, penalty_label: form.penalty_label.trim(), penalty_price: form.penalty_price === '' ? null : Number(form.penalty_price) };
    NUM_FIELDS.forEach((f) => { fields[f.key] = Number(form[f.key]); });
    run(() => saveSession(session.id, fields));
  };
  return (
    <Card as="form" onSubmit={submit} className="space-y-4 p-4 sm:p-5">
      <h2 className="text-lg font-bold">기본 설정</h2>
      <div className="grid gap-4 sm:grid-cols-[1fr_11rem]">
        <div><Label htmlFor="s-title">이름</Label><input id="s-title" className="field" required maxLength={60} value={form.title} onChange={set('title')} /></div>
        <div><Label htmlFor="s-date">날짜</Label><input id="s-date" type="date" className="field" required value={form.held_on} onChange={set('held_on')} /></div>
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        {NUM_FIELDS.map((f) => (
          <div key={f.key}>
            <Label htmlFor={`s-${f.key}`} hint={f.hint}>{f.label}</Label>
            <input id={`s-${f.key}`} type="number" inputMode="numeric" min={f.key === 'sim_lots' || f.key === 'start_price' ? 0 : 1} className="field tnum" required value={form[f.key]} onChange={set(f.key)} />
          </div>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-[1fr_11rem]">
        <div><Label htmlFor="s-pen">벌칙 원두 이름</Label><input id="s-pen" className="field" required maxLength={40} value={form.penalty_label} onChange={set('penalty_label')} /></div>
        <div><Label htmlFor="s-penp" hint="원/100g">벌칙 원두 가격</Label><input id="s-penp" type="number" min={0} className="field tnum" value={form.penalty_price} onChange={set('penalty_price')} /></div>
      </div>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={busy}>{busy ? '저장 중…' : '설정 저장'}</Button>
        <ErrorLine error={error} />
      </div>
    </Card>
  );
}

function TeamsEditor({ data, state, reload }) {
  const [teams, setTeams] = useState(() => data.teams.map((t) => ({ id: t.id, name: t.name })));
  const [removed, setRemoved] = useState([]);
  const { run, busy, error } = useAction(reload);
  const locked = (id) => data.entries.some((e) => e.team_id === id) || state.teamById.get(id)?.lot || data.cups.some((c) => c.team_id === id);
  const add = () => setTeams((t) => [...t, { name: `${t.length + 1}조` }]);
  const remove = (i) => {
    const t = teams[i];
    if (t.id) setRemoved((r) => [...r, t.id]);
    setTeams((all) => all.filter((_, j) => j !== i));
  };
  const save = () => run(async () => {
    await saveTeams(data.session.id, teams.filter((t) => t.name.trim()), removed);
    setRemoved([]);
  });
  return (
    <Card className="space-y-4 p-4 sm:p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-bold">조 <span className="text-sm font-normal text-muted">{teams.length}개 · 조당 2명 권장</span></h2>
      </div>
      <ul className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {teams.map((t, i) => (
          <li key={t.id ?? `new-${i}`} className="flex gap-1.5">
            <label className="sr-only" htmlFor={`team-${i}`}>{i + 1}번째 조 이름</label>
            <input id={`team-${i}`} className="field" maxLength={20} value={t.name} onChange={(e) => setTeams((all) => all.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
            <button type="button" onClick={() => remove(i)} disabled={Boolean(t.id && locked(t.id))} aria-label={`${t.name} 삭제`} title={t.id && locked(t.id) ? '참가자·낙찰·컵이 있는 조는 지울 수 없어요' : '삭제'} className="grid size-11 shrink-0 place-items-center rounded-lg text-muted hover:bg-sunken disabled:opacity-30">
              <Trash2 size={16} />
            </button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={add}><Plus size={14} /> 조 추가</Button>
        <Button size="sm" onClick={save} disabled={busy}>{busy ? '저장 중…' : '조 저장'}</Button>
        <ErrorLine error={error} />
      </div>
    </Card>
  );
}

function LotsEditor({ data, reload }) {
  const priceOf = new Map(data.prices.map((p) => [p.lot_id, p.retail_100g]));
  const bidLots = new Set(data.bids.map((b) => b.lot_id));
  const [lots, setLots] = useState(() => data.lots.map((l) => ({ ...l, retail_100g: priceOf.get(l.id) ?? '' })));
  const [removed, setRemoved] = useState([]);
  const { run, busy, error, setError } = useAction(reload);
  const started = phaseIndex(data.session.phase) >= phaseIndex('auction');

  const setField = (i, k, v) => setLots((all) => all.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  const move = (i, dir) => setLots((all) => {
    const j = i + dir;
    if (j < 0 || j >= all.length) return all;
    const next = [...all];
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  });
  const remove = (i) => {
    const l = lots[i];
    if (l.id) setRemoved((r) => [...r, l.id]);
    setLots((all) => all.filter((_, j) => j !== i));
  };
  const canRemove = (l) => !l.id || (l.status === 'waiting' && !bidLots.has(l.id));
  const add = (preset = {}) => setLots((all) => [...all, { origin: '', status: 'waiting', retail_100g: '', ...preset }]);

  const save = () => {
    if (lots.some((l) => !l.origin?.trim())) {
      setError('국가·지역은 꼭 적어 주세요.');
      return;
    }
    run(async () => {
      await saveLots(data.session.id, lots.map((l, i) => ({ ...l, prev_no: l.no ?? null, no: i + 1, origin: l.origin.trim() })), removed);
      setRemoved([]);
    });
  };

  const priced = lots.map((l) => Number(l.retail_100g)).filter((v) => v > 0);
  const spread = priced.length >= 2 ? Math.max(...priced) / Math.min(...priced) : null;

  return (
    <Card className="space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-lg font-bold">로트 · 정보 카드 <span className="text-sm font-normal text-muted">{lots.length}개 · 로트당 50g</span></h2>
        {spread != null && (
          <p className={cx('text-sm font-semibold tnum', spread >= 3 ? 'text-ok' : 'text-accent')}>
            최고가 ÷ 최저가 = {spread.toFixed(1)}배 {spread >= 3 ? '✓' : '(3배 이상 권장)'}
          </p>
        )}
      </div>
      <p className="text-sm text-muted">실제가(원/100g)는 운영진만 볼 수 있고, 공개 단계에서 하나씩 엽니다. 로스팅일은 행사일 기준 5~14일 사이로 맞추세요.</p>
      {!lots.length && (
        <Button variant="outline" onClick={() => EXAMPLE_LOTS.forEach((p) => add(p))}>기획서 예시 7종으로 채우기</Button>
      )}
      <ol className="space-y-3">
        {lots.map((lot, i) => (
          <li key={lot.id ?? `new-${i}`} className="rounded-2xl border border-line bg-paper p-3 sm:p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="font-display text-2xl text-accent">{lotMark(i + 1)}</span>
              <span className="flex gap-1">
                <IconBtn label="위로" onClick={() => move(i, -1)} disabled={started || i === 0}><ArrowUp size={16} /></IconBtn>
                <IconBtn label="아래로" onClick={() => move(i, 1)} disabled={started || i === lots.length - 1}><ArrowDown size={16} /></IconBtn>
                <IconBtn label="삭제" onClick={() => remove(i)} disabled={!canRemove(lot)}><Trash2 size={16} /></IconBtn>
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {LOT_FIELDS.map((f) => (
                <div key={f.key} className={cx(f.key === 'origin' && 'col-span-2')}>
                  <Label htmlFor={`lot-${i}-${f.key}`}>{f.label}{f.required ? ' *' : ''}</Label>
                  <input id={`lot-${i}-${f.key}`} className="field" value={lot[f.key] ?? ''} onChange={(e) => setField(i, f.key, e.target.value)} />
                </div>
              ))}
              <div>
                <Label htmlFor={`lot-${i}-roasted`}>로스팅일</Label>
                <input id={`lot-${i}-roasted`} type="date" className="field" value={lot.roasted_on ?? ''} onChange={(e) => setField(i, 'roasted_on', e.target.value)} />
              </div>
              <div>
                <Label htmlFor={`lot-${i}-price`} hint="원/100g · 비공개">실제가</Label>
                <input id={`lot-${i}-price`} type="number" min={0} inputMode="numeric" className="field tnum" value={lot.retail_100g} onChange={(e) => setField(i, 'retail_100g', e.target.value)} />
              </div>
              <div className="col-span-2">
                <Label htmlFor={`lot-${i}-note`} hint="선택">카드 메모</Label>
                <input id={`lot-${i}-note`} className="field" maxLength={200} value={lot.note ?? ''} onChange={(e) => setField(i, 'note', e.target.value)} />
              </div>
            </div>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={() => add()}><Plus size={14} /> 로트 추가</Button>
        <Button size="sm" onClick={save} disabled={busy}>{busy ? '저장 중…' : '로트 저장'}</Button>
        <ErrorLine error={error} />
      </div>
    </Card>
  );
}

function IconBtn({ label, children, ...rest }) {
  return (
    <button type="button" aria-label={label} title={label} className="grid size-10 place-items-center rounded-lg text-ink-soft hover:bg-sunken disabled:opacity-30" {...rest}>
      {children}
    </button>
  );
}

function Roster({ data, reload }) {
  const { run, error } = useAction(reload);
  const { session, teams, entries } = data;
  return (
    <Card className="space-y-3 p-4 sm:p-5">
      <h2 className="text-lg font-bold">참가자 <span className="text-sm font-normal text-muted">{entries.length}명</span></h2>
      {!entries.length && <p className="text-sm text-muted">열람 단계가 되면 참가자가 QR로 들어와 직접 조를 고릅니다.</p>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {teams.map((t) => {
          const members = entries.filter((e) => e.team_id === t.id);
          return (
            <div key={t.id} className="rounded-xl border border-line p-3">
              <p className="font-bold">{t.name} <span className="text-sm font-normal text-muted">{members.length}명</span></p>
              <ul className="mt-2 space-y-1.5">
                {members.map((m) => (
                  <li key={m.user_id} className="flex items-center gap-2 text-sm">
                    <span className="min-w-0 flex-1 truncate">{m.name}</span>
                    <label className="sr-only" htmlFor={`mv-${m.user_id}`}>{m.name} 조 옮기기</label>
                    <select id={`mv-${m.user_id}`} value={m.team_id} onChange={(e) => run(() => moveEntry(session.id, m.user_id, e.target.value))} className="h-9 rounded-lg border border-line bg-surface px-2 text-sm">
                      {teams.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                    </select>
                    <IconBtn label={`${m.name} 빼기`} onClick={() => run(() => removeEntry(session.id, m.user_id))}><Trash2 size={14} /></IconBtn>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
      <ErrorLine error={error} />
    </Card>
  );
}

function DangerZone({ session }) {
  const navigate = useNavigate();
  const [error, setError] = useState('');
  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
      <ConfirmButton variant="danger" size="sm" question="경매와 모든 기록을 지울까요? 되돌릴 수 없어요." onConfirm={async () => {
        try {
          await deleteAuction(session.id);
          navigate('/auction', { replace: true });
        } catch (e) {
          setError(e.message);
        }
      }}>
        <Trash2 size={14} /> 이 경매 삭제
      </ConfirmButton>
      <ErrorLine error={error} />
    </div>
  );
}

// ───────────────────────── 경매 탭 ─────────────────────────
function AuctionTab({ data, state, reload, onDone }) {
  const { session, bids, entries, cups } = data;
  const offset = useServerOffset();
  const { run, busy, error } = useAction(reload);
  const live = session.phase === 'auction';
  const sim = state.open.some((l) => l.round === 'sim');

  const openNext = () => run(async () => {
    const first = state.openedCount + 1;
    if (state.next.kind === 'single') {
      await openLots(session.id, [pickRandom(state.waiting).id], { round: 'single', firstOrder: first });
    } else if (state.next.kind === 'sim') {
      await openLots(session.id, state.waiting.map((l) => l.id), { round: 'sim', firstOrder: first, timerSeconds: session.sim_seconds });
    } else if (state.next.kind === 'no-bidders') {
      await markUnsold(state.waiting.map((l) => l.id), first);
    }
  });

  const closeSim = () => run(() => closeLots(session.id, state.open.map((l) => ({ id: l.id, ...closeOutcome(state.highs.get(l.id)) }))));

  // 마지막으로 끝난 로트(동시 경매면 함께 끝난 로트들)를 되돌리기
  const lastClosed = state.closed.at(-1);
  const lastGroup = !lastClosed ? [] : lastClosed.round === 'sim'
    ? state.closed.filter((l) => l.round === 'sim')
    : lastClosed.round == null ? state.closed.filter((l) => l.round == null) : [lastClosed];
  const undoClose = () => run(async () => {
    const ids = lastGroup.map((l) => l.id);
    if (lastClosed.round == null) await resetLots(ids);
    else await reopenLots(ids);
  });

  return (
    <div className="space-y-5">
      {!live && <Notice>지금은 {PHASES[phaseIndex(session.phase)].label} 단계예요. 경매 단계에서 진행 버튼이 열립니다.</Notice>}

      {live && !state.open.length && (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
          <div>
            <p className="font-bold">
              {state.next.kind === 'single' && `다음은 ${state.openedCount + 1}번째 로트 — 공개 호가`}
              {state.next.kind === 'sim' && `남은 ${state.next.count}개는 동시 경매`}
              {state.next.kind === 'no-bidders' && `모든 조가 낙찰받았어요. 남은 ${state.next.count}개는 유찰돼요.`}
              {state.next.kind === 'finished' && '경매가 끝났어요.'}
            </p>
            <p className="text-sm text-muted">남은 로트 {state.waiting.length}개 · 낙찰 대기 조 {state.eligibleTeams.length}개</p>
          </div>
          {state.next.kind === 'single' && <Button onClick={openNext} disabled={busy}><Shuffle size={16} /> 다음 로트 추첨</Button>}
          {state.next.kind === 'sim' && <Button onClick={openNext} disabled={busy}><Timer size={16} /> 동시 경매 시작 ({session.sim_seconds}초)</Button>}
          {state.next.kind === 'no-bidders' && <Button onClick={openNext} disabled={busy}>남은 로트 유찰 처리</Button>}
          {state.next.kind === 'finished' && <Button onClick={onDone}>컵 만들기로 <ArrowRight size={16} /></Button>}
        </Card>
      )}

      <LiveLots
        session={session}
        state={state}
        bids={bids}
        offset={offset}
        simActions={live && sim ? (
          <>
            <Button variant="ghost" size="sm" onClick={() => run(() => restartTimer(session.id, session.sim_seconds))} disabled={busy}>
              <RotateCcw size={14} /> {session.sim_seconds}초로
            </Button>
            <ConfirmButton question="지금 최고가로 마감할까요?" onConfirm={closeSim} disabled={busy}>
              <Gavel size={16} /> 마감 확정
            </ConfirmButton>
          </>
        ) : undefined}
        controls={live ? (lot, high) => (
          <BidControls key={lot.id} data={data} state={state} lot={lot} high={high} sim={sim} reload={reload} />
        ) : undefined}
      />

      <ErrorLine error={error} />
      <TeamBoard state={state} entries={entries} finished={state.finished} session={session} />
      <ClosedLots state={state} />
      {live && lastGroup.length > 0 && !state.open.length && (
        <ConfirmButton variant="ghost" size="sm" disabled={busy || cups.length > 0} question={`${lastGroup.map((l) => lotMark(l.no)).join(' ')} 결과를 되돌릴까요?`} onConfirm={undoClose}>
          <Undo2 size={14} /> 마지막 결과 되돌리기{cups.length > 0 ? ' (컵을 만든 뒤엔 불가)' : ''}
        </ConfirmButton>
      )}
    </div>
  );
}

function BidControls({ data, state, lot, high, sim, reload }) {
  const { session, bids } = data;
  const [teamId, setTeamId] = useState('');
  const [amount, setAmount] = useState(String(minBid(session, high)));
  const { run, busy, error, setError } = useAction(reload);
  const highAmount = high?.amount;
  useEffect(() => {
    setAmount(String(minBid(session, high)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highAmount, session.start_price, session.bid_step]);

  const value = Number(amount);
  const problem = teamId ? bidError({ session, state, lot, teamId, amount: value }) : null;
  const lotBids = bids.filter((b) => b.lot_id === lot.id).sort((a, b) => b.amount - a.amount);
  const teamName = (id) => state.teamById.get(id)?.team.name ?? '?';

  const submit = (e) => {
    e.preventDefault();
    if (!teamId) { setError('입찰한 조를 골라 주세요.'); return; }
    if (problem) { setError(problem); return; }
    run(async () => {
      await recordBid(session.id, { lotId: lot.id, teamId, amount: value }, { timerSeconds: sim ? session.sim_seconds : 0 });
      setTeamId('');
    });
  };
  const bump = (n) => setAmount(String(Math.max(minBid(session, high), (Number(amount) || 0) + n)));

  return (
    <form onSubmit={submit} className="mt-4 space-y-3 border-t border-line pt-4">
      <div role="radiogroup" aria-label={`${lotMark(lot.no)} 입찰한 조`} className="flex flex-wrap gap-2">
        {state.teams.map(({ team, eligible }) => {
          const leadingHere = high?.team_id === team.id;
          const leadingOther = state.leading.get(team.id) && state.leading.get(team.id) !== lot.id;
          const disabled = !eligible || leadingHere || leadingOther;
          return (
            <button
              key={team.id}
              type="button"
              role="radio"
              aria-checked={teamId === team.id}
              disabled={disabled}
              onClick={() => { setTeamId(team.id); setError(''); }}
              className={cx(
                'h-11 rounded-lg border px-3 text-sm font-semibold transition-colors disabled:cursor-not-allowed',
                teamId === team.id ? 'border-ink bg-ink text-paper' : 'border-line bg-surface hover:border-line-strong',
                disabled && 'opacity-40',
              )}
            >
              {team.name}
              {!eligible && <span className="ml-1 text-xs font-normal">낙찰됨</span>}
              {leadingHere && <span className="ml-1 text-xs font-normal">최고가</span>}
              {leadingOther && eligible && <span className="ml-1 text-xs font-normal">다른 로트 선두</span>}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <div className="w-32">
          <Label htmlFor={`amt-${lot.id}`}>금액</Label>
          <input id={`amt-${lot.id}`} type="number" inputMode="numeric" step={session.bid_step} min={minBid(session, high)} className="field tnum text-lg font-bold" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>
        <Button variant="outline" size="sm" onClick={() => bump(session.bid_step)}>+{credits(session.bid_step)}</Button>
        <Button variant="outline" size="sm" onClick={() => bump(session.bid_step * 5)}>+{credits(session.bid_step * 5)}</Button>
        <Button type="submit" disabled={busy || !teamId}>입찰 기록</Button>
      </div>
      {(problem || error) && <p className="text-sm font-semibold text-accent" role="alert">{error || problem}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {lotBids.length > 0 && (
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => run(() => undoBid(lotBids[0].id))}>
            <Undo2 size={14} /> 마지막 입찰 취소 ({teamName(lotBids[0].team_id)} {credits(lotBids[0].amount)})
          </Button>
        )}
        {!sim && (
          <ConfirmButton
            className="ml-auto"
            variant={high ? 'accent' : 'outline'}
            disabled={busy}
            question={high ? `${teamName(high.team_id)}에 ${credits(high.amount)}로 낙찰할까요?` : '아무도 안 불렀어요. 유찰할까요?'}
            onConfirm={() => run(() => closeLots(session.id, [{ id: lot.id, ...closeOutcome(high) }]))}
          >
            <Gavel size={16} /> {high ? `낙찰 — ${teamName(high.team_id)} ${credits(high.amount)}` : '유찰'}
          </ConfirmButton>
        )}
      </div>
    </form>
  );
}

// ───────────────────────── 컵·채점 탭 ─────────────────────────
function CupsTab({ data, state, reload }) {
  const { session, teams, lots, cups, entries, scores, cupResults } = data;
  const { run, busy, error } = useAction(reload);
  const teamById = new Map(teams.map((t) => [t.id, t]));
  const lotById = new Map(lots.map((l) => [l.id, l]));
  const resultByCup = new Map(cupResults.map((r) => [r.cup_id, r]));
  const canMake = state.finished && phaseIndex(session.phase) <= phaseIndex('auction');

  const make = () => run(() => replaceCups(session.id, planCups({ teams, lots })));

  return (
    <div className="space-y-5">
      {!state.finished && <Notice>경매가 끝나면 컵을 만들 수 있어요.</Notice>}
      {state.finished && !cups.length && (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
          <div>
            <p className="font-bold">컵 만들기</p>
            <p className="text-sm text-muted">조마다 1잔(낙찰 로트, 없으면 {session.penalty_label}) + 유찰 로트 중 추첨한 1잔. 세 자리 코드를 무작위로 붙여요.</p>
          </div>
          <Button onClick={make} disabled={busy || !canMake}>컵 만들기</Button>
        </Card>
      )}
      <ErrorLine error={error} />

      {cups.length > 0 && (
        <Card className="overflow-x-auto p-4 sm:p-5 print:border-0 print:shadow-none">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 print:hidden">
            <h2 className="text-lg font-bold">컵 코드표 <span className="text-sm font-normal text-muted">운영진만 · 컵에 코드 스티커를 붙일 때</span></h2>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => window.print()}><Printer size={14} /> 인쇄</Button>
              {canMake && (
                <ConfirmButton variant="ghost" size="sm" question={scores.length ? `다시 뽑으면 채점 ${scores.length}건도 지워져요. 계속할까요?` : '코드와 유찰 컵을 다시 뽑을까요?'} onConfirm={make} disabled={busy}>
                  <Shuffle size={14} /> 다시 뽑기
                </ConfirmButton>
              )}
            </div>
          </div>
          <table className="w-full min-w-[30rem] text-left text-sm">
            <thead className="border-b border-line text-xs text-muted">
              <tr>
                <th scope="col" className="py-2 font-semibold">컵 코드</th>
                <th scope="col" className="py-2 font-semibold">구분</th>
                <th scope="col" className="py-2 font-semibold">내리는 사람</th>
                <th scope="col" className="py-2 font-semibold">원두</th>
                <th scope="col" className="py-2 text-right font-semibold">채점</th>
                <th scope="col" className="py-2 text-right font-semibold">중간 점수</th>
              </tr>
            </thead>
            <tbody>
              {cups.map((c) => {
                const lot = lotById.get(c.lot_id);
                const r = resultByCup.get(c.id);
                return (
                  <tr key={c.id} className="border-b border-line last:border-0">
                    <td className="py-2.5 font-display text-2xl tnum">{c.code}</td>
                    <td className="py-2.5">{CUP_KIND[c.kind]}</td>
                    <td className="py-2.5 font-semibold">{c.team_id ? teamById.get(c.team_id)?.name : '진행자'}</td>
                    <td className="py-2.5">{lot ? `${lotMark(lot.no)} ${lot.origin}` : session.penalty_label}</td>
                    <td className="py-2.5 text-right tnum">{r?.raters ?? 0}명</td>
                    <td className="py-2.5 text-right font-semibold tnum">{r?.score ?? '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}

      {cups.length > 0 && phaseIndex(session.phase) >= phaseIndex('scoring') && (
        <Card className="p-4 sm:p-5">
          <h2 className="text-lg font-bold">채점 현황</h2>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {entries.map((e) => {
              const expected = cups.filter((c) => c.team_id !== e.team_id).length;
              const done = scores.filter((s) => s.user_id === e.user_id).length;
              return (
                <li key={e.user_id} className={cx('flex items-center justify-between rounded-xl border px-3 py-2 text-sm', done >= expected ? 'border-ok/50' : 'border-line')}>
                  <span className="truncate"><strong>{e.name}</strong> <span className="text-muted">{teamById.get(e.team_id)?.name}</span></span>
                  <span className={cx('font-semibold tnum', done >= expected && 'text-ok')}>{done}/{expected}</span>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}

// ───────────────────────── 공개 탭 ─────────────────────────
function RevealTab({ data, reload }) {
  const { session, lots, cups, cupResults, prices } = data;
  const { run, busy, error } = useAction(reload);
  const reveal = session.phase === 'reveal';
  const seq = revealSequence({ lots, cups, cupResults });
  const lotById = new Map(lots.map((l) => [l.id, l]));
  const priceOf = new Map(prices.map((p) => [p.lot_id, p.retail_100g]));
  const cupOf = new Map(cups.filter((c) => c.lot_id).map((c) => [c.lot_id, c]));
  const scoreOf = new Map(cupResults.map((r) => [r.cup_id, r.score]));
  const nextId = seq.find((id) => !lotById.get(id)?.price_revealed);
  const allShown = !nextId;

  return (
    <div className="space-y-5">
      {!reveal && <Notice>공개 단계가 되면 참가자 화면과 큰 화면에 결과가 열려요. 지금은 운영진 미리보기예요.</Notice>}
      <Card className="space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-auto text-lg font-bold">실제가 공개 <span className="text-sm font-normal text-muted">컵 점수가 낮은 로트부터</span></h2>
          <Button onClick={() => run(() => setPriceRevealed([nextId], true))} disabled={!reveal || busy || allShown}>
            <Eye size={16} /> 다음 공개{nextId ? ` — ${lotMark(lotById.get(nextId).no)}` : ''}
          </Button>
          <Button variant="outline" onClick={() => run(() => setPriceRevealed(seq, true))} disabled={!reveal || busy || allShown}>모두 공개</Button>
          <Button variant="ghost" onClick={() => run(() => setPriceRevealed(seq, false))} disabled={busy}><EyeOff size={16} /> 모두 숨기기</Button>
        </div>
        <ol className="grid gap-2 sm:grid-cols-2">
          {seq.map((id, i) => {
            const lot = lotById.get(id);
            const cup = cupOf.get(id);
            return (
              <li key={id} className={cx('flex items-center gap-3 rounded-xl border px-3 py-2 text-sm', lot.price_revealed ? 'border-ink' : 'border-line', id === nextId && 'ring-2 ring-accent')}>
                <span className="w-5 text-muted tnum">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="font-semibold">{lotMark(lot.no)} {lot.origin}</span>
                  <span className="block text-xs text-muted">{cup ? `컵 ${cup.code} · ${scoreOf.get(cup.id) ?? '—'}점` : '컵 없음'}</span>
                </span>
                <span className="font-semibold tnum">{won(priceOf.get(id))}</span>
                <button type="button" disabled={!reveal || busy} onClick={() => run(() => setPriceRevealed([id], !lot.price_revealed))} aria-label={lot.price_revealed ? `${lot.origin} 숨기기` : `${lot.origin} 공개`} className="grid size-10 place-items-center rounded-lg hover:bg-sunken disabled:opacity-30">
                  {lot.price_revealed ? <Eye size={16} /> : <EyeOff size={16} className="text-muted" />}
                </button>
              </li>
            );
          })}
        </ol>
        <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
          <Button variant={session.awards_revealed ? 'outline' : 'accent'} onClick={() => run(() => setAwardsRevealed(session.id, !session.awards_revealed))} disabled={!reveal || busy}>
            {session.awards_revealed ? '시상 숨기기' : '시상 공개'}
          </Button>
          {!allShown && <span className="text-sm text-muted">감정가상은 실제가를 모두 열어야 계산돼요.</span>}
          <ErrorLine error={error} />
        </div>
      </Card>
      <RevealBoard data={data} adminView />
    </div>
  );
}

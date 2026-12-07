import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ChevronRight, Gavel, Plus, Settings2 } from 'lucide-react';
import { useAsync } from '../lib/db.js';
import { createAuction, listAuctions } from '../lib/auctionDb.js';
import { useAuth } from '../lib/auth.jsx';
import { isConfigured } from '../lib/supabase.js';
import { phaseInfo } from '../lib/auction.js';
import { formatDate, todayKey } from '../lib/format.js';
import { Button, Card, Label, Notice, PageHeader, Spinner, cx } from '../components/ui.jsx';

export default function Auctions() {
  const { isAdmin } = useAuth();
  const { data, loading, error } = useAsync(listAuctions, []);
  const [creating, setCreating] = useState(false);

  return (
    <>
      <PageHeader
        eyebrow="Bean Auction" title="원두 경매"
        action={isAdmin && !creating && <Button onClick={() => setCreating(true)}><Plus size={18} /> 새 경매</Button>}
      >
        원두 정체를 모르는 채로 맛만 보고 채점하고, 그 입맛으로 경매해요. 마지막에 원두 정체와 실제 가격을 열어 봐요.
      </PageHeader>

      {!isConfigured && <Notice>Supabase가 연결되면 운영진이 연 경매가 여기에 보여요.</Notice>}
      {error && <Notice tone="accent">{error}</Notice>}
      {creating && <CreateForm onCancel={() => setCreating(false)} />}
      {loading ? <Spinner /> : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {(data ?? []).map((a) => (
            <li key={a.id}>
              <Card className="flex items-center gap-3 p-4 transition-colors hover:border-line-strong">
                <span className="grid size-11 shrink-0 place-items-center rounded-full bg-accent-soft text-accent"><Gavel size={20} aria-hidden /></span>
                <Link to={`/auction/${a.id}`} className="min-w-0 flex-1">
                  <span className="block truncate font-bold">{a.title}</span>
                  <span className="text-sm text-muted tnum">{formatDate(a.held_on)} · {phaseInfo(a.phase).label}</span>
                </Link>
                {isAdmin && (
                  <Button variant="ghost" size="sm" to={`/auction/${a.id}/run`} aria-label={`${a.title} 운영 콘솔`}>
                    <Settings2 size={16} /> 운영
                  </Button>
                )}
                <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
              </Card>
            </li>
          ))}
          {data && !data.length && isConfigured && (
            <li className="text-sm text-muted">아직 열린 경매가 없어요.</li>
          )}
        </ul>
      )}
    </>
  );
}

function CreateForm({ onCancel }) {
  const navigate = useNavigate();
  const [form, setForm] = useState({ title: '원두 경매', held_on: todayKey(), teamCount: 5 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const s = await createAuction({ title: form.title.trim(), held_on: form.held_on, teamCount: Number(form.teamCount) });
      navigate(`/auction/${s.id}/run`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Card as="form" onSubmit={submit} className="mb-6 grid gap-4 p-4 sm:grid-cols-[1fr_11rem_7rem_auto] sm:items-end sm:p-5">
      <div>
        <Label htmlFor="new-title">이름</Label>
        <input id="new-title" className="field" required maxLength={60} value={form.title} onChange={set('title')} />
      </div>
      <div>
        <Label htmlFor="new-date">날짜</Label>
        <input id="new-date" type="date" className="field" required value={form.held_on} onChange={set('held_on')} />
      </div>
      <div>
        <Label htmlFor="new-teams">조 개수</Label>
        <input id="new-teams" type="number" min={1} max={12} className="field" required value={form.teamCount} onChange={set('teamCount')} />
      </div>
      <div className={cx('flex gap-2')}>
        <Button type="submit" disabled={busy}>{busy ? '만드는 중…' : '만들기'}</Button>
        <Button variant="ghost" onClick={onCancel}>취소</Button>
      </div>
      {error && <p className="text-sm text-accent sm:col-span-4" role="alert">{error}</p>}
    </Card>
  );
}

'use client';

// 管理画面：見学きっぷの審査。AIの判定は参考。公開・差し戻し・中止は人が決める
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useAdmin } from '../AdminShell';
import { Badge, Button, Field, Notice } from '@/components/ui';
import { fmtSlot, visitKindLabel, visitPhase, type VisitSlot } from '@/lib/visitRules';

type Level = 'ok' | 'needs_check' | 'ng';
type Check = 'discrimination' | 'selection_or_labor' | 'safety' | 'inappropriate' | 'kind';
type Visit = {
  id: string;
  company: string;
  kind: string;
  title: string;
  description: string;
  slots: VisitSlot[];
  place_type: 'onsite' | 'online';
  place: string;
  capacity_note: string;
  belongings: string;
  transport_note: string;
  safety_note: string;
  apply_deadline: string | null;
  apply_method: 'url' | 'email' | 'phone';
  apply_target: string;
  status: 'pending' | 'published' | 'rejected' | 'cancelled';
  reject_reason: string | null;
  updated_at: string;
  ai_review: { verdict: Level; items: { check: Check; level: Level; message: string; quote: string }[] } | null;
};

const LEVEL: Record<Level, { label: string; tone: 'ok' | 'warn' | 'danger' }> = {
  ok: { label: '問題なし', tone: 'ok' },
  needs_check: { label: '要確認', tone: 'warn' },
  ng: { label: 'NG', tone: 'danger' },
};
const CHECK_LABEL: Record<Check, string> = {
  discrimination: '年齢・性別などで絞る表現',
  selection_or_labor: '選考や労働に見える表現',
  safety: '時間・場所・安全',
  inappropriate: '不適切な内容・勧誘',
  kind: '種類が合っているか',
};
function stateOf(v: Visit): { label: string; tone: 'ok' | 'warn' | 'danger' | 'neutral' } {
  if (v.status === 'pending') return { label: '審査中', tone: 'warn' };
  if (v.status === 'rejected') return { label: '差し戻し', tone: 'danger' };
  if (v.status === 'cancelled') return { label: '中止', tone: 'neutral' };
  const p = visitPhase(v);
  return p === 'open' ? { label: '公開中', tone: 'ok' } : { label: p === 'closed' ? '受付終了' : '終了', tone: 'neutral' };
}

export default function AdminVisitsPage() {
  const { token } = useAdmin();
  const auth = useMemo(() => ({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }), [token]);
  const [tab, setTab] = useState<'pending' | 'all'>('pending');
  const [visits, setVisits] = useState<Visit[]>([]);
  const [ai, setAi] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/visits', { headers: auth, cache: 'no-store' });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || '読み込めませんでした');
      setVisits(j.visits ?? []);
      setAi(!!j.ai);
    } catch (e) {
      setMsg({ tone: 'danger', text: e instanceof Error ? e.message : '読み込めませんでした' });
    } finally {
      setLoading(false);
    }
  }, [auth]);

  useEffect(() => {
    load();
  }, [load]);

  const act = async (v: Visit, action: 'approve' | 'reject' | 'cancel' | 'ai_review') => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/admin/visits/${v.id}`, {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ action, reason: reasons[v.id], seenUpdatedAt: v.updated_at }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'うまくいきませんでした');
      setMsg({ tone: 'ok', text: j.message || '保存しました' });
      await load();
    } catch (e) {
      setMsg({ tone: 'danger', text: e instanceof Error ? e.message : 'うまくいきませんでした' });
    } finally {
      setBusy(false);
    }
  };

  const pending = visits.filter((v) => v.status === 'pending');
  const list = tab === 'pending' ? pending : visits;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-ink sm:text-2xl">見学きっぷ</h1>
          <p className="mt-1 text-sm text-ink-2">企業が出す職場見学・社員と話す会・1日体験などの審査です。申し込みは若者から企業へ直接届きます。</p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line-strong bg-paper px-3 py-2 text-sm text-ink hover:bg-surface"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden />
          最新にする
        </button>
      </div>

      <div role="tablist" aria-label="見学きっぷの画面" className="flex flex-wrap gap-2">
        {(['pending', 'all'] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`rounded-full border px-4 py-2 text-sm font-semibold ${tab === t ? 'border-brand bg-brand text-white' : 'border-line-strong bg-paper text-ink hover:bg-surface'}`}
          >
            {t === 'pending' ? `審査待ち（${pending.length}）` : `すべて（${visits.length}）`}
          </button>
        ))}
      </div>

      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {loading && <p className="text-sm text-ink-2">読み込み中…</p>}
      {!loading && list.length === 0 && <p className="text-sm text-ink-2">ここに出る見学きっぷはありません。</p>}

      <section className="space-y-3">
        {list.map((v) => {
          const st = stateOf(v);
          const live = v.status === 'published' && visitPhase(v) !== 'ended';
          const rows: [string, string][] = [
            ['内容', v.description],
            ['日時', v.slots.map(fmtSlot).join('\n')],
            ['申込締切', v.apply_deadline ? new Date(v.apply_deadline).toLocaleDateString('ja-JP', { timeZone: 'Asia/Tokyo' }) : '—'],
            ['場所', `${v.place_type === 'online' ? 'オンライン' : '現地'}　${v.place}`],
            ['定員の目安', v.capacity_note],
            ['持ち物・服装', v.belongings],
            ['交通費', v.transport_note],
            ['安全上の条件', v.safety_note],
            ['申込先', `${{ url: 'URL', email: 'メール', phone: '電話' }[v.apply_method]}　${v.apply_target}`],
          ];
          return (
            <article key={v.id} className="space-y-3 rounded-panel bg-paper p-5 shadow-card">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={st.tone}>{st.label}</Badge>
                <span className="text-sm text-ink-2">
                  {v.company}／{visitKindLabel(v.kind)}
                </span>
              </div>
              <h2 className="text-lg font-semibold text-ink">{v.title}</h2>
              <dl className="space-y-2 text-[15px]">
                {rows
                  .filter(([, t]) => t.trim())
                  .map(([k, t]) => (
                    <div key={k} className="sm:grid sm:grid-cols-[120px_1fr]">
                      <dt className="text-sm font-semibold text-ink-2">{k}</dt>
                      <dd className="whitespace-pre-wrap break-words text-ink">{t}</dd>
                    </div>
                  ))}
              </dl>
              {v.reject_reason && <Notice tone="warn">理由：{v.reject_reason}</Notice>}

              {v.status === 'pending' && (
                <div className="rounded-ctl border border-line p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2 font-semibold text-ink">
                    AIの事前チェック
                    {v.ai_review && <Badge tone={LEVEL[v.ai_review.verdict].tone}>{LEVEL[v.ai_review.verdict].label}</Badge>}
                    <Button size="sm" variant="ghost" disabled={busy || !ai} onClick={() => act(v, 'ai_review')}>
                      もう一度チェック
                    </Button>
                  </div>
                  {v.ai_review ? (
                    <ul className="mt-1 space-y-2">
                      {v.ai_review.items.map((i) => (
                        <li key={i.check}>
                          <Badge tone={LEVEL[i.level].tone}>{LEVEL[i.level].label}</Badge> <span className="font-semibold">{CHECK_LABEL[i.check]}</span>
                          {i.level !== 'ok' && <p className="mt-0.5">{i.message}</p>}
                          {i.level !== 'ok' && i.quote && <p className="mt-0.5 border-l-2 border-line-strong pl-2 text-xs text-ink-2">「{i.quote}」</p>}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-1 text-ink-2">{ai ? 'この内容に対する判定がありません。「もう一度チェック」で作れます。' : 'AIはオフです（APIキーが未設定）。'}</p>
                  )}
                </div>
              )}

              {(v.status === 'pending' || live) && (
                <div className="space-y-3">
                  {v.status === 'pending' && (
                    <>
                      <p className="text-xs text-ink-2">
                        確かめること：場所が会社の事業所かオンラインか／業種（酒類中心の店・夜の飲食店・風俗営業は載せない）／選考や仕事をさせる内容でないか／申込先が会社のものか
                      </p>
                      <Button size="sm" disabled={busy} onClick={() => act(v, 'approve')}>
                        確かめたので公開する
                      </Button>
                    </>
                  )}
                  <Field htmlFor={`reason-${v.id}`} label={v.status === 'pending' ? '差し戻す理由' : '中止にする理由'} hint="企業のマイページとメールに出ます">
                    <textarea
                      id={`reason-${v.id}`}
                      className="field-input min-h-[80px]"
                      maxLength={1000}
                      value={reasons[v.id] ?? ''}
                      onChange={(e) => setReasons({ ...reasons, [v.id]: e.target.value })}
                    />
                  </Field>
                  <Button size="sm" variant={live ? 'danger' : 'secondary'} disabled={busy || !(reasons[v.id] ?? '').trim()} onClick={() => act(v, live ? 'cancel' : 'reject')}>
                    {live ? '中止にする（元に戻せません）' : '企業に差し戻す'}
                  </Button>
                </div>
              )}
            </article>
          );
        })}
      </section>
    </div>
  );
}

'use client';

// 管理画面：求人（審査・一覧・ジャンル・「内容が違う」の知らせ・設定）
// ・審査はチェックリスト（年齢条件／労働条件の記載もれ／応募先／ジャンル）を全部確かめてから公開。却下は理由が必須
// ・公開中の求人の変更は、今の内容と並べて確かめ、承認すると反映（承認までは今の内容のまま載る）
// ・AI審査：申請のときにAIが先に確かめた判定（問題なし／要確認／NG）を出す。公開するかは運営が決める
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, RefreshCw } from 'lucide-react';
import { useAdmin } from '../AdminShell';
import { Badge, Button, Field, Notice } from '@/components/ui';

type Content = {
  genre_id: string;
  title: string;
  employment_type: string;
  description: string;
  location: string;
  wage: string;
  working_hours: string;
  holidays: string;
  requirements: string;
  age_condition: 'none' | 'youth_regular_upper_limit';
  age_upper_limit: number | null;
  age_reason: string | null;
  apply_method: 'url' | 'email' | 'phone';
  apply_target: string;
};
type Posting = Content & {
  id: string;
  company: string;
  company_email: string;
  sponsor_status: string;
  status: 'draft' | 'pending' | 'published' | 'rejected' | 'closed';
  reject_reason: string | null;
  pending_changes: Content | null;
  revision_status: 'pending' | 'rejected' | null;
  revision_reject_reason: string | null;
  submitted_at: string | null;
  revision_submitted_at: string | null;
  published_at: string | null;
  content_updated_at: string | null;
  expires_at: string | null;
  closed_reason: string | null;
  updated_at: string;
  image_url: string | null;
  pending_image_url: string | null;
  stats: { views: number; applyClicks: number };
  easy_summary: string | null;
  ai_review: AiReview | null;
};
type AiLevel = 'ok' | 'needs_check' | 'ng';
type AiReview = {
  verdict: AiLevel;
  items: { check: string; label: string; level: AiLevel; message: string; quote: string }[];
  created_at: string;
  stale: boolean;
};
const AI_LEVEL: Record<AiLevel, { label: string; tone: 'ok' | 'warn' | 'danger' }> = {
  ok: { label: '問題なし', tone: 'ok' },
  needs_check: { label: '要確認', tone: 'warn' },
  ng: { label: 'NG', tone: 'danger' },
};
type Genre = { id: string; name: string; sort_order: number; is_active: boolean };
type Report = { id: string; posting_id: string; message: string; contact: string | null; status: 'open' | 'resolved'; created_at: string };

const STATUS: Record<Posting['status'], { label: string; tone: 'ok' | 'warn' | 'danger' | 'neutral' }> = {
  draft: { label: '下書き', tone: 'neutral' },
  pending: { label: '審査中', tone: 'warn' },
  published: { label: '公開中', tone: 'ok' },
  rejected: { label: '差し戻し', tone: 'danger' },
  closed: { label: '掲載終了', tone: 'neutral' },
};
const APPLY: Record<Content['apply_method'], string> = { url: 'URL', email: 'メール', phone: '電話' };
const CHECKS = [
  '年齢条件：年齢不問か、上限年齢なら「若年者の正社員募集」で理由が書かれていて、①職業経験を問わない（応募資格・仕事内容に経験の条件がない）②新卒以外も新卒と同等の処遇、になっている（職種名・本文に年齢の条件がない）',
  '労働条件の記載もれがない：仕事内容・勤務地・給与・勤務時間・休日がそろっていて、あいまいでない',
  '応募先が正しい：URL・メール・電話が会社のものになっている（URLは開いて確かめる）',
  'ジャンルが内容に合っている',
  '画像（ある場合）：求人に関係のある写真で、人が写っていれば了承を取っていそう・不適切なものが写っていない',
];
type Tab = 'review' | 'all' | 'genres' | 'reports' | 'settings';

const fmt = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('ja-JP', { timeZone: 'Asia/Tokyo' }) : '—');

function rows(c: Content, genre: (id: string) => string): [string, string][] {
  return [
    ['ジャンル', genre(c.genre_id)],
    ['職種名', c.title],
    ['雇用形態', c.employment_type],
    ['仕事内容', c.description],
    ['勤務地', c.location],
    ['給与', c.wage],
    ['勤務時間', c.working_hours],
    ['休日', c.holidays],
    ['応募資格', c.requirements || '—'],
    ['年齢条件', c.age_condition === 'none' ? '年齢不問' : `${c.age_upper_limit}歳以下（若年者の正社員募集）／理由：${c.age_reason ?? ''}`],
    ['応募方法', `${APPLY[c.apply_method]}：${c.apply_target}`],
  ];
}

export default function AdminJobsPage() {
  const { token } = useAdmin();
  const auth = useMemo(() => ({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }), [token]);
  const [tab, setTab] = useState<Tab>('review');
  const [postings, setPostings] = useState<Posting[]>([]);
  const [genres, setGenres] = useState<Genre[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [noticeNo, setNoticeNo] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [checked, setChecked] = useState<boolean[]>(CHECKS.map(() => false));
  const [reason, setReason] = useState('');
  const [newGenre, setNewGenre] = useState('');
  const [ai, setAi] = useState<{ enabled: boolean; agreement: { decided: number; mismatched: number } } | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch('/api/admin/jobs', { headers: auth, cache: 'no-store' });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || '読み込めませんでした');
      setPostings(j.postings ?? []);
      setGenres(j.genres ?? []);
      setReports(j.reports ?? []);
      setNoticeNo(j.settings?.noticeNo ?? '');
      setAi(j.ai ?? null);
    } catch (e) {
      setMsg({ tone: 'danger', text: e instanceof Error ? e.message : '読み込めませんでした' });
    } finally {
      setLoading(false);
    }
  }, [token, auth]);

  useEffect(() => {
    load();
  }, [load]);

  const genreName = (id: string) => genres.find((g) => g.id === id)?.name ?? '—';
  const review = postings.filter((p) => p.status === 'pending' || (p.status === 'published' && p.revision_status === 'pending'));
  const openReports = reports.filter((r) => r.status === 'open');

  const call = async (url: string, method: string, body: unknown, ok?: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(url, { method, headers: auth, body: JSON.stringify(body) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'うまくいきませんでした');
      setMsg({ tone: 'ok', text: j.message || ok || '保存しました' });
      return true;
    } catch (e) {
      setMsg({ tone: 'danger', text: e instanceof Error ? e.message : 'うまくいきませんでした' });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const openReview = (id: string) => {
    setOpenId(openId === id ? null : id);
    setChecked(CHECKS.map(() => false));
    setReason('');
  };

  const decide = async (p: Posting, action: 'approve' | 'reject' | 'approve_revision' | 'reject_revision' | 'close') => {
    if (await call(`/api/admin/jobs/${p.id}`, 'POST', { action, reason, seenUpdatedAt: p.updated_at })) {
      setOpenId(null);
      await load();
    }
  };

  // AIの操作（審査画面は開いたまま）
  const aiAction = async (p: Posting, action: 'ai_review' | 'ai_summary') => {
    if (await call(`/api/admin/jobs/${p.id}`, 'POST', { action })) await load();
  };

  const moveGenre = async (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= genres.length) return;
    const next = [...genres];
    [next[i], next[j]] = [next[j], next[i]];
    setGenres(next);
    if (!(await call('/api/admin/job-genres', 'PATCH', { order: next.map((g) => g.id) }, '並び順を保存しました'))) await load();
  };

  const tabs: { id: Tab; label: string }[] = [
    { id: 'review', label: `審査（${review.length}）` },
    { id: 'all', label: `すべての求人（${postings.length}）` },
    { id: 'genres', label: 'ジャンル' },
    { id: 'reports', label: `内容が違うの知らせ（${openReports.length}）` },
    { id: 'settings', label: '設定' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-ink sm:text-2xl">求人</h1>
          <p className="mt-1 text-sm text-ink-2">
            企業協賛のスポンサーが出す求人の審査と管理です。応募は若者から企業へ直接行い、まちきっぷは応募者の情報を預かりません。
          </p>
          {ai && (
            <p className="mt-1 text-xs text-ink-2">
              {ai.enabled ? 'AI審査：オン' : 'AI審査：オフ（APIキーが未設定）'}
              {ai.agreement.decided > 0 && `／AIの判定と運営の判断が食い違った件数：${ai.agreement.mismatched}件（判断済み${ai.agreement.decided}件中）`}
            </p>
          )}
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

      <div role="tablist" aria-label="求人の画面" className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`rounded-full border px-4 py-2 text-sm font-semibold ${tab === t.id ? 'border-brand bg-brand text-white' : 'border-line-strong bg-paper text-ink hover:bg-surface'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {loading && postings.length === 0 && <p className="text-sm text-ink-2">読み込み中…</p>}

      {tab === 'review' && (
        <section className="space-y-3">
          {review.length === 0 && !loading && <p className="text-sm text-ink-2">審査待ちの求人はありません。</p>}
          {review.map((p) => {
            const isRevision = p.status === 'published';
            const content = isRevision && p.pending_changes ? p.pending_changes : p;
            const before = isRevision ? rows(p, genreName) : null;
            const after = rows(content, genreName);
            return (
              <article key={p.id} className="rounded-panel bg-paper p-5 shadow-card">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="warn">{isRevision ? '公開中の求人の変更' : '新しい申請'}</Badge>
                      <span className="text-xs text-ink-2">申請 {fmt(isRevision ? p.revision_submitted_at : p.submitted_at)}</span>
                    </div>
                    <p className="mt-1 text-lg font-semibold text-ink">{content.title}</p>
                    <p className="text-sm text-ink-2">
                      {p.company}（{p.company_email}）
                    </p>
                  </div>
                  <Button size="sm" variant="secondary" onClick={() => openReview(p.id)}>
                    {openId === p.id ? '閉じる' : '審査する'}
                  </Button>
                </div>

                {openId === p.id && (
                  <div className="mt-4 space-y-4">
                    {(() => {
                      const now = p.image_url;
                      const next = isRevision ? p.pending_image_url : p.image_url;
                      if (!now && !next) return <p className="text-sm text-ink-2">画像：なし</p>;
                      return (
                        <div className="flex flex-wrap gap-3">
                          {isRevision && (
                            <figure className="w-60">
                              {now ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={now} alt="" className="aspect-video w-full rounded-ctl border border-line object-cover" />
                              ) : (
                                <div className="flex aspect-video w-full items-center justify-center rounded-ctl border border-line text-xs text-ink-2">画像なし</div>
                              )}
                              <figcaption className="mt-1 text-xs text-ink-2">今の画像</figcaption>
                            </figure>
                          )}
                          <figure className="w-60">
                            {next ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={next} alt="" className={`aspect-video w-full rounded-ctl border object-cover ${isRevision && next !== now ? 'border-warn-line' : 'border-line'}`} />
                            ) : (
                              <div className="flex aspect-video w-full items-center justify-center rounded-ctl border border-line text-xs text-ink-2">画像なし</div>
                            )}
                            <figcaption className={`mt-1 text-xs ${isRevision && next !== now ? 'font-semibold text-warn' : 'text-ink-2'}`}>
                              {isRevision ? (next !== now ? '変更後の画像（変わっています）' : '変更後の画像（変わりなし）') : '画像'}
                            </figcaption>
                          </figure>
                        </div>
                      );
                    })()}
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-left text-ink-2">
                          <th className="w-24 py-1 font-medium">項目</th>
                          {before && <th className="py-1 font-medium">今の内容</th>}
                          <th className="py-1 font-medium">{before ? '変更後' : '内容'}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {after.map(([k, v], i) => {
                          const old = before?.[i]?.[1];
                          const changed = before && old !== v;
                          return (
                            <tr key={k} className="border-t border-line align-top">
                              <th className="py-2 pr-2 text-left font-semibold text-ink-2">{k}</th>
                              {before && <td className="whitespace-pre-wrap py-2 pr-2 text-ink-2">{old}</td>}
                              <td className={`whitespace-pre-wrap py-2 ${changed ? 'bg-warn-soft font-semibold text-ink' : 'text-ink'}`}>{v || '（未入力）'}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    {content.apply_method === 'url' && /^https?:\/\//i.test(content.apply_target) && (
                      <a href={content.apply_target} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-brand underline">
                        応募先のURLを開いて確かめる
                      </a>
                    )}
                    <p className="text-sm text-ink-2">掲載終了日：{fmtDate(p.expires_at)}（公開時にフォロー終了日より後なら、フォロー終了日にそろえます）</p>

                    <section className="space-y-2 rounded-ctl border border-line p-3" aria-label="AIの事前チェック">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-ink">
                          AIの事前チェック{' '}
                          {p.ai_review && <Badge tone={AI_LEVEL[p.ai_review.verdict].tone}>{AI_LEVEL[p.ai_review.verdict].label}</Badge>}
                        </p>
                        <Button size="sm" variant="secondary" onClick={() => aiAction(p, 'ai_review')} disabled={busy || !ai?.enabled}>
                          {busy ? 'チェック中…' : p.ai_review ? 'AIでもう一度チェック' : 'AIでチェック'}
                        </Button>
                      </div>
                      {!p.ai_review && <p className="text-sm text-ink-2">まだAIの判定がありません。{ai?.enabled ? '「AIでチェック」を押すと作ります。' : 'APIキーを設定すると使えます。'}</p>}
                      {p.ai_review?.stale && <Notice tone="warn">AIの判定のあとに内容が変わりました。「AIでもう一度チェック」で新しい内容を確かめてください。</Notice>}
                      {p.ai_review && (
                        <ul className="space-y-2 text-sm">
                          {p.ai_review.items.map((i) => (
                            <li key={i.check} className={`rounded-ctl p-2 ${i.level === 'ng' ? 'bg-danger-soft' : i.level === 'needs_check' ? 'bg-warn-soft' : ''}`}>
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge tone={AI_LEVEL[i.level].tone}>{AI_LEVEL[i.level].label}</Badge>
                                <span className="font-semibold text-ink">{i.label}</span>
                              </div>
                              {i.message && <p className="mt-1 text-ink">{i.message}</p>}
                              {i.quote && <p className="mt-1 border-l-2 border-line-strong pl-2 text-xs text-ink-2">「{i.quote}」</p>}
                            </li>
                          ))}
                        </ul>
                      )}
                      {p.ai_review && (
                        <p className="text-xs text-ink-2">
                          判定 {fmt(p.ai_review.created_at)}。AIは見落としや間違いをすることがあります。下のチェックリストは必ず人が確かめてください。
                        </p>
                      )}
                      {p.ai_review?.verdict === 'ng' && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setReason(
                              p.ai_review!.items
                                .filter((i) => i.level !== 'ok')
                                .map((i) => `・${i.label}：${i.message}`)
                                .join('\n')
                            )
                          }
                        >
                          AIの指摘を却下の理由の下書きに入れる
                        </Button>
                      )}
                    </section>

                    <fieldset className="space-y-2 rounded-ctl border border-line p-3">
                      <legend className="px-1 text-sm font-semibold text-ink">チェックリスト（全部確かめてから公開）</legend>
                      {CHECKS.map((c, i) => (
                        <label key={c} className="flex cursor-pointer items-start gap-2 text-sm">
                          <input
                            type="checkbox"
                            className="mt-1"
                            checked={checked[i]}
                            onChange={(e) => setChecked((xs) => xs.map((x, j) => (j === i ? e.target.checked : x)))}
                          />
                          {c}
                        </label>
                      ))}
                    </fieldset>

                    <Field htmlFor={`reason-${p.id}`} label="却下の理由" hint="却下するときは必須。企業のマイページとメールに出ます">
                      <textarea id={`reason-${p.id}`} className="field-input" rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
                    </Field>
                    <div className="flex flex-wrap gap-2">
                      <Button onClick={() => decide(p, isRevision ? 'approve_revision' : 'approve')} disabled={busy || !checked.every(Boolean)}>
                        {isRevision ? '変更を承認して反映' : '公開する'}
                      </Button>
                      <Button variant="danger" onClick={() => decide(p, isRevision ? 'reject_revision' : 'reject')} disabled={busy || !reason.trim()}>
                        却下する
                      </Button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </section>
      )}

      {tab === 'all' && (
        <section className="overflow-x-auto rounded-panel bg-paper shadow-card">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-ink-2">
                <th className="p-3 font-medium">状態</th>
                <th className="p-3 font-medium">会社・職種</th>
                <th className="p-3 font-medium">ジャンル</th>
                <th className="p-3 font-medium">掲載日／更新／終了日</th>
                <th className="p-3 text-right font-medium">閲覧</th>
                <th className="p-3 text-right font-medium">応募ボタン</th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody>
              {postings.map((p) => (
                <tr key={p.id} className="border-b border-line align-top">
                  <td className="p-3">
                    <Badge tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Badge>
                    {p.revision_status === 'pending' && <div className="mt-1 text-xs text-warn">変更を審査中</div>}
                  </td>
                  <td className="p-3">
                    <div className="font-semibold text-ink">{p.title}</div>
                    <div className="text-xs text-ink-2">
                      {p.company}・{p.employment_type}
                    </div>
                    {p.status === 'published' && (
                      <div className="mt-1 text-xs text-ink-2">
                        AIの要約：{p.easy_summary ? 'あり' : 'なし'}
                        {!p.easy_summary && ai?.enabled && (
                          <button type="button" className="ml-2 font-semibold text-brand underline" disabled={busy} onClick={() => aiAction(p, 'ai_summary')}>
                            作る
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="p-3">{genreName(p.genre_id)}</td>
                  <td className="p-3 text-xs text-ink-2">
                    {fmtDate(p.published_at)}／{fmtDate(p.content_updated_at)}／{fmtDate(p.expires_at)}
                  </td>
                  <td className="p-3 text-right tabular-nums">{p.stats?.views ?? 0}</td>
                  <td className="p-3 text-right tabular-nums">{p.stats?.applyClicks ?? 0}</td>
                  <td className="p-3 text-right">
                    {p.status === 'published' && (
                      <Button size="sm" variant="danger" onClick={() => window.confirm(`「${p.title}」の掲載を終了しますか？`) && decide(p, 'close')} disabled={busy}>
                        掲載終了
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
              {postings.length === 0 && (
                <tr>
                  <td colSpan={7} className="p-4 text-ink-2">
                    まだ求人はありません。
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      )}

      {tab === 'genres' && (
        <section className="space-y-4 rounded-panel bg-paper p-5 shadow-card">
          <p className="text-sm text-ink-2">求人ページは、この順にジャンルの見出しを出します（求人が0件のジャンルは出しません）。非表示にしたジャンルは、企業が新しく選べなくなります。</p>
          <ul className="divide-y divide-line rounded-ctl border border-line">
            {genres.map((g, i) => (
              <li key={g.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
                <span className="flex gap-1">
                  <button type="button" aria-label={`「${g.name}」を上へ`} disabled={busy || i === 0} onClick={() => moveGenre(i, -1)} className="rounded p-1 hover:bg-surface disabled:opacity-30">
                    <ArrowUp className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`「${g.name}」を下へ`}
                    disabled={busy || i === genres.length - 1}
                    onClick={() => moveGenre(i, 1)}
                    className="rounded p-1 hover:bg-surface disabled:opacity-30"
                  >
                    <ArrowDown className="h-4 w-4" />
                  </button>
                </span>
                <span className="flex-1 font-semibold text-ink">{g.name}</span>
                {!g.is_active && <Badge>非表示</Badge>}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    const name = window.prompt('ジャンル名', g.name);
                    if (name && name !== g.name && (await call('/api/admin/job-genres', 'PATCH', { id: g.id, name }, '名前を変えました'))) await load();
                  }}
                >
                  名前を変える
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={async () => {
                    if (await call('/api/admin/job-genres', 'PATCH', { id: g.id, isActive: !g.is_active }, g.is_active ? '非表示にしました' : '表示にしました')) await load();
                  }}
                >
                  {g.is_active ? '非表示にする' : '表示する'}
                </Button>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-end gap-2">
            <Field htmlFor="newGenre" label="ジャンルを足す" className="flex-1">
              <input id="newGenre" className="field-input" maxLength={30} value={newGenre} onChange={(e) => setNewGenre(e.target.value)} />
            </Field>
            <Button
              disabled={busy || !newGenre.trim()}
              onClick={async () => {
                if (await call('/api/admin/job-genres', 'POST', { name: newGenre }, 'ジャンルを足しました（最後に付きます）')) {
                  setNewGenre('');
                  await load();
                }
              }}
            >
              追加
            </Button>
          </div>
        </section>
      )}

      {tab === 'reports' && (
        <section className="space-y-3">
          {reports.length === 0 && <p className="text-sm text-ink-2">知らせはありません。</p>}
          {reports.map((r) => {
            const p = postings.find((x) => x.id === r.posting_id);
            return (
              <article key={r.id} className="rounded-panel bg-paper p-5 shadow-card">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge tone={r.status === 'open' ? 'warn' : 'neutral'}>{r.status === 'open' ? '未対応' : '対応済み'}</Badge>
                    <span className="text-xs text-ink-2">{fmt(r.created_at)}</span>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={async () => {
                      if (await call(`/api/admin/job-reports/${r.id}`, 'PATCH', { status: r.status === 'open' ? 'resolved' : 'open' }, '更新しました')) await load();
                    }}
                  >
                    {r.status === 'open' ? '対応済みにする' : '未対応に戻す'}
                  </Button>
                </div>
                <p className="mt-2 text-sm text-ink-2">
                  求人：{p ? `${p.company}「${p.title}」` : '（削除された求人）'}
                </p>
                <p className="mt-2 whitespace-pre-wrap text-[15px] text-ink">{r.message}</p>
                {r.contact && <p className="mt-2 text-sm text-ink-2">返事の連絡先：{r.contact}</p>}
              </article>
            );
          })}
        </section>
      )}

      {tab === 'settings' && (
        <section className="space-y-4 rounded-panel bg-paper p-5 shadow-card">
          <Field
            htmlFor="noticeNo"
            label="特定募集情報等提供事業の届出番号"
            hint="届出をしたら入力してください。入力すると求人ページに表示します。空なら表示しません。"
          >
            <input id="noticeNo" className="field-input max-w-sm" maxLength={60} value={noticeNo} onChange={(e) => setNoticeNo(e.target.value)} />
          </Field>
          <Button disabled={busy} onClick={() => call('/api/admin/jobs', 'PATCH', { noticeNo }, '保存しました')}>
            保存
          </Button>
        </section>
      )}
    </div>
  );
}

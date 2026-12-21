'use client';

// マイページ「求人」：企業協賛のスポンサーが求人を作り、運営に申請し、集計を見る
// ・下書き → 運営に申請 → 審査（公開／差し戻し）。公開中の求人を直すと再審査（承認までは今の内容のまま載る）
// ・年齢条件は初期値「年齢不問」。上限年齢は「若年者の正社員募集」のときだけ。下限は入力できない
// ・集計は数だけ（閲覧数・応募ボタンのタップ数、ライブごとの内訳）。誰が見たかは出さない
// ・AIの手助け：メモから各欄の下書きを作る／申請前チェック（どちらも保存はしない。公開するかは運営が決める）
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge, Button, Field, Notice, Section } from '@/components/ui';
import ImageCropper from './ImageCropper';

const EMPLOYMENT_TYPES = ['正社員', '契約社員', 'パート・アルバイト', '派遣社員', '業務委託', 'その他'] as const;
const AGE_MIN = 16;
const AGE_MAX = 64;

type Genre = { id: string; name: string; is_active: boolean };
type Stat = { views: number; applyClicks: number; byEvent: { eventId: string | null; eventTitle: string; views: number; applyClicks: number }[] };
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
  status: 'draft' | 'pending' | 'published' | 'rejected' | 'closed';
  reject_reason: string | null;
  pending_changes: Content | null;
  revision_status: 'pending' | 'rejected' | null;
  revision_reject_reason: string | null;
  published_at: string | null;
  content_updated_at: string | null;
  expires_at: string | null;
  closed_reason: string | null;
  image_url: string | null; // 載っている画像
  pending_image_url: string | null; // 変更の申請に入っている画像
  stats: Stat;
};

type Form = {
  id: string | null;
  status: Posting['status'] | null;
  genreId: string;
  title: string;
  employmentType: string;
  description: string;
  location: string;
  wage: string;
  workingHours: string;
  holidays: string;
  requirements: string;
  ageCondition: 'none' | 'youth_regular_upper_limit';
  ageUpperLimit: string;
  ageReason: string;
  ageConfirmNoExperience: boolean; // 上限年齢の条件①：職業経験を問わない
  ageConfirmEqualTreatment: boolean; // 上限年齢の条件②：新卒以外も新卒と同等の処遇
  applyMethod: 'url' | 'email' | 'phone';
  applyTarget: string;
  expiresDate: string;
  imageUrl: string | null; // 今の画像（下書きなどはそのまま、公開中は載っている画像）
  pendingImageUrl: string | null; // 公開中の求人で、審査に回している画像
};

const STATUS: Record<Posting['status'], { label: string; tone: 'ok' | 'warn' | 'danger' | 'neutral' | 'info' }> = {
  draft: { label: '下書き', tone: 'neutral' },
  pending: { label: '審査中', tone: 'warn' },
  published: { label: '公開中', tone: 'ok' },
  rejected: { label: '差し戻し', tone: 'danger' },
  closed: { label: '掲載終了', tone: 'neutral' },
};
const CLOSED_REASON: Record<string, string> = {
  manual: '掲載を終了しました',
  expired: '掲載終了日を過ぎました',
  contract_ended: '協賛のフォロー期間が終わりました',
};
const APPLY_LABEL: Record<Content['apply_method'], string> = { url: '応募フォーム・採用ページ（URL）', email: 'メール', phone: '電話' };

const jstDate = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10) : '');
const fmt = (iso: string | null) => (iso ? jstDate(iso).replace(/-/g, '/') : '—');
const todayJst = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);

// 画像として受け付けるファイル（切り抜く前の元の画像）
function checkImageFile(file: File): string | null {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return '画像は PNG・JPEG・WebP のいずれかにしてください';
  if (file.size > 10 * 1024 * 1024) return '画像は10MBまでにしてください';
  return null;
}

function toForm(p: Posting | null, followEnd: string | null, genres: Genre[]): Form {
  const c: Content | null = p ? (p.status === 'published' && p.pending_changes ? p.pending_changes : p) : null;
  return {
    id: p?.id ?? null,
    status: p?.status ?? null,
    genreId: c?.genre_id ?? genres.find((g) => g.is_active)?.id ?? '',
    title: c?.title ?? '',
    employmentType: c?.employment_type ?? '正社員',
    description: c?.description ?? '',
    location: c?.location ?? '',
    wage: c?.wage ?? '',
    workingHours: c?.working_hours ?? '',
    holidays: c?.holidays ?? '',
    requirements: c?.requirements ?? '',
    ageCondition: c?.age_condition ?? 'none',
    ageUpperLimit: c?.age_upper_limit ? String(c.age_upper_limit) : '',
    ageReason: c?.age_reason ?? '',
    ageConfirmNoExperience: false,
    ageConfirmEqualTreatment: false,
    applyMethod: c?.apply_method ?? 'url',
    applyTarget: c?.apply_target ?? '',
    expiresDate: p?.expires_at ? jstDate(p.expires_at) : followEnd ?? '',
    imageUrl: p?.image_url ?? null,
    pendingImageUrl: p?.status === 'published' && p.pending_changes ? p.pending_image_url : null,
  };
}

interface Props {
  sponsorId: string;
  companyName: string;
  accessToken: string;
}

export default function JobPostings({ sponsorId, companyName, accessToken }: Props) {
  const [loading, setLoading] = useState(true);
  const [canPost, setCanPost] = useState(false);
  const [followEnd, setFollowEnd] = useState<string | null>(null);
  const [genres, setGenres] = useState<Genre[]>([]);
  const [postings, setPostings] = useState<Posting[]>([]);
  const [form, setForm] = useState<Form | null>(null);
  const [preview, setPreview] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [confirmCloseId, setConfirmCloseId] = useState<string | null>(null);
  const [openStatsId, setOpenStatsId] = useState<string | null>(null);

  const auth = useMemo(() => ({ Authorization: `Bearer ${accessToken}` }), [accessToken]);
  const genreName = (id: string) => genres.find((g) => g.id === id)?.name ?? '—';

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/mypage/jobs?sponsorId=${encodeURIComponent(sponsorId)}`, { headers: auth, cache: 'no-store' });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || '求人を読み込めませんでした');
      setCanPost(!!j.canPost);
      setFollowEnd(j.followEnd ?? null);
      setGenres(j.genres ?? []);
      setPostings(j.postings ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : '求人を読み込めませんでした');
    } finally {
      setLoading(false);
    }
  }, [sponsorId, auth]);

  useEffect(() => {
    load();
  }, [load]);

  const payload = (f: Form) => ({
    sponsorId,
    genreId: f.genreId,
    title: f.title,
    employmentType: f.employmentType,
    description: f.description,
    location: f.location,
    wage: f.wage,
    workingHours: f.workingHours,
    holidays: f.holidays,
    requirements: f.requirements,
    ageCondition: f.ageCondition,
    ageUpperLimit: f.ageCondition === 'youth_regular_upper_limit' ? Number(f.ageUpperLimit) : null,
    ageReason: f.ageCondition === 'youth_regular_upper_limit' ? f.ageReason : null,
    ageConfirmNoExperience: f.ageConfirmNoExperience,
    ageConfirmEqualTreatment: f.ageConfirmEqualTreatment,
    applyMethod: f.applyMethod,
    applyTarget: f.applyTarget,
    expiresDate: f.expiresDate,
  });

  const save = async () => {
    if (!form) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const res = await fetch(form.id ? `/api/mypage/jobs/${form.id}` : '/api/mypage/jobs', {
        method: form.id ? 'PATCH' : 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload(form)),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || '保存できませんでした');
      setMessage(j.message || '下書きを保存しました。内容がそろったら「運営に申請」を押してください。');
      setForm(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存できませんでした');
    } finally {
      setBusy(false);
    }
  };

  const act = async (p: Posting, action: 'submit' | 'close' | 'cancel_revision') => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const res = await fetch(`/api/mypage/jobs/${p.id}`, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sponsorId, action }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || 'うまくいきませんでした');
      setMessage(j.message || '完了しました。');
      setConfirmCloseId(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'うまくいきませんでした');
    } finally {
      setBusy(false);
    }
  };

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));

  // 画像を選んだら、切り抜く範囲を決める画面を開く
  const [cropFile, setCropFile] = useState<File | null>(null);
  const pickImage = (file: File) => {
    setError('');
    setMessage('');
    const bad = checkImageFile(file);
    if (bad) return setError(bad);
    setCropFile(file);
  };

  // 切り抜いた画像を付ける・差し替える（編集中の求人）
  const uploadImage = async (blob: Blob) => {
    if (!form?.id) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const fd = new FormData();
      fd.append('file', blob, 'job.jpg');
      const res = await fetch(`/api/mypage/jobs/${form.id}/image?sponsorId=${encodeURIComponent(sponsorId)}`, { method: 'POST', headers: auth, body: fd });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || '画像を付けられませんでした');
      setForm((f) => (f ? { ...f, imageUrl: j.imageUrl ?? f.imageUrl, pendingImageUrl: j.pendingImageUrl ?? f.pendingImageUrl } : f));
      setMessage(j.message || '画像を付けました。');
      setCropFile(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : '画像を付けられませんでした');
    } finally {
      setBusy(false);
    }
  };

  const removeImage = async () => {
    if (!form?.id) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const res = await fetch(`/api/mypage/jobs/${form.id}/image?sponsorId=${encodeURIComponent(sponsorId)}`, { method: 'DELETE', headers: auth });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || '画像を外せませんでした');
      setForm((f) => (f ? { ...f, imageUrl: null, pendingImageUrl: null } : f));
      setMessage(j.message || '画像を外しました。');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : '画像を外せませんでした');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      id="jobs"
      title="求人"
      description="求人を出すと、運営の審査のあと「求人ページ」にジャンルごとに載ります。求人配信ありのライブに入場した若者には、公式LINEで求人ページの案内（求人きっぷ）が届きます。応募は若者から御社へ直接届きます（まちきっぷは応募者の情報を預かりません）。"
      action={
        canPost && !form ? (
          <Button size="sm" onClick={() => setForm(toForm(null, followEnd, genres))} disabled={busy || genres.length === 0}>
            求人を作る
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-4">
        {message && <Notice tone="ok">{message}</Notice>}
        {error && <Notice tone="danger">{error}</Notice>}
        {!loading && !canPost && (
          <Notice tone="info">
            求人の作成・編集は、企業協賛の契約中（ライブ後3か月のフォロー期間中）にできます。フォロー期間が終わると、出していた求人は自動で掲載終了になります。
          </Notice>
        )}
        {canPost && followEnd && !form && (
          <p className="text-sm text-ink-2">フォロー期間は {followEnd.replace(/-/g, '/')} までです。掲載終了日はこの日より後にはできません。</p>
        )}

        {form && (
          <JobForm
            form={form}
            genres={genres}
            followEnd={followEnd}
            busy={busy}
            set={set}
            onCancel={() => setForm(null)}
            onSave={save}
            onPreview={() => setPreview(form)}
            onPickImage={pickImage}
            onRemoveImage={removeImage}
            ai={{ headers: auth, sponsorId, body: () => ({ ...payload(form), jobId: form.id }) }}
            cropper={
              cropFile ? (
                <ImageCropper
                  file={cropFile}
                  busy={busy}
                  onConfirm={uploadImage}
                  onCancel={() => setCropFile(null)}
                  onError={(text) => {
                    setError(text);
                    setCropFile(null);
                  }}
                />
              ) : null
            }
          />
        )}

        {preview && (
          <div className="rounded-ctl border border-brand-line bg-brand-soft p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-brand">プレビュー（求人ページでの見え方）</p>
              <Button size="sm" variant="ghost" onClick={() => setPreview(null)}>
                閉じる
              </Button>
            </div>
            <JobPreview f={preview} company={companyName} genre={genreName(preview.genreId)} />
          </div>
        )}

        {loading ? (
          <p className="text-sm text-ink-2">読み込み中…</p>
        ) : postings.length === 0 ? (
          !form && canPost && <p className="text-[15px] text-ink-2">まだ求人はありません。「求人を作る」から始めてください。</p>
        ) : (
          <ul className="divide-y divide-line rounded-ctl border border-line">
            {postings.map((p) => {
              const st = STATUS[p.status];
              return (
                <li key={p.id} className="space-y-3 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={st.tone}>{st.label}</Badge>
                        {p.revision_status === 'pending' && <Badge tone="warn">変更を審査中</Badge>}
                        {p.revision_status === 'rejected' && <Badge tone="danger">変更が差し戻し</Badge>}
                        <span className="text-xs text-ink-2">
                          {genreName(p.genre_id)}・{p.employment_type}
                        </span>
                      </div>
                      <p className="mt-1 text-lg font-semibold text-ink">{p.title}</p>
                      <p className="mt-0.5 text-xs text-ink-2">
                        掲載日 {fmt(p.published_at)}／最終更新 {fmt(p.content_updated_at)}／掲載終了日 {fmt(p.expires_at)}
                      </p>
                    </div>
                    <div className="text-right text-sm">
                      <p>
                        閲覧 <span className="text-lg font-semibold tabular-nums">{p.stats.views}</span>
                      </p>
                      <p>
                        応募ボタン <span className="text-lg font-semibold tabular-nums">{p.stats.applyClicks}</span>
                      </p>
                    </div>
                  </div>

                  {p.status === 'rejected' && p.reject_reason && (
                    <Notice tone="danger" title="差し戻しの理由">
                      <p className="whitespace-pre-wrap">{p.reject_reason}</p>
                      <p className="mt-1 text-sm">内容を直して、もう一度「運営に申請」してください。</p>
                    </Notice>
                  )}
                  {p.revision_status === 'rejected' && p.revision_reject_reason && (
                    <Notice tone="danger" title="変更が差し戻されました（今の内容のまま載っています）">
                      <p className="whitespace-pre-wrap">{p.revision_reject_reason}</p>
                    </Notice>
                  )}
                  {p.status === 'pending' && <p className="text-sm text-ink-2">運営が内容を確認しています。公開されると求人ページに載ります。</p>}
                  {p.status === 'closed' && p.closed_reason && (
                    <p className="text-sm text-ink-2">{CLOSED_REASON[p.closed_reason] ?? '掲載を終了しました'}。編集すると下書きに戻り、もう一度申請できます。</p>
                  )}

                  {p.stats.byEvent.length > 0 && (
                    <div>
                      <button
                        type="button"
                        onClick={() => setOpenStatsId(openStatsId === p.id ? null : p.id)}
                        className="text-sm font-semibold text-brand underline underline-offset-4"
                        aria-expanded={openStatsId === p.id}
                      >
                        {openStatsId === p.id ? 'ライブごとの内訳を閉じる' : 'ライブごとの内訳を見る'}
                      </button>
                      {openStatsId === p.id && (
                        <table className="mt-2 w-full text-sm">
                          <thead>
                            <tr className="text-left text-ink-2">
                              <th className="py-1 font-medium">どこから</th>
                              <th className="py-1 text-right font-medium">閲覧</th>
                              <th className="py-1 text-right font-medium">応募ボタン</th>
                            </tr>
                          </thead>
                          <tbody>
                            {p.stats.byEvent.map((b) => (
                              <tr key={b.eventId ?? 'none'} className="border-t border-line">
                                <td className="py-1">{b.eventTitle}</td>
                                <td className="py-1 text-right tabular-nums">{b.views}</td>
                                <td className="py-1 text-right tabular-nums">{b.applyClicks}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}

                  {canPost && !form && (
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="secondary" onClick={() => setForm(toForm(p, followEnd, genres))} disabled={busy}>
                        {p.status === 'published' ? '直す（再審査）' : '編集'}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setPreview(toForm(p, followEnd, genres))}>
                        プレビュー
                      </Button>
                      {(p.status === 'draft' || p.status === 'rejected') && (
                        <Button size="sm" onClick={() => act(p, 'submit')} disabled={busy}>
                          運営に申請
                        </Button>
                      )}
                      {p.status === 'published' && p.revision_status && (
                        <Button size="sm" variant="ghost" onClick={() => act(p, 'cancel_revision')} disabled={busy}>
                          変更の申請を取り消す
                        </Button>
                      )}
                      {p.status !== 'closed' &&
                        (confirmCloseId === p.id ? (
                          <span className="inline-flex flex-wrap items-center gap-2 rounded-ctl border border-danger-line bg-danger-soft px-3 py-1 text-sm">
                            掲載を終了しますか？
                            <Button size="sm" variant="danger" onClick={() => act(p, 'close')} disabled={busy}>
                              掲載終了
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => setConfirmCloseId(null)}>
                              やめる
                            </Button>
                          </span>
                        ) : (
                          <Button size="sm" variant="danger" onClick={() => setConfirmCloseId(p.id)} disabled={busy}>
                            掲載終了
                          </Button>
                        ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Section>
  );
}

function JobForm({
  form,
  genres,
  followEnd,
  busy,
  set,
  onCancel,
  onSave,
  onPreview,
  onPickImage,
  onRemoveImage,
  cropper,
  ai,
}: {
  form: Form;
  genres: Genre[];
  followEnd: string | null;
  busy: boolean;
  set: <K extends keyof Form>(k: K, v: Form[K]) => void;
  onCancel: () => void;
  onSave: () => void;
  onPreview: () => void;
  onPickImage: (file: File) => void;
  onRemoveImage: () => void;
  cropper: React.ReactNode; // 切り抜く範囲を決める画面（画像を選んだときだけ）
  ai: AiProps;
}) {
  const youthAllowed = form.employmentType === '正社員';
  const activeGenres = genres.filter((g) => g.is_active || g.id === form.genreId);
  const targetLabel = form.applyMethod === 'url' ? '応募フォーム・採用ページのURL' : form.applyMethod === 'email' ? '応募先のメールアドレス' : '応募先の電話番号';

  return (
    <div className="space-y-5 rounded-ctl border border-line p-4 sm:p-5">
      <p className="text-base font-semibold text-ink">
        {form.id ? (form.status === 'published' ? '公開中の求人を直す（承認までは今の内容のまま載ります）' : '求人を編集') : '新しい求人（下書き）'}
      </p>

      <AiDraft form={form} set={set} ai={ai} />

      <Field htmlFor="jobGenre" label="ジャンル" required>
        <select id="jobGenre" className="field-input" value={form.genreId} onChange={(e) => set('genreId', e.target.value)}>
          {activeGenres.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
      </Field>

      <Field htmlFor="jobTitle" label="職種名" required hint="例：製造スタッフ（機械オペレーター）。年齢の条件は書けません。60文字まで">
        <input id="jobTitle" className="field-input" maxLength={60} value={form.title} onChange={(e) => set('title', e.target.value)} />
      </Field>

      <fieldset>
        <legend className="text-[15px] font-semibold text-ink">
          雇用形態 <span className="text-xs font-medium text-danger">必須</span>
        </legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {EMPLOYMENT_TYPES.map((t) => (
            <label key={t} className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border border-line-strong px-4 has-[:checked]:border-brand has-[:checked]:bg-brand-soft">
              <input
                type="radio"
                name="employmentType"
                value={t}
                checked={form.employmentType === t}
                onChange={() => {
                  set('employmentType', t);
                  // 正社員以外にしたら、上限年齢は付けられない
                  if (t !== '正社員') set('ageCondition', 'none');
                }}
              />
              {t}
            </label>
          ))}
        </div>
      </fieldset>

      <Field htmlFor="jobDesc" label="仕事内容" required hint="申請するときに必須です。3000文字まで">
        <textarea id="jobDesc" className="field-input" rows={6} maxLength={3000} value={form.description} onChange={(e) => set('description', e.target.value)} />
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field htmlFor="jobLoc" label="勤務地" required>
          <input id="jobLoc" className="field-input" maxLength={200} value={form.location} onChange={(e) => set('location', e.target.value)} />
        </Field>
        <Field htmlFor="jobWage" label="給与" required hint="例：月給20万円〜（経験により優遇）">
          <input id="jobWage" className="field-input" maxLength={300} value={form.wage} onChange={(e) => set('wage', e.target.value)} />
        </Field>
        <Field
          htmlFor="jobHours"
          label="勤務時間"
          required
          hint="例：8:30〜17:30（休憩60分・実働8時間）／シフト制 9:00〜18:00、13:00〜22:00（実働7〜8時間）。残業があれば月平均も"
        >
          <input id="jobHours" className="field-input" maxLength={300} value={form.workingHours} onChange={(e) => set('workingHours', e.target.value)} />
        </Field>
        <Field
          htmlFor="jobHolidays"
          label="休日"
          required
          hint="例：土日祝（年間休日120日）、夏季・年末年始休暇あり／シフト制・週休2日（月8〜9日）、有給休暇あり"
        >
          <input id="jobHolidays" className="field-input" maxLength={300} value={form.holidays} onChange={(e) => set('holidays', e.target.value)} />
        </Field>
      </div>
      <Field htmlFor="jobReq" label="応募資格" optional hint="資格・経験など。年齢の条件は書けません（下の「年齢条件」で選びます）。1000文字まで">
        <textarea id="jobReq" className="field-input" rows={3} maxLength={1000} value={form.requirements} onChange={(e) => set('requirements', e.target.value)} />
      </Field>

      <fieldset className="space-y-2">
        <legend className="text-[15px] font-semibold text-ink">年齢条件</legend>
        <p className="text-sm text-ink-2">原則は年齢不問です。上限年齢を付けられるのは、若年者を正社員（期間の定めのない雇用）で募集する場合だけです。下限年齢は付けられません。</p>
        <label className="flex min-h-[44px] cursor-pointer items-center gap-2">
          <input type="radio" name="ageCondition" checked={form.ageCondition === 'none'} onChange={() => set('ageCondition', 'none')} />
          年齢不問
        </label>
        <label className={`flex min-h-[44px] items-center gap-2 ${youthAllowed ? 'cursor-pointer' : 'cursor-not-allowed opacity-50'}`}>
          <input
            type="radio"
            name="ageCondition"
            disabled={!youthAllowed}
            checked={form.ageCondition === 'youth_regular_upper_limit'}
            onChange={() => set('ageCondition', 'youth_regular_upper_limit')}
          />
          若年者の正社員募集で上限年齢を付ける{!youthAllowed && '（雇用形態が正社員のときだけ選べます）'}
        </label>
        {form.ageCondition === 'youth_regular_upper_limit' && (
          <div className="grid gap-4 border-l-2 border-brand-line pl-4 sm:grid-cols-[160px_1fr]">
            <Field htmlFor="ageUpper" label="上限年齢" required hint={`${AGE_MIN}〜${AGE_MAX}歳`}>
              <div className="flex items-center gap-2">
                <input
                  id="ageUpper"
                  type="number"
                  inputMode="numeric"
                  min={AGE_MIN}
                  max={AGE_MAX}
                  className="field-input w-24"
                  value={form.ageUpperLimit}
                  onChange={(e) => set('ageUpperLimit', e.target.value)}
                />
                歳以下
              </div>
            </Field>
            <Field htmlFor="ageReason" label="上限年齢を付ける理由" required hint="例：長期勤続によるキャリア形成を図るため、若年者等を期間の定めのない労働契約で募集（職務経験不問）">
              <textarea id="ageReason" className="field-input" rows={2} maxLength={500} value={form.ageReason} onChange={(e) => set('ageReason', e.target.value)} />
            </Field>
            <div className="space-y-2 sm:col-span-2">
              <p className="text-sm text-ink-2">
                この例外で上限年齢を付けられるのは、次の2つを満たす場合だけです（期間の定めのある契約や、下限年齢を付けることはできません）。満たしていればチェックしてください。
              </p>
              <label className="flex cursor-pointer items-start gap-2 text-[15px]">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={form.ageConfirmNoExperience}
                  onChange={(e) => set('ageConfirmNoExperience', e.target.checked)}
                />
                職業経験を問わない（応募資格に「〇〇の経験」「実務〇年以上」などを書かない）
              </label>
              <label className="flex cursor-pointer items-start gap-2 text-[15px]">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={form.ageConfirmEqualTreatment}
                  onChange={(e) => set('ageConfirmEqualTreatment', e.target.checked)}
                />
                新卒以外の方も、新卒と同等の処遇（同じ育成・配置・処遇の考え方）で採用する
              </label>
            </div>
          </div>
        )}
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-[15px] font-semibold text-ink">
          応募方法 <span className="text-xs font-medium text-danger">必須</span>
        </legend>
        <p className="text-sm text-ink-2">求人ページの「応募する」から、若者が直接ここへ連絡します。</p>
        <div className="flex flex-wrap gap-2">
          {(['url', 'email', 'phone'] as const).map((m) => (
            <label key={m} className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border border-line-strong px-4 has-[:checked]:border-brand has-[:checked]:bg-brand-soft">
              <input type="radio" name="applyMethod" checked={form.applyMethod === m} onChange={() => set('applyMethod', m)} />
              {APPLY_LABEL[m]}
            </label>
          ))}
        </div>
        <Field htmlFor="applyTarget" label={targetLabel} required>
          <input
            id="applyTarget"
            className="field-input"
            type={form.applyMethod === 'url' ? 'url' : form.applyMethod === 'email' ? 'email' : 'tel'}
            inputMode={form.applyMethod === 'url' ? 'url' : form.applyMethod === 'email' ? 'email' : 'tel'}
            maxLength={500}
            value={form.applyTarget}
            onChange={(e) => set('applyTarget', e.target.value)}
            placeholder={form.applyMethod === 'url' ? 'https://' : form.applyMethod === 'email' ? 'recruit@example.co.jp' : '0143-00-0000'}
          />
        </Field>
      </fieldset>

      <div className="space-y-2">
        <p className="text-[15px] font-semibold text-ink">
          画像 <span className="text-xs font-medium text-ink-2">任意・1枚</span>
        </p>
        <p className="text-sm text-ink-2">
          職場や仕事の様子が分かる写真がおすすめです。選んだあとに、横長（16:9）の枠で使う範囲を決められます。求人ページの一覧と詳細に出します。PNG・JPEG・WebP、10MBまで。人が写る写真は、写っている方の了承を取ってください。
        </p>
        {!form.id ? (
          <p className="text-sm text-ink-2">下書き保存すると、画像を付けられます。</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-3">
              {form.imageUrl && (
                <figure className="w-56">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={form.imageUrl} alt="" className="aspect-video w-full rounded-ctl border border-line object-cover" />
                  <figcaption className="mt-1 text-xs text-ink-2">{form.status === 'published' ? '載っている画像' : '今の画像'}</figcaption>
                </figure>
              )}
              {form.pendingImageUrl && form.pendingImageUrl !== form.imageUrl && (
                <figure className="w-56">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={form.pendingImageUrl} alt="" className="aspect-video w-full rounded-ctl border border-warn-line object-cover" />
                  <figcaption className="mt-1 text-xs text-warn">審査中の画像（承認されたら差し替わります）</figcaption>
                </figure>
              )}
            </div>
            {cropper}
            <div className={`flex flex-wrap items-center gap-2 ${cropper ? 'hidden' : ''}`}>
              <label className={`inline-flex min-h-[40px] cursor-pointer items-center rounded-full border border-brand px-4 text-[15px] font-medium text-brand hover:bg-brand-soft ${busy ? 'pointer-events-none opacity-50' : ''}`}>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  disabled={busy}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) onPickImage(f);
                  }}
                />
                {form.imageUrl || form.pendingImageUrl ? '画像を差し替える' : '画像を選ぶ'}
              </label>
              {(form.imageUrl || form.pendingImageUrl) && (
                <Button size="sm" variant="ghost" onClick={onRemoveImage} disabled={busy}>
                  画像を外す
                </Button>
              )}
              {form.status === 'published' && <span className="text-xs text-ink-2">公開中の求人の差し替えは再審査になります。外すのはすぐ反映されます。</span>}
            </div>
          </>
        )}
      </div>

      <Field
        htmlFor="expires"
        label="掲載終了日"
        optional
        hint={followEnd ? `空ならフォロー終了日（${followEnd.replace(/-/g, '/')}）。その日の終わりに求人ページから外れます` : undefined}
      >
        <input
          id="expires"
          type="date"
          className="field-input w-48"
          min={todayJst()}
          max={followEnd ?? undefined}
          value={form.expiresDate}
          onChange={(e) => set('expiresDate', e.target.value)}
        />
      </Field>

      <AiCheck form={form} ai={ai} />

      <div className="flex flex-wrap gap-2">
        <Button onClick={onSave} disabled={busy || !form.title.trim()}>
          {busy ? '保存しています…' : form.status === 'published' ? '変更を審査に回す' : '下書き保存'}
        </Button>
        <Button variant="secondary" onClick={onPreview}>
          プレビュー
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          やめる
        </Button>
      </div>
    </div>
  );
}

type AiProps = { headers: Record<string, string>; sponsorId: string; body: () => Record<string, unknown> };
type AiLevel = 'ok' | 'needs_check' | 'ng';
const AI_LEVEL: Record<AiLevel, { label: string; tone: 'ok' | 'warn' | 'danger' }> = {
  ok: { label: '問題なし', tone: 'ok' },
  needs_check: { label: '要確認', tone: 'warn' },
  ng: { label: '直したほうがよい', tone: 'danger' },
};

// AIで下書き：メモから各欄の下書きを作り、確かめてから欄に入れる（入れるまでは何も変わらない）
function AiDraft({ form, set, ai }: { form: Form; set: <K extends keyof Form>(k: K, v: Form[K]) => void; ai: AiProps }) {
  const [open, setOpen] = useState(false);
  const [memo, setMemo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<{
    title: string;
    description: string;
    location: string;
    wage: string;
    workingHours: string;
    holidays: string;
    requirements: string;
    missing: string[];
  } | null>(null);

  const run = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/mypage/jobs/ai-draft', {
        method: 'POST',
        headers: { ...ai.headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sponsorId: ai.sponsorId, memo, employmentType: form.employmentType }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || 'AIの下書きを作れませんでした');
      setDraft(j.draft);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'AIの下書きを作れませんでした');
    } finally {
      setBusy(false);
    }
  };

  // 空でない下書きだけを欄に入れる（すでに書いた欄も上書きするので、入れる前に確認を出す）
  const apply = () => {
    if (!draft) return;
    const pairs: [keyof Form, string][] = [
      ['title', draft.title],
      ['description', draft.description],
      ['location', draft.location],
      ['wage', draft.wage],
      ['workingHours', draft.workingHours],
      ['holidays', draft.holidays],
      ['requirements', draft.requirements],
    ];
    pairs.forEach(([k, v]) => {
      if (v) set(k, v as never);
    });
    setDraft(null);
    setOpen(false);
  };

  if (!open) {
    return (
      <div className="rounded-ctl border border-dashed border-line-strong p-3 text-sm">
        <span className="text-ink-2">書き方に迷ったら、メモからAIが各欄の下書きを作ります。</span>{' '}
        <button type="button" className="font-semibold text-brand underline" onClick={() => setOpen(true)}>
          AIで下書きを作る
        </button>
      </div>
    );
  }

  const rows: [string, string][] = draft
    ? [
        ['職種名', draft.title],
        ['仕事内容', draft.description],
        ['勤務地', draft.location],
        ['給与', draft.wage],
        ['勤務時間', draft.workingHours],
        ['休日', draft.holidays],
        ['応募資格', draft.requirements],
      ]
    : [];

  return (
    <section className="space-y-3 rounded-ctl border border-line bg-surface p-3" aria-label="AIで下書き">
      <Field htmlFor="aiMemo" label="メモ" hint="仕事の内容、働く時間、休み、給与、場所などを、思いつくまま書いてください（3000文字まで）。メモにないことはAIも書きません">
        <textarea id="aiMemo" className="field-input" rows={5} maxLength={3000} value={memo} onChange={(e) => setMemo(e.target.value)} />
      </Field>
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={run} disabled={busy || memo.trim().length < 10}>
          {busy ? 'AIが書いています…（30秒ほど）' : '下書きを作る'}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          閉じる
        </Button>
      </div>
      {draft && (
        <div className="space-y-2">
          <p className="text-sm font-semibold text-ink">AIの下書き（まだ欄には入っていません）</p>
          <dl className="space-y-2 text-sm">
            {rows.map(([k, v]) => (
              <div key={k}>
                <dt className="font-semibold text-ink-2">{k}</dt>
                <dd className="whitespace-pre-wrap text-ink">{v || '（メモに書かれていないので空のまま）'}</dd>
              </div>
            ))}
          </dl>
          {draft.missing.length > 0 && (
            <Notice tone="warn">
              メモに足りないこと：{draft.missing.join('／')}
            </Notice>
          )}
          <p className="text-xs text-ink-2">AIの文章は間違えることがあります。欄に入れたあと、必ず読んで直してから保存してください。</p>
          <Button size="sm" onClick={apply}>
            この下書きを欄に入れる（書いてある欄も上書きします）
          </Button>
        </div>
      )}
    </section>
  );
}

// 申請前チェック：入力中の内容をAIが確かめる（保存はしない）
function AiCheck({ form, ai }: { form: Form; ai: AiProps }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ verdict: AiLevel; items: { check: string; label: string; level: AiLevel; message: string; quote: string }[]; missing: string[] } | null>(null);

  const run = async () => {
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const res = await fetch('/api/mypage/jobs/ai-check', {
        method: 'POST',
        headers: { ...ai.headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(ai.body()),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || 'AIのチェックができませんでした');
      setResult(j);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'AIのチェックができませんでした');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-2 rounded-ctl border border-line p-3" aria-label="申請前チェック">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-ink-2">申請する前に、年齢や労働条件の書き方などをAIが確かめます（保存はしません）。</p>
        <Button size="sm" variant="secondary" onClick={run} disabled={busy || !form.title.trim()}>
          {busy ? 'チェックしています…' : '申請前チェック'}
        </Button>
      </div>
      {error && <Notice tone="danger">{error}</Notice>}
      {result && (
        <div className="space-y-2">
          <p className="text-sm font-semibold text-ink">
            結果：<Badge tone={AI_LEVEL[result.verdict].tone}>{AI_LEVEL[result.verdict].label}</Badge>
          </p>
          {result.missing.length > 0 && <Notice tone="warn">申請に必要な項目がまだ空です：{result.missing.join('・')}</Notice>}
          <ul className="space-y-2 text-sm">
            {result.items.map((i) => (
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
          <p className="text-xs text-ink-2">AIの判定は目安です。公開するかどうかは、運営が内容を確かめて決めます。</p>
        </div>
      )}
    </section>
  );
}

// 求人ページ（LINE）での見え方に近い形
function JobPreview({ f, company, genre }: { f: Form; company: string; genre: string }) {
  const rows: [string, string][] = [
    ['仕事内容', f.description],
    ['勤務地', f.location],
    ['給与', f.wage],
    ['勤務時間', f.workingHours],
    ['休日', f.holidays],
    ['応募資格', f.requirements || '—'],
    ['年齢', f.ageCondition === 'none' ? '年齢不問' : `${f.ageUpperLimit || '—'}歳以下（${f.ageReason || '理由未入力'}）`],
  ];
  return (
    <article className="mt-3 rounded-ctl bg-paper p-4">
      {(f.pendingImageUrl || f.imageUrl) && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={(f.pendingImageUrl || f.imageUrl) as string} alt="" className="mb-3 aspect-video w-full rounded-ctl object-cover" />
      )}
      <p className="text-xs text-ink-2">
        {genre}・{f.employmentType}
      </p>
      <h3 className="mt-1 text-xl font-semibold text-ink">{f.title || '（職種名）'}</h3>
      <p className="text-sm text-ink-2">{company}</p>
      <dl className="mt-3 space-y-2 text-[15px]">
        {rows.map(([k, v]) => (
          <div key={k} className="grid grid-cols-[88px_1fr] gap-2">
            <dt className="font-semibold text-ink-2">{k}</dt>
            <dd className="whitespace-pre-wrap text-ink">{v || '（未入力）'}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-sm text-ink-2">掲載終了日：{f.expiresDate ? f.expiresDate.replace(/-/g, '/') : '—'}</p>
      <div className="mt-3 inline-flex min-h-[44px] items-center rounded-full bg-brand px-6 text-white">応募する（{APPLY_LABEL[f.applyMethod]}）</div>
    </article>
  );
}

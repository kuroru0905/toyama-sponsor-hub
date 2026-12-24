'use client';

// マイページ「見学きっぷ」：企業協賛のスポンサーが、職場見学・社員と話す会・1日体験などの案内を作る
// ・下書き → 守ることを確かめて運営に申請 → 審査（公開／差し戻し）。直すと下書きに戻り、もう一度審査される
// ・申し込みは若者から会社へ直接。まちきっぷは申し込んだ人の情報を持たない（出すのは数だけ）
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge, Button, Field, Notice, Section } from '@/components/ui';
import { fmtSlot, MAX_SLOTS, VISIT_KINDS, VISIT_RULES, visitKindLabel, visitPhase, type VisitKind, type VisitSlot } from '@/lib/visitRules';

type Method = 'url' | 'email' | 'phone';
type Visit = {
  id: string;
  kind: VisitKind;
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
  apply_method: Method;
  apply_target: string;
  status: 'draft' | 'pending' | 'published' | 'rejected' | 'cancelled';
  reject_reason: string | null;
  published_at: string | null;
  stats: { views: number; applyClicks: number; byEvent: { eventId: string | null; eventTitle: string; views: number; applyClicks: number }[] };
};
type SlotForm = { date: string; from: string; to: string };
type Form = {
  id: string | null;
  wasLive: boolean; // 公開中・審査中のものを直している
  kind: VisitKind;
  title: string;
  description: string;
  slots: SlotForm[];
  placeType: 'onsite' | 'online';
  place: string;
  capacityNote: string;
  belongings: string;
  transportNote: string;
  safetyNote: string;
  deadlineDate: string;
  applyMethod: Method;
  applyTarget: string;
};

const METHOD_LABEL: Record<Method, string> = { email: 'メール', url: '申込フォーム（URL）', phone: '電話' };
const emptySlot: SlotForm = { date: '', from: '', to: '' };
const jst = (iso: string) => new Date(new Date(iso).getTime() + 9 * 3600 * 1000).toISOString();
const todayJst = () => jst(new Date().toISOString()).slice(0, 10);

function toForm(v: Visit | null): Form {
  return {
    id: v?.id ?? null,
    wasLive: v?.status === 'published' || v?.status === 'pending',
    kind: v?.kind ?? 'tour',
    title: v?.title ?? '',
    description: v?.description ?? '',
    slots: v && v.slots.length > 0 ? v.slots.map((s) => ({ date: jst(s.start).slice(0, 10), from: jst(s.start).slice(11, 16), to: jst(s.end).slice(11, 16) })) : [emptySlot],
    placeType: v?.place_type ?? 'onsite',
    place: v?.place ?? '',
    capacityNote: v?.capacity_note ?? '',
    belongings: v?.belongings ?? '',
    transportNote: v?.transport_note ?? '',
    safetyNote: v?.safety_note ?? '',
    deadlineDate: v?.apply_deadline ? jst(v.apply_deadline).slice(0, 10) : '',
    applyMethod: v?.apply_method ?? 'email',
    applyTarget: v?.apply_target ?? '',
  };
}

function stateOf(v: Visit): { label: string; tone: 'ok' | 'warn' | 'danger' | 'neutral' } {
  if (v.status === 'draft') return { label: '下書き', tone: 'neutral' };
  if (v.status === 'pending') return { label: '審査中', tone: 'warn' };
  if (v.status === 'rejected') return { label: '差し戻し', tone: 'danger' };
  if (v.status === 'cancelled') return { label: '中止', tone: 'neutral' };
  const p = visitPhase(v);
  return p === 'open' ? { label: '公開中', tone: 'ok' } : p === 'closed' ? { label: '受付終了', tone: 'neutral' } : { label: '終了', tone: 'neutral' };
}

export default function WorkplaceVisits({ sponsorId, accessToken }: { sponsorId: string; accessToken: string }) {
  const [loading, setLoading] = useState(true);
  const [followEnd, setFollowEnd] = useState<string | null>(null);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [form, setForm] = useState<Form | null>(null);
  const [submitId, setSubmitId] = useState<string | null>(null); // 「守ること」を確かめているきっぷ
  const [rules, setRules] = useState<boolean[]>([]);
  const [confirm, setConfirm] = useState<{ id: string; action: 'cancel' | 'delete' } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);
  const auth = useMemo(() => ({ Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }), [accessToken]);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/mypage/visits?sponsorId=${encodeURIComponent(sponsorId)}`, { headers: auth, cache: 'no-store' });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || '見学きっぷを読み込めませんでした');
      setFollowEnd(j.followEnd ?? null);
      setVisits(j.visits ?? []);
    } catch (e) {
      setMsg({ tone: 'danger', text: e instanceof Error ? e.message : '見学きっぷを読み込めませんでした' });
    } finally {
      setLoading(false);
    }
  }, [sponsorId, auth]);

  useEffect(() => {
    load();
  }, [load]);

  const send = async (path: string, method: 'POST' | 'PATCH', body: Record<string, unknown>) => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/mypage/visits${path}`, { method, headers: auth, body: JSON.stringify({ sponsorId, ...body }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'うまくいきませんでした');
      setMsg({ tone: 'ok', text: j.message || '保存しました' });
      setForm(null);
      setSubmitId(null);
      setConfirm(null);
      await load();
    } catch (e) {
      setMsg({ tone: 'danger', text: e instanceof Error ? e.message : 'うまくいきませんでした' });
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    if (!form) return;
    const { id, wasLive: _w, slots, ...rest } = form;
    void _w;
    // 何も入れていない行は送らない
    const body = { ...rest, slots: slots.filter((s) => s.date || s.from || s.to) };
    send(id ? `/${id}` : '', id ? 'PATCH' : 'POST', body);
  };

  const canEdit = !!followEnd;

  return (
    <Section
      id="visits"
      title="見学きっぷ"
      description="職場見学・社員と話す会・1日体験などの案内を「きっぷ」として出せます。運営の審査のあと、LINEアプリの「見学・体験」に載ります。申し込みは若者から御社へ直接届き、日程の調整も直接していただきます（まちきっぷは申し込んだ人の情報を持ちません）。"
      action={
        canEdit && !form ? (
          <Button size="sm" onClick={() => setForm(toForm(null))} disabled={busy}>
            見学きっぷを作る
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-4">
        {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
        {loading && <p className="text-sm text-ink-2">読み込み中…</p>}
        {!loading && !followEnd && <Notice tone="info">見学きっぷの作成・編集は、企業協賛の契約中（ライブ後3か月のフォロー期間中）にできます。</Notice>}

        {form && <VisitForm form={form} setForm={setForm} followEnd={followEnd} busy={busy} onSave={save} />}

        {!loading && visits.length === 0 && !form && followEnd && <p className="text-[15px] text-ink-2">まだ見学きっぷはありません。「見学きっぷを作る」から始めてください。</p>}

        {visits.length > 0 && (
          <ul className="divide-y divide-line rounded-ctl border border-line">
            {visits.map((v) => {
              const st = stateOf(v);
              const editable = canEdit && !form && v.status !== 'cancelled' && !(v.status === 'published' && visitPhase(v) === 'ended');
              return (
                <li key={v.id} className="space-y-3 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={st.tone}>{st.label}</Badge>
                        <span className="text-xs text-ink-2">{visitKindLabel(v.kind)}</span>
                      </div>
                      <p className="mt-1 text-lg font-semibold text-ink">{v.title}</p>
                      <ul className="mt-0.5 text-sm text-ink-2">
                        {v.slots.map((s) => (
                          <li key={s.start + s.end}>{fmtSlot(s)}</li>
                        ))}
                      </ul>
                      <p className="text-xs text-ink-2">申込締切 {v.apply_deadline ? jst(v.apply_deadline).slice(0, 10).replace(/-/g, '/') : '—'}</p>
                    </div>
                    <div className="text-right text-sm">
                      <p>
                        閲覧 <span className="text-lg font-semibold tabular-nums">{v.stats.views}</span>
                      </p>
                      <p>
                        申込ボタン <span className="text-lg font-semibold tabular-nums">{v.stats.applyClicks}</span>
                      </p>
                    </div>
                  </div>

                  {v.stats.byEvent.length > 0 && (
                    <details className="text-sm">
                      <summary className="cursor-pointer font-semibold text-brand">ライブごとの内訳</summary>
                      <ul className="mt-1 text-ink-2">
                        {v.stats.byEvent.map((b) => (
                          <li key={b.eventId ?? 'none'}>
                            {b.eventTitle}：閲覧 {b.views}／申込ボタン {b.applyClicks}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}

                  {v.reject_reason && (v.status === 'rejected' || v.status === 'cancelled') && (
                    <Notice tone="danger" title={v.status === 'rejected' ? '差し戻しの理由' : '運営が中止にした理由'}>
                      <p className="whitespace-pre-wrap">{v.reject_reason}</p>
                    </Notice>
                  )}
                  {v.status === 'pending' && <p className="text-sm text-ink-2">運営が内容を確認しています。</p>}

                  {submitId === v.id && (
                    <div className="space-y-3 rounded-ctl border border-brand-line bg-brand-soft p-4">
                      <p className="font-semibold text-ink">守ること（全部確かめてチェックしてください）</p>
                      <p className="text-sm text-ink-2">参加者の年齢は集めないので、どの見学きっぷも「高校生が来るかもしれない」前提で作っています。</p>
                      {VISIT_RULES.map((r, i) => (
                        <label key={r} className="flex cursor-pointer items-start gap-2 text-[15px]">
                          <input
                            type="checkbox"
                            className="mt-1.5"
                            checked={rules[i] ?? false}
                            onChange={(e) => setRules(VISIT_RULES.map((_, k) => (k === i ? e.target.checked : rules[k] ?? false)))}
                          />
                          {r}
                        </label>
                      ))}
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" disabled={busy || !VISIT_RULES.every((_, i) => rules[i])} onClick={() => send(`/${v.id}`, 'POST', { action: 'submit', rules })}>
                          {busy ? '申請しています…' : '守ることを約束して申請する'}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setSubmitId(null)} disabled={busy}>
                          やめる
                        </Button>
                      </div>
                    </div>
                  )}

                  {confirm?.id === v.id && (
                    <Notice tone="warn" title={confirm.action === 'cancel' ? 'この見学きっぷを中止にしますか？' : 'この下書きを削除しますか？'}>
                      <p>
                        {confirm.action === 'cancel'
                          ? 'ページには「中止になりました」と出て、元に戻せません。すでに申し込んだ方への連絡は、会社から直接お願いします。'
                          : '元に戻せません。'}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Button size="sm" variant="danger" disabled={busy} onClick={() => send(`/${v.id}`, 'POST', { action: confirm.action })}>
                          {confirm.action === 'cancel' ? '中止にする' : '削除する'}
                        </Button>
                        <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirm(null)}>
                          やめる
                        </Button>
                      </div>
                    </Notice>
                  )}

                  {submitId !== v.id && confirm?.id !== v.id && (
                    <div className="flex flex-wrap gap-2">
                      {editable && (v.status === 'draft' || v.status === 'rejected') && (
                        <Button
                          size="sm"
                          disabled={busy}
                          onClick={() => {
                            setRules([]);
                            setSubmitId(v.id);
                          }}
                        >
                          運営に申請
                        </Button>
                      )}
                      {editable && (
                        <Button size="sm" variant="secondary" disabled={busy} onClick={() => setForm(toForm(v))}>
                          直す
                        </Button>
                      )}
                      {v.status === 'published' && visitPhase(v) !== 'ended' && (
                        <Button size="sm" variant="danger" disabled={busy} onClick={() => setConfirm({ id: v.id, action: 'cancel' })}>
                          中止にする
                        </Button>
                      )}
                      {!v.published_at && (v.status === 'draft' || v.status === 'rejected') && (
                        <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirm({ id: v.id, action: 'delete' })}>
                          削除
                        </Button>
                      )}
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

const pill =
  'inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border border-line-strong px-4 has-[:checked]:border-brand has-[:checked]:bg-brand-soft';

function VisitForm({
  form,
  setForm,
  followEnd,
  busy,
  onSave,
}: {
  form: Form;
  setForm: (f: Form | null) => void;
  followEnd: string | null;
  busy: boolean;
  onSave: () => void;
}) {
  const set = (patch: Partial<Form>) => setForm({ ...form, ...patch });
  const setSlot = (i: number, patch: Partial<SlotForm>) => set({ slots: form.slots.map((s, k) => (k === i ? { ...s, ...patch } : s)) });
  const required = <span className="text-xs font-medium text-danger">必須</span>;

  return (
    <div className="space-y-5 rounded-ctl border border-line p-4 sm:p-5">
      <p className="text-base font-semibold text-ink">{form.id ? '見学きっぷを直す' : '新しい見学きっぷ（下書き）'}</p>
      {form.wasLive && <Notice tone="warn">保存すると下書きに戻り、審査が終わるまでページから外れます。</Notice>}

      <fieldset>
        <legend className="text-[15px] font-semibold text-ink">種類 {required}</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {VISIT_KINDS.map((k) => (
            <label key={k.id} className={pill}>
              <input type="radio" name="visitKind" checked={form.kind === k.id} onChange={() => set({ kind: k.id })} />
              {k.label}
            </label>
          ))}
        </div>
      </fieldset>

      <Field htmlFor="visitTitle" label="タイトル" required hint="例：工場の中を歩いて見る1時間。60文字まで">
        <input id="visitTitle" className="field-input" maxLength={60} value={form.title} onChange={(e) => set({ title: e.target.value })} />
      </Field>
      <Field htmlFor="visitDesc" label="内容" required hint="当日の流れを、高校生にも分かる言葉で。長い時間のときは休憩も書いてください。3000文字まで">
        <textarea id="visitDesc" className="field-input" rows={6} maxLength={3000} value={form.description} onChange={(e) => set({ description: e.target.value })} />
      </Field>

      <fieldset className="space-y-2">
        <legend className="text-[15px] font-semibold text-ink">日時 {required}</legend>
        <p className="text-sm text-ink-2">
          9:00〜18:00の間、1回8時間まで（日付・開始・終了の順）。{MAX_SLOTS}件まで入れられます。{followEnd && `協賛のフォロー終了日（${followEnd.replace(/-/g, '/')}）までの日付にしてください。`}
        </p>
        {form.slots.map((s, i) => (
          <div key={i} className="grid grid-cols-2 items-center gap-2 sm:grid-cols-[180px_140px_140px_auto]">
            <input
              type="date"
              aria-label={`日程${i + 1}の日付`}
              className="field-input col-span-2 sm:col-span-1"
              min={todayJst()}
              max={followEnd ?? undefined}
              value={s.date}
              onChange={(e) => setSlot(i, { date: e.target.value })}
            />
            <input type="time" aria-label={`日程${i + 1}の開始`} className="field-input" min="09:00" max="18:00" value={s.from} onChange={(e) => setSlot(i, { from: e.target.value })} />
            <input type="time" aria-label={`日程${i + 1}の終了`} className="field-input" min="09:00" max="18:00" value={s.to} onChange={(e) => setSlot(i, { to: e.target.value })} />
            {form.slots.length > 1 && (
              <Button size="sm" variant="ghost" aria-label={`日程${i + 1}を消す`} onClick={() => set({ slots: form.slots.filter((_, k) => k !== i) })}>
                消す
              </Button>
            )}
          </div>
        ))}
        {form.slots.length < MAX_SLOTS && (
          <Button size="sm" variant="secondary" onClick={() => set({ slots: [...form.slots, emptySlot] })}>
            日程を足す
          </Button>
        )}
      </fieldset>

      <Field htmlFor="visitDeadline" label="申込締切" required hint="その日の終わりに、自動で「受付終了」になります">
        <input
          id="visitDeadline"
          type="date"
          className="field-input w-48"
          min={todayJst()}
          max={followEnd ?? undefined}
          value={form.deadlineDate}
          onChange={(e) => set({ deadlineDate: e.target.value })}
        />
      </Field>

      <fieldset className="space-y-2">
        <legend className="text-[15px] font-semibold text-ink">場所 {required}</legend>
        <div className="flex flex-wrap gap-2">
          {(['onsite', 'online'] as const).map((p) => (
            <label key={p} className={pill}>
              <input type="radio" name="visitPlace" checked={form.placeType === p} onChange={() => set({ placeType: p })} />
              {p === 'onsite' ? '現地（会社の事業所）' : 'オンライン'}
            </label>
          ))}
        </div>
        <Field
          htmlFor="visitPlaceText"
          label={form.placeType === 'onsite' ? '住所' : 'オンラインの方法'}
          required={form.placeType === 'onsite'}
          optional={form.placeType === 'online'}
          hint={form.placeType === 'online' ? '例：Zoom（参加用のURLは、申し込んだ方に会社から送ってください）' : undefined}
        >
          <input id="visitPlaceText" className="field-input" maxLength={200} value={form.place} onChange={(e) => set({ place: e.target.value })} />
        </Field>
      </fieldset>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field htmlFor="visitCap" label="定員の目安" optional hint="例：1回5人くらい。受付と定員の管理は会社で行います">
          <input id="visitCap" className="field-input" maxLength={100} value={form.capacityNote} onChange={(e) => set({ capacityNote: e.target.value })} />
        </Field>
        <Field htmlFor="visitTrans" label="交通費の扱い" optional hint="例：自己負担／上限1,000円まで支給">
          <input id="visitTrans" className="field-input" maxLength={200} value={form.transportNote} onChange={(e) => set({ transportNote: e.target.value })} />
        </Field>
      </div>
      <Field htmlFor="visitBring" label="持ち物・服装" optional>
        <input id="visitBring" className="field-input" maxLength={500} value={form.belongings} onChange={(e) => set({ belongings: e.target.value })} />
      </Field>
      <Field htmlFor="visitSafety" label="安全上の条件" optional hint="理由も書いてください。例：工場内は床がすべるため、かかとのある靴で来てください。年齢・性別などで絞ることはできません">
        <textarea id="visitSafety" className="field-input" rows={2} maxLength={500} value={form.safetyNote} onChange={(e) => set({ safetyNote: e.target.value })} />
      </Field>

      <fieldset className="space-y-2">
        <legend className="text-[15px] font-semibold text-ink">申し込み方 {required}</legend>
        <p className="text-sm text-ink-2">若者が直接ここへ連絡します。</p>
        <div className="flex flex-wrap gap-2">
          {(['email', 'url', 'phone'] as const).map((m) => (
            <label key={m} className={pill}>
              <input type="radio" name="visitMethod" checked={form.applyMethod === m} onChange={() => set({ applyMethod: m })} />
              {METHOD_LABEL[m]}
            </label>
          ))}
        </div>
        <Field htmlFor="visitTarget" label={form.applyMethod === 'email' ? '申込先のメールアドレス' : form.applyMethod === 'url' ? '申込フォームのURL' : '申込先の電話番号'} required>
          <input
            id="visitTarget"
            className="field-input"
            type={form.applyMethod === 'phone' ? 'tel' : form.applyMethod}
            maxLength={500}
            value={form.applyTarget}
            onChange={(e) => set({ applyTarget: e.target.value })}
            placeholder={form.applyMethod === 'url' ? 'https://' : form.applyMethod === 'email' ? 'kengaku@example.co.jp' : '0143-00-0000'}
          />
        </Field>
      </fieldset>

      <div className="flex flex-wrap gap-2">
        <Button onClick={onSave} disabled={busy || !form.title.trim()}>
          {busy ? '保存しています…' : '下書き保存'}
        </Button>
        <Button variant="ghost" onClick={() => setForm(null)} disabled={busy}>
          やめる
        </Button>
      </div>
    </div>
  );
}

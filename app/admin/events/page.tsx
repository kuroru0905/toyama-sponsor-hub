'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Plus, RefreshCw, Mic2, MoreHorizontal, Handshake } from 'lucide-react';
import { useAdmin } from '../AdminShell';
import JobDeliveryPanel from './JobDeliveryPanel';

type EventStats = { sold: number; entered: number; revenue: number; sent: number; applications: number; refunded: number; refundedAmount: number; unnotified: number };

const RECRUIT_ACT_OPTIONS = [
  { value: 'band', label: 'バンド' },
  { value: 'dj', label: 'DJ' },
  { value: 'performance', label: 'パフォーマンス' },
  { value: 'other', label: 'その他' },
];

type AdminEvent = {
  id: string;
  title: string;
  venue: string;
  starts_at: string;
  price_jpy: number;
  capacity: number | null;
  description: string;
  is_published: boolean;
  recruit_sponsors: boolean;
  sponsor_cap_corporate: number;
  sponsor_cap_store: number;
  recruit_performers: boolean;
  recruit_deadline: string | null;
  recruit_act_types: string[];
  recruit_note: string | null;
  presale_start: string | null;
  general_sale_start: string | null;
  stream_enabled: boolean;
  stream_url: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  cancel_notify: boolean;
  ends_at: string | null;
  job_delivery_enabled: boolean;
  job_delivery_timing: 'after_event' | 'scheduled';
  job_delivery_scheduled_at: string | null;
  job_delivery_sent_at: string | null;
  job_delivery_note: string | null;
  stats: EventStats;
};

type Order = {
  id: string;
  display_name: string | null;
  status: 'paid' | 'used' | 'refunded';
  paid_at: string | null;
  used_at: string | null;
};

type EventForm = {
  id: string | null;
  title: string;
  venue: string;
  starts_at: string; // datetime-local（日本時間）
  orig_starts_at?: string; // 編集前の開演日時（過去の日時への変更を止めるため）
  orig_recruit_deadline?: string;
  orig_recruit?: boolean;
  price_jpy: string;
  capacity: string;
  description: string;
  is_published: boolean;
  recruit_sponsors: boolean; // 企業・お店の協賛を募集するか
  sponsor_cap_corporate: string; // 企業の協賛の上限（0＝募集しない）
  sponsor_cap_store: string; // お店の協賛の上限（0＝募集しない）
  recruit_performers: boolean;
  recruit_deadline: string; // datetime-local（日本時間）
  recruit_act_types: string[]; // 募集する出演形態
  recruit_note: string; // ジャンル・条件（自由記述）
  presale_start: string; // datetime-local（日本時間）空欄＝先行販売なし
  general_sale_start: string; // datetime-local（日本時間）空欄＝公開と同時に販売
  stream_enabled: boolean; // 当日のライブ配信をするか
  stream_url: string; // 当日のYouTubeライブ（限定公開）URL
  ends_at: string; // 終演予定 datetime-local（日本時間）空欄＝開演＋3時間とみなす
  job_delivery_enabled: boolean; // 求人配信（求人きっぷ）あり／なし
  job_delivery_timing: 'after_event' | 'scheduled'; // 終演後すぐ／日時を指定
  job_delivery_scheduled_at: string; // datetime-local（日本時間）
  job_delivery_locked?: boolean; // 送信済み（設定を変えられない）
};

const EMPTY: EventForm = {
  id: null,
  title: '',
  venue: '',
  starts_at: '',
  price_jpy: '2000',
  capacity: '',
  description: '',
  is_published: true,
  recruit_sponsors: true,
  sponsor_cap_corporate: '6',
  sponsor_cap_store: '20',
  recruit_performers: false,
  recruit_deadline: '',
  recruit_act_types: ['band', 'dj', 'performance', 'other'],
  recruit_note: '',
  presale_start: '',
  general_sale_start: '',
  stream_enabled: false,
  stream_url: '',
  ends_at: '',
  job_delivery_enabled: false,
  job_delivery_timing: 'after_event',
  job_delivery_scheduled_at: '',
};

const JST_MS = 9 * 60 * 60 * 1000;
const isoToLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() + JST_MS).toISOString().slice(0, 16) : '');
const localToIso = (local: string) => (local ? `${local}:00+09:00` : null);
const fmt = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('ja-JP', {
        timeZone: 'Asia/Tokyo',
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        weekday: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '-';
const yen = (n: number) => `¥${n.toLocaleString('ja-JP')}`;

const inputClass = 'field-input';
const labelClass = 'block text-[15px] font-semibold text-ink mb-2';

export default function AdminEventsPage() {
  const { token } = useAdmin();
  const [events, setEvents] = useState<AdminEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<EventForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [ordersOf, setOrdersOf] = useState<string | null>(null);
  const [jobOf, setJobOf] = useState<string | null>(null); // 求人きっぷの確認・送信を開いているライブ
  const [orders, setOrders] = useState<Order[]>([]);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState<string | null>(null); // 削除の確認を出しているイベント
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [cancelling, setCancelling] = useState<string | null>(null); // 中止の確認を出しているイベント
  const [cancelReason, setCancelReason] = useState('');
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelNotify, setCancelNotify] = useState(true); // 購入者にLINEで知らせるか
  const [menuOf, setMenuOf] = useState<string | null>(null); // 「…」メニューを開いているイベント

  // 「…」メニューは、外側を押すか Esc で閉じる
  useEffect(() => {
    if (!menuOf) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return;
      if (e instanceof MouseEvent && (e.target as HTMLElement).closest('[data-event-menu]')) return;
      setMenuOf(null);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [menuOf]);

  const api = useCallback(
    async (path: string, init: RequestInit = {}) => {
      const res = await fetch(path, {
        ...init,
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `エラーが発生しました（${res.status}）`);
      return json;
    },
    [token]
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const json = await api('/api/admin/events');
      setEvents(json.events ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : '取得に失敗しました');
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  const flash = (msg: string) => {
    setToast(msg);
    setError('');
  };

  const save = async () => {
    if (!form) return;
    if (!form.starts_at) return setError('開演日時を入力してください');
    // スマホの日時入力は、触ると「いまの時刻」が入ることがある。過去の開演はLINEに出ず販売もできないので止める
    const startMs = new Date(localToIso(form.starts_at) as string).getTime();
    if (startMs <= Date.now() && (!form.id || form.starts_at !== form.orig_starts_at))
      return setError(`開演日時が過去になっています（${fmt(localToIso(form.starts_at))}）。日付と時刻を確かめてください`);
    if (form.recruit_performers && !form.recruit_deadline) return setError('出演者募集の締切を入力してください');
    if (form.recruit_performers && form.recruit_act_types.length === 0)
      return setError('募集する出演形態を1つ以上選んでください');
    if (
      form.recruit_performers &&
      new Date(localToIso(form.recruit_deadline) as string).getTime() <= Date.now() &&
      (!form.id || !form.orig_recruit || form.recruit_deadline !== form.orig_recruit_deadline)
    )
      return setError('出演者募集の締切が過去になっています。日付と時刻を確かめてください');
    if (form.recruit_performers && form.recruit_deadline > form.starts_at)
      return setError('出演者募集の締切は、開演日時より前にしてください');
    if (form.presale_start && !form.general_sale_start)
      return setError('スポンサー先行販売を設定する場合は、一般販売の開始日時も入力してください');
    if (form.presale_start && form.presale_start >= form.general_sale_start)
      return setError('スポンサー先行販売の開始は、一般販売の開始より前にしてください');
    if (form.general_sale_start && form.general_sale_start >= form.starts_at)
      return setError('一般販売の開始は、開演日時より前にしてください');
    if (form.ends_at && form.ends_at <= form.starts_at) return setError('終演予定は、開演日時より後にしてください');
    if (form.job_delivery_enabled && form.job_delivery_timing === 'scheduled') {
      if (!form.job_delivery_scheduled_at) return setError('求人きっぷを送る日時を入力してください');
      if (form.job_delivery_scheduled_at <= form.starts_at) return setError('求人きっぷを送る日時は、開演日時より後にしてください');
    }
    for (const [v, label] of [
      [form.sponsor_cap_corporate, '企業の上限'],
      [form.sponsor_cap_store, 'お店の上限'],
    ] as const) {
      const n = Number(v);
      if (form.recruit_sponsors && (v === '' || !Number.isInteger(n) || n < 0 || n > 100)) return setError(`${label}は0〜100の整数で入力してください`);
    }
    const payload = {
      title: form.title,
      venue: form.venue,
      starts_at: localToIso(form.starts_at),
      price_jpy: Number(form.price_jpy),
      capacity: form.capacity === '' ? null : Number(form.capacity),
      description: form.description,
      is_published: form.is_published,
      recruit_sponsors: form.recruit_sponsors,
      sponsor_cap_corporate: Number(form.sponsor_cap_corporate),
      sponsor_cap_store: Number(form.sponsor_cap_store),
      recruit_performers: form.recruit_performers,
      recruit_deadline: form.recruit_performers ? localToIso(form.recruit_deadline) : null,
      recruit_act_types: form.recruit_act_types.length > 0 ? form.recruit_act_types : ['band', 'dj', 'performance', 'other'],
      recruit_note: form.recruit_note.trim(),
      presale_start: localToIso(form.presale_start),
      general_sale_start: localToIso(form.general_sale_start),
      stream_enabled: form.stream_enabled,
      stream_url: form.stream_enabled ? form.stream_url.trim() : '',
      ends_at: localToIso(form.ends_at),
      ...(form.job_delivery_locked
        ? {}
        : {
            job_delivery_enabled: form.job_delivery_enabled,
            job_delivery_timing: form.job_delivery_timing,
            job_delivery_scheduled_at: form.job_delivery_timing === 'scheduled' ? localToIso(form.job_delivery_scheduled_at) : null,
          }),
    };
    setSaving(true);
    try {
      if (form.id) {
        await api(`/api/admin/events/${form.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
        flash('イベントを更新しました');
      } else {
        await api('/api/admin/events', { method: 'POST', body: JSON.stringify(payload) });
        flash('イベントを作成しました');
      }
      setForm(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存に失敗しました');
    } finally {
      setSaving(false);
    }
  };

  const patch = async (ev: AdminEvent, body: Record<string, unknown>, msg: string, confirmText: string) => {
    if (!window.confirm(confirmText)) return;
    try {
      await api(`/api/admin/events/${ev.id}`, { method: 'PATCH', body: JSON.stringify(body) });
      flash(msg);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : '更新に失敗しました');
    }
  };

  const remove = async (ev: AdminEvent) => {
    setDeleteBusy(true);
    try {
      await api(`/api/admin/events/${ev.id}`, { method: 'DELETE' });
      setDeleting(null);
      flash(`「${ev.title}」を削除しました`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : '削除に失敗しました');
      setDeleting(null);
    } finally {
      setDeleteBusy(false);
    }
  };

  // 公演中止・全額返金（もう一度押すと、残りの返金・お知らせだけを続ける）
  const cancelEvent = async (ev: AdminEvent) => {
    setCancelBusy(true);
    try {
      const r = await api(`/api/admin/events/${ev.id}/cancel`, { method: 'POST', body: JSON.stringify({ reason: cancelReason, notify: cancelNotify }) });
      setCancelling(null);
      setCancelReason('');
      const rest = r.failed > 0 || r.remaining > 0 ? `（${r.failed + r.remaining}件が残っています。もう一度「返金・お知らせを再実行」を押してください）` : '';
      flash(`「${ev.title}」を中止にしました。返金 ${r.refunded}件 ${yen(r.refundedAmount)}${r.sponsorshipsRefunded ? `・協賛金の返金 ${r.sponsorshipsRefunded}件 ${yen(r.sponsorshipsRefundedAmount ?? 0)}` : ''}${cancelNotify ? `・LINEでお知らせ ${r.notified}件` : '（LINEのお知らせは送っていません）'}${rest}`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : '中止の処理に失敗しました');
    } finally {
      setCancelBusy(false);
    }
  };

  const showOrders = async (ev: AdminEvent) => {
    if (ordersOf === ev.id) return setOrdersOf(null);
    try {
      const json = await api(`/api/admin/events/${ev.id}/orders`);
      setOrders(json.orders ?? []);
      setOrdersOf(ev.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : '購入者一覧の取得に失敗しました');
    }
  };

  const now = Date.now();

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold text-ink">イベント・チケット</h1>
          <p className="text-sm text-ink-2 mt-1">公開したイベントはLINEのチケット画面に表示され、購入できます。</p>
        </div>
        <button
          onClick={load}
          className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-paper px-3 py-2 text-sm text-ink hover:bg-surface"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          再取得
        </button>
      </div>

      {toast && <div className="mb-4 rounded-ctl border border-brand-line bg-brand-soft p-3 text-sm text-brand">{toast}</div>}
      {error && <div className="mb-4 rounded-ctl border border-danger-line bg-danger-soft p-3 text-sm text-danger">{error}</div>}

      {form ? (
        <section className="mb-6 rounded-panel bg-paper shadow-card p-4 sm:p-6 space-y-4">
          <h2 className="text-lg font-semibold text-ink">{form.id ? 'イベントを編集' : '新しいイベント'}</h2>

          <div>
            <label className={labelClass}>公演名 *</label>
            <input className={inputClass} value={form.title} maxLength={80} placeholder="例：MMS vol.5" onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </div>
          <div>
            <label className={labelClass}>会場 *</label>
            <input className={inputClass} value={form.venue} maxLength={80} placeholder="例：登別市民会館 大ホール" onChange={(e) => setForm({ ...form, venue: e.target.value })} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className={labelClass}>開演日時（日本時間） *</label>
              <input type="datetime-local" className={inputClass} value={form.starts_at} onChange={(e) => setForm({ ...form, starts_at: e.target.value })} />
              {form.starts_at && (
                <p className={`mt-1 text-sm ${new Date(localToIso(form.starts_at) as string).getTime() <= Date.now() ? 'text-danger' : 'text-ink-2'}`}>
                  {fmt(localToIso(form.starts_at))} 開演
                  {new Date(localToIso(form.starts_at) as string).getTime() <= Date.now() ? '（過去の日時です）' : ''}
                </p>
              )}
            </div>
            <div>
              <label className={labelClass}>価格（円） *</label>
              <input type="number" inputMode="numeric" min={50} className={inputClass} value={form.price_jpy} onChange={(e) => setForm({ ...form, price_jpy: e.target.value })} />
            </div>
            <div>
              <label className={labelClass}>定員（空欄＝無制限）</label>
              <input type="number" inputMode="numeric" min={1} className={inputClass} value={form.capacity} onChange={(e) => setForm({ ...form, capacity: e.target.value })} />
            </div>
          </div>
          <div>
            <label className={labelClass}>説明</label>
            <textarea className={`${inputClass} min-h-[90px]`} value={form.description} maxLength={2000} placeholder="出演者、開場時間、注意事項など" onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>

          <div className="rounded-ctl border border-brand-line bg-brand-soft p-4">
            <label className="flex items-start gap-2.5 text-sm text-ink cursor-pointer">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={form.recruit_sponsors}
                onChange={(e) => setForm({ ...form, recruit_sponsors: e.target.checked })}
              />
              <span>
                <Handshake className="inline h-4 w-4 text-brand mr-1" />
                企業・お店の協賛を募集する
                <span className="block text-sm text-ink-2">
                  オンにすると、公開中のあいだ、サイトの協賛の申込画面でこのイベントを選べます（受付は開催の7日前まで）。
                </span>
              </span>
            </label>
            {form.recruit_sponsors && (
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="cap-corporate" className={labelClass}>
                    企業の上限（社）
                  </label>
                  <input
                    id="cap-corporate"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={100}
                    className={inputClass}
                    value={form.sponsor_cap_corporate}
                    onChange={(e) => setForm({ ...form, sponsor_cap_corporate: e.target.value })}
                  />
                </div>
                <div>
                  <label htmlFor="cap-store" className={labelClass}>
                    お店の上限（店）
                  </label>
                  <input
                    id="cap-store"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={100}
                    className={inputClass}
                    value={form.sponsor_cap_store}
                    onChange={(e) => setForm({ ...form, sponsor_cap_store: e.target.value })}
                  />
                </div>
                <p className="text-sm text-ink-2 sm:col-span-2">0にすると、その枠は募集しません。支払い済みの協賛が上限に達すると、申込画面で「満枠」になります。</p>
              </div>
            )}
          </div>

          <div className="rounded-ctl border border-warn-line bg-warn-soft p-4 space-y-3">
            <label className="flex items-start gap-2.5 text-sm text-ink cursor-pointer">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={form.recruit_performers}
                onChange={(e) => setForm({ ...form, recruit_performers: e.target.checked })}
              />
              <span>
                <Mic2 className="inline h-4 w-4 text-warn mr-1" />
                出演者を募集する
                <span className="block text-sm text-ink-2">
                  チケットを公開する前からでも、締切まで公開の応募ページ（/perform）とスポンサーのマイページで、どなたからでも応募を受け付けます（締切は開演より前）。保存すると5分以内に、有効なスポンサー全員へ募集開始のお知らせメールと、LINE連携済みのスポンサーへLINEが届きます。その24時間後に、公式LINEの友だち全員へ一般告知のLINEが届きます（締切前のときだけ。それぞれ1イベント1回）
                </span>
              </span>
            </label>
            {form.recruit_performers && (
              <div>
                <label className={labelClass}>募集の締切（日本時間） *</label>
                <input
                  type="datetime-local"
                  className={inputClass}
                  value={form.recruit_deadline}
                  onChange={(e) => setForm({ ...form, recruit_deadline: e.target.value })}
                />
              </div>
            )}
            {form.recruit_performers && (
              <div>
                <label className={labelClass}>募集する出演形態 *</label>
                <div className="flex flex-wrap gap-x-5 gap-y-2">
                  {RECRUIT_ACT_OPTIONS.map((o) => (
                    <label key={o.value} className="flex items-center gap-2 text-sm text-ink cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.recruit_act_types.indexOf(o.value) >= 0}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            recruit_act_types: e.target.checked
                              ? RECRUIT_ACT_OPTIONS.map((x) => x.value).filter(
                                  (v) => v === o.value || form.recruit_act_types.indexOf(v) >= 0
                                )
                              : form.recruit_act_types.filter((v) => v !== o.value),
                          })
                        }
                      />
                      {o.label}
                    </label>
                  ))}
                </div>
              </div>
            )}
            {form.recruit_performers && (
              <div>
                <label className={labelClass}>募集するジャンル・条件（任意・300文字まで）</label>
                <input
                  className={inputClass}
                  maxLength={300}
                  placeholder="例：ロック・ポップス中心／持ち時間20分／オリジナル曲歓迎"
                  value={form.recruit_note}
                  onChange={(e) => setForm({ ...form, recruit_note: e.target.value })}
                />
                <p className="mt-1 text-sm text-ink-3">お知らせのメール・LINEと、マイページの応募欄に表示されます。</p>
              </div>
            )}
          </div>

          <div className="rounded-ctl border border-brand-line bg-brand-soft p-4 space-y-3">
            <p className="text-sm font-semibold text-ink">チケット販売スケジュール</p>
            <p className="text-sm text-ink-2">
              出演者募集 → スポンサー先行販売 → 一般販売 → 開演（販売終了）。先行販売は、マイページでLINE連携した有効なスポンサーだけが購入できます。公開中のイベントが買えるようになった時（先行販売があればその開始時）に、有効なスポンサー全員へお知らせメール、公式LINEの友だち全員へLINEのお知らせが届きます（1イベント1回）。
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>スポンサー先行販売の開始（任意）</label>
                <input type="datetime-local" className={inputClass} value={form.presale_start} onChange={(e) => setForm({ ...form, presale_start: e.target.value })} />
              </div>
              <div>
                <label className={labelClass}>一般販売の開始（任意）</label>
                <input type="datetime-local" className={inputClass} value={form.general_sale_start} onChange={(e) => setForm({ ...form, general_sale_start: e.target.value })} />
              </div>
            </div>
            <div>
              <label className={labelClass}>終演予定（日本時間）</label>
              <input type="datetime-local" className={inputClass} value={form.ends_at} onChange={(e) => setForm({ ...form, ends_at: e.target.value })} />
              <p className="mt-1 text-sm text-ink-3">空欄なら開演の3時間後とみなします（求人きっぷを「終演後すぐ」送るときに使います）。</p>
            </div>
            <p className="text-sm text-ink-3">入場ボタンは開演3時間前〜開演日の23:59まで使えます。</p>
          </div>

          <div className="rounded-ctl border border-danger-line bg-danger-soft p-4 space-y-3">
            <label className="flex items-start gap-2.5 text-sm text-ink cursor-pointer">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={form.stream_enabled}
                onChange={(e) => setForm({ ...form, stream_enabled: e.target.checked })}
              />
              <span>
                当日のライブ配信をする（YouTube限定公開・スポンサー特典）
                <span className="block text-sm text-ink-2">
                  有効なスポンサー（全枠）のマイページに配信リンクを表示します。開演1時間前になっても配信URLが空欄なら、管理者にアラートメールが届きます。
                </span>
              </span>
            </label>
            {form.stream_enabled && (
              <div>
                <label className={labelClass}>配信URL（当日までに入力）</label>
                <input
                  type="url"
                  inputMode="url"
                  className={inputClass}
                  placeholder="https://www.youtube.com/live/... または https://youtu.be/..."
                  value={form.stream_url}
                  onChange={(e) => setForm({ ...form, stream_url: e.target.value })}
                />
              </div>
            )}
          </div>

          <div className="rounded-ctl border border-brand-line bg-brand-soft p-4 space-y-3">
            <label className={`flex items-start gap-2.5 text-sm text-ink ${form.job_delivery_locked ? 'opacity-60' : 'cursor-pointer'}`}>
              <input
                type="checkbox"
                className="mt-0.5"
                disabled={form.job_delivery_locked}
                checked={form.job_delivery_enabled}
                onChange={(e) => setForm({ ...form, job_delivery_enabled: e.target.checked })}
              />
              <span>
                求人配信あり（求人きっぷ）
                <span className="block text-sm text-ink-2">
                  このライブに入場した人（お知らせを止めた人を除く）にだけ、公式LINEで求人ページの案内を1回送ります。チケット購入画面にもその旨を表示します。
                  {form.job_delivery_locked && ' このライブは送信済みのため、設定は変えられません。'}
                </span>
              </span>
            </label>
            {form.job_delivery_enabled && (
              <fieldset className="space-y-2" disabled={form.job_delivery_locked}>
                <legend className={labelClass}>送るタイミング</legend>
                <label className="flex items-center gap-2 text-sm text-ink cursor-pointer">
                  <input
                    type="radio"
                    name="jobTiming"
                    checked={form.job_delivery_timing === 'after_event'}
                    onChange={() => setForm({ ...form, job_delivery_timing: 'after_event' })}
                  />
                  終演後すぐ（終演予定の時刻。空欄なら開演の3時間後）
                </label>
                <label className="flex items-center gap-2 text-sm text-ink cursor-pointer">
                  <input
                    type="radio"
                    name="jobTiming"
                    checked={form.job_delivery_timing === 'scheduled'}
                    onChange={() => setForm({ ...form, job_delivery_timing: 'scheduled' })}
                  />
                  日時を指定
                </label>
                {form.job_delivery_timing === 'scheduled' && (
                  <input
                    type="datetime-local"
                    className={inputClass}
                    value={form.job_delivery_scheduled_at}
                    onChange={(e) => setForm({ ...form, job_delivery_scheduled_at: e.target.value })}
                  />
                )}
                <p className="text-sm text-ink-2">時刻が来たら自動で送ります（5分ごとに確認）。送る前の人数の確認と手動送信は、イベント一覧の「求人きっぷ」からできます。</p>
              </fieldset>
            )}
          </div>

          <label className="flex items-start gap-2.5 text-sm text-ink cursor-pointer">
            <input type="checkbox" className="mt-0.5" checked={form.is_published} onChange={(e) => setForm({ ...form, is_published: e.target.checked })} />
            <span>
              公開する
              <span className="block text-sm text-ink-2">LINEのチケット画面に表示されます。下の販売開始日時から購入できます（空欄なら公開と同時に一般販売）</span>
            </span>
          </label>

          {form.id && <p className="text-sm text-ink-3">※ 価格の変更は、これから購入する人にだけ適用されます。</p>}

          {error && (
            <div role="alert" className="rounded-ctl border border-danger-line bg-danger-soft p-3 text-sm text-danger">
              {error}
            </div>
          )}
          <div className="flex flex-col-reverse sm:flex-row gap-2">
            <button disabled={saving} onClick={() => setForm(null)} className="rounded-ctl border border-line-strong bg-paper px-5 py-3 text-sm font-semibold text-ink hover:bg-surface">
              キャンセル
            </button>
            <button disabled={saving} onClick={save} className="flex-1 sm:flex-none rounded-ctl bg-brand px-6 py-3 text-sm font-semibold text-brand-ink hover:bg-brand-hover disabled:opacity-50">
              {saving ? '保存中...' : '保存する'}
            </button>
          </div>
        </section>
      ) : (
        <button
          onClick={() => {
            setToast('');
            setForm({ ...EMPTY });
          }}
          className="mb-6 w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-ctl bg-brand px-5 py-3 text-sm font-semibold text-brand-ink hover:bg-brand-hover"
        >
          <Plus className="h-4 w-4" />
          新しいイベントを作成
        </button>
      )}

      {loading ? (
        <p className="text-sm text-ink-2">読み込み中...</p>
      ) : events.length === 0 ? (
        <div className="rounded-panel bg-paper shadow-card p-6 text-sm text-ink-2">イベントはまだありません。</div>
      ) : (
        <div className="space-y-4">
          {events.map((ev) => {
            const soldOut = ev.capacity !== null && ev.stats.sold >= ev.capacity;
            const recruitOpen =
              ev.recruit_performers && ev.recruit_deadline !== null && new Date(ev.recruit_deadline).getTime() > now;
            return (
              <section key={ev.id} className={`rounded-panel bg-paper shadow-card p-4 sm:p-5 ${ev.is_published ? '' : 'opacity-75'}`}>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <span className="text-sm font-semibold text-brand">{fmt(ev.starts_at)} 開演</span>
                  <span className="flex flex-wrap gap-1.5">
                    {ev.cancelled_at && <span className="rounded-full border border-danger-line bg-danger-soft px-2.5 py-0.5 text-xs font-semibold text-danger">公演中止</span>}
                    {soldOut && <span className="rounded-full border border-line-strong bg-surface px-2.5 py-0.5 text-xs font-semibold text-ink">完売</span>}
                    {ev.recruit_sponsors && !ev.cancelled_at && (
                      <span className="rounded-full border border-brand-line bg-brand-soft px-2.5 py-0.5 text-xs font-semibold text-brand">
                        協賛募集（企業{ev.sponsor_cap_corporate}・お店{ev.sponsor_cap_store}）
                      </span>
                    )}
                    {ev.job_delivery_enabled && (
                      <span className="rounded-full border border-brand-line bg-brand-soft px-2.5 py-0.5 text-xs font-semibold text-brand">
                        求人配信あり{ev.job_delivery_sent_at ? '（送信済み）' : ''}
                      </span>
                    )}
                    {ev.recruit_performers && (
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                          recruitOpen ? 'border-warn-line bg-warn-soft text-warn' : 'border-line-strong bg-surface text-ink-2'
                        }`}
                      >
                        {recruitOpen ? '出演者募集中' : '出演者募集 終了'}
                      </span>
                    )}
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                        ev.is_published ? 'border-brand-line bg-brand-soft text-brand' : 'border-line-strong bg-surface text-ink-2'
                      }`}
                    >
                      {ev.is_published ? '公開中' : '非公開'}
                    </span>
                  </span>
                </div>
                <h3 className="text-lg font-semibold text-ink">{ev.title}</h3>
                <p className="text-sm text-ink-2 mb-3">
                  📍 {ev.venue} ／ {yen(ev.price_jpy)}
                  {ev.recruit_performers &&
                    ` ／ 出演応募の締切 ${fmt(ev.recruit_deadline)}（${(ev.recruit_act_types ?? [])
                      .map((t) => RECRUIT_ACT_OPTIONS.find((o) => o.value === t)?.label ?? t)
                      .join('・')}）`}
                  {ev.presale_start && ` ／ 先行 ${fmt(ev.presale_start)}〜`}
                  {ev.general_sale_start && ` ／ 一般 ${fmt(ev.general_sale_start)}〜`}
                  {' ／ '}
                  {!ev.stream_enabled ? (
                    <span className="text-ink-3">配信なし</span>
                  ) : ev.stream_url ? (
                    <span className="text-brand">配信URL設定済み</span>
                  ) : (
                    <span className="text-danger font-semibold">配信URL未設定</span>
                  )}
                </p>

                {ev.cancelled_at && (
                  <p className="mb-3 text-sm text-danger">
                    {fmt(ev.cancelled_at)} に中止{ev.cancel_reason ? `（${ev.cancel_reason}）` : ''}。返金 {ev.stats.refunded}件 {yen(ev.stats.refundedAmount)}
                    {ev.stats.sold > 0 && `・未返金 ${ev.stats.sold}件`}
                    {!ev.cancel_notify ? '・LINEのお知らせなし' : ev.stats.unnotified > 0 ? `・LINE未通知 ${ev.stats.unnotified}件` : ''}
                  </p>
                )}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mb-4">
                  {[
                    ['販売', `${ev.stats.sold}${ev.capacity ? ` / ${ev.capacity}` : ''}枚`],
                    ['入場', `${ev.stats.entered}人`],
                    ['売上', yen(ev.stats.revenue)],
                    ['店舗送客', `${ev.stats.sent}件`],
                    ['出演応募', `${ev.stats.applications}件`],
                  ].map(([k, v]) => (
                    <div key={k} className="rounded-ctl bg-paper px-3 py-2">
                      <div className="text-xs font-semibold text-ink-3">{k}</div>
                      <div className="text-base font-semibold text-ink">{v}</div>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => {
                      setToast('');
                      setForm({
                        id: ev.id,
                        title: ev.title,
                        venue: ev.venue,
                        starts_at: isoToLocal(ev.starts_at),
                        orig_starts_at: isoToLocal(ev.starts_at),
                        orig_recruit_deadline: ev.recruit_deadline ? isoToLocal(ev.recruit_deadline) : '',
                        orig_recruit: ev.recruit_performers,
                        price_jpy: String(ev.price_jpy),
                        capacity: ev.capacity === null ? '' : String(ev.capacity),
                        description: ev.description,
                        is_published: ev.is_published,
                        recruit_sponsors: ev.recruit_sponsors,
                        sponsor_cap_corporate: String(ev.sponsor_cap_corporate ?? 6),
                        sponsor_cap_store: String(ev.sponsor_cap_store ?? 20),
                        recruit_performers: ev.recruit_performers,
                        recruit_deadline: isoToLocal(ev.recruit_deadline),
                        recruit_act_types: ev.recruit_act_types ?? ['band', 'dj', 'performance', 'other'],
                        recruit_note: ev.recruit_note ?? '',
                        presale_start: isoToLocal(ev.presale_start),
                        general_sale_start: isoToLocal(ev.general_sale_start),
                        stream_enabled: ev.stream_enabled,
                        stream_url: ev.stream_url ?? '',
                        ends_at: isoToLocal(ev.ends_at),
                        job_delivery_enabled: ev.job_delivery_enabled,
                        job_delivery_timing: ev.job_delivery_timing ?? 'after_event',
                        job_delivery_scheduled_at: isoToLocal(ev.job_delivery_scheduled_at),
                        job_delivery_locked: !!ev.job_delivery_sent_at,
                      });
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="rounded-lg border border-line-strong bg-paper px-4 py-2.5 text-sm font-semibold text-ink hover:bg-surface"
                  >
                    編集
                  </button>
                  <button
                    onClick={() =>
                      patch(
                        ev,
                        { is_published: !ev.is_published },
                        ev.is_published ? '非公開にしました' : '公開しました',
                        ev.is_published
                          ? `「${ev.title}」を非公開にしますか？（購入済みチケットはそのまま使えます）`
                          : `「${ev.title}」を公開して販売を始めますか？`
                      )
                    }
                    className={`rounded-lg border px-4 py-2.5 text-sm font-semibold ${
                      ev.is_published ? 'border-danger-line bg-danger-soft text-danger hover:bg-danger-soft' : 'border-line-strong bg-paper text-ink hover:bg-surface'
                    }`}
                  >
                    {ev.is_published ? '非公開にする' : '公開する'}
                  </button>
                  <button
                    onClick={() => showOrders(ev)}
                    className="rounded-lg border border-line-strong bg-paper px-4 py-2.5 text-sm font-semibold text-ink hover:bg-surface"
                  >
                    {ordersOf === ev.id ? '購入者を閉じる' : '購入者一覧'}
                  </button>
                  {ev.job_delivery_enabled && (
                    <button
                      onClick={() => setJobOf(jobOf === ev.id ? null : ev.id)}
                      className="rounded-lg border border-brand-line bg-brand-soft px-4 py-2.5 text-sm font-semibold text-brand hover:brightness-95"
                    >
                      {jobOf === ev.id ? '求人きっぷを閉じる' : '求人きっぷ'}
                    </button>
                  )}
                  {(() => {
                    // めったに使わない操作は「…」メニューにまとめる
                    const canCancel = !ev.cancelled_at || ev.stats.sold > 0 || ev.stats.unnotified > 0;
                    const canDelete = ev.stats.sold === 0 && ev.stats.applications === 0 && ev.stats.refunded === 0;
                    if (!canCancel && !canDelete) return null;
                    const open = menuOf === ev.id;
                    return (
                      <div className="relative ml-auto" data-event-menu>
                        <button
                          onClick={() => setMenuOf(open ? null : ev.id)}
                          aria-label={`「${ev.title}」のその他の操作`}
                          aria-haspopup="menu"
                          aria-expanded={open}
                          className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-line-strong bg-paper text-ink hover:bg-surface"
                        >
                          <MoreHorizontal className="h-5 w-5" />
                        </button>
                        {open && (
                          <div role="menu" className="absolute right-0 z-20 mt-2 w-60 overflow-hidden rounded-panel bg-paper py-1 shadow-card-hover">
                            {canCancel && (
                              <button
                                role="menuitem"
                                onClick={() => {
                                  setMenuOf(null);
                                  setDeleting(null);
                                  setCancelNotify(ev.cancelled_at ? ev.cancel_notify || ev.stats.unnotified > 0 : true);
                                  setCancelling(ev.id);
                                }}
                                className="block w-full px-4 py-3 text-left text-sm font-semibold text-danger hover:bg-danger-soft"
                              >
                                {ev.cancelled_at ? '返金・お知らせを再実行' : '公演中止・全額返金'}
                              </button>
                            )}
                            {canDelete && (
                              <button
                                role="menuitem"
                                onClick={() => {
                                  setMenuOf(null);
                                  setCancelling(null);
                                  setDeleting(ev.id);
                                }}
                                className="block w-full px-4 py-3 text-left text-sm font-semibold text-danger hover:bg-danger-soft"
                              >
                                削除（誤って作ったイベント）
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {cancelling === ev.id && (
                  <div role="alertdialog" aria-label="公演中止・全額返金" className="mt-3 rounded-ctl border border-danger-line bg-danger-soft p-4">
                    <p className="text-sm font-semibold text-danger">
                      {ev.cancelled_at
                        ? `残りの返金とLINEのお知らせを続けます（未返金 ${ev.stats.sold}件・未通知 ${ev.stats.unnotified}件）。`
                        : `「${ev.title}」を中止にして、${ev.stats.sold}件 ${yen(ev.stats.revenue)} を全額返金します（入場済みも含む）。元に戻せません。`}
                    </p>
                    <ul className="mt-2 list-disc pl-5 text-sm text-ink-2">
                      <li>LINEの画面に「公演中止」と出て、販売・入場・出演応募が止まります</li>
                      <li>企業・お店の協賛金も全額返金し、協賛者にメールで知らせます（お支払い待ちの請求書・決済画面は取り消します）</li>
                      {cancelNotify && <li>購入者にLINEで中止と返金を知らせます（無料枠の月200通に数えます）</li>}
                      <li>Stripeの決済手数料は戻りません。返金がカードに反映されるまで5〜10営業日</li>
                    </ul>
                    {!ev.cancelled_at && (
                      <div className="mt-3">
                        <label htmlFor={`reason-${ev.id}`} className="text-sm font-semibold text-ink">中止の理由（任意・お知らせに載ります）</label>
                        <p className="text-sm text-ink-3">例：出演者の体調不良のため</p>
                        <input
                          id={`reason-${ev.id}`}
                          className="mt-1 w-full rounded-ctl border border-line-strong bg-paper px-3 py-2.5 text-base text-ink"
                          maxLength={200}
                          value={cancelReason}
                          onChange={(e) => setCancelReason(e.target.value)}
                        />
                      </div>
                    )}
                    <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-ctl bg-paper p-3">
                      <input
                        type="checkbox"
                        className="mt-0.5 h-5 w-5 accent-brand"
                        checked={cancelNotify}
                        onChange={(e) => setCancelNotify(e.target.checked)}
                      />
                      <span>
                        <span className="block text-sm font-semibold text-ink">購入者にLINEでお知らせする</span>
                        <span className="block text-sm text-ink-2">
                          中止と返金を1人ずつ送ります（{ev.cancelled_at ? `未通知 ${ev.stats.unnotified}件` : `${ev.stats.sold}件`}・月200通の無料枠に数えます）。外せば送りません。あとから再実行で送れます
                        </span>
                      </span>
                    </label>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        onClick={() => cancelEvent(ev)}
                        disabled={cancelBusy}
                        className="rounded-lg bg-danger px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                      >
                        {cancelBusy ? '返金しています…（閉じずにお待ちください）' : ev.cancelled_at ? '続ける' : '中止して全額返金する'}
                      </button>
                      <button
                        onClick={() => setCancelling(null)}
                        className="rounded-lg border border-line-strong bg-paper px-4 py-2.5 text-sm font-semibold text-ink hover:bg-surface"
                      >
                        やめる
                      </button>
                    </div>
                  </div>
                )}

                {deleting === ev.id && (
                  <div role="alertdialog" aria-label="イベントの削除" className="mt-3 rounded-ctl border border-danger-line bg-danger-soft p-4">
                    <p className="text-sm font-semibold text-danger">「{ev.title}」を削除します。元に戻せません。</p>
                    <p className="mt-1 text-sm text-ink-2">誤って作ったイベント用です。購入・出演応募があるイベントは削除できないので、「非公開にする」を使ってください。</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        onClick={() => remove(ev)}
                        disabled={deleteBusy}
                        className="rounded-lg bg-danger px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                      >
                        {deleteBusy ? '削除しています…' : '削除する'}
                      </button>
                      <button
                        onClick={() => setDeleting(null)}
                        className="rounded-lg border border-line-strong bg-paper px-4 py-2.5 text-sm font-semibold text-ink hover:bg-surface"
                      >
                        やめる
                      </button>
                    </div>
                  </div>
                )}

                {jobOf === ev.id && <JobDeliveryPanel eventId={ev.id} onSent={load} />}

                {ordersOf === ev.id && (
                  <div className="mt-4 border-t border-line pt-4 overflow-x-auto">
                    {orders.length === 0 ? (
                      <p className="text-sm text-ink-3">まだ購入者はいません。</p>
                    ) : (
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="text-left text-sm text-ink-3">
                            <th className="py-1 pr-3">名前</th>
                            <th className="py-1 pr-3">購入</th>
                            <th className="py-1">入場</th>
                          </tr>
                        </thead>
                        <tbody>
                          {orders.map((o) => (
                            <tr key={o.id} className="border-t border-line">
                              <td className="py-2 pr-3 text-ink">{o.display_name ?? '（名前なし）'}</td>
                              <td className="py-2 pr-3 text-ink whitespace-nowrap">{fmt(o.paid_at)}</td>
                              <td className={`py-2 whitespace-nowrap font-semibold ${o.status === 'used' ? 'text-brand' : o.status === 'refunded' ? 'text-danger' : 'text-ink-3'}`}>
                                {o.status === 'refunded' ? '返金済み' : o.status === 'used' ? fmt(o.used_at) : '未入場'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
